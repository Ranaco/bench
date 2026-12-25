import { createContext, use, useEffect, useRef, useState, type RefObject } from 'react';
import type { Point } from '../geometry';
import {
  connect,
  EMPTY_BOARD,
  moveParts,
  namePart,
  raiseParts,
  setProp,
  setWirePath,
  turnPartTo,
  type BendView,
  type Board,
  type PartKind,
  type PlacedPart,
  type Landing,
  type Rotation,
} from './board';
import type { CanvasApi } from './BoardCanvas';
import { CATALOG, GRID, snap } from './catalog';
import { freeSpot } from './route';
import { afterSplits, METER_START, type MeterMode, type MeterState, type ProbeTarget, type Tool } from './meter';
import { loadBoard, saveBoard } from './save';
import { all, isEmpty, NOTHING, only, prune, type Selection } from './selection';
import { NOT_WORKING, onBoard, takeUp, type Work, type Working } from './working';
import { BoardSim } from '../sim';
import type { ModuleSource } from '@bench/engine';
import type { CodeFor } from '../sim';
import { SHARED_PROGRAM } from '../program/source';
import { WorkerTransport } from '../program/transport';
import { useHistory } from './useHistory';
import type { HistoryStore } from './history';
import { allowedClip, circuitIds as circuitIdsOf, clipCentre, clipOf, isClipEmpty, notOn, nudgeAll, pasteAt as pasteClipAt, placePart, removeAll, turnAll, type Copied } from './edits';
import { boardMayTake } from './keys';
import type { Props } from '../kinds/kind';
import { rememberPart } from './recentParts';
import { ALL_BOARD_KINDS, soldered, type BoardKind, type Rect } from '../layout/boards';
import {
  addCircuitBoard,
  addTrack,
  isOver,
  layoutOf,
  moveCircuitBoards,
  raiseCircuitBoards,
  removeCircuitBoards,
  removeTracks,
  toggleCut,
  turnCircuitBoard,
  type Track,
} from '../layout/doc';
import { solderAll, solderLine, toggleJoint } from '../layout/solder';
import { mounts } from '../layout/footprints';
import { moveOnto } from '../layout/mount';
import { resizeCircuitBoard } from '../layout/resize';
import { hasTwoEnds, switchWires } from './ends';
import { MM_PER_UNIT } from '../three/board/scale';
import { plugIn, unplug } from '../kinds/usb/plug';

/**
 * One board being built: its document and undo history, the live circuit, and
 * what's selected. Every window (board, parts, inspector, graph, lesson) reads
 * the same session, so they all stay in step however they're arranged.
 */
export interface Session {
  readonly board: Board;
  readonly sim: BoardSim;
  /** The parts this board may use: everything in Build, what the lesson has unlocked in a lesson. */
  readonly parts: readonly PartKind[];
  /** The kinds of circuit board that may be drawn on it: all of them in Build, a lesson's own (often none) in a lesson. */
  readonly boards: readonly BoardKind[];
  readonly selection: Selection;
  readonly select: (selection: Selection) => void;
  /**
   * What you're working on: the ESP32 whose program the Code window and the Serial Monitor show, and the part whose
   * source the Code window shows. What you last asked for, whatever is picked on the board since (working.ts).
   */
  readonly working: { readonly chip: PlacedPart | undefined; readonly part: PlacedPart | undefined };
  /** Takes a part up to work on, for its program or its source: Edit program, Edit source, a window's own tabs. */
  readonly workOn: (id: string, as: Work) => void;
  /** A part being carried in from the parts box, drawn where it would land. */
  readonly ghost: { readonly kind: PartKind; readonly at: Point } | undefined;
  readonly canvas: RefObject<CanvasApi | null>;
  /**
   * The board's undo history itself: a change committed to it lands at once, on the latest board, as one undo step.
   * For Claude's commands (control/), which make their changes the way the board's own buttons do.
   */
  readonly history: HistoryStore<Board>;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undo: () => void;
  readonly redo: () => void;

  /**
   * The parts box: carrying a part over the screen, dropping it, or giving up. `props` are the settings it comes with
   * (a resistor found as "1k"), the kind's own if left out.
   */
  readonly carry: (kind: PartKind, clientX: number, clientY: number) => void;
  readonly drop: (kind: PartKind, clientX: number, clientY: number, dragged: boolean, props?: Props) => void;
  readonly cancelCarry: () => void;
  /** Puts a new part at a board point (from the right-click menu), and selects it. */
  readonly addPart: (kind: PartKind, at: Point, props?: Props) => void;
  /**
   * Puts a new part where the pointer is, if that's over the board (the Add part picker, opened from the keyboard),
   * or in the middle of the view; the nearest free spot to either. Selects it.
   */
  readonly addNear: (kind: PartKind, props: Props, pointer: Point | undefined) => void;

  /** The kind of circuit board a drag on the board draws, once one's chosen; undefined, a drag moves things. */
  readonly drawing: BoardKind | undefined;
  /** Chooses the kind of board to draw (and shows the Layout), or stops drawing. */
  readonly drawBoard: (kind: BoardKind | undefined) => void;
  /** Puts down a board of the kind being drawn, filling the rectangle drawn, picks it, and stops drawing. */
  readonly addCircuitBoard: (kind: BoardKind, drawn: Rect) => void;
  /** Turns a circuit board some quarter turns clockwise, with what's on it, in one undo step: the 3D view's turn ring. */
  readonly turnCircuitBoard: (id: string, turns: number) => void;
  /** Raises circuit boards by some millimetres (lowers them, if negative), in one undo step: seen in 3D. */
  readonly raiseCircuitBoards: (ids: readonly string[], mm: number) => void;
  /** Resizes a circuit board to a rectangle (from layout/resize.ts resizedRect), in one undo step. */
  readonly resizeCircuitBoard: (id: string, rect: Rect) => void;
  /** Takes circuit boards (or PCB tracks) away, in one undo step. */
  readonly removeCircuitBoards: (ids: readonly string[]) => void;
  /** The PCB a drag from a pad draws a track on, while that's on; and how wide the tracks drawn are, mm. */
  readonly tracing: string | undefined;
  readonly setTracing: (id: string | undefined) => void;
  readonly trackWidth: number;
  readonly setTrackWidth: (mm: number) => void;
  readonly addTrack: (pcb: string, track: Omit<Track, 'id'>) => void;
  /** The stripboard whose strips a click on a hole cuts (or joins again), while that's on. */
  readonly cutting: string | undefined;
  readonly setCutting: (id: string | undefined) => void;
  readonly toggleCut: (board: string, hole: string) => void;
  /**
   * Whether the soldering iron's in hand (taken from its stand, or J; put back by its stand, J or Esc): a touch on a
   * stripboard's or perfboard's hole solders it, or takes its solder off; drawn across holes, it runs a line of solder
   * along them (layout/solder.ts).
   */
  readonly soldering: boolean;
  readonly setSoldering: (held: boolean) => void;
  /**
   * Whether the soldering iron's out on the board, in its stand by the meter's sockets (in Build): put away, it isn't
   * drawn. Remembered from one visit to the next.
   */
  readonly ironShown: boolean;
  readonly setIronShown: (shown: boolean) => void;
  readonly toggleJoint: (board: string, hole: string) => void;
  /** A line of solder run along neighbouring holes of a board: each soldered, each joined to the one before. */
  readonly solderLine: (board: string, holes: readonly string[]) => void;
  /** Solders every leg and wire's end in a hole not yet soldered, on every board that takes solder. */
  readonly solderAll: () => void;

  /**
   * Moves parts by whole grid steps; one that goes into a board, by exactly `raw`, onto a board if it fits there. And
   * the circuit boards `boards` by `raw` (each corner on the half-pitch grid), with everything on them: one undo step.
   */
  readonly moveParts: (ids: readonly string[], dx: number, dy: number, raw?: Point, boards?: readonly string[]) => void;
  /** Runs a wire between two landings: pins, or points along wires (each gets a junction). */
  readonly connect: (a: Landing, b: Landing) => void;
  /** Turns the given parts, or everything selected (circuit boards too, each about its middle). */
  readonly rotate: (ids?: readonly string[]) => void;
  /** Switches the wires at the ends of the selected two-pinned parts (builder/ends.ts), in one undo step: key S. */
  readonly switchWires: () => void;
  /** Turns one part to face a given way, in one undo step: the 3D view's turn ring. */
  readonly turnTo: (id: string, rotation: Rotation) => void;
  /** Raises parts off the table by some millimetres (lowers them, if negative), in one undo step: seen in 3D. */
  readonly raise: (ids: readonly string[], mm: number) => void;
  /** Bends a wire, as it's drawn in 2D or in 3D, through board points, or (undefined) tidies it back to its clean route there. */
  readonly bendWire: (id: string, path: readonly Point[] | undefined, view: BendView) => void;
  readonly setProp: (id: string, key: string, value: string | number) => void;
  /** Gives a part your own name for it; a blank name takes it away. */
  readonly namePart: (id: string, name: string) => void;
  /** Removes everything selected, in one undo step. */
  readonly remove: () => void;
  readonly duplicate: () => void;
  readonly copy: () => void;
  readonly canPaste: boolean;
  /** Pastes what was copied: at a board point, or just beside where it came from. */
  readonly paste: (at?: Point) => void;
  readonly selectAll: () => void;
  /** Swaps a burnt part for a fresh one. */
  readonly replace: (id: string) => void;
  readonly clear: () => void;

  /** Slides a slide switch to its other side: an edit to the board, so it's saved and can be undone. */
  readonly flip: (id: string) => void;
  /** A finger (or the mouse) pressing a push button down, or letting it go. */
  readonly press: (id: string, down: boolean) => void;
  /** A thumbstick pushed to (x, y), each −1 to 1; (0, 0) lets it go. */
  readonly stick: (id: string, x: number, y: number) => void;
  /** Push buttons kept held down from the menu or the Inspector, so more than one can be down with a mouse. */
  readonly holds: ReadonlySet<string>;
  readonly setHold: (id: string, held: boolean) => void;
  /** Plugs a power bank into a USB-C socket, one way up or the other (no socket takes it out): one undo step. */
  readonly plug: (bank: string, socket: string | undefined, flipped: boolean) => void;

  /** The multimeter: its mode and where its leads are. */
  readonly meter: MeterState;
  readonly setMeterMode: (mode: MeterMode) => void;
  /** Puts a lead on a pin or a wire, or back in its socket (undefined). */
  readonly placeLead: (tool: Tool, target: ProbeTarget | undefined) => void;
  readonly stowLeads: () => void;
  /** Guess before measuring: the meter hides each new reading until you've guessed. */
  readonly guessFirst: boolean;
  readonly setGuessFirst: (on: boolean) => void;
  readonly guesses: Readonly<Partial<Record<string, GuessRecord>>>;
  readonly reveal: (key: string, record: GuessRecord) => void;
  readonly forget: (key: string) => void;
}

/** A guess at a reading, and what the meter then showed. */
export interface GuessRecord {
  readonly guess: number | undefined;
  readonly actual: number;
}

const GUESS_KEY = 'bench.guessFirst';
const TOOLS: readonly Tool[] = ['red', 'black', 'clamp'];

function storedGuessFirst(): boolean {
  try {
    return window.localStorage.getItem(GUESS_KEY) !== 'off';
  } catch {
    return true;
  }
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = use(SessionContext);
  if (!session) throw new Error('useSession() needs a SessionContext above it');
  return session;
}

/** Longest step taken in one frame, so a backgrounded tab doesn't leap ahead. */
const MAX_DT = 0.05;
/**
 * The most of a frame that goes on moving the circuit on, ms: about half of the 16 ms a frame has, the rest being
 * for drawing it. A board that needs more runs in slow motion (see BoardSim.frameBudget) and says so.
 */
const SIM_MS = 8;
/** How far a duplicate or a pasted copy lands from the last one: two grid squares down and right. */
const COPY_OFFSET = 2 * GRID;

const ARROWS: Readonly<Partial<Record<string, Point>>> = {
  arrowleft: { x: -GRID, y: 0 },
  arrowright: { x: GRID, y: 0 },
  arrowup: { x: 0, y: -GRID },
  arrowdown: { x: 0, y: GRID },
};

/** What was last copied, kept across modes and lessons; `pastes` counts the copies made, to stagger them. */
let clipboard: { clip: Copied; pastes: number } | undefined;


/** True while the user has text selected on the page (an error message, say), so Ctrl+C copies that instead. */
const textSelected = () => (window.getSelection()?.toString() ?? '') !== '';

/** Where a session's board comes from and goes to, and how its parts and programs run. */
export interface SessionSource {
  /** The board to start from, if there's one saved. */
  readonly load: () => Board | undefined;
  /** Called with the board after every change. */
  readonly save: (board: Board) => void;
  /** Which code each part runs: Bench's bundled code unless given. */
  readonly codeFor?: CodeFor;
  /** Each ESP32's program, as text, by the chip's part id. */
  readonly programFor?: (id: string) => ModuleSource;
  /** Parts were copied (duplicated or pasted): new part id by the id of the part it's a copy of. */
  readonly copied?: (renamed: ReadonlyMap<string, string>) => void;
}

/** A board kept in this browser's storage, under `key`: a lesson's. */
export const storedBoard = (key: string): Pick<SessionSource, 'load' | 'save'> => ({
  load: () => loadBoard(key),
  save: (board) => {
    saveBoard(key, board);
  },
});

/**
 * Creates a session: loads the board from `source`, keeps the live circuit in step with it, runs it in real time,
 * saves every change, and handles the board's keyboard shortcuts.
 */
const IRON_KEY = 'bench.iron';

/** Whether the soldering iron was left out on the board (it is, the first time). */
function readIronShown(): boolean {
  try {
    return window.localStorage.getItem(IRON_KEY) !== 'away';
  } catch {
    return true;
  }
}

function saveIronShown(shown: boolean): void {
  try {
    window.localStorage.setItem(IRON_KEY, shown ? 'out' : 'away');
  } catch {
    // Private windows can refuse storage: it's out again next time.
  }
}

export function useSessionState(source: SessionSource, parts: readonly PartKind[], boards: readonly BoardKind[] = ALL_BOARD_KINDS): Session {
  // The soldering iron is for boards that are soldered: none of those here, no iron.
  const solders = boards.some(soldered);
  const history = useHistory(() => source.load() ?? EMPTY_BOARD);
  const board = history.present;
  // An ESP32's program runs in a worker, so a loop that never ends can be stopped instead of freezing the page.
  // The latest source: a lesson makes a new one each time it draws, with the same storage behind it.
  const latest = useRef(source);
  useEffect(() => {
    latest.current = source;
  });
  const [sim] = useState(() => {
    const made = new BoardSim((_chip, _id, program) => new WorkerTransport(program), source.codeFor, source.programFor ?? (() => SHARED_PROGRAM));
    made.frameBudget = SIM_MS;
    return made;
  });

  // New code for the parts: those whose code changed are rebuilt with it.
  const { codeFor, programFor } = source;
  useEffect(() => {
    if (codeFor) sim.setCode(codeFor);
  }, [sim, codeFor]);
  // A program that changed starts again from the top, on its chip only.
  useEffect(() => {
    if (programFor) sim.setPrograms(programFor);
  }, [sim, programFor]);
  const [picked, select] = useState<Selection>(NOTHING);
  const selection = prune(board, picked); // undo can take selected things away
  // What you're working on (working.ts): changed by asking, never by what's picked.
  const [working, keep] = useState<Working>(NOT_WORKING);
  const [ghost, setGhost] = useState<Session['ghost']>(undefined);
  const [canPaste, setCanPaste] = useState(clipboard !== undefined);
  const [meter, setMeter] = useState<MeterState>(METER_START);
  const [guessFirst, setGuessFirst] = useState(storedGuessFirst);
  const [guesses, setGuesses] = useState<Session['guesses']>({});
  const [holds, setHolds] = useState<ReadonlySet<string>>(new Set());
  // A held button that's left the board (deleted, or undone away) is let go: if it comes back, it comes back up.
  const strayHolds = [...holds].filter((id) => !board.parts.some((p) => p.id === id));
  if (strayHolds.length > 0) setHolds(new Set([...holds].filter((id) => !strayHolds.includes(id))));
  const canvas = useRef<CanvasApi>(null);
  const [drawing, setDrawing] = useState<BoardKind | undefined>(undefined);
  const [cutting, setCuttingOnly] = useState<string | undefined>(undefined);
  const [tracing, setTracing] = useState<string | undefined>(undefined);
  const [trackWidth, setTrackWidth] = useState(0.5);
  const [soldering, setSolderingOnly] = useState(false);
  const [ironShown, setIronShownOnly] = useState(readIronShown);
  // One tool in hand at a time: the iron, the cutter, the track pen, drawing a board.
  const setCutting = (id: string | undefined) => {
    setCuttingOnly(id);
    if (id !== undefined) setSolderingOnly(false);
  };
  const setIronShown = (shown: boolean) => {
    setIronShownOnly(shown);
    saveIronShown(shown);
    if (!shown) setSolderingOnly(false);
  };
  const setSoldering = (held: boolean) => {
    setSolderingOnly(held && solders);
    // Picked up while it was put away (J): it's out again.
    if (held && solders && !ironShown) setIronShown(true);
    if (held) {
      setCuttingOnly(undefined);
      setTracing(undefined);
      setDrawing(undefined);
    }
  };

  // The circuit follows the board, and the board is saved as it changes.
  useEffect(() => {
    sim.sync(board);
    latest.current.save(board);
  }, [sim, board]);

  // Real time: one step per animation frame, whichever windows are showing.
  useEffect(() => {
    let request = 0;
    let last: number | undefined;
    const tick = (now: number) => {
      const dt = last === undefined ? 0 : Math.min((now - last) / 1000, MAX_DT);
      last = now;
      sim.step(dt);
      request = requestAnimationFrame(tick);
    };
    request = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(request);
    };
  }, [sim]);

  // Put down over a circuit board, a part that goes into one goes into its holes; just taken from the parts box, it
  // may be turned to fit, as you'd turn it putting it in (edits.ts placePart).
  const place = (kind: PartKind, at: Point, props: Props = CATALOG[kind].defaults) => {
    let id: string | undefined;
    history.commit((b) => {
      const placed = placePart(b, kind, at, props);
      id = placed.id;
      return placed.board;
    });
    if (id !== undefined) select(only('part', id));
    rememberPart({ kind, props });
  };

  /** The circuit boards among these ids (not the PCB tracks). */
  const circuitIds = (ids: readonly string[]) => circuitIdsOf(board, ids);

  const twoEnded = (id: string) => {
    const part = board.parts.find((p) => p.id === id);
    return part !== undefined && hasTwoEnds(part.kind);
  };
  const switchSelected = () => {
    history.commit((b) => switchWires(b, selection.parts));
  };

  const removeThese = (picked: Selection) => {
    if (isEmpty(picked)) return;
    history.commit((b) => removeAll(b, picked));
    select(NOTHING);
  };
  const remove = () => {
    removeThese(selection);
  };
  // The Delete key while tracks are being drawn on a PCB takes away what's picked on it (a track), never the PCB itself:
  // it's still picked from turning the track tool on, and a key pressed for a track mustn't take the whole board.
  const removeByKey = () => {
    removeThese(tracing === undefined ? selection : { ...selection, boards: selection.boards.filter((id) => id !== tracing) });
  };

  const rotate = (ids: readonly string[] = selection.parts, boards: readonly string[] = ids === selection.parts ? circuitIds(selection.boards) : []) => {
    history.commit((b) => turnAll(b, ids, boards));
  };

  // A circuit board, and a part on one, moves one hole; the rest a grid step.
  const nudge = (step: Point) => {
    const picked = selection;
    history.commit((b) => nudgeAll(b, picked, step), `nudge:${[...picked.parts, ...circuitIds(picked.boards)].join(',')}`);
  };

  /** What's selected, as a clip: its parts and the wires among them, and its circuit boards with what's on them. */
  const clipOfSelection = (): Copied => clipOf(board, selection);

  /** Pastes `clip` shifted by (dx, dy), and selects the copy (as the originals were: a board with what's on it). */
  const pasteAt = (clip: Copied, dx: number, dy: number) => {
    const usable = allowedClip(clip, parts, boards);
    if (isClipEmpty(usable)) return;
    let made: ReturnType<typeof pasteClipAt> | undefined;
    history.commit((b) => {
      made = pasteClipAt(b, usable, dx, dy);
      return made.board;
    });
    if (!made) return;
    select(made.selection);
    latest.current.copied?.(made.renamed);
  };

  const copy = () => {
    const clip = clipOfSelection();
    if (isClipEmpty(clip)) return;
    clipboard = { clip, pastes: 0 };
    setCanPaste(true);
  };

  const paste = (at?: Point) => {
    if (!clipboard) return;
    const usable = allowedClip(clipboard.clip, parts, boards);
    if (isClipEmpty(usable)) return;
    if (at) {
      const centre = clipCentre(usable);
      pasteAt(usable, snap(at.x) - centre.x, snap(at.y) - centre.y);
      return;
    }
    clipboard.pastes += 1;
    pasteAt(usable, clipboard.pastes * COPY_OFFSET, clipboard.pastes * COPY_OFFSET);
  };

  const duplicate = () => {
    const clip = clipOfSelection();
    if (isClipEmpty(clip)) return;
    pasteAt(clip, COPY_OFFSET, COPY_OFFSET);
  };

  const selectAll = () => {
    select(all(board));
  };

  // Circuit boards and PCB tracks: whichever of them these are.
  const removeBoards = (ids: readonly string[]) => {
    history.commit((b) => removeTracks(removeCircuitBoards(b, ids), ids));
    select(NOTHING);
  };

  // Shortcuts for the board, wherever focus is (except while typing, or inside a menu).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (!boardMayTake(event)) return;

      if (event.ctrlKey || event.metaKey) {
        if (key === 'z' && !event.shiftKey) history.undo();
        else if ((key === 'z' && event.shiftKey) || key === 'y') history.redo();
        else if (key === 'a') selectAll();
        else if (key === 'c' && !textSelected()) copy();
        else if (key === 'v') paste();
        else if (key === 'd') duplicate();
        else return;
        event.preventDefault();
        return;
      }
      if (event.altKey) return;

      // Esc stops drawing a circuit board (or cutting its strips, or drawing tracks, or soldering) first.
      if (key === 'escape' && (drawing !== undefined || cutting !== undefined || tracing !== undefined || soldering)) {
        setDrawing(undefined);
        setCutting(undefined);
        setTracing(undefined);
        setSoldering(false);
        event.preventDefault();
        return;
      }
      // J: the soldering iron, picked up or put down.
      if (key === 'j' && solders) {
        setSoldering(!soldering);
        event.preventDefault();
        return;
      }

      const arrow = ARROWS[key];
      // Circuit boards are moved and turned as parts are (a PCB's track isn't: it goes where its pads are).
      const movable = selection.parts.length > 0 || circuitIds(selection.boards).length > 0;
      if (key === 'v') setMeter((m) => ({ ...m, mode: 'volts' }));
      else if (key === 'a') setMeter((m) => ({ ...m, mode: 'amps' }));
      else if (key === 'r' && movable) rotate();
      else if (key === 's' && selection.parts.some((id) => twoEnded(id))) switchSelected();
      else if ((key === 'delete' || key === 'backspace') && !isEmpty(selection)) removeByKey();
      else if (key === 'escape' && !isEmpty(selection)) select(NOTHING);
      else if (arrow && movable) nudge(arrow);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  });

  return {
    board,
    sim,
    parts,
    boards,
    selection,
    select,
    working: onBoard(working, board),
    workOn: (id, as) => {
      keep((now) => takeUp(now, board, id, as));
    },
    ghost,
    canvas,
    history: history.store,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    undo: history.undo,
    redo: history.redo,

    carry: (kind, clientX, clientY) => {
      const at = canvas.current?.toBoard(clientX, clientY);
      setGhost(at ? { kind, at: { x: snap(at.x), y: snap(at.y) } } : undefined);
    },
    drop: (kind, clientX, clientY, dragged, props) => {
      setGhost(undefined);
      if (dragged) {
        const at = canvas.current?.toBoard(clientX, clientY);
        if (at) place(kind, at, props);
      } else {
        place(kind, freeSpot(board, kind, canvas.current?.centre() ?? { x: 0, y: 0 }), props);
      }
    },
    cancelCarry: () => {
      setGhost(undefined);
    },
    addPart: (kind, at, props) => {
      if (parts.includes(kind)) place(kind, at, props);
    },
    addNear: (kind, props, pointer) => {
      if (!parts.includes(kind)) return;
      const over = pointer && canvas.current?.toBoard(pointer.x, pointer.y);
      // Over a circuit board, a part that goes into one goes where the pointer is (into the holes there); anywhere
      // else, to the nearest spot clear of the other parts.
      const onCircuitBoard = over !== undefined && mounts(kind) && layoutOf(board).boards.some((doc) => isOver(doc, { x: over.x * MM_PER_UNIT, y: over.y * MM_PER_UNIT }));
      place(kind, onCircuitBoard ? over : freeSpot(board, kind, over ?? canvas.current?.centre() ?? { x: 0, y: 0 }), props);
    },

    drawing,
    drawBoard: (kind) => {
      setDrawing(kind);
      if (kind !== undefined) setSolderingOnly(false);
      // Drawing, nothing else is picked: the next drag on the board draws.
      if (kind !== undefined) select(NOTHING);
    },
    addCircuitBoard: (kind, drawn) => {
      let id: string | undefined;
      history.commit((b) => {
        const added = addCircuitBoard(b, kind, drawn);
        id = added.id;
        return added.board;
      });
      if (id !== undefined) select(only('board', id));
      setDrawing(undefined);
    },
    removeCircuitBoards: removeBoards,
    switchWires: switchSelected,
    turnCircuitBoard: (id, turns) => {
      history.commit((b) => turnCircuitBoard(b, id, turns));
    },
    raiseCircuitBoards: (ids, mm) => {
      history.commit((b) => raiseCircuitBoards(b, ids, mm));
    },
    resizeCircuitBoard: (id, rect) => {
      history.commit((b) => resizeCircuitBoard(b, id, rect));
    },
    tracing,
    setTracing: (id) => {
      setTracing(id);
      if (id !== undefined) setSolderingOnly(false);
    },
    trackWidth,
    setTrackWidth,
    addTrack: (pcb, track) => {
      history.commit((b) => addTrack(b, pcb, track).board);
    },
    cutting,
    setCutting,
    toggleCut: (id, hole) => {
      history.commit((b) => toggleCut(b, id, hole));
    },
    soldering,
    setSoldering,
    ironShown: ironShown && solders,
    setIronShown,
    solderLine: (id, holes) => {
      history.commit((b) => solderLine(b, id, holes));
    },
    toggleJoint: (id, hole) => {
      history.commit((b) => toggleJoint(b, id, hole));
    },
    solderAll: () => {
      history.commit((b) => solderAll(b));
    },

    moveParts: (ids, dx, dy, raw, boards = []) => {
      // The circuit boards first, with what's on them; then the other parts.
      history.commit((b) => {
        const own = notOn(b, ids, boards);
        const carried = raw && boards.length > 0 ? moveCircuitBoards(b, boards, raw.x * MM_PER_UNIT, raw.y * MM_PER_UNIT) : b;
        if (own.length === 0) return carried;
        return raw ? moveOnto(carried, own, { x: dx, y: dy }, raw) : moveParts(carried, own, dx, dy);
      });
    },
    connect: (a, b) => {
      let result: ReturnType<typeof connect> | undefined;
      history.commit((current) => {
        result = connect(current, a, b);
        return result.board;
      });
      // A lead on a wire that was just cut stays where it was, on whichever half that now is.
      const splits = result?.splits ?? [];
      if (splits.length > 0) {
        setMeter((m) => {
          const leads: Partial<Record<Tool, ProbeTarget>> = {};
          for (const tool of TOOLS) {
            const target = m.leads[tool];
            if (target) leads[tool] = afterSplits(target, splits);
          }
          return { ...m, leads };
        });
      }
    },
    rotate,
    turnTo: (id, rotation) => {
      history.commit((b) => turnPartTo(b, id, rotation));
    },
    raise: (ids, mm) => {
      history.commit((b) => raiseParts(b, ids, mm));
    },
    bendWire: (id, path, view) => {
      history.commit((b) => setWirePath(b, id, path, view));
    },
    setProp: (id, key, value) => {
      history.commit((b) => setProp(b, id, key, value), `prop:${id}:${key}`);
    },
    namePart: (id, name) => {
      // Typing a name is one change to undo, not one a letter.
      history.commit((b) => namePart(b, id, name), `name:${id}`);
    },
    remove,
    duplicate,
    copy,
    canPaste,
    paste,
    selectAll,
    replace: (id) => {
      sim.replace(id);
    },
    flip: (id) => {
      history.commit((b) => {
        const side = b.parts.find((p) => p.id === id)?.props.side;
        return side === undefined ? b : setProp(b, id, 'side', side === 'b' ? 'a' : 'b');
      });
    },
    press: (id, down) => {
      sim.press(id, down || holds.has(id)); // letting go of one that's held from the menu leaves it held
    },
    stick: (id, x, y) => {
      sim.stick(id, x, y);
    },
    holds,
    setHold: (id, held) => {
      const next = new Set(holds);
      if (held) next.add(id);
      else next.delete(id);
      setHolds(next);
      sim.press(id, held);
    },
    plug: (bank, socket, flipped) => {
      history.commit((b) => (socket === undefined ? unplug(b, bank) : plugIn(b, bank, socket, flipped)));
    },
    clear: () => {
      history.commit(() => EMPTY_BOARD);
      select(NOTHING);
    },

    meter,
    setMeterMode: (mode) => {
      setMeter((m) => ({ ...m, mode }));
    },
    placeLead: (tool, target) => {
      setMeter((m) => ({ ...m, leads: { ...m.leads, [tool]: target } }));
    },
    stowLeads: () => {
      setMeter((m) => ({ ...m, leads: {} }));
    },
    guessFirst,
    setGuessFirst: (on) => {
      setGuessFirst(on);
      try {
        window.localStorage.setItem(GUESS_KEY, on ? 'on' : 'off');
      } catch {
        // Private windows can refuse storage; the setting just won't stick.
      }
    },
    guesses,
    reveal: (key, record) => {
      setGuesses((current) => ({ ...current, [key]: record }));
    },
    forget: (key) => {
      setGuesses((current) => Object.fromEntries(Object.entries(current).filter(([k]) => k !== key)));
    },
  };
}
