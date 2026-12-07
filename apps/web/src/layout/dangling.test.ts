import { describe, expect, it } from 'vitest';
import { EMPTY_BOARD, type Board } from '../builder/board';
import { pinAt } from '../builder/catalog';
import { place } from '../builder/fixtures';
import { parseBoard } from '../builder/save';
import type { Point } from '../geometry';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import { boardChecks } from './checks';
import { addCircuitBoard, addTrack, layoutOf } from './doc';
import { danglingEnds, padsOf } from './islands';
import { placeWhere } from './mount';
import { solderAll } from './solder';

/** A 40 × 30 mm PCB with a resistor across its middle, soldered: where its legs are, mm. */
function pcb() {
  const added = addCircuitBoard(EMPTY_BOARD, 'pcb', { x: 0, y: 0, width: 40, height: 30 });
  const resistor = place(added.board, 'resistor');
  const board = solderAll(placeWhere(resistor.board, resistor.id, { x: 20 * UNITS_PER_MM, y: 15 * UNITS_PER_MM }));
  const part = board.parts.find((p) => p.id === resistor.id);
  if (!part) throw new Error('no resistor');
  const leg = (pin: string): Point => {
    const at = pinAt(part, pin);
    return { x: at.x * MM_PER_UNIT, y: at.y * MM_PER_UNIT };
  };
  return { board, id: added.id, a: leg('a'), b: leg('b') };
}

const track = (board: Board, id: string, ...points: Point[]) => addTrack(board, id, { points, width: 0.5 }).board;
const ends = (board: Board) => {
  const doc = layoutOf(board).boards[0];
  return danglingEnds(doc.tracks ?? [], padsOf(board, doc));
};

describe('a PCB track’s end that touches nothing', () => {
  it('is none for a track from one leg’s pad to the other’s', () => {
    const { board, id, a, b } = pcb();
    const joined = track(board, id, a, { x: a.x, y: 5 }, { x: b.x, y: 5 }, b);
    expect(ends(joined)).toEqual([]);
    expect(boardChecks(joined)).toEqual([]);
  });

  it('is the end that stops short of a pad, ringed and said', () => {
    const { board, id, a } = pcb();
    // From a's pad up, then along: it ends in the open.
    const short = track(board, id, a, { x: a.x, y: 5 }, { x: 30, y: 5 });
    expect(ends(short).map((end) => end.at)).toEqual([{ x: 30, y: 5 }]);
    expect(boardChecks(short).map((check) => check.title)).toEqual(["A track's end on PCB1 touches nothing"]);
    // Five millimetres short of a's pad: both its ends are on nothing.
    const off = track(board, id, { x: a.x + 5, y: a.y }, { x: a.x + 5, y: 5 });
    expect(ends(off)).toHaveLength(2);
    expect(boardChecks(off).map((check) => check.title)).toEqual(['2 track ends on PCB1 touch nothing']);
  });

  it('is none where a track ends on another track', () => {
    const { board, id, a, b } = pcb();
    let tee = track(board, id, a, { x: a.x, y: 5 }, { x: b.x, y: 5 }, b);
    // From the middle of that track's top run down to a point beside the resistor, then back up onto the run: both
    // ends on the first track.
    tee = track(tee, id, { x: 20, y: 5 }, { x: 20, y: 8 }, { x: 22, y: 8 }, { x: 22, y: 5 });
    expect(ends(tee)).toEqual([]);
  });
});

describe('a power bank saved as PB1', () => {
  it('loads as BANK1, so it doesn’t share a name with a perfboard', () => {
    const bank = place(EMPTY_BOARD, 'powerbank');
    expect(bank.board.parts[0].label).toBe('BANK1');
    const saved = JSON.stringify({ ...bank.board, parts: bank.board.parts.map((p) => ({ ...p, label: 'PB1' })) });
    expect(parseBoard(saved)?.parts[0].label).toBe('BANK1');
  });
});
