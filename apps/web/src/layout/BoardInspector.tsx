import type { Board } from '../builder/board';
import { useSession } from '../builder/session';
import { useSampled } from '../builder/useSampled';
import { formatSI } from '../format';
import { BREADBOARD_RATING, BREADBOARD_SOURCE } from './breadboard';
import { boardThickness, describe, kindInfo } from './boards';
import { trackLimit, trackOhms } from './copper';
import { touchingOn } from './islands';
import { CATALOG } from '../builder/catalog';
import { trackLength, TRACK_WIDTHS, type CircuitBoardDoc, type Track } from './doc';
import { useShowWindow } from '../workspace/show';

interface Actions {
  /** Turns what's selected a quarter (R). */
  readonly onRotate: () => void;
  readonly onDuplicate: () => void;
  /** Takes what's selected away. */
  readonly onDelete: () => void;
}

/**
 * A circuit board selected, in the Inspector as a part is: what it is and how big, what's on it, its own tools (a
 * stripboard's cutter, a PCB's tracks), and what can be done with it.
 */
export function CircuitBoardInspector({ doc, board, onRotate, onDuplicate, onDelete }: Actions & { readonly doc: CircuitBoardDoc; readonly board: Board }) {
  const session = useSession();
  const show = useShowWindow();
  const on = board.parts.filter((part) => part.onBoard === doc.id && part.kind !== 'hole');
  const wireEnds = board.parts.filter((part) => part.onBoard === doc.id && part.kind === 'hole').length;
  const what = [on.length > 0 ? on.map((part) => part.label).join(', ') : undefined, wireEnds > 0 ? `${String(wireEnds)} wire end${wireEnds === 1 ? '' : 's'}` : undefined].filter(Boolean);
  return (
    <section className="inspector" aria-labelledby="inspector-label">
      <div className="row">
        <h2 id="inspector-label">
          {doc.label} · {kindInfo(doc.kind).name}
        </h2>
      </div>
      <p className="inspector-blurb">
        {describe(doc)}, {String(boardThickness(doc))} mm thick.
      </p>
      {(doc.raised ?? 0) > 0 && (
        <div className="notice-row">
          <p>{`Raised ${String(doc.raised)} mm above the table (in 3D).`}</p>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              session.raiseCircuitBoards([doc.id], -(doc.raised ?? 0));
            }}
          >
            Put it down
          </button>
        </div>
      )}
      <p className="board-on">{what.length > 0 ? `On it: ${what.join('; ')}.` : 'Nothing on it yet: drop parts on it, or drag a wire into one of its holes.'}</p>

      {doc.kind === 'stripboard' && (
        <>
          <button
            type="button"
            className={session.cutting === doc.id ? 'board-cut on' : 'board-cut'}
            aria-pressed={session.cutting === doc.id}
            onClick={() => {
              session.setCutting(session.cutting === doc.id ? undefined : doc.id);
            }}
          >
            {session.cutting === doc.id ? 'Done cutting' : 'Cut strips'}
          </button>
          {(doc.cuts?.length ?? 0) > 0 && <p className="aside">{doc.cuts?.length === 1 ? 'One cut' : `${String(doc.cuts?.length)} cuts`} in its strips.</p>}
        </>
      )}
      {doc.kind === 'pcb' && (
        <div className="board-card-row">
          <button
            type="button"
            className={session.tracing === doc.id ? 'board-cut on' : 'board-cut'}
            aria-pressed={session.tracing === doc.id}
            onClick={() => {
              session.setTracing(session.tracing === doc.id ? undefined : doc.id);
            }}
          >
            {session.tracing === doc.id ? 'Done drawing' : 'Draw tracks'}
          </button>
          <span className="board-card-label">Width</span>
          {TRACK_WIDTHS.map((width) => (
            <button
              key={width}
              type="button"
              className={session.trackWidth === width ? 'board-width on' : 'board-width'}
              aria-pressed={session.trackWidth === width}
              onClick={() => {
                session.setTrackWidth(width);
              }}
            >
              {width} mm
            </button>
          ))}
        </div>
      )}
      <p className="aside">
        {doc.kind === 'breadboard'
          ? `Laid out as BusBoard's are (${BREADBOARD_SOURCE}): holes 2.54 mm apart, rated ${String(BREADBOARD_RATING.volts)} V, ${String(BREADBOARD_RATING.amps)} A.`
          : doc.kind === 'pcb'
            ? 'Draw tracks anywhere on it, before its parts or after: 1 oz copper (34.8 µm). Copper that touches is joined. Parts dropped on it have their pads on the 0.05 in grid; solder each leg to its pad with the iron. To take a track away, click it and press Delete (or right-click it).'
            : doc.kind === 'chassis'
              ? 'A 3 mm plate, Bench’s starter car. Whatever you put on it rides on it: two TT motors with wheels at the back, a steering axle at the front with a servo to turn it, a battery, the ESP32 and the driver, or a breadboard with them on. Nothing on it is joined: wire it as you would on the table. Then drive it, in the Drive window.'
              : `${kindInfo(doc.kind).blurb}.`}
      </p>

      <div className="actions">
        {doc.kind === 'chassis' && (
          <button
            type="button"
            className="ghost"
            onClick={() => {
              show('drive');
            }}
          >
            Drive it
          </button>
        )}
        <button type="button" className="ghost" aria-keyshortcuts="R" onClick={onRotate}>
          Rotate <kbd>R</kbd>
        </button>
        <button type="button" className="ghost" aria-keyshortcuts="Control+D" onClick={onDuplicate}>
          Duplicate
        </button>
        <button type="button" className="ghost" aria-keyshortcuts="Delete" onClick={onDelete}>
          Delete <kbd>⌫</kbd>
        </button>
      </div>
    </section>
  );
}

/**
 * A PCB track selected: how long and wide, its resistance, the pads it touches, the current it carries (the most
 * through any piece of it), and how much it can.
 */
export function TrackInspector({ track, pcb, onDelete }: Pick<Actions, 'onDelete'> & { readonly track: Track; readonly pcb: CircuitBoardDoc }) {
  const session = useSession();
  const snapshot = useSampled(session.sim);
  const ohms = trackOhms(track);
  const amps = snapshot.tracks[track.id];
  const limit = trackLimit(track.width);
  const over = amps !== undefined && amps > limit;
  // The pads its copper touches, in order along it.
  const touched = touchingOn(session.board, pcb)
    .pads.filter((one) => one.track.id === track.id)
    .sort((a, b) => a.along - b.along)
    .map((one) => {
      const part = session.board.parts.find((p) => p.id === one.pad.ref.part);
      const name = part ? CATALOG[part.kind].pins.find((pin) => pin.id === one.pad.ref.pin)?.name : undefined;
      return `${part?.label ?? '?'}'s ${name ?? one.pad.ref.pin}`;
    });
  return (
    <section className="inspector" aria-labelledby="inspector-label">
      <div className="row">
        <h2 id="inspector-label">Track on {pcb.label}</h2>
      </div>
      <p className="inspector-blurb">
        {track.width} mm wide, {formatSI(trackLength(track) / 1000, 'm', { digits: 3 })} long, {formatSI(ohms, 'Ω', { digits: 2 })} of copper.{' '}
        {touched.length > 0
          ? `It touches ${touched.join(', ')}.`
          : 'It touches no pad yet: put a part with a leg on it, or draw it to one.'}
      </p>
      {amps !== undefined && (
        <dl className="readings">
          <div>
            <dt>Current along it</dt>
            <dd>{formatSI(amps, 'A', { floor: 1e-6 })}</dd>
          </div>
        </dl>
      )}
      <p className={over ? 'warning' : 'aside'}>
        At {track.width} mm, IPC-2221 says it can carry about {formatSI(limit, 'A', { digits: 2 })} warming no more than 10 °C (a safe estimate).
        {over ? ' This is more: make it wider.' : ''}
      </p>
      <div className="actions">
        <button type="button" className="ghost" aria-keyshortcuts="Delete" onClick={onDelete}>
          Delete <kbd>⌫</kbd>
        </button>
      </div>
    </section>
  );
}
