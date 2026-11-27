/**
 * Wires go round parts: on a board laid out like a real one (an ESP32 with all its pins, a motor driver beside it,
 * batteries and knobs round them), no wire runs through a part or over a pin that isn't its own.
 */
import { describe, expect, it } from 'vitest';
import { addPart, addWire, EMPTY_BOARD, netsOf, setWirePath, type Board, type PartKind } from './board';
import { CATALOG, GRID, pinAt } from './catalog';
import { boardRoutes, collides, draftRoute, obstaclesOf } from './detour';
import { pinFacing, wireRoute } from './route';

/** A board like the one this was found on: the wires that used to cut through the ESP32, and ones that never did. */
function crowded() {
  let board: Board = EMPTY_BOARD;
  const add = (kind: PartKind, x: number, y: number) => {
    const made = addPart(board, kind, x, y, CATALOG[kind].defaults);
    board = made.board;
    return made.id;
  };
  const chip = add('esp32', -20, -120);
  const driver = add('driver', 360, -220);
  const pack = add('battery', -200, 80);
  const knob = add('knob', -460, -360);
  const other = add('knob', -280, -360);
  const motor = add('motor', -280, -540);
  const wire = (a: [string, string], b: [string, string]) => {
    board = addWire(board, { part: a[0], pin: a[1] }, { part: b[0], pin: b[1] });
  };
  // The ones that went wrong on the real board. From the chip's right side to a pack on its left, and from its left
  // side to the driver on its right: the usual route goes straight through the chip.
  wire([chip, 'gnd2'], [pack, 'minus']);
  wire([chip, 'gpio32'], [driver, 'bin1']);
  // From the knobs down to the chip's left side (these ran along its row of pins while its top pins faced upwards).
  wire([other, 'a'], [chip, 'v3']);
  wire([knob, 'a'], [chip, 'v3']);
  wire([knob, 'b'], [chip, 'gnd']);
  // From the chip's left side straight across to the far side of the driver: the usual route doubles back over its own
  // pin and through the chip, so the way round has to start the way the pin faces, not the way that route went.
  wire([chip, 'gpio25'], [driver, 'gnd3']);
  // And ones with nothing in the way.
  wire([chip, 'gpio21'], [driver, 'ain1']);
  wire([chip, 'gpio19'], [driver, 'ain2']);
  wire([motor, 'plus'], [driver, 'ao1']);
  return { board, chip, driver };
}

describe('wires going round parts', () => {
  it('finds wires that hit something on this board the usual way, and none once they’re routed round', () => {
    const { board } = crowded();
    const parts = new Map(board.parts.map((p) => [p.id, p]));
    const obstacles = obstaclesOf(board.parts);
    const routes = boardRoutes(board);
    const hitBefore = board.wires.filter((w) => collides(wireRoute(parts, w) ?? [], obstacles));
    expect(hitBefore.length).toBeGreaterThanOrEqual(2);
    for (const wire of board.wires) {
      const route = routes.get(wire.id);
      if (!route) throw new Error(`no route for ${wire.label}`);
      if (wire.a.part !== wire.b.part) expect(collides(route, obstacles), `${wire.label} ${JSON.stringify(route)}`).toBe(false);
      // From its own pin to its own pin, square to the grid all the way.
      expect(route[0]).toEqual(pinAt(parts.get(wire.a.part) ?? board.parts[0], wire.a.pin));
      expect(route.at(-1)).toEqual(pinAt(parts.get(wire.b.part) ?? board.parts[0], wire.b.pin));
      for (let i = 1; i < route.length; i++) expect(route[i].x === route[i - 1].x || route[i].y === route[i - 1].y, wire.label).toBe(true);
    }
  });

  it('leaves a wire alone whose usual route is clear, and one that’s been bent by hand', () => {
    const { board } = crowded();
    const parts = new Map(board.parts.map((p) => [p.id, p]));
    const obstacles = obstaclesOf(board.parts);
    const routes = boardRoutes(board);
    const clear = board.wires.filter((w) => !collides(wireRoute(parts, w) ?? [], obstacles));
    expect(clear.length).toBeGreaterThanOrEqual(2);
    for (const wire of clear) expect(routes.get(wire.id), wire.label).toEqual(wireRoute(parts, wire));

    const bent = setWirePath(board, board.wires[0].id, [{ x: 0, y: -400 }], '2d');
    const route = boardRoutes(bent).get(board.wires[0].id);
    expect(route).toEqual(wireRoute(new Map(bent.parts.map((p) => [p.id, p])), bent.wires[0]));
    expect(route?.[1]).toEqual({ x: 0, y: -400 });
  });

  it('draws a wire being made the way it will run once it’s let go', () => {
    const { board, chip, driver } = crowded();
    const parts = new Map(board.parts.map((p) => [p.id, p]));
    const end = (part: string, pin: string) => {
      const placed = parts.get(part);
      if (!placed) throw new Error('no part');
      return { at: pinAt(placed, pin), facing: pinFacing(placed, pin) };
    };
    // Onto a pin that already has a wire: the draft may run along that wire, as the finished one will.
    const net = netsOf(board);
    const joining = [net({ part: chip, pin: 'gpio35' }), net({ part: driver, pin: 'gnd3' })];
    const draft = draftRoute(board, end(chip, 'gpio35'), end(driver, 'gnd3'), joining);
    const made = addWire(board, { part: chip, pin: 'gpio35' }, { part: driver, pin: 'gnd3' });
    expect(boardRoutes(made).get(made.wires[made.wires.length - 1].id)).toEqual(draft);
    expect(collides(draft, obstaclesOf(board.parts))).toBe(false);
  });

  it('still draws a wire to a pin that’s walled in: the usual route, when there’s no way round', () => {
    let board: Board = EMPTY_BOARD;
    const add = (kind: PartKind, x: number, y: number) => {
      const made = addPart(board, kind, x, y, CATALOG[kind].defaults);
      board = made.board;
      return made.id;
    };
    const a = add('resistor', 0, 0);
    // A second resistor right over the first one's pin, and its own pin out the far side.
    const b = add('resistor', 60 + GRID, 0);
    const far = add('resistor', 400, 0);
    board = addWire(board, { part: a, pin: 'b' }, { part: far, pin: 'a' });
    const parts = new Map(board.parts.map((p) => [p.id, p]));
    expect(boardRoutes(board).get(board.wires[0].id)).toEqual(wireRoute(parts, board.wires[0]));
    expect(b).toBeDefined();
  });
});

describe('which way a pin faces', () => {
  it('is out of the edge of its part it’s on: every pin of the ESP32 faces sideways, top to bottom', () => {
    const chip = addPart(EMPTY_BOARD, 'esp32', 0, 0, CATALOG.esp32.defaults).board.parts[0];
    for (const pin of CATALOG.esp32.pins) expect(pinFacing(chip, pin.id), pin.id).toEqual({ x: Math.sign(pin.x), y: 0 });
  });

  it('is the same as ever for every other kind of part: away from its middle', () => {
    for (const kind of Object.keys(CATALOG) as PartKind[]) {
      if (kind === 'esp32') continue;
      const part = addPart(EMPTY_BOARD, kind, 0, 0, CATALOG[kind].defaults).board.parts[0];
      for (const pin of CATALOG[kind].pins) {
        const away = Math.abs(pin.x) >= Math.abs(pin.y) ? { x: Math.sign(pin.x), y: 0 } : { x: 0, y: Math.sign(pin.y) || -1 };
        expect(pinFacing(part, pin.id), `${kind} ${pin.id}`).toEqual(away);
      }
    }
  });
});
