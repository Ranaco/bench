import { describe, expect, it } from 'vitest';
import { addWire, connect, EMPTY_BOARD, type Board, type Rotation } from '../../builder/board';
import { CATALOG, GRID } from '../../builder/catalog';
import { holePoint, partOf, place, run } from '../../builder/fixtures';
import { BoardSim } from '../../sim';
import { UNITS_PER_MM } from '../../three/board/scale';
import { holesOn } from '../../layout/boards';
import { boardChecks } from '../../layout/checks';
import { addCircuitBoard, layoutOf } from '../../layout/doc';
import { placeWhere } from '../../layout/mount';
import { cablesOf, cableWires } from '../usb/cable';
import { plugIn, pluggedInto } from '../usb/plug';

/** A full-size breadboard, its top-left corner at (0, 0) mm. */
const breadboard = () => addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 165.1, height: 54.6 });

/** Where a hole of the board's first circuit board is, in board units. */
/** `at`, moved `mm` along the board (x). */
const along = (at: { x: number; y: number }, mm: number) => ({ x: at.x + mm * UNITS_PER_MM, y: at.y });

/**
 * On a breadboard: the breakout's six pins in row A, columns 32 (CC2) to 27 (VBUS), its board over the top rails and
 * its socket's mouth past the breadboard's edge. From VBUS (column 27), 330 Ω to column 23; an LED from there to column
 * 24; a jumper from column 24 to GND's column, 28. A power bank off the board, its GND grounded.
 */
function lamp() {
  let board = breadboard().board;
  const put = (kind: 'usbcbreakout' | 'resistor' | 'led', at: { x: number; y: number }, rotation: Rotation = 0, props?: Record<string, number>) => {
    const added = place(board, kind, 0, 0, props);
    const turned = { ...added.board, parts: added.board.parts.map((p) => (p.id === added.id ? { ...p, rotation } : p)) };
    board = placeWhere(turned, added.id, at);
    return added.id;
  };
  // Its pins' middle halfway between columns 30 and 29: its pins go into 32 to 27.
  const breakout = put('usbcbreakout', along(holePoint(board, 'a30'), 1.27));
  const resistor = put('resistor', holePoint(board, 'e25'), 0, { ohms: 330 });
  // Turned a quarter, its legs across: its long leg (the anode) in column 23, its short one in 24.
  const led = put('led', along(holePoint(board, 'c23'), -1.27), 90);
  const doc = layoutOf(board).boards[0].id;
  const hole = (id: string) => ({ hole: { board: doc, hole: id, at: holePoint(board, id) } });
  board = connect(board, hole('b24'), hole('b28')).board;
  const bank = place(board, 'powerbank', -300, 300);
  const ground = place(bank.board, 'ground', -300, 500);
  return { board: addWire(ground.board, { part: bank.id, pin: 'gnd' }, { part: ground.id, pin: 'pin' }), breakout, resistor, led, bank: bank.id };
}

function ran(board: Board, seconds = 0.3) {
  const sim = new BoardSim();
  sim.sync(board);
  run(sim, seconds);
  return sim;
}

describe('a USB-C breakout', () => {
  it('goes into a breadboard, each of its six pins in a strip of its own', () => {
    const { board, breakout } = lamp();
    const part = board.parts.find((p) => p.id === breakout);
    expect(part?.onBoard).toBe(layoutOf(board).boards[0].id);
    // Nothing bypassed, nothing shorted, no pin loose.
    expect(boardChecks(board)).toEqual([]);
  });

  it('goes into a perfboard and a stripboard too: its pins are legs, not pads', () => {
    for (const kind of ['perfboard', 'stripboard'] as const) {
      const added = addCircuitBoard(EMPTY_BOARD, kind, { x: 0, y: 0, width: 50.8, height: 30.48 });
      const breakout = place(added.board, 'usbcbreakout');
      const holes = holesOn(layoutOf(breakout.board).boards[0]);
      const middle = holes[Math.floor(holes.length / 2)].at;
      const put = placeWhere(breakout.board, breakout.id, along({ x: middle.x * UNITS_PER_MM, y: middle.y * UNITS_PER_MM }, 1.27));
      expect(put.parts.find((p) => p.id === breakout.id)?.onBoard, kind).toBe(added.id);
    }
  });

  it('takes a power bank’s plug either way up, its VBUS and GND the same pins both ways', () => {
    const { board, bank, breakout } = lamp();
    const upright = plugIn(board, bank, breakout, false);
    expect(pluggedInto(upright, bank)).toEqual({ socket: breakout, flipped: false });
    const turned = plugIn(upright, bank, breakout, true);
    expect(pluggedInto(turned, bank)).toEqual({ socket: breakout, flipped: true });
    const cable = turned.wires.slice(board.wires.length).map((wire) => wire.b.pin).sort();
    expect(cable).toEqual(['cc2', 'gnd', 'vbus']);
  });

  it('lights an LED on the breadboard from a power bank, whichever way up the plug goes: 5.1 kΩ on both CC pins', () => {
    const { board, bank, breakout, led } = lamp();
    for (const flipped of [false, true]) {
      const sim = ran(plugIn(board, bank, breakout, flipped));
      const amps = partOf(sim, led).amps ?? 0;
      // 5 V less the LED's ~2 V, through 330 Ω: about 9 mA.
      expect(amps, flipped ? 'turned over' : 'upright').toBeGreaterThan(0.007);
      expect(amps).toBeLessThan(0.011);
      expect(partOf(sim, bank).closed).toBe(true);
    }
  });

  it('gives nothing until the plug’s in', () => {
    const { board, led } = lamp();
    expect(Math.abs(partOf(ran(board), led).amps ?? 0)).toBeLessThan(1e-9);
  });
});

describe('a USB-C plug lead, a battery wired to it, plugged into the breakout', () => {
  /** The lamp on the breadboard, a plug lead plugged into its breakout, and a battery of this supply on its wires. */
  function fed(supply: string) {
    const { board, breakout, led } = lamp();
    const lead = place(board, 'usbcplug', -400, 0);
    const battery = place(plugIn(lead.board, lead.id, breakout, true), 'battery', -600, 0, { supply });
    let wired = addWire(battery.board, { part: battery.id, pin: 'plus' }, { part: lead.id, pin: 'vbus' });
    wired = addWire(wired, { part: battery.id, pin: 'minus' }, { part: lead.id, pin: 'gnd' });
    return { board: wired, breakout, led, lead: lead.id };
  }

  it('lights the LED from USB’s 5 V, nothing over', () => {
    const { board, breakout, led, lead } = fed('usb');
    const sim = ran(board);
    const amps = partOf(sim, led).amps ?? 0;
    expect(amps).toBeGreaterThan(0.007);
    expect(amps).toBeLessThan(0.011);
    expect(partOf(sim, breakout).over).toBe(false);
    expect(partOf(sim, lead).over).toBe(false);
  });

  it('passes a 9 V battery straight on, and says the board’s over what USB allows', () => {
    const { board, breakout, led, lead } = fed('9v');
    const sim = ran(board);
    // More through the LED than from 5 V: nothing in the lead makes 5 V.
    expect(partOf(sim, led).amps ?? 0).toBeGreaterThan(0.015);
    expect(partOf(sim, breakout).over).toBe(true);
    expect(partOf(sim, lead).over).toBe(true);
  });
});

describe('a USB-C cable as it’s drawn', () => {
  it('runs from its owner into the breakout’s mouth, past the board’s edge, in place of its three wires', () => {
    const { board, bank, breakout } = lamp();
    const plugged = plugIn(board, bank, breakout, false);
    const [cable] = cablesOf(plugged);
    expect(cable.owner).toBe(bank);
    expect(cable.socket).toBe(breakout);
    // The breakout stands with its mouth up the board (towards −y), 12.775 mm above the middle of its row of pins.
    const part = plugged.parts.find((p) => p.id === breakout);
    if (!part || !cable.to) throw new Error('no mouth');
    expect(cable.to.out).toEqual({ x: 0, y: -1 });
    expect((part.y - cable.to.at.y) / UNITS_PER_MM).toBeCloseTo(12.775, 3);
    expect(cable.to.at.x).toBeCloseTo(part.x, 6);
    // Its three wires are the cable: not drawn as wires.
    expect([...cableWires(plugged)].sort()).toEqual(plugged.wires.slice(board.wires.length).map((wire) => wire.id).sort());
  });

  it('leaves a plug lead with its plug lying beside it while it isn’t plugged in; a power bank shows none', () => {
    const lead = place(EMPTY_BOARD, 'usbcplug');
    const cables = cablesOf(lead.board);
    expect(cables.map((cable) => [cable.owner, cable.socket, cable.to])).toEqual([[lead.id, undefined, undefined]]);
    expect(cablesOf(place(EMPTY_BOARD, 'powerbank').board)).toEqual([]);
  });
});

describe('every kind of part', () => {
  it('has its pins on the board’s grid, so wires meet them square', () => {
    for (const [kind, def] of Object.entries(CATALOG)) {
      for (const pin of def.pins) {
        expect(pin.x % GRID === 0 && pin.y % GRID === 0, `${kind} ${pin.id} at (${String(pin.x)}, ${String(pin.y)})`).toBe(true);
      }
    }
  });
});
