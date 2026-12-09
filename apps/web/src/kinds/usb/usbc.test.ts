import { USB_C, USB_CABLE_OHMS, USB_VOLTS } from '@bench/engine';
import { describe, expect, it } from 'vitest';
import { addWire, EMPTY_BOARD, type Board, type PinRef, type Rotation } from '../../builder/board';
import { pinAt } from '../../builder/catalog';
import { inspectorOf } from '../../control/read';
import { partOf, place, run } from '../../builder/fixtures';
import { BoardSim } from '../../sim';
import { MM_PER_UNIT, UNITS_PER_MM } from '../../three/board/scale';
import { boardChecks } from '../../layout/checks';
import { electricalNets } from '../../layout/copper';
import { addCircuitBoard, addTrack, layoutOf } from '../../layout/doc';
import { placeWhere } from '../../layout/mount';
import { solderAll, toggleJoint } from '../../layout/solder';
import type { Point } from '../../geometry';
import { pluggedBy, plugIn, pluggedInto, plugsIn, unplug } from './plug';

const over = (x: number, y: number) => ({ x: x * UNITS_PER_MM, y: y * UNITS_PER_MM });

/**
 * A 60 × 40 mm PCB: a USB-C socket near its bottom edge; 5.1 kΩ from the socket's CC2 to its GND; and from its VBUS,
 * 330 Ω and an LED back to GND. Every join a track, routed so none crosses another. A power bank off the board, its GND
 * grounded.
 */
function usbBoard(grounded = true) {
  const pcb = addCircuitBoard(EMPTY_BOARD, 'pcb', { x: 0, y: 0, width: 60, height: 40 });
  let board = pcb.board;
  const put = (kind: 'usbc' | 'resistor' | 'led', x: number, y: number, rotation: Rotation = 0, props?: Record<string, number>) => {
    const added = place(board, kind, 0, 0, props);
    const turned = { ...added.board, parts: added.board.parts.map((p) => (p.id === added.id ? { ...p, rotation } : p)) };
    board = placeWhere(turned, added.id, over(x, y));
    return added.id;
  };
  const at = (ref: PinRef): Point => {
    const part = board.parts.find((p) => p.id === ref.part);
    if (!part) throw new Error(`no ${ref.part}`);
    const p = pinAt(part, ref.pin);
    return { x: p.x * MM_PER_UNIT, y: p.y * MM_PER_UNIT };
  };
  const run = (...points: Point[]) => {
    board = addTrack(board, pcb.id, { points, width: 0.25 }).board;
  };

  // Turned a quarter, its row of pads across and its mouth to the board's bottom edge.
  const socket = put('usbc', 30, 34, 90);
  const rd = put('resistor', 22, 20, 90, { ohms: USB_C.rdOhms });
  const limit = put('resistor', 45, 11, 0, { ohms: 330 });
  const pad = (pin: string) => at({ part: socket, pin });
  const [rdLegs, limitLegs] = [rd, limit].map((id) => [at({ part: id, pin: 'a' }), at({ part: id, pin: 'b' })].sort((p, q) => p.y - q.y || p.x - q.x));
  const [rdTop, rdBottom] = rdLegs;
  const [limitIn, limitOut] = limitLegs;
  // The LED's long leg level with the resistor's far end.
  const led = put('led', limitOut.x + 4, limitOut.y + 1.27);
  const [anode, cathode] = [at({ part: led, pin: 'anode' }), at({ part: led, pin: 'cathode' })];

  const [cc2, vbus, gnd] = [pad('cc2'), pad('vbus'), pad('gnd')];
  // Left to right: GND, VBUS, CC1, CC2, VBUS, GND (B12 B9 A5 B5 A9 A12, as KiCad's footprint has them).
  if (!(pad('gnd2').x < pad('vbus2').x && pad('cc1').x < cc2.x && cc2.x < vbus.x && vbus.x < gnd.x)) throw new Error('the socket isn’t turned as these tracks need');
  const groundY = gnd.y - 4;
  run(cc2, { x: cc2.x, y: rdBottom.y }, rdBottom);
  run(rdTop, { x: rdTop.x, y: 3 }, { x: 58, y: 3 }, { x: 58, y: groundY });
  run(gnd, { x: gnd.x, y: groundY }, { x: 58, y: groundY });
  run(vbus, { x: vbus.x, y: limitIn.y }, limitIn);
  run(limitOut, { x: anode.x, y: limitOut.y }, anode);
  run(cathode, { x: cathode.x, y: groundY });

  // The power bank, and (unless asked not to) a ground on its GND: where every voltage is measured from.
  const bank = place(board, 'powerbank', -300, 300);
  if (!grounded) return { board: bank.board, bank: bank.id, socket, rd, led };
  const ground = place(bank.board, 'ground', -300, 500);
  return { board: addWire(ground.board, { part: bank.id, pin: 'gnd' }, { part: ground.id, pin: 'pin' }), bank: bank.id, socket, rd, led };
}

/** The board run for long enough for the power bank to see CC pulled down (more than its debounce). */
function ran(board: Board, seconds = 0.3) {
  const sim = new BoardSim();
  sim.sync(board);
  run(sim, seconds);
  return sim;
}

/** The LED's current then. */
const ledAmps = (board: Board, led: string, seconds = 0.3) => partOf(ran(board, seconds), led).amps ?? 0;

describe('a USB-C socket on a PCB, and a power bank plugged into it', () => {
  it('sits on a PCB with its six pads where its footprint has them, none touching another', () => {
    const { board, socket } = usbBoard();
    expect(board.parts.find((p) => p.id === socket)?.onBoard).toBe(layoutOf(board).boards[0].id);
    // Nothing crosses anything: no check but the solder still to do.
    expect(boardChecks(board).map((check) => check.title)).toEqual(["USB1 isn't soldered", "R1 isn't soldered", "R2 isn't soldered", "D1 isn't soldered"]);
    expect(boardChecks(solderAll(board))).toEqual([]);
  });

  it('won’t go into a breadboard: its pins are pads on a PCB’s surface', () => {
    const breadboard = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 84, height: 54.3 });
    const added = place(breadboard.board, 'usbc');
    const put = placeWhere(added.board, added.id, over(40, 27));
    expect(put.parts.find((p) => p.id === added.id)?.onBoard).toBeUndefined();
    // An LED put in the same spot goes in.
    const led = place(breadboard.board, 'led');
    expect(placeWhere(led.board, led.id, over(40, 27)).parts.find((p) => p.id === led.id)?.onBoard).toBe(breadboard.id);
  });

  it('plugs in with three wires, either way up, and unplugs', () => {
    const { board, bank, socket } = usbBoard();
    const upright = plugIn(board, bank, socket, false);
    expect(pluggedInto(upright, bank)).toEqual({ socket, flipped: false });
    expect(upright.wires.length - board.wires.length).toBe(3);
    const turned = plugIn(upright, bank, socket, true);
    expect(pluggedInto(turned, bank)).toEqual({ socket, flipped: true });
    expect(turned.wires.length - board.wires.length).toBe(3);
    expect(pluggedInto(unplug(turned, bank), bank)).toBeUndefined();
    expect(unplug(turned, bank).wires).toHaveLength(board.wires.length);
  });

  it('takes one plug: a second waits till the first is out, and two wired in by hand are a check', () => {
    const { board, bank, socket } = usbBoard();
    const second = place(board, 'powerbank', -300, -300);
    const lead = place(second.board, 'usbcplug', -300, -500);
    const first = plugIn(lead.board, bank, socket, false);
    // The second power bank, and the plug lead, either way up: nothing changes.
    for (const other of [second.id, lead.id]) {
      for (const flipped of [false, true]) expect(plugIn(first, other, socket, flipped)).toBe(first);
    }
    expect(plugsIn(first, socket)).toEqual([bank]);
    expect(pluggedBy(first, socket, second.id)).toBe(bank);
    // The first can still be turned over in it; once it's out, the second goes in.
    expect(pluggedInto(plugIn(first, bank, socket, true), bank)).toEqual({ socket, flipped: true });
    expect(pluggedInto(plugIn(unplug(first, bank), second.id, socket, true), second.id)).toEqual({ socket, flipped: true });
    // The second's cable wired into the socket by hand: the check says so, and names both.
    const handWired = (['vbus2', 'gnd2', 'cc2'] as const).reduce(
      (next, pin, i) => addWire(next, { part: second.id, pin: ['vbus', 'gnd', 'cc'][i] }, { part: socket, pin }),
      first,
    );
    expect(plugsIn(handWired, socket)).toEqual([bank, second.id]);
    const crowded = boardChecks(handWired).find((check) => check.id === `plugs:${socket}`);
    expect(crowded?.title).toBe('USB1 has two plugs in it');
    expect(crowded?.parts).toEqual([socket, bank, second.id]);
    expect(boardChecks(first).some((check) => check.id.startsWith('plugs:'))).toBe(false);
  });

  it('gives 5 V once the board’s 5.1 kΩ pulls CC down: the LED lights', () => {
    const { board, bank, socket, led } = usbBoard();
    const sim = ran(plugIn(solderAll(board), bank, socket, true));
    const amps = partOf(sim, led).amps ?? 0;
    // 5 V less the LED's ~2 V, through 330 Ω: about 9 mA.
    expect(amps).toBeGreaterThan(0.007);
    expect(amps).toBeLessThan(0.011);
    // Its port says it's on (the Inspector's line comes from this, not from a voltage).
    expect(partOf(sim, bank).closed).toBe(true);
  });

  it('heats by what its cable and its CC pull-up lose: not what it gives', () => {
    const { board, bank, socket } = usbBoard();
    const sim = ran(plugIn(solderAll(board), bank, socket, true), 1);
    const heat = sim.getSnapshot().heat?.parts[bank]?.watts;
    const amps = partOf(sim, bank).amps ?? 0;
    // CC is held at 5 V × 5.1 / (56 + 5.1): the pull-up drops the rest.
    const pullUp = USB_VOLTS - (USB_VOLTS * USB_C.rdOhms) / (USB_C.rpOhms + USB_C.rdOhms);
    // (To a part in a thousand: the copper on CC moves it a little.)
    expect(Math.abs((heat ?? 0) / (amps * amps * USB_CABLE_OHMS + (pullUp * pullUp) / USB_C.rpOhms) - 1)).toBeLessThan(1e-3);
  });

  it('lights the LED just the same with no ground on the board: currents don’t need one', () => {
    const { board, bank, socket, led } = usbBoard(false);
    const amps = ledAmps(plugIn(solderAll(board), bank, socket, true), led);
    expect(amps).toBeGreaterThan(0.007);
    expect(amps).toBeLessThan(0.011);
  });

  it('waits for CC to hold low for its debounce time before turning VBUS on', () => {
    const { board, bank, socket, led } = usbBoard();
    const plugged = plugIn(solderAll(board), bank, socket, true);
    expect(Math.abs(ledAmps(plugged, led, USB_C.debounceSeconds / 2))).toBeLessThan(1e-6);
  });

  it('gives nothing when CC is pulled down too hard (1 Ω, or a cable’s 1 kΩ), and its Inspector says why', () => {
    const { board, bank, socket, rd, led } = usbBoard();
    for (const ohms of [1, 1000]) {
      const hard = { ...board, parts: board.parts.map((p) => (p.id === rd ? { ...p, props: { ...p.props, ohms } } : p)) };
      const sim = ran(plugIn(solderAll(hard), bank, socket, true));
      expect(Math.abs(partOf(sim, led).amps ?? 0), `${String(ohms)} Ω`).toBeLessThan(1e-6);
      const part = hard.parts.find((p) => p.id === bank);
      if (!part) throw new Error('no power bank');
      expect(inspectorOf(part, sim.getSnapshot())[0]).toMatch(/^Off: its CC is pulled almost straight to GND, under 0.2 V/);
    }
  });

  it('gives nothing turned the other way up: its CC meets CC1, and nothing pulls CC1 down', () => {
    const { board, bank, socket, led } = usbBoard();
    const sim = ran(plugIn(solderAll(board), bank, socket, false));
    expect(Math.abs(partOf(sim, led).amps ?? 0)).toBeLessThan(1e-6);
    expect(partOf(sim, bank).closed).toBe(false);
  });

  it('gives nothing while the socket’s CC2 pad isn’t soldered', () => {
    const { board, bank, socket, led } = usbBoard();
    const pcb = layoutOf(board).boards[0].id;
    const loose = plugIn(toggleJoint(solderAll(board), pcb, `${socket}.cc2`), bank, socket, true);
    expect(Math.abs(ledAmps(loose, led))).toBeLessThan(1e-6);
    // The plug still touches the socket's CC2 contact: it's the pad under it that isn't joined to the board.
    expect(electricalNets(loose)({ part: bank, pin: 'cc' })).toBe(electricalNets(loose)({ part: socket, pin: 'cc2' }));
  });
});
