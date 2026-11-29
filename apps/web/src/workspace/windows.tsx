import { MODULES, type ModuleId } from '@bench/engine';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BoardCanvas, type MenuTarget } from '../builder/BoardCanvas';
import type { BendView, PlacedPart } from '../builder/board';
import type { FlatView } from '../builder/homography';
import { CATALOG } from '../builder/catalog';
import { CAPACITOR_VALUES, capacitorSpec } from '../kinds/capacitor/model';
import { turnOf } from '../kinds/knob/model';
import { measure } from '../builder/meter';
import { Inspector } from '../builder/Inspector';
import { Palette } from '../builder/Palette';
import { SpecSheetPanel } from '../builder/SpecSheet';
import { useSession, type Session } from '../builder/session';
import { type BoardSim } from '../sim';
import { ContextMenu, type MenuEntry } from '../components/ContextMenu';
import { FloatingCard } from '../components/FloatingCard';
import { Meter } from '../components/Meter';
import { Switch } from '../components/Switch';
import { YourTurn } from '../components/YourTurn';
import type { Point } from '../geometry';
import { LedGraph } from '../kinds/led/graph';
import { VIEWS } from '../kinds/views';
import { LessonPanel } from '../lessons/LessonPanel';
import type { Subject } from '../three/Viewer3d';
import { useShowWindow } from './show';
import { preload3d, useBoardView } from './boardView';
import { Callout } from '../builder/Callout';
import type { Box } from '../builder/calloutPlan';
import { boardMayTake, wiringIsOn } from '../builder/keys';
import { onTouchOnly } from '../builder/tiltCheck';
import { hasModel } from '../builder/modelled';
import { reducedMotion } from '../builder/tilt';
import { DIVE_MS, useFocusDive } from './focusDive';
import { FocusBar, FocusBlur, FocusOffer } from './FocusInPlace';
import { PartFocus } from './partFocus';
import { HeatLegend } from '../heat/HeatLegend';
import { ViewControl } from './ViewControl';
import { askFor, type CodeView } from '../code/asked';
import { useCode } from '../code/context';

/**
 * The windows. Each is a thin view of the shared session, so any number can be
 * open, tabbed, split or floating, and they all show the same board.
 */

/** How long the board takes to lean back as it goes to 3D, ms, and a little over: a part isn't gone down to before then. */
const LEANT_MS = 750;
/**
 * How long a part asked to be taken apart from 2D waits for the board to get to 3D and stand its model, ms: long
 * enough for three.js and the model's own file to come the first time, on a slow line. (A board that can't show 3D,
 * or goes back to 2D, is known at once; this is for a model that never comes.)
 */
const GIVE_UP_MS = 30000;

// The 3D parts over the tilted board: three.js loads with them, the first time the board goes 3D.
const Board3d = lazy(preload3d);

export function BoardWindow({ shown = true }: { readonly shown?: boolean }) {
  const session = useSession();
  const { canvas, board, sim, selection, select, moveParts, connect, replace, ghost, meter, placeLead, guessFirst, guesses } = session;
  const [menu, setMenu] = useState<{ x: number; y: number; at: Point; target: MenuTarget } | undefined>(undefined);
  /** What puts the view back before the board goes from 2D to 3D or back: a part in focus has moved it. */
  const beforeSwitch = useRef<(() => FlatView | undefined) | undefined>(undefined);
  const view = useBoardView(canvas, beforeSwitch);
  /** In 3D, the parts whose models stand on the table: their 2D symbols make way. */
  const [standing, setStanding] = useState<ReadonlySet<string>>(() => new Set());
  const show = useShowWindow();
  const hasCode = useCode() !== undefined;
  const showCode = (what: CodeView) => {
    askFor(what);
    show('code');
  };
  const closeMenu = useCallback(() => {
    setMenu(undefined);
  }, []);
  /**
   * The part that's in focus (docs/3d.md §12), where it is on the board: the view has gone down to it, the rest of
   * the board is a little out of focus round it, and the whole board runs in slow motion. Gone again if the part is.
   */
  const [focused, setFocused] = useState<string | undefined>(undefined);
  const focusedPart = focused === undefined ? undefined : board.parts.find((part) => part.id === focused);
  /** Whether that part is taken apart, where it stands, and which of its pieces is picked (its card shows). */
  const [apart, setApart] = useState(false);
  const [piece, setPiece] = useState<string | undefined>(undefined);
  /** Where in the row at the top the part's kind puts buttons of its own, and how many times its shape has changed. */
  const [barTools, setBarTools] = useState<HTMLElement | null>(null);
  /** Where the row that says what's in focus is, while there is one: the part's callout keeps under it. */
  const [barBox, setBarBox] = useState<Box | undefined>(undefined);
  /** On a phone or tablet the one part picked is offered a Focus button (see FocusOffer). */
  const [touchOnly] = useState(onTouchOnly);
  const offeredPart = selection.parts.length === 1 && selection.wires.length === 0 ? board.parts.find((part) => part.id === selection.parts[0]) : undefined;
  const [shape, setShape] = useState({ changes: 0, extended: false });
  const reshaped = useCallback((extended: boolean) => {
    setShape((was) => ({ changes: was.changes + 1, extended }));
  }, []);
  const leaveFocus = useCallback(() => {
    setFocused(undefined);
    setApart(false);
    setPiece(undefined);
  }, []);
  /**
   * A part asked to be taken apart while the board was 2D (its id). It's a part's model that comes apart, and one
   * stands only in 3D: so the board goes there (which lets go of the focus, as it always does), and once it's there
   * and the part's model stands, the part is focused on again and taken apart. Forgotten if the board doesn't get
   * there (3D can't be shown here, or was too slow and went back to 2D), or Esc is pressed on the way.
   */
  const [toOpen, setToOpen] = useState<string | undefined>(undefined);
  // Going from 2D to 3D or back ends it: the view it would have gone back to belongs to the other one.
  const [focusedIn, setFocusedIn] = useState(view.space);
  if (focusedIn !== view.space) {
    setFocusedIn(view.space);
    if (focused !== undefined) {
      setFocused(undefined);
      setApart(false);
      setPiece(undefined);
    }
    if (view.space === '2d' && toOpen !== undefined) setToOpen(undefined);
  }
  // 3D can't be shown here at all: there's nothing to wait for.
  if (toOpen !== undefined && view.blocked !== undefined) setToOpen(undefined);
  // So does the part going (deleted in the Inspector: it doesn't come back into focus if that's undone), and so does
  // another window being brought in front of the board: a board in slow motion with nothing to say why.
  if (focused !== undefined && (!focusedPart || !shown)) {
    setFocused(undefined);
    setApart(false);
    setPiece(undefined);
  }
  // The view goes down to it, and the board runs in slow motion, for as long as it's in focus; taken apart, the
  // view is fitted to its pieces.
  const restoreView = useFocusDive(focusedPart, view.space, view.tilt, canvas, sim, apart, shape);
  useEffect(() => {
    beforeSwitch.current = restoreView;
  });
  // The board stays out of focus round the part a moment longer than the part stays in focus: for as long as the
  // view takes to go back to where it was.
  const [blurred, setBlurred] = useState<string | undefined>(undefined);
  if (focusedPart && blurred !== focusedPart.id) setBlurred(focusedPart.id);
  const inFocus = focusedPart !== undefined;
  useEffect(() => {
    if (inFocus) return;
    const timer = window.setTimeout(() => {
      setBlurred(undefined);
    }, DIVE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [inFocus]);
  const blurredPart = blurred === undefined ? undefined : board.parts.find((part) => part.id === blurred);
  /**
   * The part that gets a callout beside it in 3D: the one part selected, as the board draws it now, while its model
   * stands at rest (not held or being turned) and nothing is open over the board.
   */
  const besideIn = (drawn: readonly PlacedPart[], held: readonly string[]): PlacedPart | undefined => {
    if (selection.parts.length !== 1 || selection.wires.length !== 0) return undefined;
    const part = drawn.find((one) => one.id === selection.parts[0]);
    return part && standing.has(part.id) && !held.includes(part.id) ? part : undefined;
  };
  /**
   * Focuses on a part, where it is. Not with a wire half drawn: in focus nothing on the board is changed, and the
   * wire would be left hanging from its pin.
   */
  const focusOn = (id: string) => {
    const part = board.parts.find((one) => one.id === id);
    if (!part || part.kind === 'junction' || wiringIsOn()) return;
    setFocused(id);
    setApart(false);
    setPiece(undefined);
    setShape({ changes: 0, extended: false });
    // It's the one part picked while it's in focus: its callout is beside it.
    if (!(selection.parts.length === 1 && selection.parts[0] === id && selection.wires.length === 0)) select({ parts: [id], wires: [] });
  };
  // F focuses on the one part that's selected, and lets go of the focus again. Esc lets go of it too, before it
  // does anything else on the board.
  const focusKeys = useRef<{ f(): void; esc(): boolean }>({ f: () => undefined, esc: () => false });
  /** Focuses on a part and takes it apart: what a part asked for from 2D gets, once the board is in 3D. */
  const openNow = useRef<(id: string) => void>(() => undefined);
  useEffect(() => {
    focusKeys.current = {
      f: () => {
        if (focusedPart) leaveFocus();
        else if (selection.parts.length === 1 && selection.wires.length === 0) focusOn(selection.parts[0]);
      },
      esc: () => {
        // Esc on the way to taking a part apart from 2D: that's forgotten, and Esc does what else it does.
        if (toOpen !== undefined) setToOpen(undefined);
        if (!focusedPart) return false;
        leaveFocus();
        return true;
      },
    };
    openNow.current = (id) => {
      setToOpen(undefined);
      focusOn(id);
      setApart(true);
    };
  });
  // The part asked to be taken apart from 2D: once the board is in 3D with its model standing, and has leant back
  // (the view goes down to a part from the side it's seen from, so not from half-way through leaning).
  const openable = toOpen !== undefined && view.space === '3d' && view.tilt !== undefined && standing.has(toOpen);
  useEffect(() => {
    if (toOpen === undefined) return;
    const timer = window.setTimeout(
      () => {
        if (openable) openNow.current(toOpen);
        else setToOpen(undefined);
      },
      openable ? (reducedMotion() ? 0 : LEANT_MS) : GIVE_UP_MS,
    );
    return () => {
      window.clearTimeout(timer);
    };
  }, [toOpen, openable]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !boardMayTake(event)) return;
      if (event.key === 'f' || event.key === 'F') focusKeys.current.f();
      else if (event.key === 'Escape' && focusKeys.current.esc()) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    // Before the board's own keys: Esc leaves the focus, and only then does what else it does.
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);

  return (
    <div className="pane pane-board">
      <BoardCanvas
        ref={canvas}
        board={board}
        sim={sim}
        selection={selection}
        onSelect={select}
        onMove={moveParts}
        onConnect={connect}
        onReplace={replace}
        onFlip={session.flip}
        onPress={session.press}
        onTurn={(id, turn) => {
          session.setProp(id, 'turn', turn);
        }}
        onRotate={session.turnTo}
        onRaise={session.raise}
        onBend={session.bendWire}
        onMenu={(target, x, y, at) => {
          setMenu({ target, x, y, at });
        }}
        ghost={ghost}
        meter={meter}
        onLead={placeLead}
        hideReading={(key) => guessFirst && !guesses[key]}
        tilt={view.tilt}
        standing={standing}
        trace={view.trace}
        lens={view.lens}
        onFocus={focusOn}
        focus={focusedPart?.id}
        onPiece={setPiece}
        over={
          view.tilt &&
          ((shown) =>
            view.tilt && (
              <Suspense fallback={null}>
                <Board3d
                  tilt={view.tilt}
                  sim={sim}
                  parts={shown.parts}
                  selected={selection.parts}
                  hovered={shown.hovered}
                  held={shown.held}
                  lifter={shown.lifter}
                  wires={shown.wires}
                  selectedWires={shown.selectedWires}
                  trace={shown.trace}
                  light={view.light}
                  lens={view.lens}
                  pads={shown.pads}
                  draft={shown.draft}
                  // Not while a menu is open: the pointer is on that, not the board.
                  pointed={menu ? undefined : shown.pointed}
                  focus={
                    focusedPart && {
                      part: focusedPart,
                      apart,
                      piece,
                      onPiece: setPiece,
                      tools: barTools,
                      onProp: (key, value) => {
                        session.setProp(focusedPart.id, key, value);
                      },
                      onShape: reshaped,
                    }
                  }
                  onStanding={(ids) => {
                    setStanding(new Set(ids));
                  }}
                />
                {[besideIn(shown.parts, shown.held)].map((part) => part && view.tilt && <Callout key={part.id} tilt={view.tilt} sim={sim} part={part} lens={view.lens} under={barBox} />)}
              </Suspense>
            ))
        }
      >
        {/* Under the board's own buttons and words, over its drawing. */}
        {blurredPart && <FocusBlur part={blurredPart} tilt={view.tilt} leaving={!focusedPart} />}
        <ViewControl view={view} />
        {focusedPart && (
          <FocusBar
            part={focusedPart}
            apart={apart}
            // It's its model that comes apart: there's one standing only in 3D. Asked for in 2D, the board goes to 3D
            // for it (where that's on offer, and the part has a model at all).
            onApart={
              view.tilt && standing.has(focusedPart.id)
                ? () => {
                    setApart(!apart);
                  }
                : view.space === '2d' && view.blocked === undefined && hasModel(focusedPart.kind)
                  ? () => {
                      setToOpen(focusedPart.id);
                      view.choose('3d');
                    }
                  : undefined
            }
            onLeave={leaveFocus}
            toolsRef={setBarTools}
            onPlaced={setBarBox}
          />
        )}
        {!focusedPart && touchOnly && offeredPart && (
          <FocusOffer
            part={offeredPart}
            onFocus={() => {
              focusOn(offeredPart.id);
            }}
          />
        )}
        {board.parts.length === 0 && !ghost && (
          <div className="empty-hint" aria-hidden="true">
            <p>Drag parts in from the Parts window.</p>
            <p>Then drag from pin to pin to wire them up. Right-click for more.</p>
          </div>
        )}
        <StatusCard sim={sim} />
        <PaceNote sim={sim} />
        {view.lens === 'heat' && <HeatLegend sim={sim} board={board} selected={selection.parts} />}
      </BoardCanvas>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={menu.target.kind === 'board' ? 'Board' : 'Selection'}
          entries={menuEntries(session, menu.target, menu.at, hasCode ? showCode : undefined, view.tilt ? '3d' : '2d', focusOn)}
          onClose={closeMenu}
        />
      )}
    </div>
  );
}

/**
 * What a right-click offers: on empty board, parts to add there; on parts and wires, what to do with the selection.
 * `showCode` opens the Code window, where there's code to edit.
 */
function menuEntries(
  session: Session,
  target: MenuTarget,
  at: Point,
  showCode: ((what: CodeView) => void) | undefined,
  /** Which drawing of the board the menu was opened on: a wire's bends are its own in each. */
  seen: BendView,
  /** Looks closer at a part (Focus). */
  focus: (id: string) => void,
): MenuEntry[] {
  const { board, selection } = session;
  if (target.kind === 'board') {
    return [
      { heading: 'Add here' },
      ...session.parts.map((kind) => ({
        label: CATALOG[kind].name,
        onSelect: () => {
          session.addPart(kind, at);
        },
      })),
      'separator',
      {
        label: 'Paste here',
        shortcut: 'Ctrl+V',
        disabled: !session.canPaste,
        onSelect: () => {
          session.paste(at);
        },
      },
      { label: 'Select all', shortcut: 'Ctrl+A', disabled: board.parts.length === 0, onSelect: session.selectAll },
      'separator',
      {
        label: 'Fit the parts',
        disabled: board.parts.length === 0,
        onSelect: () => {
          session.canvas.current?.fit();
        },
      },
      {
        label: 'Actual size',
        onSelect: () => {
          session.canvas.current?.actualSize();
        },
      },
      { note: 'Move the view: right-drag, Space-drag or middle-drag' },
    ];
  }

  const parts = board.parts.filter((p) => selection.parts.includes(p.id));
  const burnt = parts.filter((p) => session.sim.getSnapshot().parts[p.id]?.burnt);
  const single = board.parts.find((p) => p.id === target.id) ?? board.wires.find((w) => w.id === target.id);
  const heading =
    selection.parts.length + selection.wires.length > 1
      ? `${String(selection.parts.length + selection.wires.length)} selected`
      : single && 'kind' in single
        ? `${single.label} · ${CATALOG[single.kind].name}`
        : `${single?.label ?? ''} · Jumper wire`;
  const entries: MenuEntry[] = [{ heading }];
  // A wire you've bent in this view: back to the clean route Bench finds for it here.
  const bent = target.kind === 'wire' ? board.wires.find((w) => w.id === target.id && (seen === '3d' ? w.bends3d : w.bends) !== undefined) : undefined;
  if (bent) {
    entries.push(
      {
        label: 'Tidy route',
        onSelect: () => {
          session.bendWire(bent.id, undefined, seen);
        },
      },
      'separator',
    );
  }
  const only = parts.length === 1 && selection.wires.length === 0 ? parts[0] : undefined;
  if (only && only.kind !== 'junction') {
    entries.push(
      {
        label: 'Focus on it',
        shortcut: 'F',
        onSelect: () => {
          focus(only.id);
        },
      },
      'separator',
    );
  }
  if (only?.kind === 'switch') {
    entries.push({
      label: `Slide to side ${only.props.side === 'b' ? 'A' : 'B'}`,
      onSelect: () => {
        session.flip(only.id);
      },
    });
  }
  if (only?.kind === 'button') {
    const held = session.holds.has(only.id);
    entries.push({
      label: held ? 'Let go' : 'Hold down',
      onSelect: () => {
        session.setHold(only.id, !held);
      },
    });
  }
  if (only?.kind === 'switch' || only?.kind === 'button') entries.push('separator');
  if (only && showCode && CATALOG[only.kind].modules.length > 0) {
    if (only.kind === 'esp32') {
      entries.push({
        label: 'Edit program',
        onSelect: () => {
          showCode({ view: 'program' });
        },
      });
    }
    entries.push(
      {
        label: 'Edit source',
        onSelect: () => {
          showCode({ view: 'source' });
        },
      },
      'separator',
    );
  }
  if (parts.length > 0) {
    entries.push(
      {
        label: 'Rotate',
        shortcut: 'R',
        onSelect: () => {
          session.rotate();
        },
      },
      { label: 'Duplicate', shortcut: 'Ctrl+D', onSelect: session.duplicate },
      { label: 'Copy', shortcut: 'Ctrl+C', onSelect: session.copy },
    );
  }
  if (burnt.length > 0) {
    entries.push({
      label: burnt.length === 1 ? 'Replace' : `Replace ${String(burnt.length)} burnt parts`,
      onSelect: () => {
        for (const p of burnt) session.replace(p.id);
      },
    });
  }
  entries.push('separator', { label: 'Delete', shortcut: 'Del', danger: true, onSelect: session.remove });
  return entries;
}

export function PartsWindow() {
  const s = useSession();
  return (
    <div className="pane pane-scroll pane-parts">
      <Palette kinds={s.parts} onCarry={s.carry} onDrop={s.drop} onCancel={s.cancelCarry} />
    </div>
  );
}

export function InspectorWindow() {
  const s = useSession();
  const show = useShowWindow();
  return (
    <div className="pane pane-scroll">
      <Inspector
        board={s.board}
        sim={s.sim}
        selection={s.selection}
        onProp={s.setProp}
        onName={s.namePart}
        onRotate={() => {
          s.rotate();
        }}
        onRaise={s.raise}
        onDuplicate={s.duplicate}
        onDelete={s.remove}
        onReplace={s.replace}
        onFlip={s.flip}
        holds={s.holds}
        onHold={s.setHold}
        onShowSpec={() => {
          show('spec');
        }}
        onShow3d={() => {
          show('view3d');
        }}
        onShowCode={(what) => {
          askFor(what);
          show('code');
        }}
      />
    </div>
  );
}

/** The module a lesson file is ("lessons/gpio.ts" is the pin), if it's one. */
function moduleOf(file: string): ModuleId | undefined {
  const name = file.split('/').at(-1)?.replace(/\.ts$/, '');
  return MODULES.find((m) => m === name);
}

/** Each pin a program read while it could have gone either way, once, by GPIO number. */
const floatingPins = (reads: readonly { readonly pin: number }[]) => [...new Set(reads.map((r) => r.pin))].sort((a, b) => a - b);

/**
 * The Serial Monitor: what the ESP32's program prints with Serial.println(), newest at the bottom, and whether it's
 * running, waiting for your pin model, or stopped (and why).
 */
export function SerialWindow() {
  const { sim, board, selection, select } = useSession();
  const code = useCode();
  const show = useShowWindow();
  const snapshot = useSyncExternalStore(sim.subscribe, sim.getSnapshot);
  // Each ESP32 prints on its own: the one selected, or the first.
  const chips = Object.keys(snapshot.programs);
  const shownId = chips.find((id) => selection.parts.includes(id)) ?? chips.at(0);
  const program = shownId === undefined ? undefined : snapshot.programs[shownId];
  const chipLabel = chips.length > 1 ? board.parts.find((p) => p.id === shownId)?.label : undefined;
  const log = useRef<HTMLPreElement>(null);
  const serial = program?.serial;
  // Each new line scrolls it to the bottom, where the newest is.
  useEffect(() => {
    const node = log.current;
    if (node && serial !== undefined) node.scrollTop = node.scrollHeight;
  }, [serial]);
  if (!program) {
    return (
      <div className="pane pane-scroll serial-pane">
        <p className="pane-note">Put an ESP32 on the board to run your program. What it prints with Serial.println() shows here.</p>
      </div>
    );
  }
  const floating = floatingPins(program.floating);
  return (
    <div className="pane serial-pane">
      <div className="serial-head">
        <p className={program.failure ? 'serial-status stopped' : 'serial-status'}>
          {chipLabel !== undefined && <strong>{`${chipLabel}: `}</strong>}
          {program.failure
            ? `Stopped: ${program.failure}`
            : program.runs
              ? 'Running your program.'
              : 'Waiting for your pin’s code: the program runs once it’s written.'}
        </p>
        {code && (
          <button
            type="button"
            className="ghost"
            onClick={() => {
              select({ parts: [program.chip], wires: [] });
              askFor({ view: 'program' });
              show('code');
            }}
          >
            Edit program
          </button>
        )}
      </div>
      {floating.length > 0 && (
        <p className="serial-warning">
          {`${floating.map((pin) => `GPIO${String(pin)}`).join(', ')} ${floating.length === 1 ? 'was' : 'were'} read while ${floating.length === 1 ? 'it' : 'they'} could have gone either way: a real chip could have read HIGH or LOW. Give ${floating.length === 1 ? 'it' : 'each'} a pull-up or pull-down.`}
        </p>
      )}
      <pre className="serial-log" ref={log} aria-live="polite">
        {program.serial || ' '}
      </pre>
    </div>
  );
}

/** The selected part's spec sheet: its datasheet numbers, and where each comes from. */
export function SpecWindow() {
  const s = useSession();
  return (
    <div className="pane pane-scroll">
      <SpecSheetPanel board={s.board} selection={s.selection} />
    </div>
  );
}

// three.js, react-three-fiber and drei are big: they load the first time the 3D window opens, not with the rest of
// Bench.
const Viewer3d = lazy(() => import('../three/Viewer3d'));
const CodeEditor = lazy(() => import('../code/CodeWindow'));

/** The Code window: the selected part's code, in an editor that loads the first time the window is shown. */
export function CodeWindow({ shown = true }: { readonly shown?: boolean }) {
  const [opened, setOpened] = useState(shown);
  if (shown && !opened) setOpened(true);
  return (
    <div className="pane pane-code">
      {opened && (
        <Suspense fallback={<p className="pane-note">Loading the editor…</p>}>
          <CodeEditor />
        </Suspense>
      )}
    </div>
  );
}

/** The parts that have a 3D model so far. */
type Modelled = 'knob' | 'capacitor' | 'transistor' | 'esp32';
const MODELLED: readonly { readonly kind: Modelled; readonly name: string }[] = [
  { kind: 'knob', name: 'Knob' },
  { kind: 'capacitor', name: 'Capacitor' },
  { kind: 'transistor', name: 'Transistor' },
  { kind: 'esp32', name: 'ESP32' },
];
const isModelled = (kind: string | undefined): kind is Modelled => MODELLED.some((m) => m.kind === kind);

/**
 * A part in 3D, to work, take apart and look at piece by piece (docs/3d.md): the modelled part selected on the
 * board, linked to it, or one just to look at. It loads (three.js, and a WebGL context) the first time it's
 * `shown`, and stays loaded after, so going back to it finds it as you left it.
 */
export function View3dWindow({ shown = true }: { readonly shown?: boolean }) {
  const [opened, setOpened] = useState(shown);
  if (shown && !opened) setOpened(true);
  return <div className="pane pane-3d">{opened && <View3d />}</div>;
}

function View3d() {
  const s = useSession();
  const code = useCode();
  const snapshot = useSyncExternalStore(s.sim.subscribe, s.sim.getSnapshot);
  const [loose, setLoose] = useState<{ kind: Modelled | undefined; turn: number; uf: (typeof CAPACITOR_VALUES)[number] }>({
    kind: undefined,
    turn: 0.5,
    uf: 1000,
  });
  const chosen = s.board.parts.filter((p) => s.selection.parts.includes(p.id));
  const only = chosen.length === 1 ? chosen[0] : undefined;
  const linked = only && isModelled(only.kind) ? only : undefined;
  const linkedKind = linked && isModelled(linked.kind) ? linked.kind : undefined;
  const reading = linked && snapshot.parts[linked.id];
  // Deselecting a part keeps showing that kind of part, rather than jumping to another.
  if (linkedKind && loose.kind !== linkedKind) setLoose({ ...loose, kind: linkedKind });
  // Nothing modelled selected yet: one to look at, the newest kind the board has, else the knob.
  const onBoard = [...MODELLED].reverse().find((m) => s.board.parts.some((p) => p.kind === m.kind));
  const looseKind = loose.kind ?? onBoard?.kind ?? 'knob';
  const kind = linkedKind ?? looseKind;

  const transistor = reading?.written ? reading.transistor : undefined;
  const chip = reading?.written ? reading.chip : undefined;
  const subject: Subject =
    kind === 'esp32'
      ? { kind, label: linked?.label, live: chip && { pins: chip.readout?.pins ?? chip.pins, supplyAmps: chip.readout?.supplyAmps ?? chip.supplyAmps } }
      : kind === 'transistor'
      ? {
          kind,
          label: linked?.label,
          live: transistor && { baseAmps: transistor.baseAmps, collectorAmps: transistor.collectorAmps, state: transistor.state },
        }
      : kind === 'knob'
      ? {
          kind,
          turn: linked ? turnOf(linked.props) : loose.turn,
          onTurn: (turn) => {
            if (linked) s.setProp(linked.id, 'turn', turn);
            else setLoose({ ...loose, turn });
          },
          label: linked?.label,
          potentiometer: linked && code ? code.codeFor(linked).potentiometer : undefined,
          live: reading?.written && reading.knob ? { volts: reading.knob.volts, wiperAmps: reading.knob.wiperAmps } : undefined,
        }
      : {
          kind,
          uf: linked ? capacitorValue(linked.props) : loose.uf,
          onUf: linked
            ? undefined
            : (uf) => {
                setLoose({ ...loose, uf });
              },
          label: linked?.label,
          held: reading?.written && reading.capacitor ? reading.capacitor.held : undefined,
        };
  // A part with no view of its own here (a resistor, a motor) gets the same close-up it gets over the board.
  if (only && !linked && hasModel(only.kind)) {
    return (
      <Suspense fallback={<p className="pane-note viewer-loading">Loading 3D…</p>}>
        <PartFocus key={only.id} part={only} sim={s.sim} hint="The one selected on your board. It does here what it’s doing there." />
      </Suspense>
    );
  }
  const note = only && !linked ? `${only.label} is selected, and it has nothing to show in 3D. Here’s a part to look at.` : undefined;
  const chooser = !linked && (
    <div className="viewer-sizes" role="group" aria-label="Part">
      {MODELLED.map((m) => (
        <button
          key={m.kind}
          type="button"
          className={m.kind === kind ? 'chip on' : 'chip'}
          aria-pressed={m.kind === kind}
          onClick={() => {
            setLoose({ ...loose, kind: m.kind });
          }}
        >
          {m.name}
        </button>
      ))}
    </div>
  );

  return (
    <Suspense fallback={<p className="pane-note viewer-loading">Loading 3D…</p>}>
      <Viewer3d key={kind} subject={subject} note={note} chooser={chooser} />
    </Suspense>
  );
}

/**
 * The Graph: whatever the selected part's kind draws (an LED's curve, a capacitor's charge, a transistor's gain, an
 * ESP32's pins), or with nothing selected, the board's part whose kind ranks highest. With none, the LED's curve.
 */
export function GraphWindow() {
  const { board, selection } = useSession();
  const graphed = board.parts.filter((p) => VIEWS[p.kind].Graph !== undefined);
  const rank = (p: PlacedPart) => VIEWS[p.kind].graphRank ?? 0;
  const chosen = graphed.find((p) => selection.parts.includes(p.id)) ?? [...graphed].sort((a, b) => rank(b) - rank(a)).at(0);
  const Graph = chosen ? VIEWS[chosen.kind].Graph : undefined;
  if (!chosen || !Graph) return <LedGraph />;
  return <Graph key={chosen.id} chosen={chosen} />;
}

/** The multimeter's face: Volts or Amps, the reading, and guessing it first. Its leads live on the board. */
export function MeterWindow() {
  const s = useSession();
  const snapshot = useSyncExternalStore(s.sim.subscribe, s.sim.getSnapshot);
  const measured = measure(s.meter, s.board, snapshot);
  const measurement = typeof measured === 'string' ? undefined : measured;
  const anyPlaced = Object.values(s.meter.leads).some(Boolean);
  return (
    <div className="pane pane-scroll meter-pane">
      <Meter
        mode={s.meter.mode}
        onMode={s.setMeterMode}
        measurement={measurement}
        prompt={typeof measured === 'string' ? measured : ''}
        guessFirst={s.guessFirst}
        record={measurement && s.guesses[measurement.key]}
        onReveal={s.reveal}
        onForget={s.forget}
      />
      <Switch label="Guess before measuring" detail="The meter waits for your guess." checked={s.guessFirst} onChange={s.setGuessFirst} />
      {anyPlaced && (
        <button type="button" className="link" onClick={s.stowLeads}>
          Put the leads away
        </button>
      )}
    </div>
  );
}

export function LessonWindow() {
  return (
    <div className="pane pane-scroll">
      <LessonPanel />
    </div>
  );
}

/**
 * A line at the top of the board while the circuit's time is passing slower than the clock's: there's more on the
 * board than can be worked out as fast as it happens, so it runs in slow motion rather than making the page wait.
 */
function PaceNote({ sim }: { readonly sim: BoardSim }) {
  const pace = useSyncExternalStore(sim.subscribe, () => sim.getSnapshot().pace);
  // Said in tenths, so it isn't rewritten at every flicker; nothing is said within a tenth of full speed.
  const tenths = Math.max(1, Math.round(pace * 10));
  if (tenths >= 9) return null;
  return (
    <p className="view-note pace-note" role="status">
      {`Running at about ${String(tenths * 10)}% of full speed: there’s more on the board than can be worked out as fast as it happens. It’s the same circuit, in slow motion.`}
    </p>
  );
}

/** A card over the board when something needs you: a part model to write, or a circuit that won't settle. */
function StatusCard({ sim }: { readonly sim: BoardSim }) {
  const snapshot = useSyncExternalStore(sim.subscribe, sim.getSnapshot);
  const { board, select } = useSession();
  const code = useCode();
  const show = useShowWindow();
  const [folded, setFolded] = useState(false);
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const missing = snapshot.notWritten.at(0);
  const card = snapshot.error
    ? { eyebrow: 'Something threw', title: 'Fix it and save', tone: 'problem' as const, body: <pre>{snapshot.error}</pre> }
    : !snapshot.converged
      ? {
          eyebrow: 'Didn’t settle',
          title: 'The solver gave up',
          tone: 'problem' as const,
          body: (
            <p>
              {snapshot.unsettled.length > 0
                ? `It couldn’t find a voltage where ${snapshot.unsettled.join(' and ')} agrees with itself.`
                : 'It couldn’t settle this circuit.'}
            </p>
          ),
        }
      : snapshot.program?.failure
        ? {
            eyebrow: 'Your program stopped',
            title: 'Fix it and save',
            tone: 'problem' as const,
            body: <pre>{snapshot.program.failure}</pre>,
          }
      : missing
        ? {
            eyebrow: 'Your turn',
            title: `${missing.part} needs its model`,
            tone: 'turn' as const,
            body: (
              <YourTurn
                part={missing.part}
                file={missing.file}
                methods={snapshot.notWritten.filter((m) => m.part === missing.part).map((m) => m.method)}
                home={code?.store.home}
                onOpen={() => {
                  const part = board.parts.find((p) => p.label === missing.part);
                  if (part) select({ parts: [part.id], wires: [] });
                  askFor({ view: 'source', module: moduleOf(missing.file) });
                  show('code');
                }}
              />
            ),
          }
        : undefined;
  if (!card) return null;
  return (
    <FloatingCard
      eyebrow={card.eyebrow}
      title={card.title}
      tone={card.tone}
      collapsed={folded}
      onCollapsedChange={setFolded}
      offset={offset}
      onOffsetChange={setOffset}
    >
      {card.body}
    </FloatingCard>
  );
}

/** A capacitor's size from its saved setting, µF. */
function capacitorValue(props: Readonly<Record<string, string | number>>): (typeof CAPACITOR_VALUES)[number] {
  const microfarads = Math.round(capacitorSpec(props).farads * 1e6);
  return CAPACITOR_VALUES.find((uf) => uf === microfarads) ?? 1000;
}
