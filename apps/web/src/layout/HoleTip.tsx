import { useSyncExternalStore } from 'react';
import type { Board } from '../builder/board';
import { pinText } from '../builder/net';
import { formatSI } from '../format';
import type { BoardSim } from '../sim';
import { pinKey } from '../sim/readings';
import { stripText, type TableHole } from './boards';
import { occupantsOf } from './copper';
import type { CircuitBoardDoc } from './doc';

interface HoleTipProps {
  readonly board: Board;
  readonly doc: CircuitBoardDoc;
  readonly hole: TableHole;
  readonly sim: BoardSim;
  /** Where the pointer is in the canvas, pixels. */
  readonly at: { readonly x: number; readonly y: number };
}

/**
 * Beside a hole pointed at: which hole, what joins it to the others (its strip), what's in that strip (each leg and
 * wire end), and the strip's voltage, with a ground on the board (one strip, one voltage: everything in it reads the
 * same, less a contact's fraction of a millivolt).
 */
export function HoleTip({ board, doc, hole, sim, at }: HoleTipProps) {
  const snapshot = useSyncExternalStore(sim.subscribe, sim.getSnapshot);
  const inStrip = occupantsOf(board, doc).get(hole.strip) ?? [];
  const pins = inStrip.map((one) => one.ref);
  const named = pins.filter((ref) => board.parts.find((p) => p.id === ref.part)?.kind !== 'hole');
  const wires = pins.length - named.length;
  const volts = pins.map((ref) => (snapshot.readout?.pins[pinKey(ref)] ?? snapshot.pins[pinKey(ref)])).find((v) => v !== undefined);
  const what = [...named.map((ref) => pinText(board, ref)), ...(wires > 0 ? [wires === 1 ? 'a wire' : `${String(wires)} wires`] : [])];
  return (
    <div className="hole-tip" style={{ left: at.x + 14, top: at.y + 14 }} role="status">
      <strong>{hole.name.charAt(0).toUpperCase() + hole.name.slice(1)}</strong>
      <span>{stripText(doc, hole)}</span>
      {what.length > 0 ? <span className="hole-tip-in">In it: {what.join(', ')}</span> : <span className="hole-tip-in">Nothing in it yet</span>}
      {what.length > 0 && snapshot.grounded && volts !== undefined && <span className="hole-tip-volts">{formatSI(volts, 'V', { floor: 1e-6 })}</span>}
    </div>
  );
}
