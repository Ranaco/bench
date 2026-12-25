import { AMBIENT_CELSIUS, awgArea, conductorOhms, JUMPER } from '@bench/engine';
import { useState, useSyncExternalStore } from 'react';
import { formatSI } from '../format';
import { cleanPartName, PART_NAME_LENGTH, partTitle, type Board, type PlacedPart, type WireDoc } from './board';
import { CATALOG } from './catalog';
import { netOfWire, pinText } from './net';
import { isEmpty, size, type Selection } from './selection';
import { sheetFor } from './specs';
import { amps, volts } from '../kinds/view';
import { VIEWS } from '../kinds/views';
import type { BoardSim, BoardSnapshot, PartReading } from '../sim';
import { pinKey } from '../sim/readings';
import type { CodeView } from '../code/asked';
import { CircuitBoardInspector, TrackInspector } from '../layout/BoardInspector';
import { hasTwoEnds } from './ends';

interface InspectorProps {
  readonly board: Board;
  readonly sim: BoardSim;
  readonly selection: Selection;
  readonly onProp: (id: string, key: string, value: string | number) => void;
  /** Gives a part your own name for it. */
  readonly onName: (id: string, name: string) => void;
  /** Turns the selected parts. */
  readonly onRotate: () => void;
  /** Switches the wires at the ends of the selected two-pinned parts. */
  readonly onSwitchWires?: () => void;
  /** Raises parts off the table by some millimetres (lowers them, if negative): seen in 3D. */
  readonly onRaise: (ids: readonly string[], mm: number) => void;
  readonly onDuplicate: () => void;
  /** Removes everything selected. */
  readonly onDelete: () => void;
  readonly onReplace: (id: string) => void;
  /** Slides a slide switch to its other side. */
  readonly onFlip: (id: string) => void;
  /** Push buttons kept held down, and holding or letting one go. */
  readonly holds: ReadonlySet<string>;
  readonly onHold: (id: string, held: boolean) => void;
  /** Plugs a power bank into a USB-C socket, one way up or the other; no socket takes it out. */
  readonly onPlug: (bank: string, socket: string | undefined, flipped: boolean) => void;
  /** Brings up the Spec sheet window. */
  readonly onShowSpec: () => void;
  /** Brings up the 3D window. */
  readonly onShow3d: () => void;
  /** Brings up the Code window: at an ESP32's program, or at a part's source. `part` is the one it's asked for. */
  readonly onShowCode?: (what: CodeView, part: string) => void;
}

/** A wire's resistance at room temperature, from its length, copper and its size: what the circuit uses for it. */
const wireOhms = (wire: WireDoc) => conductorOhms(JUMPER.conductor, wire.metres, awgArea(JUMPER.gauge), AMBIENT_CELSIUS);


/**
 * Your own name for a part, typed straight in: saved as you type (one change to undo), and shown on the board beside
 * its label. What's typed is kept as it is while typing, so a space before the next word stays.
 */
function NameField({ part, onName }: { readonly part: PlacedPart; readonly onName: (id: string, name: string) => void }) {
  const [draft, setDraft] = useState({ id: part.id, text: part.name ?? '' });
  // Another part, or its name changed some other way (undo): show that instead.
  if (draft.id !== part.id || cleanPartName(draft.text) !== part.name) setDraft({ id: part.id, text: part.name ?? '' });
  return (
    <input
      className="part-name"
      aria-label={`Your name for ${part.label}`}
      placeholder="Name it: “Steering knob”…"
      maxLength={PART_NAME_LENGTH}
      spellCheck={false}
      value={draft.text}
      onChange={(event) => {
        const text = event.currentTarget.value;
        setDraft({ id: part.id, text });
        onName(part.id, text);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
      }}
    />
  );
}

/** What's selected, and what it's doing right now. */
export function Inspector(props: InspectorProps) {
  const { board, sim, selection } = props;
  const snapshot = useSyncExternalStore(sim.subscribe, sim.getSnapshot);

  const one = size(selection) === 1;
  const part = one ? board.parts.find((p) => p.id === selection.parts.at(0)) : undefined;
  const wire = one ? board.wires.find((w) => w.id === selection.wires.at(0)) : undefined;
  // A circuit board, or a PCB's track.
  const circuitBoards = board.layout?.boards ?? [];
  const picked = one ? selection.boards.at(0) : undefined;
  const circuit = picked === undefined ? undefined : circuitBoards.find((doc) => doc.id === picked);
  const pcb = picked === undefined || circuit ? undefined : circuitBoards.find((doc) => doc.tracks?.some((track) => track.id === picked));
  const track = pcb?.tracks?.find((one) => one.id === picked);

  // While a program switches pins, the numbers are a meter's: averages, four times a second (see sim/readout.ts).
  const readout = snapshot.readout;
  if (part) {
    return (
      <PartInspector
        {...props}
        part={part}
        reading={snapshot.parts[part.id]}
        metered={readout?.parts[part.id]}
        pins={readout ? { ...snapshot.pins, ...readout.pins } : snapshot.pins}
      />
    );
  }
  if (wire) {
    return (
      <WireInspector
        wire={wire}
        board={board}
        amps={readout?.wires[wire.id] ?? snapshot.wires[wire.id]?.amps}
        pins={readout ? { ...snapshot.pins, ...readout.pins } : snapshot.pins}
        grounded={snapshot.grounded}
        onDelete={props.onDelete}
      />
    );
  }
  if (circuit) return <CircuitBoardInspector doc={circuit} board={board} onRotate={props.onRotate} onDuplicate={props.onDuplicate} onDelete={props.onDelete} />;
  if (pcb && track) return <TrackInspector track={track} pcb={pcb} onDelete={props.onDelete} />;
  if (!isEmpty(selection)) return <GroupInspector {...props} />;

  return (
    <section className="inspector" aria-label="Nothing selected">
      <p className="inspector-empty">
        Nothing yet. Click a part or a wire to see what it’s doing. To wire two pins, drag from one to the other, or
        click one and then the other.
      </p>
      <p className="aside">
        Shift-click or drag a box to select several. Right-click anything for what you can do with it. To move the view,
        right-drag, Space-drag or middle-drag.
      </p>
      {board.parts.length > 0 && !snapshot.grounded && (
        <p className="aside">
          No ground yet. Currents are right without one, but a voltage only means something measured from somewhere:
          wire a ground to a battery’s minus and every pin reads from there.
        </p>
      )}
    </section>
  );
}

/** A part's current, voltage and power as a meter shows them: averaged, while a program's switching pins. */
type Metered = NonNullable<BoardSnapshot['readout']>['parts'][string];

function PartInspector(
  props: InspectorProps & {
    readonly part: PlacedPart;
    readonly reading: PartReading | undefined;
    readonly metered: Metered | undefined;
    readonly pins: BoardSnapshot['pins'];
  },
) {
  const { part, reading } = props;
  const kind = CATALOG[part.kind];
  const view = VIEWS[part.kind];
  const pin = (id: string) => props.pins[`${part.id}.${id}`] ?? 0;
  const state = reading && view.state?.(reading, part, pin);
  return (
    <section className="inspector" aria-labelledby="inspector-label">
      <div className="row">
        <h2 id="inspector-label">
          {partTitle(part)} · {kind.name}
        </h2>
      </div>
      <NameField part={part} onName={props.onName} />
      <p className="inspector-blurb">{kind.blurb}.</p>
      {part.raised !== undefined && part.raised > 0 && (
        <div className="notice-row">
          <p>{`Raised ${String(part.raised)} mm above the table (in 3D).`}</p>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              props.onRaise([part.id], -(part.raised ?? 0));
            }}
          >
            Put it down
          </button>
        </div>
      )}

      {view.Controls && (
        <view.Controls
          part={part}
          reading={reading}
          onProp={props.onProp}
          onFlip={props.onFlip}
          holds={props.holds}
          onHold={props.onHold}
          board={props.board}
          onPlug={props.onPlug}
        />
      )}

      {state && <p className="part-state">{state}</p>}
      {reading && <Readings part={part} reading={props.metered ? { ...reading, ...props.metered } : reading} pins={props.pins} />}

      {reading?.burnt && (
        <div className="notice-row">
          <p>Burnt out: it no longer conducts.</p>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              props.onReplace(part.id);
            }}
          >
            Replace
          </button>
        </div>
      )}
      {reading?.over && view.overWarning && <p className="warning">{view.overWarning(part, reading)}</p>}

      {(sheetFor(part.kind, part.props) !== undefined || view.in3d === true || kind.modules.length > 0) && (
        <div className="see-also">
          {part.kind === 'esp32' && props.onShowCode && (
            <button
              type="button"
              className="ghost spec-link"
              onClick={() => {
                props.onShowCode?.({ view: 'program' }, part.id);
              }}
            >
              Edit program
            </button>
          )}
          {kind.modules.length > 0 && props.onShowCode && (
            <button
              type="button"
              className="ghost spec-link"
              onClick={() => {
                props.onShowCode?.({ view: 'source' }, part.id);
              }}
            >
              Edit source
            </button>
          )}
          {sheetFor(part.kind, part.props) && (
            <button type="button" className="ghost spec-link" onClick={props.onShowSpec}>
              Spec sheet
            </button>
          )}
          {view.in3d && (
            <button type="button" className="ghost spec-link" onClick={props.onShow3d}>
              See it in 3D
            </button>
          )}
        </div>
      )}

      <div className="actions">
        <button
          type="button"
          className="ghost"
          aria-keyshortcuts="R"
          onClick={props.onRotate}
        >
          Rotate <kbd>R</kbd>
        </button>
        {hasTwoEnds(part.kind) && props.onSwitchWires && (
          <button type="button" className="ghost" aria-keyshortcuts="S" onClick={props.onSwitchWires} title="Swap what's connected to its two ends">
            Switch wires <kbd>S</kbd>
          </button>
        )}
        <button type="button" className="ghost" aria-keyshortcuts="Control+D" onClick={props.onDuplicate}>
          Duplicate
        </button>
        <button type="button" className="ghost" aria-keyshortcuts="Delete" onClick={props.onDelete}>
          Delete <kbd>⌫</kbd>
        </button>
      </div>
    </section>
  );
}

/** Several things selected: what they are, and what can be done to them all at once. */
function GroupInspector(props: InspectorProps) {
  const { board, sim, selection } = props;
  const snapshot = useSyncExternalStore(sim.subscribe, sim.getSnapshot);
  const parts = board.parts.filter((p) => selection.parts.includes(p.id));
  const burnt = parts.filter((p) => snapshot.parts[p.id]?.burnt);
  const count = (n: number, one: string) => `${String(n)} ${one}${n === 1 ? '' : 's'}`;
  const circuits = (board.layout?.boards ?? []).filter((doc) => selection.boards.includes(doc.id));
  const tracks = selection.boards.length - circuits.length;
  const what = [
    circuits.length > 0 && count(circuits.length, 'circuit board'),
    parts.length > 0 && count(parts.length, 'part'),
    selection.wires.length > 0 && count(selection.wires.length, 'wire'),
    tracks > 0 && count(tracks, 'track'),
  ];
  return (
    <section className="inspector" aria-labelledby="inspector-label">
      <h2 id="inspector-label">{what.filter(Boolean).join(' and ')} selected</h2>
      {parts.length + circuits.length > 0 && (
        <p className="inspector-blurb">{[...circuits.map((doc) => doc.label), ...parts.map(partTitle)].join(', ')}</p>
      )}
      {burnt.length > 0 && (
        <div className="notice-row">
          <p>{burnt.map((p) => p.label).join(', ')} burnt out.</p>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              for (const p of burnt) props.onReplace(p.id);
            }}
          >
            Replace
          </button>
        </div>
      )}
      <div className="actions">
        {parts.length + circuits.length > 0 && (
          <>
            <button type="button" className="ghost" aria-keyshortcuts="R" onClick={props.onRotate}>
              Rotate <kbd>R</kbd>
            </button>
            {parts.some((p) => hasTwoEnds(p.kind)) && props.onSwitchWires && (
              <button type="button" className="ghost" aria-keyshortcuts="S" onClick={props.onSwitchWires} title="Swap what's connected to each one's two ends">
                Switch wires <kbd>S</kbd>
              </button>
            )}
            <button type="button" className="ghost" aria-keyshortcuts="Control+D" onClick={props.onDuplicate}>
              Duplicate
            </button>
          </>
        )}
        <button type="button" className="ghost" aria-keyshortcuts="Delete" onClick={props.onDelete}>
          Delete <kbd>⌫</kbd>
        </button>
      </div>
    </section>
  );
}

function Readings(props: {
  readonly part: PlacedPart;
  readonly reading: PartReading;
  /** Volts at every pin, from ground. */
  readonly pins: BoardSnapshot['pins'];
}) {
  const { part, reading } = props;
  const pin = (id: string) => props.pins[`${part.id}.${id}`] ?? 0;
  const rows = VIEWS[part.kind].rows?.(part, reading, pin) ?? [];
  return (
    <dl className="readings">
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface WireInspectorProps {
  readonly wire: WireDoc;
  readonly board: Board;
  readonly amps: number | undefined;
  /** Every pin's voltage, by "part.pin". */
  readonly pins: Readonly<Partial<Record<string, number>>>;
  readonly grounded: boolean;
  readonly onDelete: () => void;
}

function WireInspector(props: WireInspectorProps) {
  const { wire } = props;
  // Its net: what it joins, all at one voltage (lit on the board).
  const net = netOfWire(props.board, wire.id);
  const reached = net?.pins ?? [];
  const netVolts = reached.map((pin) => props.pins[pinKey(pin)]).find((v) => v !== undefined);
  const current = props.amps ?? 0;
  const ohms = wireOhms(wire);
  const cm = formatSI(wire.metres * 100, '', { digits: 2, trim: true });
  const piece = wire.a.through || wire.b.through ? ', the share of a jumper on this side of its junction' : '';
  return (
    <section className="inspector" aria-labelledby="inspector-label">
      <h2 id="inspector-label">{wire.label} · Jumper wire</h2>
      <p className="inspector-blurb">
        {`${cm} cm of ${String(JUMPER.gauge)} AWG copper${piece}. A real wire, so it has a little resistance.`}
      </p>
      <dl className="readings">
        <div>
          <dt>Current along it</dt>
          <dd>{amps(Math.abs(current))}</dd>
        </div>
        <div>
          <dt>Resistance</dt>
          <dd>{formatSI(ohms, 'Ω', { digits: 2 })}</dd>
        </div>
        <div>
          <dt>Voltage lost along it</dt>
          <dd>{volts(Math.abs(current) * ohms)}</dd>
        </div>
      </dl>
      <h3 className="inspector-sub">Its connection</h3>
      <p className="inspector-blurb">
        {reached.length === 0
          ? 'It joins no part’s pin yet.'
          : `It joins ${reached.map((pin) => pinText(props.board, pin)).join(', ')}. Everything joined to it is lit on the board: one connection, one voltage.`}
      </p>
      {reached.length > 0 && (
        <dl className="readings">
          <div>
            <dt>Voltage</dt>
            <dd>{props.grounded && netVolts !== undefined ? volts(netVolts) : 'needs a ground'}</dd>
          </div>
        </dl>
      )}
      <div className="actions">
        <button type="button" className="ghost" aria-keyshortcuts="Delete" onClick={props.onDelete}>
          Delete <kbd>⌫</kbd>
        </button>
      </div>
    </section>
  );
}
