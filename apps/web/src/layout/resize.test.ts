import { describe, expect, it } from 'vitest';
import { connect, EMPTY_BOARD, type Board, type PinRef } from '../builder/board';
import { pinAt } from '../builder/catalog';
import { place } from '../builder/fixtures';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import { ACROSS, breadboardLength, PITCH } from './breadboard';
import { breadboardShape, holesOn } from './boards';
import { electricalNets } from './copper';
import { addCircuitBoard, layoutOf, toggleCut } from './doc';
import { holeUnder, legsOutOfHoles, placeWhere } from './mount';
import { resizeCircuitBoard, resizedRect } from './resize';
import { solderAll } from './solder';

const mm = (at: { x: number; y: number }) => ({ x: at.x * MM_PER_UNIT, y: at.y * MM_PER_UNIT });
const over = (x: number, y: number) => ({ x: x * UNITS_PER_MM, y: y * UNITS_PER_MM });

function onIt(board: Board, kind: 'resistor' | 'led', x: number, y: number) {
  const added = place(board, kind);
  return { board: placeWhere(added.board, added.id, over(x, y), true), id: added.id };
}

/** Which hole each of a part's legs is in. */
function legsIn(board: Board, id: string, pins: readonly string[]): (string | undefined)[] {
  const part = board.parts.find((one) => one.id === id);
  const doc = layoutOf(board).boards[0];
  return pins.map((pin) => (part ? holeUnder(doc, mm(pinAt(part, pin)))?.at : undefined)).map((at) => (at ? `${at.x.toFixed(2)},${at.y.toFixed(2)}` : undefined));
}

describe('a circuit board resized by its handles', () => {
  it('grows a breadboard without rails a column at a time, what’s on it staying in its holes', () => {
    const { board: base, id } = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 80, height: ACROSS.bare });
    const { board, id: resistor } = onIt(base, 'resistor', 40, 10);
    const doc = layoutOf(board).boards[0];
    const columns = breadboardShape(doc).columns;
    const before = legsIn(board, resistor, ['a', 'b']);
    // The left end dragged out 10 mm: four columns (10.16 mm) more.
    const rect = resizedRect(board, doc, ['left'], { x: -10, y: 10 });
    expect(rect.x).toBeCloseTo(-10.16, 6);
    const grown = resizeCircuitBoard(board, id, rect);
    expect(breadboardShape(layoutOf(grown).boards[0]).columns).toBe(columns + 4);
    expect(legsIn(grown, resistor, ['a', 'b'])).toEqual(before);
  });

  it('grows a breadboard with rails a rail’s group at a time, from either end, every rail hole staying put', () => {
    for (const edge of ['left', 'right'] as const) {
      // 41 columns: seven groups of five in each rail, the last group ending at column 41.
      const { board: base, id } = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: breadboardLength(41), height: ACROSS.rails });
      const doc = layoutOf(base).boards[0];
      // A resistor bent from A41 straight out into the top + rail's last hole (top+35), in its column, as the user's
      // was; and a battery wired into the top rails' first holes.
      const a41 = holesOn(doc).find((hole) => hole.id === 'a41');
      const rail = holesOn(doc).find((hole) => hole.id === 'top+35');
      const added = place(base, 'resistor');
      let board: Board = {
        ...added.board,
        parts: added.board.parts.map((p) =>
          p.id === added.id && a41 && rail ? { ...p, rotation: 90 as const, onBoard: id, span: a41.at.y - rail.at.y, x: a41.at.x * UNITS_PER_MM, y: ((a41.at.y + rail.at.y) / 2) * UNITS_PER_MM } : p,
        ),
      };
      const battery = place(board, 'battery', -300, 0);
      board = battery.board;
      for (const [pin, hole] of [
        ['plus', 'top+1'],
        ['minus', 'top-1'],
      ] as const) {
        const end = holesOn(doc).find((one) => one.id === hole) ?? holesOn(doc)[0];
        board = connect(board, { hole: { board: id, hole, at: over(end.at.x, end.at.y) } }, { pin: { part: battery.id, pin } }).board;
      }
      const resistor = board.parts.find((p) => p.id === added.id) ?? board.parts[0];
      expect(legsOutOfHoles(board, resistor)).toEqual([]);
      const ends = board.parts.filter((p) => p.kind === 'hole').map((p) => [p.x, p.y]);
      // Dragged out eight columns: the nearest whole group is six.
      const out = edge === 'left' ? -8 * PITCH : doc.width + 8 * PITCH;
      const rect = resizedRect(board, doc, [edge], { x: out, y: 20 });
      expect(rect.width).toBeCloseTo(doc.width + 6 * PITCH, 6);
      const grown = resizeCircuitBoard(board, id, rect);
      const now = layoutOf(grown).boards[0];
      expect(breadboardShape(now).columns).toBe(47);
      // Every rail hole there was is still a rail hole, just where it was.
      const railsNow = holesOn(now).filter((hole) => hole.strip.startsWith('top') && /[+-]/.test(hole.strip));
      for (const hole of holesOn(doc).filter((one) => /^(top|bottom)[+-]$/.test(one.strip))) {
        expect(holesOn(now).some((one) => one.strip === hole.strip && Math.abs(one.at.x - hole.at.x) < 1e-6 && Math.abs(one.at.y - hole.at.y) < 1e-6)).toBe(true);
      }
      expect(railsNow.length).toBeGreaterThan(0);
      expect(legsOutOfHoles(grown, grown.parts.find((p) => p.id === added.id) ?? grown.parts[0])).toEqual([]);
      grown.parts
        .filter((p) => p.kind === 'hole')
        .forEach((p, i) => {
          expect(Math.hypot(p.x - ends[i][0], p.y - ends[i][1])).toBeLessThan(1e-6);
        });
    }
  });

  it('won’t shrink past what’s on it, nor shorter than it’s wide', () => {
    const { board: base } = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 120, height: 54.6 });
    const { board } = onIt(base, 'resistor', 90, 14.4);
    const doc = layoutOf(board).boards[0];
    // The right end dragged in right past the resistor: it stops a hole's end-room out from its leg.
    const rect = resizedRect(board, doc, ['right'], { x: 30, y: 20 });
    const legs = board.parts[0];
    const furthest = Math.max(mm(pinAt(legs, 'a')).x, mm(pinAt(legs, 'b')).x);
    expect(rect.x + rect.width).toBeGreaterThanOrEqual(furthest + 3.8);
    // The left end dragged in past the right: no shorter than it's wide.
    const short = resizedRect(EMPTY_BOARD, doc, ['left'], { x: 500, y: 20 });
    expect(short.width).toBeGreaterThanOrEqual(short.height);
  });

  it('gives a breadboard rails dragged out across, and takes them away dragged in', () => {
    const { board } = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 80, height: 54.6 });
    const doc = layoutOf(board).boards[0];
    const narrow = resizedRect(board, doc, ['top'], { x: 40, y: 20 });
    expect(narrow.height).toBeCloseTo(ACROSS.bare, 6);
    // Its rows' middle stays put.
    expect(narrow.y + narrow.height / 2).toBeCloseTo(doc.y + doc.height / 2, 6);
    const thin = resizeCircuitBoard(board, doc.id, narrow);
    expect(breadboardShape(layoutOf(thin).boards[0]).rails).toBe(false);
    const wide = resizedRect(thin, layoutOf(thin).boards[0], ['bottom'], { x: 40, y: 60 });
    expect(wide.height).toBeCloseTo(ACROSS.rails, 6);
  });

  it('keeps a breadboard’s rails while a wire’s end is in one', () => {
    const { board: base, id } = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 80, height: 54.6 });
    const battery = place(base, 'battery', -300, 0);
    const doc = layoutOf(battery.board).boards[0];
    const rail = holesOn(doc).find((hole) => hole.strip === 'top+') ?? holesOn(doc)[0];
    const board = connect(battery.board, { hole: { board: id, hole: rail.id, at: over(rail.at.x, rail.at.y) } }, { pin: { part: battery.id, pin: 'plus' } }).board;
    const rect = resizedRect(board, doc, ['top'], { x: 40, y: 20 });
    expect(rect.height).toBeCloseTo(ACROSS.rails, 6);
  });

  it('keeps a stripboard’s strips running the way they did, and its cuts where they were', () => {
    // Wide, so its strips run along its rows.
    const { board: base, id } = addCircuitBoard(EMPTY_BOARD, 'stripboard', { x: 0, y: 0, width: 50.8, height: 25.4 });
    const left = onIt(base, 'resistor', 12.7, 12.7);
    const right = onIt(left.board, 'resistor', 38.1, 12.7);
    const doc = layoutOf(right.board).boards[0];
    const leg = mm(pinAt(right.board.parts.find((p) => p.id === left.id) ?? right.board.parts[0], 'a'));
    const cut = holesOn(doc).find((hole) => Math.abs(hole.at.x - 26.67) < 0.01 && Math.abs(hole.at.y - leg.y) < 0.01);
    // Soldered in: unsoldered, nothing's joined, and the nets would match whatever the resize did.
    const board = solderAll(toggleCut(right.board, id, cut?.id ?? ''));
    const refs: PinRef[] = [
      { part: left.id, pin: 'a' },
      { part: left.id, pin: 'b' },
      { part: right.id, pin: 'a' },
      { part: right.id, pin: 'b' },
    ];
    const net = (b: Board) => {
      const of = electricalNets(b);
      return refs.flatMap((a, i) => refs.slice(i + 1).map((c) => of(a) === of(c)));
    };
    const before = net(board);
    // Something's joined to begin with (the strip their b legs share): else the nets would match whatever happened.
    expect(before.some(Boolean)).toBe(true);
    // Made taller than it's wide (from the top, so every row's name changes): its strips still run along its rows.
    const rect = resizedRect(board, doc, ['top'], { x: 20, y: -60 });
    expect(rect.height).toBeGreaterThan(rect.width);
    const tall = resizeCircuitBoard(board, id, rect);
    expect(layoutOf(tall).boards[0].strips).toBe('rows');
    expect(layoutOf(tall).boards[0].cuts).toHaveLength(1);
    expect(net(tall)).toEqual(before);
  });

  it('moves a PCB’s left edge on its pad grid, leaving its parts where they are', () => {
    const { board: base, id } = addCircuitBoard(EMPTY_BOARD, 'pcb', { x: 0, y: 0, width: 60, height: 40 });
    const { board, id: resistor } = onIt(base, 'resistor', 30, 20);
    const doc = layoutOf(board).boards[0];
    const rect = resizedRect(board, doc, ['left'], { x: -7, y: 20 });
    expect(Math.abs(rect.x / 1.27 - Math.round(rect.x / 1.27))).toBeLessThan(1e-6);
    const grown = resizeCircuitBoard(board, id, rect);
    expect(grown.parts.find((p) => p.id === resistor)).toEqual(board.parts.find((p) => p.id === resistor));
  });
});
