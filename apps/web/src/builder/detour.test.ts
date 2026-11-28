/**
 * Wires go round parts: on a board laid out like a real one (an ESP32 with all its pins, a motor driver beside it,
 * batteries and knobs round them), no wire runs through a part or over a pin that isn't its own.
 */
import { describe, expect, it } from 'vitest';
import { addPart, addWire, EMPTY_BOARD, moveParts, netsOf, removePart, removeWire, setWirePath, turnPartTo, type Board, type PartKind, type Rotation } from './board';
import { CATALOG, GRID, pinAt } from './catalog';
import { boardRoutes, boardRoutesWithin, collides, draftRoute, obstaclesOf, Router } from './detour';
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

/** The crowded board, several times over in a grid, each copy's parts and wires its own. */
function crowdedTimes(across: number, down: number): Board {
  const one = crowded().board;
  let board: Board = { ...one, parts: [], wires: [] };
  for (let row = 0; row < down; row++) {
    for (let column = 0; column < across; column++) {
      const tag = `c${String(row)}${String(column)}`;
      board = {
        ...board,
        parts: [...board.parts, ...one.parts.map((p) => ({ ...p, id: tag + p.id, x: p.x + column * 1300, y: p.y + row * 1100 }))],
        wires: [...board.wires, ...one.wires.map((w) => ({ ...w, id: tag + w.id, a: { ...w.a, part: tag + w.a.part }, b: { ...w.b, part: tag + w.b.part } }))],
      };
    }
  }
  return board;
}

/** The same numbers every run. */
function dice(seed: number) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return (state >>> 0) / 2 ** 32;
  };
  return { next, upTo: (n: number) => Math.floor(next() * n), pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)] };
}

describe('a board that changes a little at a time', () => {
  it('is always routed exactly as it would be from nothing, whatever it was before', () => {
    const roll = dice(4);
    let board = crowdedTimes(2, 2);
    const kept = new Router();
    const steps: Board[] = [board];
    let fromNothing = 0;
    for (let move = 0; move < 120; move++) {
      const part = roll.pick(board.parts);
      const what = roll.upTo(12);
      if (what < 6) {
        // A drag: a few squares, now and then a long way (onto other parts, or off past the edge of them all).
        const far = roll.upTo(5) === 0 ? 30 : 4;
        board = moveParts(board, [part.id], GRID * (roll.upTo(2 * far + 1) - far), GRID * (roll.upTo(2 * far + 1) - far));
      } else if (what === 6) board = turnPartTo(board, part.id, roll.pick<Rotation>([0, 90, 180, 270]));
      else if (what === 7 && board.wires.length > 0) board = removeWire(board, roll.pick(board.wires).id);
      else if (what === 8) {
        const other = roll.pick(board.parts);
        const [from, to] = [roll.pick(CATALOG[part.kind].pins), roll.pick(CATALOG[other.kind].pins)];
        board = addWire(board, { part: part.id, pin: from.id }, { part: other.id, pin: to.id });
      } else if (what === 9 && board.wires.length > 0) {
        const wire = roll.pick(board.wires);
        board = setWirePath(board, wire.id, wire.bends ? undefined : [{ x: GRID * roll.upTo(40), y: GRID * roll.upTo(40) }], '2d');
      } else if (what === 10 && steps.length > 3) board = steps[steps.length - 1 - roll.upTo(3)];
      else if (what === 11 && board.parts.length > 12) board = removePart(board, part.id);
      steps.push(board);
      const fresh = new Router();
      expect([...kept.route(board)], `after change ${String(move)}`).toEqual([...fresh.route(board)]);
      fromNothing += fresh.searches;
    }
    // And it was worth keeping: far fewer ways round looked for than working every board out from nothing.
    expect(kept.searches).toBeLessThan(fromNothing / 3);
  });

  it('allows for the edge of the board: a part carried out past the rest gives wires more room to go round', () => {
    // A way round may go only a few steps past the outermost part, so where that part is can decide a route far
    // from it. Boards of a few parts thrown down anyhow, one of them carried far out, one way then another: on
    // three of these (88, 118, 203) a route changes for that reason alone.
    for (const seed of [88, 118, 203, 7, 31]) {
      const roll = dice(seed);
      let board: Board = EMPTY_BOARD;
      const kinds: PartKind[] = ['esp32', 'driver', 'battery', 'knob', 'motor', 'resistor', 'led'];
      const ids: string[] = [];
      const count = 4 + roll.upTo(4);
      for (let i = 0; i < count; i++) {
        const kind = roll.pick(kinds);
        const made = addPart(board, kind, GRID * (roll.upTo(40) - 20), GRID * (roll.upTo(30) - 15), CATALOG[kind].defaults);
        board = made.board;
        ids.push(made.id);
      }
      for (let i = 0; i < 10; i++) {
        const [a, b] = [roll.pick(board.parts), roll.pick(board.parts)];
        if (a.id === b.id) continue;
        board = addWire(board, { part: a.id, pin: roll.pick(CATALOG[a.kind].pins).id }, { part: b.id, pin: roll.pick(CATALOG[b.kind].pins).id });
      }
      const kept = new Router();
      kept.route(board);
      const carried = roll.pick(ids);
      for (let move = 0; move < 8; move++) {
        const moved = moveParts(board, [carried], GRID * (roll.upTo(81) - 40), GRID * (roll.upTo(61) - 30));
        expect([...kept.route(moved)], `board ${String(seed)}, move ${String(move)}`).toEqual([...new Router().route(moved)]);
      }
    }
  });

  it('works out again only the wires near what’s moved', () => {
    const board = crowdedTimes(3, 3);
    const router = new Router();
    router.route(board);
    const first = router.searches;
    expect(first).toBeGreaterThanOrEqual(9 * 3);
    // The same board again, and a copy of it: nothing to look for.
    router.route(board);
    router.route({ ...board, parts: [...board.parts], wires: [...board.wires] });
    expect(router.searches).toBe(first);
    // A knob in one corner, moved a square: at most its own corner's wires are looked at again.
    const knob = board.parts.find((p) => p.kind === 'knob');
    if (!knob) throw new Error('no knob');
    const moved = moveParts(board, [knob.id], -GRID, 0);
    router.route(moved);
    expect(router.searches - first).toBeLessThanOrEqual(6);
    expect([...router.route(moved)]).toEqual([...new Router().route(moved)]);
  });

  it('can be given only so long: wires wait their turn, drawn as they were, and catch up when asked again', () => {
    const board = crowdedTimes(3, 3);
    const exact = [...new Router().route(board)];
    const router = new Router();
    // No time at all still looks for one way round each asking.
    const start = router.routeWithin(board, 0);
    expect(start.settled).toBe(false);
    expect(router.searches).toBe(1);
    // Every wire is drawn all the same, pin to pin.
    const parts = new Map(board.parts.map((p) => [p.id, p]));
    for (const wire of board.wires) {
      const route = start.routes.get(wire.id);
      expect(route?.[0], wire.id).toEqual(pinAt(parts.get(wire.a.part) ?? board.parts[0], wire.a.pin));
      expect(route?.at(-1), wire.id).toEqual(pinAt(parts.get(wire.b.part) ?? board.parts[0], wire.b.pin));
    }
    let askings = 1;
    let latest = start;
    while (!latest.settled && askings < 200) {
      latest = router.routeWithin(board, 0);
      askings += 1;
    }
    expect(latest.settled).toBe(true);
    expect([...latest.routes]).toEqual(exact);
    // One way round an asking, and no more of them in all than working it out in one go.
    expect(askings).toBe(router.searches);
    const whole = new Router();
    whole.route(board);
    expect(router.searches).toBe(whole.searches);
    // Asked for the whole answer while some are still waiting, it finishes there and then.
    const again = new Router();
    again.routeWithin(board, 0);
    expect([...again.route(board)]).toEqual(exact);
    // The page's own router works the same way.
    expect([...boardRoutesWithin(board, 1000).routes]).toEqual(exact);
    expect(boardRoutesWithin(board, 1000).settled).toBe(true);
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
