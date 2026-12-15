import { RED_LED } from '@bench/engine';
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { Burst, ReplaceButton } from './marks';
import { netOfWire } from './net';
import { boardTop, describe, fitBoard, hasHoles, holesOn, rectBetween, stackOnChassis, standOnWheels, type BoardKind, type Placed, type Rect, type TableHole } from '../layout/boards';
import { CircuitBoards, type PadShown, type SolderSpot } from '../layout/BoardViews';
import { footprintOfPart } from '../layout/footprints';
import { PAD_DIAMETER } from '../layout/islands';
import { legsOutOfHoles, moveOnto, PCB_GRID } from '../layout/mount';
import { FootprintView } from '../layout/FootprintView';
import { cablePath, cablesOf, cableWires } from '../kinds/usb/cable';
import { UsbCable } from '../kinds/usb/CableView';
import { HoleTip } from '../layout/HoleTip';
import { PITCH } from '../layout/breadboard';
import { RESIZE_HANDLE, RESIZE_HANDLES, resizeCircuitBoard, resizedRect, type Edge } from '../layout/resize';
import { ResizeHandles } from '../layout/ResizeHandles';
import { HOLE_REACH, holeAt, isOver, layoutOf, moveCircuitBoards, raiseCircuitBoards, SMALLEST_DRAWN, snapMm, trackPath, turnCircuitBoard, type CircuitBoardDoc, type Track } from '../layout/doc';
import { holesBetween, isSoldered, jointsShown, takenHoles, takesSolder } from '../layout/solder';
import { useCamera } from '../components/useCamera';
import { flowSpeed, ledGlow } from '../flow';
import { HeatLayer } from '../heat/HeatLayer';
import { HEAT_TABLE } from '../heat/palette';
import type { Lens } from './lens';
import { formatSI } from '../format';
import type { Point } from '../geometry';
import {
  cleanRaised,
  netsOf,
  partTitle,
  raiseParts,
  samePin,
  setWirePath,
  turnPartTo,
  type BendView,
  type Board,
  type Landing,
  type PartKind,
  type PinRef,
  type PlacedPart,
  type Rotation,
  type WireDoc,
  isPoint,
  type HoleLanding,
} from './board';
import { doublePresses } from './doublePress';
import { boardMayTake } from './keys';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import { boxOf, CATALOG, GRID, mountedFootprint, pinAt, snap } from './catalog';
import { boardRoutesWithin, draftRoute } from './detour';
import { capTravel } from '../kinds/joystick/model';
import { VIEWS } from '../kinds/views';
import { turnOf } from '../kinds/knob/model';
import { liveTarget, measure, type MeterState, type ProbeTarget, type Tool } from './meter';
import {
  boardBounds,
  boxBetween,
  inBox,
  labelSpot,
  nearestOnRoute,
  partBox,
  pinFacing,
  pinNear,
  pinsOf,
  pointAlong,
  roundedPath,
  tapPoint,
} from './route';
import { includes, NOTHING, only, size, toggle, union, type Selection } from './selection';
import { pinKey, type BoardSim, type BoardSnapshot, type PartReading } from '../sim';
import { PartSymbol } from './symbols';
import type { TableView } from './tableView';
import { apply, boardInView, boardToScreen, inverse, scaleAt as scaleIn, tableTransform, type Box, type FlatView, type Size } from './homography';
import type { Picked, TableCamera } from './tilt';
import { LedLight } from '../kinds/led/symbol';

/** A part held down while pressed (a push button, a motor's shaft), rather than dragged. */
const holdable = (part: PlacedPart | undefined) => part !== undefined && CATALOG[part.kind].press !== undefined;

/** What the page needs from the canvas: dropping parts carried in from the palette, and the view. */
export interface CanvasApi {
  /** The board point under a screen point, or undefined when it's outside the canvas. */
  toBoard(clientX: number, clientY: number): Point | undefined;
  /** The board point in the middle of the view. */
  centre(): Point;
  /** Frames every part. */
  fit(): void;
  /** Glides the view to these parts, with room round them to see what they're wired to. */
  show(ids: readonly string[]): void;
  /** Back to 100%: one drawing unit to one pixel. */
  actualSize(): void;
  /** The 2D view as it stands, and the canvas's size on the page: where the 3D view starts from. */
  view(): FlatView;
  size(): Size;
  /** Puts the 2D view somewhere, at once: where the 3D view left off. */
  jumpTo(view: FlatView): void;
  /**
   * Where a board point (or a point `height` drawing units above it, in 3D) is on the page, in the page's pixels;
   * undefined when it's behind the 3D camera, or the canvas isn't there. For Claude's hand (control/hand).
   */
  toScreen(point: Point, height?: number): Point | undefined;
}

/**
 * Circuit boards with the solder of those from before the iron given as it's seen: `seen`, "c12=1:2,3:4 c15=..." (a
 * board's id, and its holes with something in them).
 */
function withSolderShown(boards: readonly CircuitBoardDoc[], seen: string): readonly CircuitBoardDoc[] {
  if (seen === '') return boards;
  const joints = new Map(
    seen.split(' ').map((one) => {
      const [id, holes] = one.split('=');
      return [id, holes === '' ? [] : holes.split(',')] as const;
    }),
  );
  return boards.map((doc) => {
    const shown = joints.get(doc.id);
    return shown ? { ...doc, joints: shown } : doc;
  });
}

/** The board as it's drawn, for the 3D parts standing on it: a part being dragged or turned is where it would land. */
export interface Shown {
  readonly parts: readonly PlacedPart[];
  /** The circuit boards, as drawn: where they'd land, while they're dragged, turned or raised. */
  readonly circuitBoards: readonly CircuitBoardDoc[];
  /** The part whose 3D model is under the pointer. */
  readonly hovered: string | undefined;
  /** Parts being dragged or turned: held up off the table. */
  readonly held: readonly string[];
  /** The part with a handle above its model to raise and lower it: the one selected. */
  readonly lifter: string | undefined;
  /** The wires, as drawn: each a jumper in 3D, from pin to pin. */
  readonly wires: readonly WireDoc[];
  readonly selectedWires: readonly string[];
  /**
   * W held over the board: the wires there when it went down, stepped aside (out of sight in 3D) so the holes under them
   * can be pressed. A wire made while it's held isn't one of them.
   */
  readonly wiresAside: ReadonlySet<string> | undefined;
  /** Whether the 2D drawing is shown under the models (then every model pin gets a stem down to its pin on it). */
  readonly trace: boolean;
  /** The parts whose pins show as points to wire from: every part's, while a wire is being drawn. */
  readonly pads: readonly string[] | 'all';
  /** A wire being drawn in 3D: from this pin (or hole) to that one, or to where the pointer is on the table. */
  readonly draft:
    | {
        /** Where it starts: a pin, or (a hole in a circuit board's top) a spot, drawing units, `up` above the table. */
        readonly from: PinRef | undefined;
        readonly fromSpot?: { readonly x: number; readonly y: number; readonly up: number };
        /** Where it would land: a pin, or a hole's spot; else the pointer, on the table. */
        readonly to: PinRef | undefined;
        readonly toSpot?: { readonly x: number; readonly y: number; readonly up: number };
        readonly at: Point;
      }
    | undefined;
  /**
   * With the board looked through (x-ray): the piece of a part's model the pointer is on, and where the pointer was
   * when it came onto it (pixels from the canvas's corner). Its card goes beside the pointer.
   */
  readonly pointed: { readonly part: string; readonly piece: string; readonly at: Point } | undefined;
}

/**
 * What's under the pointer in 3D while a part is in focus: that part's model, or nothing. Not its pins, which aren't
 * for wiring from then, and not a wire or the raise handle.
 */
function onlyFocused(under: Picked | undefined, focus: string): Picked | undefined {
  if (under?.part !== focus || under.wire !== undefined || under.handle !== undefined) return undefined;
  return { ...under, pin: undefined };
}

/** What a right-click landed on. */
/** What a right-click landed on: a part, a wire, a circuit board (or a PCB's track), or the empty board. */
export type MenuTarget = { readonly kind: 'part' | 'wire' | 'circuit'; readonly id: string } | { readonly kind: 'board' };

interface BoardCanvasProps {
  readonly ref: Ref<CanvasApi>;
  readonly board: Board;
  readonly sim: BoardSim;
  readonly selection: Selection;
  readonly onSelect: (selection: Selection) => void;
  /**
   * Parts dragged: by whole grid steps, and by exactly how far (a part over a circuit board goes into its holes); and
   * the circuit boards dragged with them, by exactly how far. Once, when the drag ends.
   */
  readonly onMove: (ids: readonly string[], dx: number, dy: number, raw?: Point, boards?: readonly string[]) => void;
  /** A new wire between two landings: pins, or points along wires (which get a junction). */
  readonly onConnect: (a: Landing, b: Landing) => void;
  readonly onReplace: (id: string) => void;
  /** A click on a slide switch's lever. */
  readonly onFlip: (id: string) => void;
  /** A push button's cap pressed down (true) or let go (false). */
  readonly onPress: (id: string, down: boolean) => void;
  /** Turns a knob to `turn`, 0 to 1. A whole drag is one undo step. */
  readonly onTurn: (id: string, turn: number) => void;
  /** Pushes a thumbstick to (x, y), each −1 to 1, for as long as it's dragged; (0, 0) lets it go. Not an edit. */
  readonly onStick: (id: string, x: number, y: number) => void;
  /** Turns a part to face a given way: the 3D view's turn ring, once it's let go. */
  readonly onRotate: (id: string, rotation: Rotation) => void;
  /** Raises parts off the table by some millimetres, or lowers them: the 3D view's raise handle, or PgUp and PgDn. */
  readonly onRaise: (ids: readonly string[], mm: number) => void;
  /** Bends a wire, in the view it's seen in, through board points, once its handle's let go (or a bend's taken out). */
  readonly onBend: (id: string, path: readonly Point[] | undefined, view: BendView) => void;
  /** A right-click: what it landed on, where on screen, and where on the board. */
  readonly onMenu: (target: MenuTarget, clientX: number, clientY: number, at: Point) => void;
  /** A part being carried in from the palette. */
  readonly ghost: { readonly kind: PartKind; readonly at: Point } | undefined;
  /** The multimeter's leads, drawn on the board and dragged from their sockets at its bottom-left. */
  readonly meter: MeterState;
  readonly onLead: (tool: Tool, target: ProbeTarget | undefined) => void;
  /** True while a reading should stay hidden until it's been guessed. */
  readonly hideReading: (key: string) => boolean;
  /**
   * The 3D view's camera, while the board is a table in 3D (docs/3d.md): the board tilts itself to match it, and
   * dragging empty board, the wheel and the zoom buttons move it instead of the 2D view.
   */
  readonly tilt?: TableCamera;
  /** Drawn over the board but under the meter: the 3D parts, standing on the tilted board. It takes no pointer events. */
  readonly over?: (shown: Shown) => ReactNode;
  /**
   * In 3D, the parts whose models stand on the table. Each draws only its label and its wired pins on the table, unless
   * `trace` is on, when its symbol is shown faintly too. A part with no model keeps its symbol: there's nothing else.
   */
  readonly standing?: ReadonlySet<string>;
  readonly trace?: boolean;
  /** Looked at for heat, every part and wire is in the colour for the power it's turning into heat (heat/HeatLayer.tsx). */
  readonly lens?: Lens;
  /** A part pressed twice in a row, quickly: it wants looking at close up (Focus). `at` is where on the page. */
  readonly onFocus?: (id: string, at: Point) => void;
  /**
   * The part in focus (docs/3d.md §12), if one is. While it is, nothing else on the board answers: no other part,
   * wire or pin can be pointed at, picked, moved or wired, and the part itself stays where it is. Its own working
   * pieces still work (a knob turns, a button presses), a press on the rest of it picks the piece under the pointer,
   * and a press anywhere else moves the view.
   */
  readonly focus?: string;
  /** Told the piece of the focused part that was pressed. */
  readonly onPiece?: (piece: string | undefined) => void;
  /** Cards and hints that float over the canvas. */
  readonly children?: ReactNode;
  /** The kind of circuit board a drag draws, once one's chosen: a drag anywhere on the board draws its rectangle. */
  readonly drawing?: BoardKind;
  /** A board drawn: the rectangle, mm. */
  readonly onDrawBoard?: (kind: BoardKind, drawn: Rect) => void;
  /** A circuit board resized by its handles: its new rectangle, mm. */
  readonly onResizeBoard?: (id: string, rect: Rect) => void;
  /** A circuit board turned by its ring in 3D: by so many quarter turns, clockwise. */
  readonly onTurnBoard?: (id: string, turns: number) => void;
  /** Circuit boards raised by the handle above one in 3D (lowered, if negative), mm. */
  readonly onRaiseBoard?: (ids: readonly string[], mm: number) => void;
  /** Parts a check has found something about (layout/checks.ts): outlined. */
  readonly flagged?: ReadonlySet<string>;
  /** The PCB a drag from a pad of a part on it draws a track on, while that's on; the tracks' width, mm. */
  readonly tracing?: string;
  readonly trackWidth?: number;
  readonly onAddTrack?: (pcb: string, track: Omit<Track, 'id'>) => void;
  /** The stripboard whose strips a click on a hole cuts, while that's on. */
  readonly cutting?: string;
  readonly onToggleCut?: (board: string, hole: string) => void;
  /**
   * The soldering iron, in hand: a press on a stripboard's or perfboard's hole solders it (or takes its solder off),
   * and a drag across holes runs a line of solder along them (layout/solder.ts).
   */
  readonly soldering?: boolean;
  /** Whether the iron's out on the board, in its stand by the meter's sockets; put away, it isn't drawn. */
  readonly ironShown?: boolean;
  readonly onShowIron?: (shown: boolean) => void;
  /** The iron picked up from its stand, or put back. */
  readonly onHoldIron?: (held: boolean) => void;
  readonly onToggleJoint?: (board: string, hole: string) => void;
  readonly onSolderLine?: (board: string, holes: readonly string[]) => void;
  /** Buttons of the window's own at the start of the board's tool row, top right (Add part). */
  readonly tools?: ReactNode;
}

type Gesture =
  /** The soldering iron, pressed on a hole of a board that takes solder: the holes it's been drawn over since, in order. */
  | { readonly type: 'solder'; readonly pointer: number; readonly board: string; readonly path: readonly string[] }
  /**
   * Drawing a PCB track: from a pad (and where it is, mm) to where the pointer is, mm. Begun on a track, a press let go
   * without drawing anything picks that track (`on`).
   */
  | { readonly type: 'track'; readonly pointer: number; readonly pcb: string; readonly start: Point; readonly to: Point; readonly on?: string; readonly add: boolean }
  /** Resizing a circuit board by a handle: the edges it moves, to where the pointer is, mm. */
  | { readonly type: 'resize'; readonly pointer: number; readonly board: string; readonly edges: readonly Edge[]; readonly at: Point }
  /**
   * Drawing a circuit board: from where the drag began to where it is, board points; and where the pointer is in the
   * canvas, pixels (the board's size is shown beside it).
   */
  | { readonly type: 'draw-board'; readonly pointer: number; readonly kind: BoardKind; readonly from: Point; readonly to: Point; readonly at: Point }
  | {
      readonly type: 'move';
      /** Everything moving: the whole selection when the pressed part (or circuit board) is in it. */
      readonly ids: readonly string[];
      /** The circuit boards moving, with everything on them. */
      readonly boards: readonly string[];
      readonly pressed: string;
      /** Whether what was pressed is a circuit board (else, a part). */
      readonly pressedBoard: boolean;
      readonly pointer: number;
      readonly start: Point;
      /** How far it's moved, in whole grid steps. */
      readonly delta: Point;
      /** How far the pointer's moved, exactly: a part over a circuit board goes into the holes nearest that. */
      readonly raw: Point;
      readonly moved: boolean;
      /** A press on part of a bigger selection that ends up not moving selects just that part. */
      readonly collapse: boolean;
      /** Pressed on a slide switch's lever: a click (no drag) flips it. */
      readonly flip: boolean;
      /** The second press of a double press: let go without a drag, the part is looked at close up (Focus). */
      readonly again: boolean;
      /** How high above the board it was taken hold of (by its 3D model): it's dragged along that level, so it stays under the pointer. */
      readonly height: number;
    }
  | {
      /** A part turned by its ring in 3D: it turns in quarters as the pointer goes round it, and a click turns it one. */
      readonly type: 'spin';
      /** The part, or (with `board`) the circuit board, turning: a board's turns are counted from 0. */
      readonly part: string;
      readonly board?: boolean;
      readonly pointer: number;
      readonly from: Rotation;
      /** The pointer's angle round the part when last seen, radians, and how far it has gone round since the press. */
      readonly last: number;
      readonly swept: number;
      readonly rotation: Rotation;
      readonly moved: boolean;
    }
  | {
      /** A selected wire's bend dragged by its handle (or a new bend pulled out of the middle of a run). */
      readonly type: 'bend';
      readonly wire: string;
      readonly pointer: number;
      /** Its bends as they'd be if let go now, and which one is being dragged. */
      readonly path: readonly Point[];
      readonly index: number;
      readonly start: Point;
      readonly moved: boolean;
    }
  | {
      /** A part raised or lowered by the handle above its model, in 3D: it follows the pointer up and down. */
      readonly type: 'raise';
      /** The part, or (with `board`) the circuit board, raised. */
      readonly part: string;
      readonly board?: boolean;
      readonly pointer: number;
      /** Its height when taken hold of, and now, mm. */
      readonly from: number;
      readonly raised: number;
      /** How far above the part's height the handle was taken hold of, mm, so it doesn't jump to the pointer. */
      readonly grip: number;
      /** The pointer, in pixels from the canvas's corner: the height is written beside it. */
      readonly at: Point;
    }
  | {
      readonly type: 'wire';
      /** A pin, or a point along a wire it was pulled out of. */
      readonly from: Landing;
      /** Undefined once the button is up: the wire follows the pointer until a second click. */
      readonly pointer: number | undefined;
      readonly start: Point;
      readonly at: Point;
      readonly target: Landing | undefined;
      readonly moved: boolean;
    }
  | {
      /** A meter lead being dragged: `at` is its tip, `target` what it would touch if let go now. */
      readonly type: 'lead';
      readonly tool: Tool;
      readonly pointer: number;
      readonly offset: Point;
      readonly at: Point;
      readonly target: ProbeTarget | undefined;
    }
  | {
      /** A press on a wire: a click selects it, a drag pulls a new wire out of it. */
      readonly type: 'press-wire';
      readonly wire: string;
      readonly pointer: number;
      readonly start: Point;
    }
  | {
      /** A thumbstick's cap being pushed: it follows the pointer, and springs back when it's let go. */
      readonly type: 'stick';
      readonly part: string;
      readonly pointer: number;
      /** Where its cap was taken hold of, on the board: in 3D on the level it was held at, whichever way it's seen. */
      readonly start: Point;
      readonly height: number;
      /** How far across the board the drag goes to push it all the way: as far as its cap, so it stays under the pointer. */
      readonly travel: number;
      /** The part's turn on the board, degrees: a drag along the board's x is the stick's own right only unturned. */
      readonly rotation: number;
    }
  | {
      /** A knob's dial being turned: dragging up or right turns it clockwise, towards pin 3. */
      readonly type: 'turn';
      readonly part: string;
      readonly pointer: number;
      /** Where the press was, in screen pixels, so it turns the same at any zoom. */
      readonly startX: number;
      readonly startY: number;
      readonly from: number;
    }
  | {
      /** The 3D view's camera, dragged: turned round the board, or slid along it holding one board point. */
      readonly type: 'camera';
      readonly mode: 'orbit' | 'slide';
      readonly pointer: number;
      readonly last: Point;
      readonly grabbed: Point;
      readonly moved: boolean;
    }
  | {
      /** Two fingers on the 3D view: spread to move in, and the board point between them stays between them. */
      readonly type: 'pinch';
      readonly pointers: readonly [number, number];
      readonly apart: number;
      readonly grabbed: Point;
    }
  | {
      /**
       * A selection box, dragged out on empty board. On the 2D board its corners are board points; in 3D (`flat`) it's
       * drawn flat on the screen, over the tilted board, and its corners are canvas pixels.
       */
      readonly type: 'box';
      readonly pointer: number;
      readonly start: Point;
      readonly at: Point;
      readonly flat?: boolean;
      /** What stays selected underneath: the old selection with Shift or Ctrl held, nothing without. */
      readonly base: Selection;
      readonly moved: boolean;
    };

/**
 * What dragging empty board does. 'select' draws a selection box, and the view
 * pans with a right-drag, Space+drag or the middle button; 'pan' moves the view.
 */
const EMPTY_DRAG = 'select' as 'select' | 'pan';

const DOT_SPACING = 18;
/** How far the board's dotted background reaches from (0, 0) each way, in drawing units: further than any view. */
const PLANE = 100000;
/** Room round parts the view is taken to (from the Project list), drawing units: enough to see their wires go. */
const SHOW_MARGIN = 160;
/** How far, in screen pixels, a press can wander before it counts as a drag. */
const DRAG_SLOP = 4;
/** How close, in screen pixels, a wire end has to come to a pin to land on it… */
const PIN_REACH = 18;
/** …or to a wire to tap into it. */
const WIRE_REACH = 10;
/** How close, in screen pixels, a meter lead has to come to a pin or wire to touch it. */
const LEAD_REACH = 24;
/** The meter's sockets sit in the board's bottom-left corner, in screen pixels, whatever the zoom. */
const JACK_X: Readonly<Record<Tool, number>> = { red: 28, black: 68, clamp: 28 };
const TOOL_LABEL: Readonly<Record<Tool, string>> = { red: 'V', black: 'COM', clamp: 'A' };
const LINE_HEIGHT = 16;
/** A part on a circuit board is labelled in type this much the size of the rest's: it's drawn true size, and small. */
const ON_BOARD_TYPE = 0.5;
/** The Replace pill's size, as drawn by ReplaceButton. */
const PILL_WIDTH = 76;
const PILL_HEIGHT = 26;

function parsePin(key: string | null): PinRef | undefined {
  if (!key) return undefined;
  const dot = key.indexOf('.');
  return dot === -1 ? undefined : { part: key.slice(0, dot), pin: key.slice(dot + 1) };
}

/** How far a drag on a knob's dial goes, in screen pixels, to turn it from one end to the other. */
const TURN_PIXELS = 200;
/**
 * The least a thumbstick's cap is dragged on screen to push it all the way, pixels. Its cap goes only about 6 mm true
 * size: zoomed far out, a drag that small is too fine to push it part way, so the drag gets this much room (and the
 * cap falls behind the pointer). Any nearer, the cap stays under the pointer.
 */
const STICK_MIN_PIXELS = 12;
/**
 * How the buttons along the board's top fit its width (pixels): the 2D/3D switch at the left, the zoom at the right
 * (wider in 3D, with its turn buttons), the kinds of circuit board between them (styles.css .board-tools). As Chrome
 * draws them: the kinds 517 px with their names and 176 px without, the zoom 207 px (271 px in 3D), the switch 104 px.
 * 'wide': the kinds with their names; 'narrow': by their pictures alone; 'tight': a row lower, at the right.
 */
function roomAlongTop(width: number, tilted: boolean): 'wide' | 'narrow' | 'tight' {
  const turnButtons = tilted ? 64 : 0;
  if (width >= 900 + turnButtons) return 'wide';
  if (width >= 560 + turnButtons) return 'narrow';
  return 'tight';
}

/** How far the turn ring sits outside a part's outline, drawing units. */
const RING_GAP = 18;
/** How far PgUp and PgDn raise and lower the selected parts in 3D, mm. */
const RAISE_STEP = 5;

/** An angle brought within half a turn of zero. */
const wrapAngle = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
/** The pointer's angle round a part's middle, radians, clockwise on the board from its right. */
const angleRound = (part: Point, point: Point) => Math.atan2(point.y - part.y, point.x - part.x);

/** How near a hole's middle a press is on it, on the screen, at the least, pixels: a hole drawn small is still pressed. */
const HOLE_PIXELS = 5;
/** A rotation turned by some quarter turns, clockwise. */
const quarters = (rotation: Rotation, turns: number) => ((((rotation + turns * 90) % 360) + 360) % 360) as Rotation;
/** The turn ring's radius: just clear of the part's outline however it's turned (it turns about its middle). */
function ringRadius(part: PlacedPart): number {
  const { x, y, width, height } = CATALOG[part.kind].box;
  return Math.max(...[x, x + width].flatMap((cx) => [y, y + height].map((cy) => Math.hypot(cx, cy)))) + RING_GAP;
}

/** What's written beside a part: its label (with your name for it, if it has one), then its value. */
function labelLines(part: PlacedPart): readonly string[] {
  const lines = VIEWS[part.kind].label(part);
  return part.name === undefined || lines.length === 0 ? lines : [partTitle(part), ...lines.slice(1)];
}

/**
 * One more line for a part's label, for live notes like its temperature: below
 * the label, or above it when the label sits above the part.
 */
function extraLine(part: PlacedPart, count: number): Point {
  return labelSpot(part).stack === 'up' ? lineAt(part, -1, count) : lineAt(part, count, count);
}

/** The baseline of line `index` of `count` in a part's label. */
function lineAt(part: PlacedPart, index: number, count: number): Point {
  const spot = labelSpot(part);
  // On a circuit board the label's type is smaller (styles.css, .part.on-board), and so are its lines.
  const k = part.onBoard === undefined ? 1 : ON_BOARD_TYPE;
  const first =
    spot.stack === 'up'
      ? spot.at.y - (count - 1) * LINE_HEIGHT * k
      : spot.stack === 'down'
        ? spot.at.y + 12 * k
        : spot.at.y + 4 * k - ((count - 1) * LINE_HEIGHT * k) / 2;
  return { x: spot.at.x, y: first + index * LINE_HEIGHT * k };
}

type Status = 'ok' | 'over' | 'burnt' | 'unwritten';

function statusOf(reading: PartReading | undefined): Status {
  if (!reading) return 'ok';
  if (reading.burnt) return 'burnt';
  if (!reading.written) return 'unwritten';
  return reading.over ? 'over' : 'ok';
}

const placeAt = (part: PlacedPart) => `translate(${String(part.x)} ${String(part.y)}) rotate(${String(part.rotation)})`;

/** Typing somewhere: Space belongs to the text box, not to panning. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable);

/** No parts standing in 3D. */
const NONE: ReadonlySet<string> = new Set();

/** How a part's 2D drawing is shown: as the board, faintly under its 3D model, or not at all (its model stands for it). */
type Drawn = 'plain' | 'traced' | 'modelled';

/** Nothing to listen to: the board isn't tilted. */
const NO_TILT = () => () => undefined;
/**
 * How long one drawing of the board gives to finding wires their ways round parts, ms. A frame is 16 ms, and has the
 * circuit to move on and the board to draw as well.
 */
const ROUTING_MS = 5;
/** While that's still going on, how often the board is drawn again with the ways found so far, ms. */
const ROUTES_SHOWN_MS = 250;

/**
 * The most the tilted board is laid out at, in pixels (width × height): enough to stay sharp up close, and what
 * tools/probes/tilt_perf.py measured as still drawing at full speed.
 */
const TABLE_PIXELS = 12e6;
/**
 * The tilted board is laid out for a patch a little bigger than what's in view, its edges on round numbers (this many
 * to its longer side, about), and at a round number of pixels to the unit (this many steps to a doubling). Laying
 * out a big board takes the browser longer than a frame: on round numbers it does it now and then as the view
 * turns, and in between only has to tilt what it has already drawn.
 */
const TABLE_STEPS = 6;
const SCALE_STEPS = 4;

/** What a press would do to what's under the pointer in 3D, and the pointer that says so. */
type HoverWork = 'lift' | 'pad' | 'wire' | 'work' | 'grab';
const HOVER_CURSOR: Readonly<Record<HoverWork, string>> = { lift: 'ns-resize', pad: 'crosshair', wire: 'pointer', work: 'pointer', grab: 'grab' };
const hoverWorkOf = (picked: Picked | undefined): HoverWork | undefined =>
  picked ? (picked.handle ? 'lift' : picked.pin !== undefined ? 'pad' : picked.wire !== undefined ? 'wire' : picked.actuator ? 'work' : 'grab') : undefined;

export function BoardCanvas({ ref, ...props }: BoardCanvasProps) {
  const { board, sim, selection, ghost, tilt } = props;
  const svg = useRef<SVGSVGElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  // Opens framed on the parts already there; after that the view is yours.
  const [opening] = useState(() => boardBounds(board));
  const camera = useCamera(canvas, opening, tilt === undefined);
  // Tilted, the board is drawn again whenever the 3D camera moves, as it is when the 2D view does.
  const pose = useSyncExternalStore(tilt?.subscribe ?? NO_TILT, () => tilt?.getPose());
  // In 3D a wire's bend handles are drawn from where the 3D layer has laid it: drawn again whenever that changes.
  // Only while one wire is selected, which is when there are handles: wires are laid again on every frame of a drag.
  const handled = tilt !== undefined && selection.wires.length === 1 && selection.parts.length === 0;
  useSyncExternalStore(handled ? tilt.subscribeRoutes : NO_TILT, () => (handled ? tilt.getRoutesSeen() : 0));
  // A meter's lead that's on something in 3D is drawn from where the 3D layer has that pin or wire. That layer says
  // "something moved" on every frame of a drag (wires are laid again each one), so the board isn't drawn again for
  // that alone: only when the place a lead is on has itself moved, which is what `leadsWhere` says. (Drawn again on
  // every one, a part dragged on a board of 72 parts with a lead out went from about 75 frames a second to 45.)
  const leadsOut = tilt !== undefined && (props.meter.leads.red !== undefined || props.meter.leads.black !== undefined || props.meter.leads.clamp !== undefined);
  const leadsWhere = () => {
    const drawn = leadsOut ? tilt.drawn() : undefined;
    if (!drawn) return '';
    return (['red', 'black', 'clamp'] as const)
      .map((tool) => {
        const target = liveTarget(board, props.meter.leads[tool]);
        // (A hole is where its board is: the 3D layer doesn't move it.)
        const at = target && target.kind !== 'hole' ? drawn.spot(target.kind === 'pin' ? { pin: target.pin } : { wire: target.wire, t: target.t }) : undefined;
        return at ? `${at.x.toFixed(2)} ${at.y.toFixed(2)} ${at.up.toFixed(2)}` : '';
      })
      .join('|');
  };
  const [watchLeads, setWatchLeads] = useState<{ readonly tilt: TableCamera; readonly subscribe: (listener: () => void) => () => void } | undefined>(undefined);
  if (leadsOut ? watchLeads?.tilt !== tilt : watchLeads !== undefined) {
    setWatchLeads(
      leadsOut
        ? {
            tilt,
            subscribe: (listener) => {
              const routes = tilt.subscribeRoutes(listener);
              const tops = tilt.subscribeTops(listener);
              return () => {
                routes();
                tops();
              };
            },
          }
        : undefined,
    );
  }
  useSyncExternalStore(watchLeads?.subscribe ?? NO_TILT, leadsWhere);
  const [gesture, setGesture] = useState<Gesture | undefined>(undefined);
  const [, drawAgain] = useState(0);
  const [hoverPin, setHoverPin] = useState<PinRef | undefined>(undefined);
  /** In 3D, the model under the pointer: it glows a little, and the pointer shows what a press would do. */
  const [hoverModel, setHoverModel] = useState<Picked | undefined>(undefined);
  /** Where the pointer was when it came over a pin's point in 3D, in pixels from the canvas's corner: its name goes there. */
  const [padAt, setPadAt] = useState<Point>({ x: 0, y: 0 });
  /**
   * With the board looked through (x-ray): where the pointer was when it came onto the piece of a model it's on, in
   * pixels from the canvas's corner. Undefined until the pointer has moved since the board was last looked through:
   * what was under it before that was found without looking inside anything, and isn't shown as if it had been.
   */
  const [pointedAt, setPointedAt] = useState<Point | undefined>(undefined);
  const pointedHow = `${props.lens ?? ''} ${props.focus ?? ''}`;
  const [pointedUnder, setPointedUnder] = useState(pointedHow);
  if (pointedUnder !== pointedHow) {
    setPointedUnder(pointedHow);
    setPointedAt(undefined);
  }
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [aside, setAside] = useState<ReadonlySet<string> | undefined>(undefined);
  const wiresAside = aside !== undefined;
  const wiresNow = useRef(board.wires);
  useEffect(() => {
    wiresNow.current = board.wires;
  });
  const hovering = useRef(false);
  /** The element the 3D pointer was last shown on, and as what (see `pointAs`). */
  const pointed = useRef<{ readonly element: HTMLElement | SVGElement; readonly cursor: string } | undefined>(undefined);
  /**
   * In 3D, shows what a press would do by the pointer's shape, on the one element under it. (A rule for everything
   * on the board would have the browser work out every element's style again each time the pointer crossed a part:
   * on a big board, longer than a frame.)
   */
  const pointAs = (target: EventTarget | null, work: HoverWork | undefined) => {
    const element = target instanceof HTMLElement || target instanceof SVGElement ? target : undefined;
    const cursor = work ? HOVER_CURSOR[work] : '';
    const was = pointed.current;
    if (was?.element === element && was?.cursor === cursor) return;
    if (was) was.element.style.cursor = '';
    if (element && cursor !== '') element.style.cursor = cursor;
    pointed.current = element && cursor !== '' ? { element, cursor } : undefined;
  };
  /** A right-button press: a drag pans, a click opens the menu. */
  const rightPress = useRef<{ x: number; y: number; moved: boolean } | undefined>(undefined);
  /** Push buttons held down, by the pointer holding each: two fingers can hold two buttons. */
  const holding = useRef(new Map<number, string>());
  /** Says of each press on a part whether it's the second of a double press (doublePress.ts); and the same for a wire's bends. */
  const [pressedTwice] = useState(doublePresses);
  const [bendPressedTwice] = useState(doublePresses);
  /** Every finger on the board and where it is now, so a second finger can pinch with the first. */
  const fingers = useRef(new Map<number, Point>());
  /** A finger put down on empty board: if it lifts without moving, it was a tap, which clears the selection. */
  const emptyTap = useRef<{ pointer: number; x: number; y: number } | undefined>(undefined);
  const scale = camera.scale;
  // Tilted: where the camera puts each board point, the patch of board in view, and how many pixels to a drawing
  // unit that patch is laid out at: as many as its nearest edge is drawn at, so nothing is blurred, within a budget.
  const table = (() => {
    if (!pose) return undefined;
    const size = camera.size;
    const m = boardToScreen(pose, size);
    const back = inverse(m);
    const seen = boardInView(pose, size);
    const step = 2 ** Math.round(Math.log2(Math.max(seen.width, seen.height, 1) / TABLE_STEPS));
    const [left, top] = [Math.floor(seen.x / step) * step, Math.floor(seen.y / step) * step];
    const patch = { x: left, y: top, width: Math.ceil((seen.x + seen.width) / step) * step - left, height: Math.ceil((seen.y + seen.height) / step) * step - top };
    const nearest = scaleIn(m, apply(back, { x: size.width / 2, y: size.height }));
    const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio;
    // Up to the next round number where sharpness asks, down to the one below where the budget does.
    const round = (value: number, way: (x: number) => number) => 2 ** (way(Math.log2(value) * SCALE_STEPS) / SCALE_STEPS);
    const k = Math.min(round(nearest, Math.ceil), round(Math.sqrt(TABLE_PIXELS / (dpr * dpr) / Math.max(patch.width * patch.height, 1)), Math.floor));
    return { m, back, patch, k };
  })();
  const box = table?.patch ?? camera.viewBox;

  // While parts are dragged or turned they're drawn where they'd land; the board itself changes once, on release.
  const resizing = gesture?.type === 'resize' ? gesture : undefined;
  const resizingDoc = resizing && layoutOf(board).boards.find((doc) => doc.id === resizing.board);
  const resizedTo = resizing && resizingDoc ? resizedRect(board, resizingDoc, resizing.edges, resizing.at) : undefined;
  const shown =
    resizing && resizedTo
      ? resizeCircuitBoard(board, resizing.board, resizedTo)
      : gesture?.type === 'move' && gesture.moved
      ? moveOnto(moveCircuitBoards(board, gesture.boards, gesture.raw.x * MM_PER_UNIT, gesture.raw.y * MM_PER_UNIT), gesture.ids, gesture.delta, gesture.raw)
      : gesture?.type === 'spin'
        ? gesture.board
          ? turnCircuitBoard(board, gesture.part, (gesture.rotation - gesture.from) / 90)
          : turnPartTo(board, gesture.part, gesture.rotation)
        : gesture?.type === 'raise'
          ? gesture.board
            ? raiseCircuitBoards(board, [gesture.part], gesture.raised - gesture.from)
            : raiseParts(board, [gesture.part], gesture.raised - gesture.from)
          : gesture?.type === 'bend' && gesture.moved
            ? setWirePath(board, gesture.wire, gesture.path, tilt ? '3d' : '2d')
            : board;
  // Cheap to work out, and the canvas only re-renders on gestures: the live layers handle every frame.
  const parts = new Map(shown.parts.map((p) => [p.id, p]));
  // Each wire's route: its usual one where that's clear, else a way round the parts in its way (builder/detour.ts).
  // Finding those ways gets a few milliseconds of a frame, however big the board. A wire it didn't get to is drawn as
  // it was for now; the looking carries on in the frames after, and the board is drawn again once every wire has
  // had its turn (and now and then on the way, on a board so big that takes a while).
  // In 3D the flat wires aren't drawn (unless they're traced under the models): their routes are still kept up, but
  // a frame gives that no more than the one look it always gets.
  const routingMs = tilt && !(props.trace ?? false) ? 0 : ROUTING_MS;
  const { routes: routed, settled: routesSettled } = boardRoutesWithin(shown, routingMs);
  useEffect(() => {
    if (routesSettled) return;
    const began = performance.now();
    let frame = requestAnimationFrame(function carryOn() {
      if (boardRoutesWithin(shown, routingMs).settled || performance.now() - began > ROUTES_SHOWN_MS) drawAgain((n) => n + 1);
      else frame = requestAnimationFrame(carryOn);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  });
  // A USB-C cable's three wires are drawn as the cable itself (kinds/usb/cable.ts), its plug in its socket.
  const cabled = cableWires(shown);
  const routes = shown.wires.flatMap((wire) => {
    const points = cabled.has(wire.id) ? undefined : routed.get(wire.id);
    return points ? [{ wire, id: wire.id, points, d: roundedPath(points) }] : [];
  });
  const cables = cablesOf(shown).map((cable) => ({ cable, ...cablePath(cable) }));
  const connected = new Set(shown.wires.flatMap((w) => [pinKey(w.a), pinKey(w.b)]));
  // The circuit boards, as they're drawn (those being moved, where they'd land); and one being drawn, as it would go down.
  // (A board lying on a car's chassis stands on it, as high as the chassis's top.)
  const circuitBoards = useMemo(() => (tilt ? standOnWheels(layoutOf(board).boards) : stackOnChassis(layoutOf(board).boards)), [board, tilt]);
  const toMm = (at: Point): Point => ({ x: at.x * MM_PER_UNIT, y: at.y * MM_PER_UNIT });
  const shownBoards = layoutOf(shown).boards;
  const boardDraft = (() => {
    if (gesture?.type !== 'draw-board') return undefined;
    const drawn = rectBetween(toMm(gesture.from), toMm(gesture.to));
    return { kind: gesture.kind, ...fitBoard(gesture.kind, { ...drawn, x: snapMm(drawn.x), y: snapMm(drawn.y) }) };
  })();
  // Its size, beside the pointer as it's dragged out: once it's big enough to be a board (a click draws none).
  const draftSize = (() => {
    if (gesture?.type !== 'draw-board' || !boardDraft) return undefined;
    const drawn = rectBetween(toMm(gesture.from), toMm(gesture.to));
    return drawn.width >= SMALLEST_DRAWN && drawn.height >= SMALLEST_DRAWN ? { text: describe(boardDraft), at: gesture.at } : undefined;
  })();
  /** The hole pointed at on a circuit board, and where the pointer is in the canvas (pixels): its card goes there. */
  const [holeHover, setHoleHover] = useState<{ readonly board: string; readonly hole: TableHole; readonly at: Point } | undefined>(undefined);
  const holeBoard = holeHover && shownBoards.find((doc) => doc.id === holeHover.board);
  const litHoles = holeHover && holeBoard ? holesOn(holeBoard).filter((hole) => hole.strip === holeHover.hole.strip) : [];
  /** The hole nearest the pointer anywhere over a circuit board: lines cross there, so where it is is plain to see. */
  const [holeNear, setHoleNear] = useState<{ readonly board: string; readonly hole: TableHole } | undefined>(undefined);
  const nearBoard = holeNear && shownBoards.find((doc) => doc.id === holeNear.board);
  // Each PCB's pads (the legs of the parts on it), and a track being drawn.
  const pcbPads = new Map<string, PadShown[]>();
  for (const doc of circuitBoards) {
    if (doc.kind !== 'pcb') continue;
    pcbPads.set(
      doc.id,
      shown.parts
        .filter((part) => part.onBoard === doc.id)
        .flatMap((part) => {
          const size = footprintOfPart(part)?.pad ?? PAD_DIAMETER;
          return CATALOG[part.kind].pins.map((pin) => ({ at: toMm(pinAt(part, pin.id)), size }));
        }),
    );
  }
  const trackDraft = gesture?.type === 'track' ? { points: trackPath(gesture.start, gesture.to), width: props.trackWidth ?? 0.5 } : undefined;
  // Each stripboard's and perfboard's solder as it's seen; the iron held, the holes still to solder (ringed), and a
  // bridge being drawn from one hole to the next.
  const solderBoards = circuitBoards.filter(takesSolder);
  /**
   * Where each of a board's soldered holes (a PCB's, legs' pads) is, mm, and how wide its pad is: a hole's, or a PCB
   * pad's as its part's footprint has it (a USB-C socket's are far smaller and closer), so solder drawn on one doesn't
   * look as if it ran into the next.
   */
  const spotsOf = (doc: CircuitBoardDoc): ((key: string) => SolderSpot | undefined) => {
    if (doc.kind !== 'pcb') {
      const holes = new Map(holesOn(doc).map((hole) => [hole.id, hole.at]));
      return (key) => {
        const at = holes.get(key);
        return at && { at, pad: PITCH };
      };
    }
    return (key) => {
      const [id, pin] = key.split('.');
      const part = parts.get(id);
      return part?.onBoard === doc.id ? { at: toMm(pinAt(part, pin)), pad: footprintOfPart(part)?.pad ?? PAD_DIAMETER } : undefined;
    };
  };
  const solderBlobs = new Map(
    solderBoards.map((doc) => {
      const spot = spotsOf(doc);
      return [doc.id, jointsShown(shown, doc).flatMap((key) => spot(key) ?? [])];
    }),
  );
  const loose = props.soldering
    ? solderBoards.flatMap((doc) => {
        const spot = spotsOf(doc);
        return takenHoles(shown, doc).flatMap((key) => (isSoldered(doc, key) ? [] : (spot(key) ?? [])));
      })
    : [];
  // A line of solder being drawn (not on a PCB: there, the iron solders the pads it touches, and tracks join them).
  const solderDraft =
    gesture?.type === 'solder' && gesture.path.length > 1 && circuitBoards.find((doc) => doc.id === gesture.board)?.kind !== 'pcb'
      ? { board: gesture.board, holes: gesture.path }
      : undefined;
  // What 3D draws of each board: one from before the iron (which keeps no joints) soldered where it's seen to be,
  // wherever something's in it. Worked out again only when that changes: a drag doesn't redo the boards every frame.
  const oldSolder = shownBoards
    .filter((doc) => takesSolder(doc) && doc.joints === undefined)
    .map((doc) => `${doc.id}=${takenHoles(shown, doc).join(',')}`)
    .join(' ');
  const boards3d = useMemo(() => standOnWheels(withSolderShown(shownBoards, oldSolder)), [shownBoards, oldSolder]);
  /**
   * The circuit board under the pointer (the top one, of those `taking`), and the point on its top under it, mm. In
   * 3D a board's top is its thickness above the table, so the pointer is followed down to that height, not the table's.
   */
  const boardUnder = (pointer: { readonly clientX: number; readonly clientY: number }, taking: (doc: CircuitBoardDoc) => boolean = () => true) => {
    for (const doc of [...circuitBoards].reverse()) {
      if (!taking(doc)) continue;
      const at = toMm(toLevel(pointer, tilt ? boardTop(doc) * UNITS_PER_MM : 0));
      if (isOver(doc, at)) return { doc, at };
    }
    return undefined;
  };
  /**
   * How near a hole's middle (mm) a press at a board point is on it: its pad; on a breadboard, a few pixels where its
   * holes are drawn small (its channel and margins are still there to take hold of it by). A perfboard's or
   * stripboard's holes fill it: grown, they'd leave nothing between them to take hold of the board by.
   */
  const holeReach = (at: Point, doc: CircuitBoardDoc) =>
    doc.kind === 'breadboard' ? Math.min(0.45 * PITCH, Math.max(HOLE_REACH, HOLE_PIXELS / (scaleAt(at) * UNITS_PER_MM))) : HOLE_REACH;
  /** Where a hole is in 3D, drawing units: in its board's top. */
  const holeSpot = (hole: HoleLanding) => {
    const doc = circuitBoards.find((one) => one.id === hole.board);
    return { x: hole.at.x, y: hole.at.y, up: doc ? boardTop(doc) * UNITS_PER_MM : 0 };
  };
  /** The point on a circuit board's top under the pointer, mm: in 3D, that's as high as its top is. */
  const onTopOf = (id: string, pointer: { readonly clientX: number; readonly clientY: number }): Point => {
    const doc = circuitBoards.find((one) => one.id === id);
    return toMm(tilt && doc ? toLevel(pointer, boardTop(doc) * UNITS_PER_MM) : toDrawing(pointer));
  };
  /**
   * The hole of a circuit board under the pointer, as a wire's end would land in it: the nearest, for a wire's end let
   * go over the board; within HOLE_REACH of it, for a press (further out, the press is on the board itself).
   */
  /**
   * The hole of a board that takes solder (a stripboard, a perfboard) under the pointer, for the soldering iron: the
   * nearest, anywhere over the board (`board`: only on that one).
   */
  const solderHoleAt = (pointer: { readonly clientX: number; readonly clientY: number }, board?: string): { board: string; hole: string } | undefined => {
    // On a PCB, the pad of a part's leg near the tip (one at the board's very edge too): its leg is what's soldered
    // ("p12.a").
    for (const doc of [...circuitBoards].reverse()) {
      if (doc.kind !== 'pcb' || (board !== undefined && doc.id !== board)) continue;
      const pad = padNear(doc.id, pointer);
      if (pad) return { board: doc.id, hole: `${pad.part}.${pad.pin}` };
    }
    const under = boardUnder(pointer, (one) => takesSolder(one) && one.kind !== 'pcb' && (board === undefined || one.id === board));
    const hole = under && holeAt(under.doc, under.at, PITCH);
    return under && hole ? { board: under.doc.id, hole: hole.id } : undefined;
  };
  /**
   * The pad of a part on a PCB nearest the pointer, within a press's reach: on the PCB's top (in 3D, as high as that is,
   * so the pad under the pointer is found, not one a little off where the pointer meets the table).
   */
  const padNear = (pcb: string, pointer: { readonly clientX: number; readonly clientY: number }): PinRef | undefined => {
    const mm = onTopOf(pcb, pointer);
    const at = { x: mm.x * UNITS_PER_MM, y: mm.y * UNITS_PER_MM };
    return pinNear(
      [...parts.values()].filter((part) => part.onBoard === pcb),
      at,
      PIN_REACH / scaleAt(at),
    );
  };
  /**
   * Where a PCB track starts or ends for a pointer over the PCB, mm: a pad's middle near it, or a track's end, or else
   * the pads' grid (0.05 in from the board's corner, as parts are put on it). Undefined off the board.
   */
  const trackSpot = (pcb: string, pointer: { readonly clientX: number; readonly clientY: number }): Point | undefined => {
    const doc = circuitBoards.find((one) => one.id === pcb);
    if (!doc) return undefined;
    const at = onTopOf(pcb, pointer);
    if (!isOver(doc, at)) return undefined;
    const pad = padNear(pcb, pointer);
    const padPart = pad && parts.get(pad.part);
    if (pad && padPart) return toMm(pinAt(padPart, pad.pin));
    const reach = (PIN_REACH / scaleAt({ x: at.x * UNITS_PER_MM, y: at.y * UNITS_PER_MM })) * MM_PER_UNIT;
    const ends = (doc.tracks ?? []).flatMap((track) => [track.points[0], track.points[track.points.length - 1]]);
    const end = ends.find((one) => Math.hypot(one.x - at.x, one.y - at.y) < reach);
    if (end) return end;
    const onGrid = (value: number, origin: number) => origin + Math.round((value - origin) / PCB_GRID) * PCB_GRID;
    return { x: onGrid(at.x, doc.x), y: onGrid(at.y, doc.y) };
  };
  const holeLandingAt = (pointer: { readonly clientX: number; readonly clientY: number }, reach?: number): HoleLanding | undefined => {
    const under = boardUnder(pointer, (one) => hasHoles(one.kind));
    const hole = under && holeAt(under.doc, under.at, reach);
    return under && hole ? { board: under.doc.id, hole: hole.id, at: { x: hole.at.x * UNITS_PER_MM, y: hole.at.y * UNITS_PER_MM } } : undefined;
  };
  const pointAtHole = (event: PointerEvent<SVGSVGElement>) => {
    const element = event.target instanceof Element ? event.target : null;
    // In 3D what's drawn flat lies under the slabs, out of sight: only a model over the board counts.
    // (Holding the soldering iron, the holes are what's pointed at, whatever's in them.)
    const onSomething = props.soldering ? false : tilt ? hoverModel !== undefined : element?.closest('[data-part], [data-pin], [data-wire], [data-bend], [data-tool]') !== null && element !== null;
    const under = onSomething || props.drawing ? undefined : boardUnder(event);
    const over = under?.doc;
    // The nearest hole, wherever over the board (a hole is never more than a pitch's diagonal half away).
    const near = under && holeAt(under.doc, under.at, PITCH);
    if (near?.id !== holeNear?.hole.id || over?.id !== holeNear?.board) setHoleNear(over && near ? { board: over.id, hole: near } : undefined);
    const hole = under && holeAt(under.doc, under.at, holeReach(toDrawing(event), under.doc));
    if (!over || !hole) {
      if (holeHover) setHoleHover(undefined);
      return;
    }
    if (holeHover?.board === over.id && holeHover.hole.id === hole.id) return;
    const rect = canvas.current?.getBoundingClientRect();
    setHoleHover({ board: over.id, hole, at: { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) } });
  };

  // One wire picked: everything on its net lights with it (the other wires, and every pin they reach).
  const pickedWire = selection.wires.length === 1 && selection.parts.length === 0 ? selection.wires[0] : undefined;
  const onNet = useMemo(() => (pickedWire === undefined ? undefined : netOfWire(board, pickedWire)), [board, pickedWire]);
  const standing = tilt ? (props.standing ?? NONE) : NONE;
  const trace = props.trace ?? false;
  // A tap's dot makes way for its blob of solder in 3D, as a model's symbol does for the model.
  const drawnAs = (id: string): Drawn => {
    const tap = tilt !== undefined && parts.get(id)?.kind === 'junction';
    if (!standing.has(id) && !tap) return 'plain';
    return trace ? 'traced' : 'modelled';
  };

  // Where the board is on screen (builder/tableView.ts): here, by its zoom and pan. In three parts, since the first
  // reads the page (so it's for pointer events only) and the other two are plain sums, fine while drawing.
  const toBoard: TableView['toBoard'] = (clientX, clientY) => {
    if (table) {
      // Tilted, the SVG's own pointer maths is wrong (it knows nothing of perspective): the camera's is exact.
      const rect = canvas.current?.getBoundingClientRect();
      return apply(table.back, { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) });
    }
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  };
  const toCanvas: TableView['toCanvas'] = (point) => (table ? apply(table.m, point) : { x: (point.x - box.x) * scale, y: (point.y - box.y) * scale });
  const scaleAt: TableView['scaleAt'] = (point) => (table ? scaleIn(table.m, point) : scale);
  const toDrawing = (event: { clientX: number; clientY: number }): Point => toBoard(event.clientX, event.clientY);
  /** Where the pointer is on the canvas, in pixels from its corner. */
  const onCanvasOf = (event: { clientX: number; clientY: number }): Point => {
    const rect = canvas.current?.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  };
  /** The point under the pointer on a level `height` above the board (where a model was taken hold of). */
  const toLevel = (event: { clientX: number; clientY: number }, height: number): Point => {
    if (!tilt || height <= 0) return toDrawing(event);
    const rect = canvas.current?.getBoundingClientRect();
    return tilt.boardAt({ x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) }, height);
  };
  /** The board point under a point given in pixels from the canvas's corner. */
  const fromCanvas = (point: Point): Point => {
    const rect = canvas.current?.getBoundingClientRect();
    return toBoard((rect?.left ?? 0) + point.x, (rect?.top ?? 0) + point.y);
  };

  useImperativeHandle(ref, () => ({
    toBoard: (clientX, clientY) => {
      const rect = canvas.current?.getBoundingClientRect();
      if (!rect || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return undefined;
      // With a part in focus nothing is put on the board: a part carried over it has nowhere to land.
      if (props.focus !== undefined) return undefined;
      return toDrawing({ clientX, clientY });
    },
    centre: () => fromCanvas({ x: camera.size.width / 2, y: camera.size.height / 2 }),
    fit: () => {
      if (tilt) tilt.frame(boardBounds(board));
      else camera.show(boardBounds(board));
    },
    show: (ids) => {
      const boards = circuitBoards.filter((doc) => ids.includes(doc.id));
      const box = boardBounds({ ...board, parts: board.parts.filter((part) => ids.includes(part.id)), layout: { boards } }, SHOW_MARGIN);
      if (!box) return;
      if (tilt) tilt.frame(box);
      else camera.show(box);
    },
    actualSize: () => {
      if (tilt) tilt.zoomBy(1 / tilt.flat().zoom);
      else camera.actualSize();
    },
    view: () => camera.view,
    size: () => camera.size,
    jumpTo: camera.jumpTo,
    toScreen: (point, height = 0) => {
      const rect = canvas.current?.getBoundingClientRect();
      if (!rect) return undefined;
      const at = tilt ? tilt.screenAt(point, height) : toCanvas(point);
      return at && { x: rect.left + at.x, y: rect.top + at.y };
    },
  }));

  // The 3D camera sees through the same window as the board.
  useEffect(() => {
    tilt?.resize(camera.size);
  }, [tilt, camera.size]);

  // Tilted, the wheel moves the 3D camera in and out, about the board point under the pointer.
  useEffect(() => {
    const element = canvas.current;
    if (!tilt || !element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const lines = event.deltaMode === 1 ? 16 : 1;
      tilt.dollyAt(Math.exp(-event.deltaY * lines * (event.ctrlKey ? 0.01 : 0.0015)), { x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      element.removeEventListener('wheel', wheel);
    };
  }, [tilt]);

  // In 3D, PgUp and PgDn raise and lower the selected parts.
  const raiseRef = useRef<(mm: number) => void>(() => undefined);
  useEffect(() => {
    raiseRef.current = (mm) => {
      if (selection.parts.length > 0) props.onRaise(selection.parts, mm);
    };
  });
  useEffect(() => {
    if (!tilt) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !boardMayTake(event)) return;
      if (event.key !== 'PageUp' && event.key !== 'PageDown') return;
      event.preventDefault();
      raiseRef.current(event.key === 'PageUp' ? RAISE_STEP : -RAISE_STEP);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [tilt]);

  // Esc drops a wire being drawn.
  useEffect(() => {
    if (gesture?.type !== 'wire') return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setGesture(undefined);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [gesture?.type]);

  // Hold Space over the board to pan with the left button, like a design tool.
  useEffect(() => {
    const down = (event: globalThis.KeyboardEvent) => {
      if (event.key !== ' ' || !hovering.current || typing(event.target)) return;
      if (event.target instanceof Element && event.target.closest('[role="menu"]')) return; // Space picks a menu item
      event.preventDefault();
      if (!event.repeat) setSpaceHeld(true);
    };
    const up = (event: globalThis.KeyboardEvent) => {
      if (event.key === ' ') setSpaceHeld(false);
    };
    const away = () => {
      setSpaceHeld(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', away);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', away);
    };
  }, []);

  // Hold W over the board and the wires step aside, as a finger pushes jumpers out of the way: a press goes through
  // them to the hole (or part) beneath. Never through a part: the holes under a chip are under it on a real board too.
  // The wires made while it's held stay in sight: they're the ones being worked on.
  useEffect(() => {
    const isW = (event: globalThis.KeyboardEvent) => event.key === 'w' || event.key === 'W';
    const down = (event: globalThis.KeyboardEvent) => {
      if (!isW(event) || event.ctrlKey || event.metaKey || event.altKey || !hovering.current || !boardMayTake(event)) return;
      event.preventDefault();
      if (event.repeat) return;
      setAside((was) => was ?? new Set(wiresNow.current.map((wire) => wire.id)));
      // A wire was what's under the pointer: now nothing is, until it moves.
      setHoverModel((model) => (model?.wire === undefined ? model : undefined));
    };
    const up = (event: globalThis.KeyboardEvent) => {
      if (isW(event)) setAside(undefined);
    };
    const away = () => {
      setAside(undefined);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', away);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', away);
    };
  }, []);
  /** What's under the pointer in 3D: never a wire while they're stepped aside. */
  const pickAt = (clientX: number, clientY: number): Picked | undefined => {
    const hit = tilt?.pick(clientX, clientY);
    return wiresAside && hit?.wire !== undefined ? undefined : hit;
  };

  /**
   * Where a wire end dropped at `point` would land: a pin within reach (pins win,
   * so a drop near a wire's end lands on its pin), else a grid point along a wire.
   */
  const landingAt = (point: Point, from: Landing | undefined, pointer: { readonly clientX: number; readonly clientY: number }): Landing | undefined => {
    const reach = scaleAt(point);
    const notFrom = (pin: PinRef) => !(from && 'pin' in from && samePin(pin, from.pin));
    const hole = holeLandingAt(pointer);
    const inHole = hole && !(from && 'hole' in from && from.hole.board === hole.board && from.hole.hole === hole.hole) ? { hole } : undefined;
    if (tilt) {
      // In 3D: a pin's point on its model, or, for a part with no model (or with the 2D drawing traced), its pin on
      // the table. Never a pin that isn't shown, and not into the middle of a wire, for now.
      const pad = tilt.pick(pointer.clientX, pointer.clientY);
      if (pad?.pin !== undefined) return notFrom({ part: pad.part, pin: pad.pin }) ? { pin: { part: pad.part, pin: pad.pin } } : undefined;
      // Over a circuit board's top: its hole. What's drawn flat there lies under the slab, unseen (and, seen from an
      // angle, somewhere else than it looks): a wire's end already in a hole is the same hole anyway.
      if (inHole) return inHole;
      const shownPins = [...parts.values()].filter((p) => drawnAs(p.id) !== 'modelled');
      const onTable = pinNear(shownPins, point, PIN_REACH / reach);
      return onTable && notFrom(onTable) ? { pin: onTable } : inHole;
    }
    const pin = pinNear(parts.values(), point, PIN_REACH / reach);
    // Over a circuit board, the hole under the pointer wins over a pin nearby (holes are 2.54 mm apart: a pin's
    // reach covers several), unless that pin's leg is in the very hole.
    const pinHere = pin && parts.get(pin.part);
    const legInHole = inHole && pinHere ? Math.hypot(pinAt(pinHere, pin.pin).x - inHole.hole.at.x, pinAt(pinHere, pin.pin).y - inHole.hole.at.y) < 1 : false;
    if (inHole && !legInHole) return inHole;
    if (pin && notFrom(pin)) return { pin };
    let best: { wire: string; distance: number } | undefined;
    for (const route of routes) {
      if (from && 'tap' in from && from.tap.wire === route.id) continue;
      const { distance } = nearestOnRoute(route.points, point);
      if (distance <= WIRE_REACH / reach && (!best || distance < best.distance)) best = { wire: route.id, distance };
    }
    const route = best && routes.find((r) => r.id === best.wire);
    const spot = route && tapPoint(route.points, point);
    return route && spot ? { tap: { wire: route.id, ...spot } } : undefined;
  };

  /**
   * In 3D, what a selection box drawn flat on the screen catches: every part whose model is drawn at least partly
   * inside it, and every wire with a stretch inside it, as the 3D layer draws them; and a part with no model (a
   * ground, a wire tap) whose symbol on the table is.
   */
  const drawnIn = (box: Box): Selection => {
    const caught = tilt?.drawn()?.within(box) ?? { parts: [], wires: [] };
    const flat = [...parts.values()].filter((part) => {
      if (drawnAs(part.id) === 'modelled') return false;
      const symbol = partBox(part);
      const corners = [
        { x: symbol.x, y: symbol.y },
        { x: symbol.x + symbol.width, y: symbol.y },
        { x: symbol.x, y: symbol.y + symbol.height },
        { x: symbol.x + symbol.width, y: symbol.y + symbol.height },
      ].map(toCanvas);
      const [xs, ys] = [corners.map((c) => c.x), corners.map((c) => c.y)];
      return Math.min(...xs) <= box.x + box.width && box.x <= Math.max(...xs) && Math.min(...ys) <= box.y + box.height && box.y <= Math.max(...ys);
    });
    // A circuit board is caught when it's wholly inside (it's big: a box drawn to catch what's on it shouldn't catch it).
    const boards = circuitBoards.filter((doc) => {
      const corners = [
        { x: doc.x, y: doc.y },
        { x: doc.x + doc.width, y: doc.y },
        { x: doc.x, y: doc.y + doc.height },
        { x: doc.x + doc.width, y: doc.y + doc.height },
      ].map((at) => toCanvas({ x: at.x * UNITS_PER_MM, y: at.y * UNITS_PER_MM }));
      return corners.every((c) => c.x >= box.x && c.x <= box.x + box.width && c.y >= box.y && c.y <= box.y + box.height);
    });
    return { parts: [...caught.parts, ...flat.map((part) => part.id)], wires: caught.wires, boards: boards.map((doc) => doc.id) };
  };
  /** The circuit boards wholly inside a box on the board. */
  const boardsInside = (box: Box): string[] =>
    circuitBoards
      .filter((doc) => {
        const [x, y, w, h] = [doc.x * UNITS_PER_MM, doc.y * UNITS_PER_MM, doc.width * UNITS_PER_MM, doc.height * UNITS_PER_MM];
        return x >= box.x && y >= box.y && x + w <= box.x + box.width && y + h <= box.y + box.height;
      })
      .map((doc) => doc.id);
  /** The circuit boards among these ids: not a PCB's tracks, which go where their pads go. */
  const circuitOnly = (ids: readonly string[]) => ids.filter((id) => circuitBoards.some((doc) => doc.id === id));

  /** Where a lead's tip touches: a pin (not for the clamp, which closes round wires), or a point along a wire. */
  const leadTargetAt = (at: Point, tool: Tool): ProbeTarget | undefined => {
    const reach = LEAD_REACH / scaleAt(at);
    /** The hole of a circuit board a probe's tip is over, if it's over one: `top` finds a board's top point under it. */
    const holeUnderTip = (top: (doc: CircuitBoardDoc) => Point): ProbeTarget | undefined => {
      for (const doc of [...circuitBoards].reverse()) {
        if (doc.kind === 'pcb') continue;
        const there = top(doc);
        const hole = isOver(doc, there) ? holeAt(doc, there) : undefined;
        if (hole) return { kind: 'hole', board: doc.id, hole: hole.id };
      }
      return undefined;
    };
    if (tilt) {
      // In 3D: a pin's point on its model, or (a part with no model, or with the 2D drawing traced) its pin on the
      // table; else a hole in a board's top; else a wire where it's drawn, up off the table. Found where the tip is
      // drawn, as the 3D layer has them.
      const probes = tilt.drawn();
      const on = toCanvas(at);
      if (tool !== 'clamp') {
        const pad = probes?.pin(on);
        if (pad) return { kind: 'pin', pin: pad };
        const onTable = pinNear(
          [...parts.values()].filter((p) => drawnAs(p.id) !== 'modelled'),
          at,
          reach,
        );
        if (onTable) return { kind: 'pin', pin: onTable };
        const inHole = holeUnderTip((doc) => toMm(tilt.boardAt(on, boardTop(doc) * UNITS_PER_MM)));
        if (inHole) return inHole;
      }
      const wire = probes?.wire(on);
      return wire && { kind: 'wire', wire: wire.wire, t: wire.t };
    }
    if (tool !== 'clamp') {
      const pin = pinNear(parts.values(), at, reach);
      if (pin) return { kind: 'pin', pin };
      // A probe pushed into a hole of a circuit board touches the metal under it.
      const inHole = holeUnderTip(() => toMm(at));
      if (inHole) return inHole;
    }
    let best: { wire: string; t: number; distance: number } | undefined;
    for (const route of routes) {
      const near = nearestOnRoute(route.points, at);
      if (near.distance <= reach && (!best || near.distance < best.distance)) best = { wire: route.id, t: near.t, distance: near.distance };
    }
    return best && { kind: 'wire', wire: best.wire, t: best.t };
  };

  const targetPoint = (target: ProbeTarget): Point | undefined => {
    if (target.kind === 'pin') {
      const part = parts.get(target.pin.part);
      return part && pinAt(part, target.pin.pin);
    }
    if (target.kind === 'hole') {
      const doc = shownBoards.find((one) => one.id === target.board);
      const hole = doc && holesOn(doc).find((one) => one.id === target.hole);
      return hole && { x: hole.at.x * UNITS_PER_MM, y: hole.at.y * UNITS_PER_MM };
    }
    const route = routes.find((r) => r.id === target.wire);
    return route && pointAlong(route.points, target.t);
  };

  // The meter lives in screen space (its own layer over the board, in pixels) so it stays in reach at any zoom, and
  // flat when the board is tilted; its tips touch the board in drawing space.
  const jackY = Math.max(camera.size.height, 1) - 18;
  const jack = (tool: Tool): Point => ({ x: JACK_X[tool], y: jackY });
  /** Where a lead rests, above its socket, in canvas pixels. */
  const resting = (tool: Tool): Point => ({ x: JACK_X[tool], y: jackY - 40 });
  const tools: readonly Tool[] = props.meter.mode === 'volts' ? ['black', 'red'] : ['clamp'];
  const placed = (tool: Tool) => {
    const target = liveTarget(board, props.meter.leads[tool]);
    return target && targetPoint(target);
  };
  /**
   * Where what a lead touches is drawn, in canvas pixels. In 3D that's up on its part's model, or along a wire that
   * lies above the table: where the 3D layer draws it. (Before the 3D layer has it, and for a part with no model: on
   * the table.)
   */
  const spotOf = (target: ProbeTarget): Point | undefined => {
    // A hole: in its board's top, as thick as the board is above the table.
    if (target.kind === 'hole') {
      const doc = shownBoards.find((one) => one.id === target.board);
      const at = targetPoint(target);
      if (tilt && doc && at) return tilt.screenAt(at, boardTop(doc) * UNITS_PER_MM) ?? toCanvas(at);
      return at && toCanvas(at);
    }
    // The 3D layer says where it is; where that is in the view is worked out here, from the view as it is now.
    const there = tilt?.drawn()?.spot(target.kind === 'pin' ? { pin: target.pin } : { wire: target.wire, t: target.t });
    const drawn = there && tilt?.screenAt({ x: there.x, y: there.y }, there.up);
    if (drawn) return drawn;
    const at = targetPoint(target);
    return at && toCanvas(at);
  };
  const held = (tool: Tool) => (gesture?.type === 'lead' && gesture.tool === tool ? gesture.at : undefined);
  /** The soldering iron's stand, in canvas pixels: its base's middle, beside the meter's display. */
  const ironStand: Point = { x: IRON_STAND_X, y: jackY };
  /** Where the iron's tip rests in its stand. */
  const ironRest: Point = { x: ironStand.x - 18, y: jackY - 12 };
  /**
   * The iron in hand, its tip at the pointer: where the pointer was last, canvas pixels. Moved straight on the drawing
   * as the pointer moves (moveIron), so the board isn't drawn again for every move of it.
   */
  const ironAt = useRef<Point | undefined>(undefined);
  const ironHand = useRef<SVGGElement>(null);
  const ironCable = useRef<SVGPathElement>(null);
  /** Puts the iron in hand where it is (ironAt), its cable back to its stand. */
  const placeIron = () => {
    const at = ironAt.current ?? ironRest;
    ironHand.current?.setAttribute('transform', `translate(${String(at.x)} ${String(at.y)})`);
    ironCable.current?.setAttribute('d', ironCableTo(at, ironStand));
  };
  const moveIron = (pointer: { readonly clientX: number; readonly clientY: number }) => {
    const rect = canvas.current?.getBoundingClientRect();
    ironAt.current = { x: pointer.clientX - (rect?.left ?? 0), y: pointer.clientY - (rect?.top ?? 0) };
    placeIron();
  };
  // Drawn again (the board changed under it, say), the iron in hand stays where it is.
  useLayoutEffect(placeIron);
  /** A lead's tip, in canvas pixels. */
  const tipOnCanvas = (tool: Tool): Point => {
    const inHand = held(tool);
    if (inHand) return toCanvas(inHand);
    const target = liveTarget(board, props.meter.leads[tool]);
    return (target && spotOf(target)) ?? resting(tool);
  };
  /** A lead's tip, on the board: in 3D, the place on the table that its tip is drawn over. */
  const tipOf = (tool: Tool): Point => held(tool) ?? (tilt ? fromCanvas(tipOnCanvas(tool)) : (placed(tool) ?? fromCanvas(resting(tool))));

  /** Where a wire runs, end to end, in the view it's seen in: along the 3D table, or the 2D board. */
  const routeFor = (id: string): readonly Point[] | undefined => (tilt ? tilt.routeOf(id) : routes.find((r) => r.id === id)?.points);

  /** A press that has wandered more than a few pixels on screen is a drag. */
  const dragged = (start: Point, point: Point) => {
    const a = toCanvas(start);
    const b = toCanvas(point);
    return Math.hypot(b.x - a.x, b.y - a.y) > DRAG_SLOP;
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    let element = event.target instanceof Element ? event.target : null;
    if (element?.closest('.pill')) return; // the Replace button handles its own click

    // Working on the board: let go of whatever had focus elsewhere (so Space pans rather than pressing that
    // button again) and of any selected text (so Ctrl+C copies parts, not an old bit of a message).
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && !canvas.current?.contains(focused)) focused.blur();
    window.getSelection()?.removeAllRanges();

    // A second finger pinches the view with the first, whatever the first was doing (moving a part, say,
    // which then stays put). Except on something held down (a push button's cap, a motor's shaft): two fingers can
    // hold down two.
    if (event.pointerType === 'touch') {
      fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const other = [...fingers.current.keys()].find((id) => id !== event.pointerId && !holding.current.has(id));
      const cap = element?.closest('[data-actuator]')?.getAttribute('data-actuator');
      if (other !== undefined && !(cap && holdable(parts.get(cap)))) {
        const at = fingers.current.get(other);
        emptyTap.current = undefined;
        if (tilt) {
          // Tilted: the two fingers move the 3D camera, holding the board point between them.
          if (!at) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const between = { x: (at.x + event.clientX) / 2, y: (at.y + event.clientY) / 2 };
          setGesture({
            type: 'pinch',
            pointers: [other, event.pointerId],
            apart: Math.hypot(event.clientX - at.x, event.clientY - at.y),
            grabbed: toBoard(between.x, between.y),
          });
          return;
        }
        if (!camera.has(other) && at) {
          setGesture(undefined);
          camera.adopt(other, at.x, at.y);
        }
        camera.beginPan(event);
        return;
      }
    }

    // The soldering iron in its stand: taken out by its handle, into the hand. In hand, a press on its stand puts it
    // back. Drawn over the board, flat, as the meter's leads are.
    const iron = element?.closest('[data-iron]')?.getAttribute('data-iron');
    if (iron === 'rest' || (iron === 'stand' && props.soldering)) {
      event.preventDefault();
      if (iron === 'rest') moveIron(event);
      props.onHoldIron?.(iron === 'rest');
      return;
    }
    // The iron in hand: its tip pressed on a stripboard's or perfboard's hole touches it, whatever's in or over the hole
    // (a leg, a wire's end, a part's model, a PCB's track): those are what it's there to solder. Drawn on, it runs a line
    // of solder.
    if (props.soldering) {
      const hole = solderHoleAt(event);
      if (hole) {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setHoverModel(undefined);
        setGesture({ type: 'solder', pointer: event.pointerId, board: hole.board, path: [hole.hole] });
        return;
      }
    }

    // Drawing tracks on a PCB: a press anywhere on it starts one, as on a real board's drawing: at a pad or a track's end
    // near the pointer, or on the pads' grid. (In 3D, on the PCB's top.)
    if (props.tracing && event.button === 0) {
      const start = trackSpot(props.tracing, event);
      if (start) {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setHoverModel(undefined);
        const on = element?.closest('[data-track]')?.getAttribute('data-track') ?? undefined;
        setGesture({ type: 'track', pointer: event.pointerId, pcb: props.tracing, start, to: start, on, add: event.shiftKey || event.ctrlKey || event.metaKey });
        return;
      }
    }
    // A press on a PCB track picks it (and Delete takes it away); with Shift or Ctrl, adds it to what's picked.
    const pressedTrack = element?.closest('[data-track]')?.getAttribute('data-track');
    if (pressedTrack && event.button === 0 && props.drawing === undefined) {
      props.onSelect(event.shiftKey || event.ctrlKey || event.metaKey ? toggle(selection, 'board', pressedTrack) : only('board', pressedTrack));
      return;
    }

    // A picked circuit board's handle: dragged, it resizes the board (in 3D, followed along its top).
    const handle = element?.closest('[data-resize]');
    if (handle && event.button === 0) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setHoleHover(undefined);
      const id = handle.getAttribute('data-board') ?? '';
      const edges = (handle.getAttribute('data-resize') ?? '').split(' ').filter((edge): edge is Edge => ['left', 'right', 'top', 'bottom'].includes(edge));
      setGesture({ type: 'resize', pointer: event.pointerId, board: id, edges, at: onTopOf(id, event) });
      return;
    }
    // In 3D, the handle above a picked circuit board: dragged up or down, the board follows (and all that's on it).
    const lift = element?.closest('[data-raise-board]')?.getAttribute('data-raise-board');
    const lifting = lift ? circuitBoards.find((doc) => doc.id === lift) : undefined;
    if (lifting && tilt && event.button === 0) {
      const rect = canvas.current?.getBoundingClientRect();
      const at = { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
      const height = tilt.heightAt(at, middleOf(lifting));
      if (height !== undefined) {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const from = lifting.raised ?? 0;
        setGesture({ type: 'raise', part: lifting.id, board: true, pointer: event.pointerId, from, raised: from, grip: height * MM_PER_UNIT - from, at });
        return;
      }
    }

    // Drawing a circuit board: a drag anywhere on the board draws its rectangle.
    if (props.drawing && event.button === 0 && props.focus === undefined) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const at = toDrawing(event);
      setHoleHover(undefined);
      setGesture({ type: 'draw-board', pointer: event.pointerId, kind: props.drawing, from: at, to: at, at: onCanvasOf(event) });
      return;
    }

    // Tilted, a 3D model under the pointer stands for its part, whatever of the board is drawn beneath it; a wire in 3D
    // for that wire.
    const hit = pickAt(event.clientX, event.clientY);
    // A pin on the table (of a part with no model) comes before a wire that ends on it: a new wire starts there.
    const pickedWire = element?.closest('[data-pin]') ? undefined : hit?.wire;
    const picked = hit?.wire === undefined ? hit : undefined;

    // A selected wire's bend handle: dragged, it bends the wire there (from the middle of a run, a new bend);
    // double-clicked, the bend comes out.
    const bend = element?.closest('[data-bend]')?.getAttribute('data-bend');
    const bending = bend ? bendHandle(bend) : undefined;
    const bentWire = bending && board.wires.find((w) => w.id === bending.wire);
    const bentRoute = bentWire && routeFor(bentWire.id);
    if (bending && bentWire && bentRoute && event.button === 0) {
      event.preventDefault();
      const at = toDrawing(event);
      const bends = (tilt ? bentWire.bends3d : bentWire.bends) ?? bentRoute.slice(1, -1);
      // A pointer press carries no count of clicks (a mouse click does): the second press of two is worked out here.
      const twice = bendPressedTwice({ at: event.timeStamp, x: event.clientX, y: event.clientY, on: bend ?? '' });
      if (bending.kind === 'corner' && twice) {
        props.onBend(
          bentWire.id,
          bends.filter((_, i) => i !== bending.index),
          tilt ? '3d' : '2d',
        );
        return;
      }
      const path = bending.kind === 'corner' ? [...bends] : [...bends.slice(0, bending.index), at, ...bends.slice(bending.index)];
      event.currentTarget.setPointerCapture(event.pointerId);
      setHoverModel(undefined);
      setGesture({ type: 'bend', wire: bentWire.id, pointer: event.pointerId, path, index: bending.index, start: at, moved: bending.kind === 'mid' });
      return;
    }

    // A part's turn ring, in 3D. It's drawn over the board, but a part beside it (or another part's model in front of
    // it) takes the press instead; its own part's label, or its own model reaching over it, doesn't.
    const ringed = element?.closest('[data-turn]')?.getAttribute('data-turn') ?? undefined;
    let spun: PlacedPart | undefined;
    if (ringed && pickedWire === undefined && picked?.pin === undefined) {
      const beneath = document.elementsFromPoint(event.clientX, event.clientY).find((el) => !el.closest('.turn-ring') && svg.current?.contains(el));
      const other = beneath?.closest('[data-part]')?.getAttribute('data-part');
      if ((picked && picked.part !== ringed) || (other && other !== ringed)) element = beneath ?? null;
      else spun = parts.get(ringed);
    }
    // A circuit board's ring: round the board, on the table.
    const spunBoard = ringed && !spun ? circuitBoards.find((doc) => doc.id === ringed) : undefined;

    // A meter lead: picked up from wherever it is. It's drawn over the board, flat, so in 3D it's taken hold of even
    // with a model behind it.
    const tool = element?.closest('[data-tool]')?.getAttribute('data-tool') as Tool | null | undefined;
    // (Not with a part in focus: nothing else on the board answers then.)
    if (tool && event.button === 0 && props.focus === undefined) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const pointer = toDrawing(event);
      const tip = tipOf(tool);
      setGesture({
        type: 'lead',
        tool,
        pointer: event.pointerId,
        offset: { x: tip.x - pointer.x, y: tip.y - pointer.y },
        at: tip,
        target: liveTarget(board, props.meter.leads[tool]),
      });
      return;
    }

    /** Tilted: starts a drag of the 3D camera with this press. */
    const cameraDrag = (mode: 'orbit' | 'slide') => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setGesture({ type: 'camera', mode, pointer: event.pointerId, last: { x: event.clientX, y: event.clientY }, grabbed: toDrawing(event), moved: false });
    };

    // A part is in focus: only it answers. Its own working piece is turned or held as ever (further down); a press
    // on the rest of it picks the piece under the pointer; anywhere else, the press moves the view. No menu.
    if (props.focus !== undefined) {
      if (event.button === 1 || event.button === 2 || (event.button === 0 && spaceHeld)) {
        rightPress.current = undefined;
        if (tilt) cameraDrag('slide');
        else camera.beginPan(event);
        return;
      }
      if (event.button !== 0) return;
      const model = picked?.part === props.focus && picked.pin === undefined && picked.handle === undefined ? picked : undefined;
      const symbol = !tilt && element?.closest('[data-part]')?.getAttribute('data-part') === props.focus;
      const works = model ? model.actuator : symbol && element?.closest('[data-actuator]')?.getAttribute('data-actuator') === props.focus;
      if (!works) {
        event.preventDefault();
        if (model) props.onPiece?.(model.inside ?? model.piece);
        else if (!symbol) {
          if (tilt) cameraDrag('orbit');
          else camera.beginPan(event);
        }
        return;
      }
    }

    // Panning: the middle button, the right button (a click there opens the menu instead), or Space+drag.
    if (event.button === 1 || event.button === 2 || (event.button === 0 && spaceHeld)) {
      rightPress.current = event.button === 2 ? { x: event.clientX, y: event.clientY, moved: false } : undefined;
      if (tilt) cameraDrag('slide');
      else camera.beginPan(event);
      return;
    }
    if (event.button !== 0) return;
    const point = toDrawing(event);
    const additive = event.shiftKey || event.ctrlKey || event.metaKey;

    // The second click of a click-click wire: land on a pin or a wire, or let go anywhere else.
    if (gesture?.type === 'wire' && gesture.pointer === undefined) {
      const target = landingAt(point, gesture.from, event);
      if (target) props.onConnect(gesture.from, target);
      setGesture(undefined);
      return;
    }

    // A wire in 3D: a click selects it (Shift or Ctrl: adds it to the selection, or takes it out).
    if (pickedWire !== undefined) {
      if (additive) {
        props.onSelect(toggle(selection, 'wire', pickedWire));
        return;
      }
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setHoverModel(undefined);
      setGesture({ type: 'press-wire', wire: pickedWire, pointer: event.pointerId, start: point });
      return;
    }

    // The raise handle above a selected model: dragged up or down, the part follows the pointer.
    if (picked?.handle === 'lift' && tilt) {
      const part = parts.get(picked.part);
      const rect = canvas.current?.getBoundingClientRect();
      const at = { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
      const height = part && tilt.heightAt(at, part);
      if (part && height !== undefined) {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setHoverModel(undefined);
        const from = part.raised ?? 0;
        setGesture({ type: 'raise', part: part.id, pointer: event.pointerId, from, raised: from, grip: height * MM_PER_UNIT - from, at });
        return;
      }
    }

    // A circuit board's turn ring: the same, a quarter turn at a time.
    if (spunBoard) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setHoverModel(undefined);
      const angle = angleRound(middleOf(spunBoard), point);
      setGesture({ type: 'spin', part: spunBoard.id, board: true, pointer: event.pointerId, from: 0, last: angle, swept: 0, rotation: 0, moved: false });
      return;
    }
    // In 3D, over a circuit board's top (no model, wire or handle in front of it): what's drawn flat lies under the
    // slab, out of sight, so it isn't what's pressed. The board's own holes and body are, further down.
    if (tilt && picked === undefined && boardUnder(event) !== undefined) element = null;

    // The turn ring: dragged round, or clicked for a quarter turn.
    if (spun) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setHoverModel(undefined);
      const angle = angleRound(spun, point);
      setGesture({ type: 'spin', part: spun.id, pointer: event.pointerId, from: spun.rotation, last: angle, swept: 0, rotation: spun.rotation, moved: false });
      return;
    }

    // A pin: a wire starts there. In 3D, a pin's point on its model; a pin on the table, where its part has no model.
    const pin = picked
      ? picked.pin !== undefined
        ? { part: picked.part, pin: picked.pin }
        : undefined
      : parsePin(element?.closest('[data-pin]')?.getAttribute('data-pin') ?? null);
    if (pin) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setHoverModel(undefined);
      setGesture({ type: 'wire', from: { pin }, pointer: event.pointerId, start: point, at: point, target: undefined, moved: false });
      return;
    }

    // A push button's cap, or a motor's shaft: held down for as long as the pointer is.
    const actuator = picked ? (picked.actuator ? picked.part : undefined) : element?.closest('[data-actuator]')?.getAttribute('data-actuator');
    // A knob's dial: dragged to turn it.
    const knob = actuator ? parts.get(actuator) : undefined;
    if (actuator && knob?.kind === 'joystick' && !additive) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      if (!(includes(selection, 'part', actuator) && size(selection) === 1)) props.onSelect(only('part', actuator));
      const height = picked?.height ?? 0;
      const start = toLevel(event, height);
      const trueSize = mountedFootprint(knob) !== undefined || (tilt !== undefined && drawnAs(actuator) !== 'plain');
      const travel = Math.max(capTravel(trueSize), STICK_MIN_PIXELS / scaleAt(start));
      setGesture({ type: 'stick', part: actuator, pointer: event.pointerId, start, height, travel, rotation: knob.rotation });
      return;
    }
    if (actuator && knob?.kind === 'knob' && !additive) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      if (!(includes(selection, 'part', actuator) && size(selection) === 1)) props.onSelect(only('part', actuator));
      setGesture({ type: 'turn', part: actuator, pointer: event.pointerId, startX: event.clientX, startY: event.clientY, from: turnOf(knob.props) });
      return;
    }
    if (actuator && !additive && holdable(parts.get(actuator))) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      // A motor held still is what you'd watch: its current climbs. A button pressed is for watching something else.
      if (parts.get(actuator)?.kind === 'motor' && !(includes(selection, 'part', actuator) && size(selection) === 1)) {
        props.onSelect(only('part', actuator));
      }
      holding.current.set(event.pointerId, actuator);
      props.onPress(actuator, true);
      return;
    }

    const partId = picked?.part ?? element?.closest('[data-part]')?.getAttribute('data-part');
    if (partId && parts.has(partId)) {
      event.preventDefault();
      if (additive) {
        props.onSelect(toggle(selection, 'part', partId));
        return;
      }
      // The second press of a double press: if it's let go where it is, the part is looked at close up. Dragged, it
      // moves the part like any other press (a click to pick a part and a quick drag to move it are two presses
      // too). Not a switch's lever, which two presses flip twice.
      const again = actuator !== partId && pressedTwice({ at: event.timeStamp, x: event.clientX, y: event.clientY, on: partId });
      const inSelection = includes(selection, 'part', partId);
      if (!inSelection) props.onSelect(only('part', partId));
      event.currentTarget.setPointerCapture(event.pointerId);
      setHoverModel(undefined);
      // Taken hold of by its 3D model: dragged along the level it was held at, so the model stays under the pointer.
      const height = picked?.height ?? 0;
      setGesture({
        type: 'move',
        ids: inSelection ? selection.parts : [partId],
        boards: inSelection ? circuitOnly(selection.boards) : [],
        pressed: partId,
        pressedBoard: false,
        pointer: event.pointerId,
        start: toLevel(event, height),
        delta: { x: 0, y: 0 },
        raw: { x: 0, y: 0 },
        moved: false,
        collapse: inSelection && size(selection) > 1,
        flip: actuator === partId,
        again,
        height,
      });
      return;
    }

    const wireId = element?.closest('[data-wire]')?.getAttribute('data-wire');
    if (wireId) {
      if (additive) {
        props.onSelect(toggle(selection, 'wire', wireId));
        return;
      }
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setGesture({ type: 'press-wire', wire: wireId, pointer: event.pointerId, start: point });
      return;
    }

    // A circuit board: its holes are as a part's pins are (a press on one starts a wire), the rest of it as a part's
    // body (a press picks it, a drag moves it, and everything on it). In 3D the drawn board lies on the table, under
    // its slab: the slab's top is found from the pointer instead.
    const pressedDoc = tilt ? boardUnder(event)?.doc : circuitBoards.find((doc) => doc.id === element?.closest('[data-cboard]')?.getAttribute('data-cboard'));
    const pressedHole = pressedDoc ? holeLandingAt(event, holeReach(point, pressedDoc)) : undefined;
    // Cutting a stripboard's strips: a click on one of its holes cuts there (or joins again).
    if (pressedHole && props.cutting === pressedHole.board) {
      event.preventDefault();
      props.onToggleCut?.(pressedHole.board, pressedHole.hole);
      return;
    }
    if (pressedHole && !additive) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setHoleHover(undefined);
      setGesture({ type: 'wire', from: { hole: pressedHole }, pointer: event.pointerId, start: point, at: point, target: undefined, moved: false });
      return;
    }
    if (pressedDoc) {
      event.preventDefault();
      if (additive) {
        props.onSelect(toggle(selection, 'board', pressedDoc.id));
        return;
      }
      const inSelection = includes(selection, 'board', pressedDoc.id);
      if (!inSelection) props.onSelect(only('board', pressedDoc.id));
      event.currentTarget.setPointerCapture(event.pointerId);
      setHoleHover(undefined);
      // Taken hold of by its top: in 3D, dragged along that level, so the board stays under the pointer.
      const height = tilt ? boardTop(pressedDoc) * UNITS_PER_MM : 0;
      setGesture({
        type: 'move',
        ids: inSelection ? selection.parts : [],
        boards: inSelection ? circuitOnly(selection.boards) : [pressedDoc.id],
        pressed: pressedDoc.id,
        pressedBoard: true,
        pointer: event.pointerId,
        start: toLevel(event, height),
        delta: { x: 0, y: 0 },
        raw: { x: 0, y: 0 },
        moved: false,
        collapse: inSelection && size(selection) > 1,
        flip: false,
        again: false,
        height,
      });
      return;
    }

    // Empty board, tilted: dragging turns the 3D view round it (and a click clears the selection). With Shift held it
    // draws a selection box instead, flat on the screen: whatever is drawn inside it is added to what's selected.
    if (tilt) {
      if (event.shiftKey && event.pointerType !== 'touch') {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const on = onCanvasOf(event);
        setHoverModel(undefined);
        setGesture({ type: 'box', pointer: event.pointerId, start: on, at: on, base: selection, moved: false, flat: true });
        return;
      }
      cameraDrag('orbit');
      return;
    }

    // Empty board. A finger pans the view (and a tap clears the selection); a mouse draws a selection box (or pans).
    if (event.pointerType === 'touch') {
      emptyTap.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
      camera.beginPan(event);
      return;
    }
    if (EMPTY_DRAG === 'pan') {
      if (!additive) props.onSelect(NOTHING);
      camera.beginPan(event);
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setGesture({ type: 'box', pointer: event.pointerId, start: point, at: point, base: additive ? selection : NOTHING, moved: false });
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (props.soldering) moveIron(event);
    if (fingers.current.has(event.pointerId)) fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const press = rightPress.current;
    if (press && !press.moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) > DRAG_SLOP) {
      rightPress.current = { ...press, moved: true };
    }
    if (gesture?.type === 'draw-board' && gesture.pointer === event.pointerId) {
      setGesture({ ...gesture, to: toDrawing(event), at: onCanvasOf(event) });
      return;
    }
    if (gesture?.type === 'track' && gesture.pointer === event.pointerId) {
      setGesture({ ...gesture, to: trackSpot(gesture.pcb, event) ?? onTopOf(gesture.pcb, event) });
      return;
    }
    if (gesture?.type === 'solder' && gesture.pointer === event.pointerId) {
      // Each hole the tip comes to, and any a quick drag went over on the way, is on the line.
      const over = solderHoleAt(event, gesture.board)?.hole;
      const last = gesture.path[gesture.path.length - 1];
      // On a PCB, each pad it comes to (there's nothing between pads but board).
      const pcb = circuitBoards.find((doc) => doc.id === gesture.board)?.kind === 'pcb';
      if (over !== undefined && over !== last && !(pcb && gesture.path.includes(over))) {
        setGesture({ ...gesture, path: [...gesture.path, ...(pcb ? [over] : holesBetween(last, over))] });
      }
      return;
    }
    if (gesture?.type === 'resize' && gesture.pointer === event.pointerId) {
      setGesture({ ...gesture, at: onTopOf(gesture.board, event) });
      return;
    }
    // Pointing at a circuit board's hole (not at a part or wire on it): it, and every hole joined to it, light up.
    if (!gesture) pointAtHole(event);
    if (gesture?.type === 'lead' && gesture.pointer === event.pointerId) {
      const point = toDrawing(event);
      const at = { x: point.x + gesture.offset.x, y: point.y + gesture.offset.y };
      setGesture({ ...gesture, at, target: leadTargetAt(at, gesture.tool) });
      return;
    }
    if (gesture?.type === 'camera' && gesture.pointer === event.pointerId && tilt) {
      const now = { x: event.clientX, y: event.clientY };
      const moved = gesture.moved || Math.hypot(now.x - gesture.last.x, now.y - gesture.last.y) > DRAG_SLOP;
      if (!moved) return;
      if (gesture.mode === 'orbit') tilt.orbitBy(now.x - gesture.last.x, now.y - gesture.last.y);
      else {
        const rect = canvas.current?.getBoundingClientRect();
        tilt.dragTo(gesture.grabbed, { x: now.x - (rect?.left ?? 0), y: now.y - (rect?.top ?? 0) });
      }
      setGesture({ ...gesture, last: now, moved });
      return;
    }
    if (gesture?.type === 'pinch' && gesture.pointers.includes(event.pointerId) && tilt) {
      const [a, b] = gesture.pointers.map((id) => fingers.current.get(id));
      if (!a || !b) return;
      const rect = canvas.current?.getBoundingClientRect();
      const between = { x: (a.x + b.x) / 2 - (rect?.left ?? 0), y: (a.y + b.y) / 2 - (rect?.top ?? 0) };
      const apart = Math.hypot(b.x - a.x, b.y - a.y);
      if (gesture.apart > 0 && apart > 0) tilt.dollyAt(apart / gesture.apart, between);
      tilt.dragTo(gesture.grabbed, between);
      setGesture({ ...gesture, apart });
      return;
    }
    if (gesture?.type === 'move' && gesture.pointer === event.pointerId) {
      const point = toLevel(event, gesture.height);
      const delta = { x: snap(point.x - gesture.start.x), y: snap(point.y - gesture.start.y) };
      const raw = { x: point.x - gesture.start.x, y: point.y - gesture.start.y };
      setGesture({ ...gesture, delta, raw, moved: gesture.moved || dragged(gesture.start, point) });
      return;
    }
    if (gesture?.type === 'bend' && gesture.pointer === event.pointerId) {
      // On the grid, as everything on the board is, unless Alt is held: then anywhere.
      const point = toDrawing(event);
      const at = event.altKey ? point : { x: snap(point.x), y: snap(point.y) };
      const path = gesture.path.map((p, i) => (i === gesture.index ? at : p));
      setGesture({ ...gesture, path, moved: gesture.moved || dragged(gesture.start, point) });
      return;
    }
    if (gesture?.type === 'raise' && gesture.pointer === event.pointerId && tilt) {
      const lifted = gesture.board ? circuitBoards.find((doc) => doc.id === gesture.part) : board.parts.find((p) => p.id === gesture.part);
      const rect = canvas.current?.getBoundingClientRect();
      const at = { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
      const height = lifted && tilt.heightAt(at, 'kind' in lifted && 'width' in lifted ? middleOf(lifted) : lifted);
      if (height === undefined) return;
      setGesture({ ...gesture, raised: cleanRaised(height * MM_PER_UNIT - gesture.grip), at });
      return;
    }
    if (gesture?.type === 'spin' && gesture.pointer === event.pointerId) {
      const turned = gesture.board ? circuitBoards.find((doc) => doc.id === gesture.part) : board.parts.find((p) => p.id === gesture.part);
      if (!turned) return;
      const angle = angleRound('width' in turned ? middleOf(turned) : turned, toDrawing(event));
      const swept = gesture.swept + wrapAngle(angle - gesture.last);
      // Past the middle of a quarter turn, it turns that quarter: it follows the pointer round, a quarter at a time.
      const rotation = quarters(gesture.from, Math.round(swept / (Math.PI / 2)));
      setGesture({ ...gesture, last: angle, swept, rotation, moved: gesture.moved || Math.abs(swept) > 0.15 });
      return;
    }
    if (gesture?.type === 'wire' && (gesture.pointer === undefined || gesture.pointer === event.pointerId)) {
      const point = toDrawing(event);
      setGesture({ ...gesture, at: point, target: landingAt(point, gesture.from, event), moved: gesture.moved || dragged(gesture.start, point) });
      return;
    }
    if (gesture?.type === 'press-wire' && gesture.pointer === event.pointerId) {
      if (tilt) return; // pulling a wire out of the middle of another stays with the 2D board, for now
      const point = toDrawing(event);
      if (!dragged(gesture.start, point)) return;
      // Pulled far enough: a new wire, starting from a junction where the press was.
      const route = routes.find((r) => r.id === gesture.wire);
      const spot = route && tapPoint(route.points, gesture.start);
      if (!spot) return; // too short a run to tap: it stays a click
      const from: Landing = { tap: { wire: gesture.wire, ...spot } };
      setGesture({ type: 'wire', from, pointer: event.pointerId, start: gesture.start, at: point, target: landingAt(point, from, event), moved: true });
      return;
    }
    if (gesture?.type === 'stick' && gesture.pointer === event.pointerId) {
      // Into the stick's own frame: its right, and away from its header (up the board, unturned).
      const at = toLevel(event, gesture.height);
      const angle = (-gesture.rotation * Math.PI) / 180;
      const dx = (at.x - gesture.start.x) / gesture.travel;
      const dy = -(at.y - gesture.start.y) / gesture.travel;
      props.onStick(gesture.part, dx * Math.cos(angle) + dy * Math.sin(angle), -dx * Math.sin(angle) + dy * Math.cos(angle));
      return;
    }
    if (gesture?.type === 'turn' && gesture.pointer === event.pointerId) {
      const travel = event.clientX - gesture.startX - (event.clientY - gesture.startY);
      const turn = Math.round(Math.min(1, Math.max(0, gesture.from + travel / TURN_PIXELS)) * 1000) / 1000;
      const now = parts.get(gesture.part);
      if (now && turn !== turnOf(now.props)) props.onTurn(gesture.part, turn);
      return;
    }
    if (gesture?.type === 'box' && gesture.pointer === event.pointerId) {
      if (gesture.flat) {
        const on = onCanvasOf(event);
        const moved = gesture.moved || Math.hypot(on.x - gesture.start.x, on.y - gesture.start.y) > DRAG_SLOP;
        setGesture({ ...gesture, at: on, moved });
        if (moved) props.onSelect(union(gesture.base, drawnIn(boxBetween(gesture.start, on))));
        return;
      }
      const point = toDrawing(event);
      const moved = gesture.moved || dragged(gesture.start, point);
      setGesture({ ...gesture, at: point, moved });
      if (moved) {
        const box = boxBetween(gesture.start, point);
        props.onSelect(union(gesture.base, { ...inBox(parts.values(), routes, box), boards: boardsInside(box) }));
      }
      return;
    }
    // In 3D, with nothing held: what's under the pointer, so it can show what a press would take hold of.
    if (tilt && !gesture && event.pointerType !== 'touch') {
      const under = pickAt(event.clientX, event.clientY);
      // With a part in focus, nothing else is under the pointer as far as the board goes; and the part's own pins
      // aren't for wiring from.
      const picked = props.focus === undefined ? under : onlyFocused(under, props.focus);
      pointAs(event.target, hoverWorkOf(picked));
      // Looked through, or on the part in focus, which piece of the model it's on counts too: that piece's card goes
      // beside the pointer. So does whether it has been looked for since the board was last looked at that way.
      const through = props.lens === 'xray' || props.focus !== undefined;
      const known = !through || !picked || pointedAt !== undefined;
      const same = known && (['part', 'actuator', 'wire', 'handle', 'pin', ...(through ? (['piece', 'inside'] as const) : [])] as const).every((key) => picked?.[key] === hoverModel?.[key]);
      if (!same) {
        setHoverModel(picked);
        const rect = canvas.current?.getBoundingClientRect();
        const at = { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
        if (picked?.pin !== undefined) setPadAt(at);
        if (through && picked) setPointedAt(at);
      }
    }
    camera.onPointerMove(event);
  };

  /** Lets go of a push button held by this pointer, if it's holding one. */
  const release = (pointer: number): boolean => {
    const held = holding.current.get(pointer);
    if (held === undefined) return false;
    holding.current.delete(pointer);
    props.onPress(held, false);
    return true;
  };

  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    fingers.current.delete(event.pointerId);
    const tap = emptyTap.current;
    if (tap?.pointer === event.pointerId) {
      emptyTap.current = undefined;
      if (Math.hypot(event.clientX - tap.x, event.clientY - tap.y) <= DRAG_SLOP && props.focus === undefined) props.onSelect(NOTHING);
    }
    if (release(event.pointerId)) return;
    if (gesture?.type === 'solder' && gesture.pointer === event.pointerId) {
      // A touch on one hole solders it (or, soldered, takes its solder off); drawn across holes, a line of solder.
      if (gesture.path.length === 1) props.onToggleJoint?.(gesture.board, gesture.path[0]);
      else props.onSolderLine?.(gesture.board, gesture.path);
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'track' && gesture.pointer === event.pointerId) {
      // Let go anywhere on the PCB (at a pad, a track's end, or on the grid): the track's drawn there. What it joins is
      // whatever copper it touches, now or once a part's put there (layout/islands.ts).
      const end = trackSpot(gesture.pcb, event);
      if (end && Math.hypot(end.x - gesture.start.x, end.y - gesture.start.y) > 0.1) {
        props.onAddTrack?.(gesture.pcb, { points: trackPath(gesture.start, end), width: props.trackWidth ?? 0.5 });
      } else if (gesture.on !== undefined) {
        // A click on a track, nothing drawn: it's picked (and Delete takes it away), as with the track tool put down.
        props.onSelect(gesture.add ? toggle(selection, 'board', gesture.on) : only('board', gesture.on));
      }
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'resize' && gesture.pointer === event.pointerId) {
      if (resizedTo) props.onResizeBoard?.(gesture.board, resizedTo);
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'draw-board' && gesture.pointer === event.pointerId) {
      const drawn = rectBetween(toMm(gesture.from), toMm(gesture.to));
      // A click isn't a board: it takes a drag to draw one.
      if (drawn.width >= SMALLEST_DRAWN && drawn.height >= SMALLEST_DRAWN) props.onDrawBoard?.(gesture.kind, drawn);
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'camera' && gesture.pointer === event.pointerId) {
      // A click on empty table (not a drag, and not the right button's menu) clears the selection. Not with a part
      // in focus: it stays the one that's picked.
      if (!gesture.moved && gesture.mode === 'orbit' && props.focus === undefined) props.onSelect(NOTHING);
      if (gesture.moved && rightPress.current) rightPress.current = { ...rightPress.current, moved: true };
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'pinch' && gesture.pointers.includes(event.pointerId)) {
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'move' && gesture.pointer === event.pointerId) {
      if (gesture.moved && (gesture.delta.x !== 0 || gesture.delta.y !== 0 || gesture.raw.x !== 0 || gesture.raw.y !== 0)) props.onMove(gesture.ids, gesture.delta.x, gesture.delta.y, gesture.raw, gesture.boards);
      else if (!gesture.moved && gesture.again && props.onFocus) {
        if (!(includes(selection, 'part', gesture.pressed) && size(selection) === 1)) props.onSelect(only('part', gesture.pressed));
        props.onFocus(gesture.pressed, { x: event.clientX, y: event.clientY });
      } else if (!gesture.moved && gesture.flip) props.onFlip(gesture.pressed);
      else if (!gesture.moved && gesture.collapse) props.onSelect(only(gesture.pressedBoard ? 'board' : 'part', gesture.pressed));
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'lead' && gesture.pointer === event.pointerId) {
      props.onLead(gesture.tool, gesture.target); // nothing to touch: back in its socket
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'press-wire' && gesture.pointer === event.pointerId) {
      props.onSelect(only('wire', gesture.wire)); // a click: select it
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'wire' && gesture.pointer === event.pointerId) {
      if (gesture.target) {
        props.onConnect(gesture.from, gesture.target);
        setGesture(undefined);
      } else if (!gesture.moved && ('pin' in gesture.from || 'hole' in gesture.from)) {
        // A click on a pin, or on a hole (as on a pin): now click the other end.
        setGesture({ ...gesture, pointer: undefined });
      } else {
        setGesture(undefined);
      }
      return;
    }
    if (gesture?.type === 'turn' && gesture.pointer === event.pointerId) {
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'stick' && gesture.pointer === event.pointerId) {
      props.onStick(gesture.part, 0, 0);
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'bend' && gesture.pointer === event.pointerId) {
      if (gesture.moved) props.onBend(gesture.wire, gesture.path, tilt ? '3d' : '2d');
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'raise' && gesture.pointer === event.pointerId) {
      if (gesture.raised !== gesture.from) (gesture.board ? props.onRaiseBoard : props.onRaise)?.([gesture.part], gesture.raised - gesture.from);
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'spin' && gesture.pointer === event.pointerId) {
      // Let go: turned to where it was shown, or, for a click on the ring, a quarter turn on (as R does).
      const to = gesture.moved ? gesture.rotation : quarters(gesture.from, 1);
      if (to !== gesture.from && gesture.board) props.onTurnBoard?.(gesture.part, (to - gesture.from) / 90);
      else if (to !== gesture.from) props.onRotate(gesture.part, to);
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'box' && gesture.pointer === event.pointerId) {
      if (!gesture.moved) props.onSelect(gesture.base); // a plain click on empty board clears the selection
      setGesture(undefined);
      return;
    }
    camera.onPointerUp(event);
  };

  const onContextMenu = (event: MouseEvent<SVGSVGElement>) => {
    event.preventDefault();
    const press = rightPress.current;
    rightPress.current = undefined;
    if (press?.moved) return; // that was a pan
    if (props.focus !== undefined) return; // nothing on the board is changed while a part is in focus
    if (gesture?.type === 'wire') {
      setGesture(undefined);
      return;
    }
    const element = event.target instanceof Element ? event.target : null;
    const at = toDrawing(event);
    // A wire's bend handle is its wire's: whatever else is near it.
    const handled = bendHandle(element?.closest('[data-bend]')?.getAttribute('data-bend') ?? '')?.wire;
    // In 3D, a model stands for its part, and a wire for itself, over whatever is drawn beneath them.
    const hit = handled === undefined ? pickAt(event.clientX, event.clientY) : undefined;
    const menuWire = handled ?? hit?.wire;
    if (menuWire !== undefined) {
      if (!includes(selection, 'wire', menuWire)) props.onSelect(only('wire', menuWire));
      props.onMenu({ kind: 'wire', id: menuWire }, event.clientX, event.clientY, at);
      return;
    }
    const partId =
      hit?.part ??
      element?.closest('[data-part]')?.getAttribute('data-part') ??
      parsePin(element?.closest('[data-pin]')?.getAttribute('data-pin') ?? null)?.part;
    if (partId && parts.has(partId)) {
      if (!includes(selection, 'part', partId)) props.onSelect(only('part', partId));
      props.onMenu({ kind: 'part', id: partId }, event.clientX, event.clientY, at);
      return;
    }
    const wireId = element?.closest('[data-wire]')?.getAttribute('data-wire');
    if (wireId) {
      if (!includes(selection, 'wire', wireId)) props.onSelect(only('wire', wireId));
      props.onMenu({ kind: 'wire', id: wireId }, event.clientX, event.clientY, at);
      return;
    }
    const circuitId = element?.closest('[data-track]')?.getAttribute('data-track') ?? (tilt ? boardUnder(event)?.doc.id : element?.closest('[data-cboard]')?.getAttribute('data-cboard'));
    if (circuitId) {
      if (!includes(selection, 'board', circuitId)) props.onSelect(only('board', circuitId));
      props.onMenu({ kind: 'circuit', id: circuitId }, event.clientX, event.clientY, at);
      return;
    }
    props.onMenu({ kind: 'board' }, event.clientX, event.clientY, at);
  };

  const onPointerCancel = (event: PointerEvent<SVGSVGElement>) => {
    fingers.current.delete(event.pointerId);
    if (emptyTap.current?.pointer === event.pointerId) emptyTap.current = undefined;
    if (release(event.pointerId)) return;
    setGesture(undefined);
    camera.onPointerUp(event);
  };

  const wiring = gesture?.type === 'wire' ? gesture : undefined;
  // The one circuit board picked, in 2D: handles at its corners and sides, to resize it by (shown where it's resized to).
  const resizable = (() => {
    if (props.focus !== undefined || size(selection) !== 1 || props.drawing !== undefined || (gesture?.type === 'move' && gesture.moved) || gesture?.type === 'spin' || gesture?.type === 'raise') return undefined;
    return shownBoards.find((doc) => doc.id === selection.boards[0]);
  })();
  const boxing = gesture?.type === 'box' && gesture.moved ? gesture : undefined;
  const spinning = gesture?.type === 'spin' ? gesture : undefined;
  const raising = gesture?.type === 'raise' ? gesture : undefined;
  // The one wire selected shows its bends' handles, on the route it's drawn along in the view it's seen in.
  const bendable = selection.wires.length === 1 && selection.parts.length === 0 ? selection.wires[0] : undefined;
  const bendRoute = (() => {
    if (!bendable) return undefined;
    const route = routeFor(bendable);
    if (!route || gesture?.type !== 'bend' || gesture.wire !== bendable) return route;
    return [route[0], ...gesture.path, route[route.length - 1]];
  })();
  // In 3D, the one part selected gets a ring to turn it by (not while it's being dragged).
  const ringFor = (() => {
    // Not while a part is in focus: it stays where it is, as it's turned.
    if (!tilt || props.focus !== undefined || selection.parts.length !== 1 || selection.wires.length > 0 || (gesture?.type === 'move' && gesture.moved)) return undefined;
    const part = parts.get(selection.parts[0]);
    return part && !isPoint(part.kind) ? part : undefined;
  })();
  const lifted = gesture?.type === 'move' && gesture.moved ? gesture.ids : spinning && !spinning.board ? [spinning.part] : [];
  // In 3D, the one circuit board selected gets a ring to turn it by and a handle to raise it by, as a part does.
  const boardRing = (() => {
    if (!tilt || props.focus !== undefined || size(selection) !== 1 || (gesture?.type === 'move' && gesture.moved) || gesture?.type === 'resize') return undefined;
    // While it's turning, the ring stays as it was when the turn began.
    if (spinning?.board) return circuitBoards.find((doc) => doc.id === spinning.part);
    return shownBoards.find((doc) => doc.id === selection.boards[0]);
  })();
  // What a press would do, shown by the pointer: take hold of a model, or work it (turn a knob, hold a shaft).
  const hoverWork = hoverWorkOf(hoverModel);
  // Nothing under the pointer any more (it left, a press began, or the board went back to 2D): its shape goes back to
  // the board's own.
  useEffect(() => {
    if (!hoverModel || !tilt) pointAs(null, undefined);
  });
  // In 3D, the pin a wire would start from or land on, and where its name goes: beside the pointer.
  const padNamed = (() => {
    if (!tilt) return undefined;
    if (wiring) {
      const target = wiring.target && 'pin' in wiring.target ? wiring.target.pin : undefined;
      return target && { pin: target, at: toCanvas(wiring.at) };
    }
    return hoverModel?.pin !== undefined ? { pin: { part: hoverModel.part, pin: hoverModel.pin }, at: padAt } : undefined;
  })();
  // In 3D with the board looked through, the piece of a model the pointer is on: one inside the part, where it's on
  // one, or else the piece of its outside. Not a pin's point, a wire or the raise handle, which say what they are;
  // and not while something is held or dragged (a part, a wire, the view), when nothing is being pointed at.
  const pointedPiece = (() => {
    if (!tilt || (props.lens !== 'xray' && props.focus === undefined) || !hoverModel || !pointedAt || wiring || gesture) return undefined;
    if (hoverModel.pin !== undefined || hoverModel.wire !== undefined || hoverModel.handle !== undefined) return undefined;
    const piece = hoverModel.inside ?? hoverModel.piece;
    return piece === undefined ? undefined : { part: hoverModel.part, piece, at: pointedAt };
  })();
  const padPart = padNamed && parts.get(padNamed.pin.part);
  const classes = [
    'board',
    (camera.panning || (gesture?.type === 'camera' && gesture.moved) || gesture?.type === 'pinch') && 'panning',
    tilt && 'tilted',
    // In 3D the wires are 3D: the flat ones go, or, traced, show faintly under them.
    tilt && (trace ? 'traced-3d' : 'wires-3d'),
    props.lens === 'heat' && 'heat-on',
    props.lens === 'xray' && 'xray-on',
    props.focus !== undefined && 'focusing',
    spaceHeld && 'space',
    wiresAside && 'wires-aside',
    gesture?.type === 'move' && gesture.moved && 'moving',
    props.drawing && 'drawing-board',
    props.cutting !== undefined && 'cutting-strips',
    props.soldering === true && 'soldering',
    // On a circuit board's hole a press starts a wire, as on a pin; between them it takes hold of the board.
    holeHover !== undefined && 'on-hole',
    props.tracing !== undefined && 'drawing-tracks',
    spinning && 'spinning',
    raising && 'raising',
    gesture?.type === 'bend' && 'bending',
    gesture?.type === 'resize' && 'resizing',
    gesture?.type === 'lead' && 'dragging',
    wiring && 'wiring',
    boxing && 'boxing',
  ];

  return (
    <div
      className={tilt ? 'canvas tilted' : 'canvas'}
      ref={canvas}
      data-room={roomAlongTop(camera.size.width, tilt !== undefined)}
      data-hover={hoverWork}
      onPointerEnter={() => {
        hovering.current = true;
      }}
      onPointerLeave={() => {
        hovering.current = false;
        setHoverModel(undefined);
        // Off the canvas, nothing on a circuit board is pointed at.
        setHoleHover(undefined);
        setHoleNear(undefined);
      }}
    >
      {/* The table: the board itself, on an element of its own that the 3D view tilts (docs/3d.md). */}
      <div
        className="table"
        style={
          table && {
            inset: 'auto',
            left: 0,
            top: 0,
            width: box.width * table.k,
            height: box.height * table.k,
            transform: tableTransform(table.m, box, table.k),
          }
        }
      >
        <svg
          ref={svg}
          className={classes.filter(Boolean).join(' ')}
          viewBox={`${String(box.x)} ${String(box.y)} ${String(box.width)} ${String(box.height)}`}
          role="group"
          aria-label="Your board"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onContextMenu={onContextMenu}
        >
          <defs>
            <pattern id="board-dots" x={-GRID / 2} y={-GRID / 2} width={GRID} height={GRID} patternUnits="userSpaceOnUse">
              <circle cx={GRID / 2} cy={GRID / 2} r="1" className="canvas-dot" />
            </pattern>
            <radialGradient id="board-led-glow">
              <stop offset="0%" stopColor="var(--led)" stopOpacity="0.95" />
              <stop offset="30%" stopColor="var(--led)" stopOpacity="0.35" />
              <stop offset="100%" stopColor="var(--led)" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="board-heat-glow">
              <stop offset="0%" stopColor="var(--hot)" stopOpacity="0.7" />
              <stop offset="100%" stopColor="var(--hot)" stopOpacity="0" />
            </radialGradient>
          </defs>

          <rect className="canvas-bg" x={-PLANE} y={-PLANE} width={2 * PLANE} height={2 * PLANE} fill="url(#board-dots)" />
          {/* Looked at for heat, the table is its own blue: over the whole of it, under everything else. */}
          {props.lens === 'heat' && <rect className="heat-table" x={-PLANE} y={-PLANE} width={2 * PLANE} height={2 * PLANE} fill={HEAT_TABLE} />}
          {/* The circuit boards, true size: drawn in millimetres. */}
          {(shownBoards.length > 0 || boardDraft) && (
            <g transform={`scale(${String(UNITS_PER_MM)})`}>
              {/* In 3D each board is its slab (a raised one would show its flat drawing below it): only a board being
                  drawn is drawn here, on the table. */}
              <CircuitBoards
                boards={tilt ? [] : shownBoards}
                picked={selection.boards}
                lit={tilt ? [] : litHoles}
                near={holeNear && nearBoard && !gesture && !tilt ? { board: nearBoard, hole: holeNear.hole } : undefined}
                pointed={holeHover && holeBoard && !tilt ? { board: holeBoard, hole: holeHover.hole } : undefined}
                draft={boardDraft}
                pads={pcbPads}
                draftTrack={trackDraft}
                joints={solderBlobs}
                loose={tilt ? [] : loose}
                solderDraft={tilt ? undefined : solderDraft}
              />
              {resizable && !tilt && <ResizeHandles doc={resizable} size={RESIZE_HANDLE / (scale * UNITS_PER_MM)} />}
            </g>
          )}

          {routes.map(({ wire, d }) => {
            const look = selection.wires.includes(wire.id) ? 'wire-line selected' : onNet?.wires.includes(wire.id) ? 'wire-line on-net' : 'wire-line';
            // Made while W is held: it stays in sight as the others step aside.
            return <path key={wire.id} className={aside && !aside.has(wire.id) ? `${look} made-aside` : look} d={d} />;
          })}
          {routes.map(({ wire, d }) => (
            <path key={wire.id} className="wire-hit" data-wire={wire.id} d={d} aria-label={`Wire ${wire.label}`} />
          ))}
          {cables.map(({ cable, d, plug }) => (
            <UsbCable key={cable.owner} d={d} at={plug.at} out={plug.out} />
          ))}

          {props.lens === 'heat' && <HeatLayer sim={sim} parts={parts} routes={routes} />}
          <LiveUnder sim={sim} parts={parts} routes={routes} />

          {shown.parts.map((part) => (
            <PartView
              key={part.id}
              part={part}
              sim={sim}
              drawn={drawnAs(part.id)}
              selected={selection.parts.includes(part.id)}
              flagged={props.flagged?.has(part.id) === true}
              focused={props.focus === part.id}
              loose={part.onBoard === undefined ? undefined : legsOutOfHoles(shown, part)}
              onSelect={(additive) => {
                if (props.focus !== undefined) return;
                props.onSelect(additive ? toggle(selection, 'part', part.id) : only('part', part.id));
              }}
            />
          ))}

          <LiveOver sim={sim} parts={parts} drawnAs={drawnAs} hoverPin={wiring ? undefined : hoverPin} onReplace={props.onReplace} />

          {pinsOf(parts.values()).map(({ ref, at }) => {
            const key = pinKey(ref);
            const isEnd = (landing: Landing | undefined) => landing !== undefined && 'pin' in landing && samePin(landing.pin, ref);
            const lit = wiring && (isEnd(wiring.from) || isEnd(wiring.target));
            const pointKind = parts.get(ref.part)?.kind;
            const junction = pointKind !== undefined && isPoint(pointKind);
            // In 3D, a model's pins are its own: its wires meet them there, not on the table.
            const hidden = drawnAs(ref.part) === 'modelled';
            const netted = onNet?.pins.some((pin) => samePin(pin, ref)) === true;
            const onBoard = parts.get(ref.part)?.onBoard !== undefined;
            const className = ['pin-group', junction ? 'junction-pin' : connected.has(key) ? 'connected' : 'open', lit && 'lit', netted && 'on-net', onBoard && 'on-board', hidden && 'unshown']
              .filter(Boolean)
              .join(' ');
            return (
              <g
                key={key}
                className={className}
                data-pin={key}
                onPointerEnter={() => {
                  setHoverPin(ref);
                }}
                onPointerLeave={() => {
                  setHoverPin((current) => (current && samePin(current, ref) ? undefined : current));
                }}
              >
                <circle className="pin-hit" cx={at.x} cy={at.y} r={10} />
                <circle className="pin" cx={at.x} cy={at.y} r={4} />
              </g>
            );
          })}

          {bendable && bendRoute && <BendHandles wire={bendable} route={bendRoute} />}

          {/* Over everything on the board, to be seen; a press on a part beside it still takes that part. */}
          {ringFor && <TurnRing id={ringFor.id} at={ringFor} radius={ringRadius(ringFor)} toward={tilt?.towards() ?? { x: 0, y: 1 }} spin={spinning} />}
          {boardRing && (
            <TurnRing
              id={boardRing.id}
              at={middleOf(boardRing)}
              radius={(Math.hypot(boardRing.width, boardRing.height) / 2) * UNITS_PER_MM + RING_GAP}
              toward={tilt?.towards() ?? { x: 0, y: 1 }}
              spin={spinning?.board ? spinning : undefined}
            />
          )}

          {/* In 3D the wire being drawn is in the 3D layer, from pin to pin: not on the table. */}
          {wiring && !tilt && <WireInProgress board={shown} parts={parts} wiring={wiring} />}

          {boxing && !boxing.flat && <rect className="marquee" {...boxBetween(boxing.start, boxing.at)} />}

          {/* In 3D what a lead would land on is up off the table: it's marked over the board, with the leads. */}
          {gesture?.type === 'lead' && gesture.target && !tilt && (
            <SnapMark at={targetPoint(gesture.target)} radius={9 / scaleAt(gesture.at)} />
          )}

          {ghost && (
            <g className="ghost-part" transform={`translate(${String(ghost.at.x)} ${String(ghost.at.y)})`}>
              <PartSymbol kind={ghost.kind} />
            </g>
          )}

        </svg>
      </div>

      {props.over?.({
        parts: shown.parts,
        circuitBoards: resizing ? circuitBoards : boards3d,
        wires: shown.wires,
        selectedWires: selection.wires,
        wiresAside: aside,
        hovered: hoverModel?.wire === undefined ? hoverModel?.part : undefined,
        held: lifted,
        lifter: spinning ? undefined : ringFor?.id,
        trace,
        // A part's pins show where wires join it while it's pointed at or selected; every part's, while a wire's drawn.
        // None while a part is in focus: nothing is wired then.
        pads: props.focus !== undefined ? [] : wiring ? 'all' : [...selection.parts, ...(hoverModel && hoverModel.wire === undefined ? [hoverModel.part] : [])],
        draft:
          wiring && ('pin' in wiring.from || 'hole' in wiring.from)
            ? {
                from: 'pin' in wiring.from ? wiring.from.pin : undefined,
                fromSpot: 'hole' in wiring.from ? holeSpot(wiring.from.hole) : undefined,
                to: wiring.target && 'pin' in wiring.target ? wiring.target.pin : undefined,
                toSpot: wiring.target && 'hole' in wiring.target ? holeSpot(wiring.target.hole) : undefined,
                at: wiring.at,
              }
            : undefined,
        pointed: pointedPiece,
      })}

      {padNamed && padPart && <PadTip sim={sim} part={padPart} pin={padNamed.pin.pin} at={padNamed.at} />}
      {resizing && resizingDoc && resizedTo && (
        <p className="board-hint" role="status">
          {resizingDoc.label}: {describe({ ...resizingDoc, ...resizedTo })}
        </p>
      )}
      {holeHover && holeBoard && <HoleTip board={board} doc={holeBoard} hole={holeHover.hole} sim={sim} at={holeHover.at} />}

      {draftSize && (
        <div className="size-label" style={{ left: draftSize.at.x + 18, top: draftSize.at.y + 14 }} role="status">
          {draftSize.text}
        </div>
      )}
      {raising && (
        <div className="raise-label" style={{ left: raising.at.x + 18, top: raising.at.y - 12 }} role="status">
          {raising.raised === 0 ? 'On the table' : `${String(raising.raised)} mm above the table`}
        </div>
      )}

      {/* Over the board, flat and in screen pixels: the meter's sockets, its display and its leads. */}
      <svg
        className="board-hud"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <g className="dock" aria-hidden="true">
          {tools.map((tool) => (
            <g key={tool}>
              <circle className={`jack jack-${tool}`} cx={jack(tool).x} cy={jack(tool).y} r="5" />
              <text className="jack-label" x={jack(tool).x + 12} y={jack(tool).y + 4}>
                {TOOL_LABEL[tool]}
              </text>
            </g>
          ))}
          <MeterChip
            sim={sim}
            board={board}
            meter={props.meter}
            hideReading={props.hideReading}
            at={{ x: (props.meter.mode === 'volts' ? JACK_X.black : JACK_X.clamp) + 46, y: jackY }}
          />
        </g>
        {boxing?.flat && <rect className="marquee" {...boxBetween(boxing.start, boxing.at)} />}
        {/* In 3D, a circuit board's handles and the hole pointed at, drawn over its top (the drawing on the table is
            under its slab): its resize handles, the handle to raise it, the board it would be resized to. */}
        {tilt && holeNear && nearBoard && !gesture && <HoleCross tilt={tilt} doc={nearBoard} hole={holeNear.hole} ringed={holeHover !== undefined} />}
        {tilt && trackDraft && gesture?.type === 'track' && (
          <HudTrack tilt={tilt} points={trackDraft.points} top={boardTop(circuitBoards.find((doc) => doc.id === gesture.pcb) ?? { kind: 'pcb', x: 0, y: 0, width: 0, height: 0 })} />
        )}
        {tilt && resizable && <HudResizeHandles tilt={tilt} doc={resizable} />}
        {tilt && resizing && resizingDoc && resizedTo && <HudOutline tilt={tilt} doc={{ ...resizingDoc, ...resizedTo }} />}
        {tilt && boardRing && !spinning && <LiftHandle tilt={tilt} doc={boardRing} />}
        {/* In 3D, the holes a part being moved goes into: a ring on each (red where a leg misses a hole). */}
        {tilt && gesture?.type === 'move' && gesture.moved && (
          <LandingMarks tilt={tilt} parts={gesture.ids.flatMap((id) => parts.get(id) ?? [])} boards={shownBoards} board={shown} />
        )}
        {gesture?.type === 'lead' && gesture.target && tilt && <SnapMark at={spotOf(gesture.target)} radius={9} />}
        {tools.map((tool) => {
          const inHand = held(tool) !== undefined;
          return (
            <g key={tool} className={inHand ? `tool tool-${tool} held` : `tool tool-${tool}`} data-tool={tool}>
              <ToolShape tool={tool} tip={tipOnCanvas(tool)} jack={jack(tool)} resting={!inHand && !placed(tool)} />
            </g>
          );
        })}
        {/* The soldering iron: in its stand, picked up by its handle; in hand, its tip at the pointer (placed there
            straight, by placeIron), its cable back to the stand. */}
        {props.ironShown === true && <IronStand stand={ironStand} rest={ironRest} held={props.soldering === true} />}
        {props.ironShown === true && props.soldering === true && (
          <g className="iron in-hand">
            <path ref={ironCable} className="iron-cable" />
            <g ref={ironHand} className="iron-held">
              <IronShape hot />
            </g>
          </g>
        )}
      </svg>
      {props.onShowIron && (
        <button
          type="button"
          className={props.ironShown === true ? 'iron-toggle on' : 'iron-toggle'}
          style={{ left: IRON_STAND_X - 62 }}
          aria-pressed={props.ironShown === true}
          title={props.ironShown === true ? 'Put the soldering iron away' : 'Get the soldering iron out (J picks it up)'}
          aria-label={props.ironShown === true ? 'Put the soldering iron away' : 'Get the soldering iron out'}
          onClick={() => {
            props.onShowIron?.(props.ironShown !== true);
          }}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path className="iron-toggle-bit" d="M3 17 L6.5 13.5" />
            <path className="iron-toggle-handle" d="M8.5 11.5 L16 4" />
          </svg>
        </button>
      )}

      <div className="zoom" role="group" aria-label={tilt ? 'View' : 'Zoom'}>
        {props.tools}
        {tilt && (
          <>
            <button
              type="button"
              onClick={() => {
                tilt.turnBy(1);
              }}
              aria-label="Turn the view left"
              title="Turn the view left"
            >
              ⟲
            </button>
            <button
              type="button"
              onClick={() => {
                tilt.turnBy(-1);
              }}
              aria-label="Turn the view right"
              title="Turn the view right"
            >
              ⟳
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => {
            if (tilt) tilt.zoomBy(1 / 1.25);
            else camera.zoomOut();
          }}
          aria-label="Zoom out"
          title="Zoom out"
        >
          −
        </button>
        <button
          type="button"
          className="zoom-level"
          onClick={() => {
            if (tilt) tilt.frame(boardBounds(board));
            else camera.show(boardBounds(board));
          }}
          title="Fit the parts on screen"
          aria-label="Fit the parts on screen"
        >
          {`${String(tilt ? tilt.zoomPercent() : camera.zoomPercent)}%`}
        </button>
        <button
          type="button"
          onClick={() => {
            if (tilt) tilt.zoomBy(1.25);
            else camera.zoomIn();
          }}
          aria-label="Zoom in"
          title="Zoom in"
        >
          +
        </button>
      </div>
      {props.children}
    </div>
  );
}

function PartView(props: {
  readonly part: PlacedPart;
  readonly sim: BoardSim;
  /** In 3D, whether its symbol is drawn: not when its model stands for it, faintly when the 2D drawing is traced. */
  readonly drawn: Drawn;
  readonly selected: boolean;
  /** A check has found something about it: outlined in warning colour. */
  readonly flagged: boolean;
  /** Whether it's the part in focus: the one part that still answers while one is. */
  readonly focused: boolean;
  /** Enter selects just this part; Shift+Enter adds it to (or takes it from) the selection. */
  readonly onSelect: (additive: boolean) => void;
  /** On a circuit board, its legs that aren't in a hole. */
  readonly loose?: readonly string[];
}) {
  const { part, sim, selected } = props;
  // Re-renders only when the part's state changes (fine → over its rating → burnt), not every frame.
  const status = useSyncExternalStore(sim.subscribe, () => statusOf(sim.getSnapshot().parts[part.id]));
  const lines = labelLines(part);
  const spot = labelSpot(part);
  const outline = partBox(part);
  const { name } = CATALOG[part.kind];
  const box = boxOf(part);
  const { Actuator, FootprintActuator } = VIEWS[part.kind];
  // On a circuit board, a part is drawn as itself, true size; off one, as its symbol. Its outline hugs it closer.
  const footprint = mountedFootprint(part);
  const pad = part.onBoard === undefined ? 8 : 3;

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      props.onSelect(event.shiftKey);
    }
  };

  return (
    <g
      className={`part ${part.kind} ${status}${selected ? ' selected' : ''}${props.flagged ? ' flagged' : ''}${props.focused ? ' in-focus' : ''}${part.onBoard === undefined ? '' : ' on-board'}${props.drawn === 'plain' ? '' : ` ${props.drawn}`}`}
      data-part={part.id}
      role="button"
      tabIndex={0}
      aria-label={`${partTitle(part)}, ${name}${lines[1] ? ` ${lines[1]}` : ''}`}
      aria-pressed={selected}
      onKeyDown={onKeyDown}
    >
      <rect
        className="selection"
        x={outline.x - pad}
        y={outline.y - pad}
        width={outline.width + 2 * pad}
        height={outline.height + 2 * pad}
        rx={part.onBoard === undefined ? 10 : 3}
      />
      <g transform={placeAt(part)}>
        <rect className="part-hit" x={box.x} y={box.y} width={box.width} height={box.height} />
        {footprint ? (
          <FootprintView
            kind={part.kind}
            props={part.props}
            footprint={footprint}
            loose={props.loose}
            rotation={part.rotation}
            overlay={FootprintActuator && <FootprintActuator part={part} sim={sim} />}
          />
        ) : (
          <>
            <PartSymbol kind={part.kind} />
            {Actuator && <Actuator part={part} sim={sim} />}
          </>
        )}
      </g>
      {lines.map((line, i) => {
        const at = lineAt(part, i, lines.length);
        return (
          <text key={i} className={i === 0 ? 'label' : 'value'} x={at.x} y={at.y} textAnchor={spot.anchor}>
            {line}
          </text>
        );
      })}
    </g>
  );
}

interface Route {
  readonly wire: Board['wires'][number];
  readonly d: string;
}

/** Under the parts: current flowing along the wires, and the glow of hot or lit parts. */
function LiveUnder(props: { readonly sim: BoardSim; readonly parts: ReadonlyMap<string, PlacedPart>; readonly routes: readonly Route[] }) {
  const snapshot = useSyncExternalStore(props.sim.subscribe, props.sim.getSnapshot);
  return (
    <g className="live" aria-hidden="true">
      {props.routes.map(({ wire, d }) => {
        const reading = snapshot.wires[wire.id];
        if (!reading || flowSpeed(reading.amps) === 0) return null;
        return (
          <path
            key={wire.id}
            className="flow"
            d={d}
            strokeDasharray={`0 ${String(DOT_SPACING)}`}
            strokeDashoffset={-(reading.flow % DOT_SPACING)}
          />
        );
      })}
      {[...props.parts.values()].map((part) => {
        const reading = snapshot.parts[part.id];
        if (!reading || reading.burnt || !reading.written) return null;
        if (part.kind === 'led') {
          const amps = reading.glowAmps ?? reading.amps ?? 0;
          const overdrive = Math.min(1, Math.max(0, amps / RED_LED.maxAmps - 1));
          return (
            <circle key={part.id} className="live-glow" cx={part.x} cy={part.y} r={58 + overdrive * 34} fill="url(#board-led-glow)" opacity={ledGlow(amps)} />
          );
        }
        if (part.kind === 'resistor' && reading.celsius !== undefined) {
          const heat = Math.min(1, Math.max(0, (reading.celsius - 80) / 220));
          if (heat === 0) return null;
          return (
            <ellipse key={part.id} className="live-glow" rx="70" ry="34" fill="url(#board-heat-glow)" opacity={heat} transform={placeAt(part)} />
          );
        }
        return null;
      })}
    </g>
  );
}

/** Over the parts: LEDs lighting up, temperatures, burn-outs, and the voltage at the pin under the pointer. */
function LiveOver(props: {
  readonly sim: BoardSim;
  readonly parts: ReadonlyMap<string, PlacedPart>;
  /** How each part's symbol is drawn: the light filling an LED's symbol goes when its model stands for it. */
  readonly drawnAs: (id: string) => Drawn;
  readonly hoverPin: PinRef | undefined;
  readonly onReplace: (id: string) => void;
}) {
  const snapshot = useSyncExternalStore(props.sim.subscribe, props.sim.getSnapshot);
  const hovered = props.hoverPin && props.parts.get(props.hoverPin.part);
  return (
    <g className="live">
      {[...props.parts.values()].map((part) => {
        const reading = snapshot.parts[part.id];
        if (!reading) return null;
        const lines = labelLines(part).length;
        const spot = labelSpot(part);
        const tempAt = extraLine(part, lines);
        // The Replace pill takes the extra line's place: under the label, or over it when the label's on top. On a
        // circuit board, in the label's smaller size.
        const k = part.onBoard === undefined ? 1 : ON_BOARD_TYPE;
        const [pillWidth, pillHeight] = [PILL_WIDTH * k, PILL_HEIGHT * k];
        const pillTop = spot.stack === 'up' ? tempAt.y - pillHeight + 6 * k : tempAt.y - 6 * k;
        const warm = reading.celsius !== undefined && !reading.burnt && reading.celsius >= 35;
        return (
          <g key={part.id}>
            {part.kind === 'led' && reading.written && !reading.burnt && (
              <g className={`symbol-light ${props.drawnAs(part.id)}`} transform={placeAt(part)} aria-hidden="true">
                {part.onBoard === undefined ? (
                  <LedLight brightness={ledGlow(reading.glowAmps ?? reading.amps)} />
                ) : (
                  // On a circuit board, its lens lit, true size: the 5 mm LED's 5.9 mm rim (layout/footprints.ts).
                  <circle className="led-lens-light" r={(5.9 / 2) * UNITS_PER_MM} opacity={ledGlow(reading.glowAmps ?? reading.amps)} />
                )}
              </g>
            )}
            {warm && (
              <text className={`${reading.over ? 'temperature hot' : 'temperature'}${part.onBoard === undefined ? '' : ' on-board'}`} x={tempAt.x} y={tempAt.y} textAnchor={spot.anchor}>
                {`${String(Math.round(reading.celsius))} °C`}
              </text>
            )}
            {reading.burnt && <Burst at={{ x: part.x, y: part.y }} scale={k} />}
            {reading.burnt && (
              <ReplaceButton
                at={{ x: tempAt.x - (spot.anchor === 'end' ? pillWidth : spot.anchor === 'middle' ? pillWidth / 2 : 0), y: pillTop }}
                scale={k}
                label={`Replace ${part.label}`}
                onPress={() => {
                  props.onReplace(part.id);
                }}
              />
            )}
          </g>
        );
      })}
      {hovered && <PinTip part={hovered} pin={props.hoverPin.pin} snapshot={snapshot} />}
    </g>
  );
}

/** In 3D, beside the pointer: the name of the pin a wire would start from or land on, and the voltage on it. */
function PadTip(props: { readonly sim: BoardSim; readonly part: PlacedPart; readonly pin: string; readonly at: Point }) {
  const { sim, part, pin, at } = props;
  const snapshot = useSyncExternalStore(sim.subscribe, sim.getSnapshot);
  const name = CATALOG[part.kind].pins.find((p) => p.id === pin)?.name ?? pin;
  const volts = snapshot.pins[`${part.id}.${pin}`];
  return (
    <div className="pad-tip" style={{ left: at.x + 14, top: at.y - 28 }} role="status" data-pad={`${part.id}.${pin}`}>
      <span>{`${part.label} ${name}`}</span>
      {snapshot.grounded && volts !== undefined && <span className="pad-volts">{formatSI(volts, 'V', { floor: 1e-6 })}</span>}
    </div>
  );
}

function PinTip(props: { readonly part: PlacedPart; readonly pin: string; readonly snapshot: BoardSnapshot }) {
  const { part, pin, snapshot } = props;
  const at = pinAt(part, pin);
  const facing = pinFacing(part, pin);
  const name = CATALOG[part.kind].pins.find((p) => p.id === pin)?.name ?? pin;
  const volts = snapshot.pins[`${part.id}.${pin}`];
  const reading = snapshot.grounded && volts !== undefined ? formatSI(volts, 'V', { floor: 1e-6 }) : 'add a ground to read volts';
  // Out past the pin, on the side it faces.
  const x = at.x + facing.x * 14;
  const y = at.y + facing.y * 14 + (facing.y === 0 ? -10 : facing.y < 0 ? -8 : 18);
  const anchor = facing.x > 0 ? 'start' : facing.x < 0 ? 'end' : 'middle';
  return (
    <text className="pin-tip" x={x} y={y} textAnchor={anchor} aria-live="polite">
      <tspan className="pin-name">{`${part.label} ${name}`}</tspan>
      <tspan className="pin-volts" dx="6">
        {reading}
      </tspan>
    </text>
  );
}

/** Where a landing is on the board, and which way a wire leaves it (none from a point along a wire). */
function landingPlace(parts: ReadonlyMap<string, PlacedPart>, landing: Landing): { at: Point; facing: Point | undefined } | undefined {
  if ('tap' in landing) return { at: landing.tap.at, facing: undefined };
  if ('hole' in landing) return { at: landing.hole.at, facing: undefined };
  const part = parts.get(landing.pin.part);
  if (!part) return undefined;
  return { at: pinAt(part, landing.pin.pin), facing: isPoint(part.kind) ? undefined : pinFacing(part, landing.pin.pin) };
}

function WireInProgress(props: {
  readonly board: Board;
  readonly parts: ReadonlyMap<string, PlacedPart>;
  readonly wiring: Extract<Gesture, { type: 'wire' }>;
}) {
  const { parts, wiring } = props;
  const from = landingPlace(parts, wiring.from);
  if (!from) return null;
  const to = wiring.target && landingPlace(parts, wiring.target);
  // Drawn the way it will run once it's let go: round the parts in its way, like every wire on the board, and free to
  // run along the wires it's about to be joined to.
  const net = netsOf(props.board);
  const netOf = (landing: Landing) => {
    const tapped = 'tap' in landing ? props.board.wires.find((w) => w.id === landing.tap.wire) : undefined;
    return 'pin' in landing ? [net(landing.pin)] : tapped ? [net(tapped.a)] : [];
  };
  const joining = [...netOf(wiring.from), ...(wiring.target ? netOf(wiring.target) : [])];
  const d = to ? roundedPath(draftRoute(props.board, from, to, joining)) : `M${String(from.at.x)},${String(from.at.y)} L${String(wiring.at.x)},${String(wiring.at.y)}`;
  // Junctions about to be made show where they'll go.
  const taps = [wiring.from, wiring.target].flatMap((landing) => (landing && 'tap' in landing ? [landing.tap.at] : []));
  return (
    <>
      <path className={to ? 'wire-draft landing' : 'wire-draft'} d={d} />
      {taps.map((at) => (
        <circle key={`${String(at.x)},${String(at.y)}`} className="junction-dot preview" cx={at.x} cy={at.y} r="4.5" />
      ))}
    </>
  );
}

/** What a bend handle is: a wire's bend (its index among them), or the middle of one of its runs (a bend to make). */
function bendHandle(key: string): { readonly wire: string; readonly kind: 'corner' | 'mid'; readonly index: number } | undefined {
  const [wire, kind, index] = key.split('|');
  return kind === 'corner' || kind === 'mid' ? { wire, kind, index: Number(index) } : undefined;
}

/** Runs shorter than this get no handle in their middle, drawing units: there's no room to take hold of it. */
const SHORTEST_RUN = 16;

/**
 * A selected wire's handles: a dot on each bend, to drag it anywhere (double-click: take it out), and a ring in the
 * middle of each run, to pull a new bend out of it.
 */
function BendHandles({ wire, route }: { readonly wire: string; readonly route: readonly Point[] }) {
  const runs = route.slice(1).map((end, i) => ({ from: route[i], to: end, i }));
  return (
    <g className="bend-handles">
      {runs
        .filter(({ from, to }) => Math.hypot(to.x - from.x, to.y - from.y) >= SHORTEST_RUN)
        .map(({ from, to, i }) => (
          <circle key={`mid${String(i)}`} className="bend-mid" cx={(from.x + to.x) / 2} cy={(from.y + to.y) / 2} r="4.5" data-bend={`${wire}|mid|${String(i)}`}>
            <title>Drag to bend the wire here</title>
          </circle>
        ))}
      {route.slice(1, -1).map((at, i) => (
        <circle key={`corner${String(i)}`} className="bend-corner" cx={at.x} cy={at.y} r="6" data-bend={`${wire}|corner|${String(i)}`}>
          <title>Drag to move this bend (Alt: off the grid) · double-click to take it out</title>
        </circle>
      ))}
    </g>
  );
}

/** A point `radius` out from a part's middle, at an angle clockwise from its right. */
const outAt = (part: Point, radius: number, angle: number): Point => ({ x: part.x + radius * Math.cos(angle), y: part.y + radius * Math.sin(angle) });

/** A circuit board's middle, on the board (drawing units). */
const middleOf = (doc: Rect): Point => ({ x: (doc.x + doc.width / 2) * UNITS_PER_MM, y: (doc.y + doc.height / 2) * UNITS_PER_MM });

/** Where the 3D view draws a table point (mm) at a height above the table (mm): pixels from the canvas's corner. */
const onScreen = (tilt: TableCamera, at: Point, height: number) => tilt.screenAt({ x: at.x * UNITS_PER_MM, y: at.y * UNITS_PER_MM }, height * UNITS_PER_MM);

/** Points as an SVG list. */
const pointList = (points: readonly Point[]) => points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

/** In 3D, the resize handles of the circuit board picked: at the corners and sides of its top, flat on the screen. */
function HudResizeHandles({ tilt, doc }: { readonly tilt: TableCamera; readonly doc: CircuitBoardDoc }) {
  const top = boardTop(doc);
  return (
    <g className="resize-handles">
      {RESIZE_HANDLES.map(({ edges, fx, fy }) => {
        const at = onScreen(tilt, { x: doc.x + doc.width * fx, y: doc.y + doc.height * fy }, top);
        if (!at) return null;
        return (
          <rect
            key={edges.join(' ')}
            className={`resize-handle resize-${edges.join('-')}`}
            data-resize={edges.join(' ')}
            data-board={doc.id}
            x={at.x - RESIZE_HANDLE / 2}
            y={at.y - RESIZE_HANDLE / 2}
            width={RESIZE_HANDLE}
            height={RESIZE_HANDLE}
          >
            <title>Drag to resize it</title>
          </rect>
        );
      })}
    </g>
  );
}

/** In 3D, the size a circuit board is being resized to: its top's outline, flat on the screen. */
function HudOutline({ tilt, doc }: { readonly tilt: TableCamera; readonly doc: Placed }) {
  const top = boardTop(doc);
  const corners = [
    { x: doc.x, y: doc.y },
    { x: doc.x + doc.width, y: doc.y },
    { x: doc.x + doc.width, y: doc.y + doc.height },
    { x: doc.x, y: doc.y + doc.height },
  ].map((at) => onScreen(tilt, at, top));
  if (corners.some((at) => at === undefined)) return null;
  return <polygon className="resize-outline" points={pointList(corners.filter((at): at is Point => at !== undefined))} />;
}

/** In 3D, while parts are moved over a circuit board: a ring on each hole a leg goes into, red where a leg misses. */
function LandingMarks({ tilt, parts, boards, board }: { readonly tilt: TableCamera; readonly parts: readonly PlacedPart[]; readonly boards: readonly CircuitBoardDoc[]; readonly board: Board }) {
  const marks: { readonly at: Point; readonly out: boolean; readonly key: string }[] = [];
  for (const part of parts) {
    const doc = boards.find((one) => one.id === part.onBoard);
    if (!doc || doc.kind === 'pcb') continue;
    const out = legsOutOfHoles(board, part);
    for (const pin of CATALOG[part.kind].pins) {
      const leg = pinAt(part, pin.id);
      const at = onScreen(tilt, { x: leg.x * MM_PER_UNIT, y: leg.y * MM_PER_UNIT }, boardTop(doc));
      if (at) marks.push({ at, out: out.includes(pin.id), key: `${part.id}.${pin.id}` });
    }
  }
  return (
    <g className="landing-marks" aria-hidden="true">
      {marks.map((mark) => (
        <circle key={mark.key} className={mark.out ? 'landing-mark out' : 'landing-mark'} cx={mark.at.x} cy={mark.at.y} r="6" />
      ))}
    </g>
  );
}

/** How far above a picked circuit board's top its raise handle is, mm. */
const LIFT_ABOVE = 16;

/** In 3D, the handle above the circuit board picked: dragged up or down, it raises or lowers the board. */
function LiftHandle({ tilt, doc }: { readonly tilt: TableCamera; readonly doc: CircuitBoardDoc }) {
  const middle = { x: doc.x + doc.width / 2, y: doc.y + doc.height / 2 };
  const foot = onScreen(tilt, middle, boardTop(doc));
  const grip = onScreen(tilt, middle, boardTop(doc) + LIFT_ABOVE);
  if (!foot || !grip) return null;
  return (
    <g className="board-lift">
      <line className="board-lift-stem" x1={foot.x} y1={foot.y} x2={grip.x} y2={grip.y} />
      <circle className="board-lift-grip" cx={grip.x} cy={grip.y} r="8" data-raise-board={doc.id}>
        <title>Drag up or down to raise it off the table, or put it back down</title>
      </circle>
      <path className="board-lift-arrows" d={`M${(grip.x - 3).toFixed(1)},${(grip.y - 2).toFixed(1)} l3,-3 l3,3 M${(grip.x - 3).toFixed(1)},${(grip.y + 2).toFixed(1)} l3,3 l3,-3`} />
    </g>
  );
}

/**
 * In 3D, the hole nearest the pointer on a circuit board's top: lines along its row and its column, and (close enough
 * that a press starts a wire there) a ring round it. The ones on the table drawing are under the slab, out of sight.
 */
/** In 3D, a PCB track being drawn, over the PCB's top (`top`, mm above the table): where it would run. */
function HudTrack({ tilt, points, top }: { readonly tilt: TableCamera; readonly points: readonly Point[]; readonly top: number }) {
  const on = points.flatMap((at) => onScreen(tilt, at, top) ?? []);
  return <polyline className="hud-track" points={pointList(on)} aria-hidden="true" />;
}

function HoleCross({ tilt, doc, hole, ringed }: { readonly tilt: TableCamera; readonly doc: CircuitBoardDoc; readonly hole: TableHole; readonly ringed: boolean }) {
  const top = boardTop(doc);
  const ends = [
    [{ x: doc.x, y: hole.at.y }, { x: doc.x + doc.width, y: hole.at.y }],
    [{ x: hole.at.x, y: doc.y }, { x: hole.at.x, y: doc.y + doc.height }],
  ].map((line) => line.map((at) => onScreen(tilt, at, top)));
  const middle = onScreen(tilt, hole.at, top);
  return (
    <g className="hole-cross hud" aria-hidden="true">
      {ends.map(([a, b], i) => a && b && <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />)}
      {ringed && middle && <circle className="hole-ring" cx={middle.x} cy={middle.y} r="6" />}
    </g>
  );
}

/**
 * In 3D, a ring on the table round the selected part, to turn it by: drag anywhere on it and the part turns a quarter
 * at a time as the pointer goes round; click it and it turns one quarter, as R does. Its grip sits on the side nearest
 * you, where no model stands in front of it; while turning, the grip follows the pointer and an arc shows how far.
 */
function TurnRing(props: {
  /** What it turns: a part, or a circuit board. */
  readonly id: string;
  /** Its middle on the board, and the ring's radius, drawing units. */
  readonly at: Point;
  readonly radius: number;
  readonly toward: Point;
  readonly spin: Extract<Gesture, { type: 'spin' }> | undefined;
}) {
  const { at: part, radius, spin, id } = props;
  const n = (value: number) => String(Math.round(value * 100) / 100);
  const near = Math.atan2(props.toward.y, props.toward.x);
  const grip = spin ? spin.last : near;
  const at = outAt(part, radius, grip);
  // Chevrons either side of the grip, pointing round the ring: it turns either way.
  const chevron = (side: 1 | -1) => {
    const a = grip + side * 0.32;
    const tip = outAt(part, radius, a + side * 0.07);
    const back = (spread: number) => {
      const c = outAt(part, radius + spread, a);
      return `${n(c.x)},${n(c.y)}`;
    };
    return `M${back(-5)} L${n(tip.x)},${n(tip.y)} L${back(5)}`;
  };
  // While turning: the arc it has gone round, and how far the part has turned.
  const swept = spin && Math.abs(spin.swept) > 0.01 ? spin.swept : 0;
  const start = spin ? spin.last - swept : 0;
  const from = outAt(part, radius, start);
  const arc = swept !== 0 && `M${n(from.x)},${n(from.y)} A${n(radius)},${n(radius)} 0 ${Math.abs(swept) > Math.PI ? '1' : '0'} ${swept > 0 ? '1' : '0'} ${n(at.x)},${n(at.y)}`;
  const turned = spin ? (spin.rotation - spin.from + 360) % 360 : 0;
  const label = outAt(part, radius + 22, grip);
  return (
    <g className={spin ? 'turn-ring turning' : 'turn-ring'} aria-hidden="true">
      <circle className="turn-track" cx={part.x} cy={part.y} r={radius} />
      {arc && <path className="turn-arc" d={arc} />}
      <circle className="turn-hit" cx={part.x} cy={part.y} r={radius} data-turn={id}>
        <title>Drag round to turn it · click to turn it a quarter (R)</title>
      </circle>
      <path className="turn-chevron" d={`${chevron(1)} ${chevron(-1)}`} />
      <circle className="turn-grip" cx={at.x} cy={at.y} r="7" data-turn={id} />
      {spin && spin.moved && (
        <text className="turn-label" x={label.x} y={label.y + 4} textAnchor="middle">
          {turned === 0 ? '0°' : turned === 270 ? '−90°' : `+${String(turned)}°`}
        </text>
      )}
    </g>
  );
}

function SnapMark({ at, radius }: { readonly at: Point | undefined; readonly radius: number }) {
  return at ? <circle className="snap" cx={at.x} cy={at.y} r={radius} /> : null;
}

/** A meter lead or the clamp, drawn in screen pixels: `tip` is where it touches, `jack` its socket. */
function ToolShape(props: { readonly tool: Tool; readonly tip: Point; readonly jack: Point; readonly resting: boolean }) {
  const { tool, tip, jack, resting } = props;
  const grip = { x: tip.x, y: tip.y + 30 };
  const n = (value: number) => String(Math.round(value * 10) / 10);
  // A cable hangs: down from the grip, then up into the socket from below.
  const sag = Math.max(grip.y, jack.y) + 36;
  const cable = `M${n(grip.x)},${n(grip.y)} C${n(grip.x)},${n(sag)} ${n(jack.x)},${n(sag)} ${n(jack.x)},${n(jack.y)}`;
  return (
    <>
      {!resting && <path className="cable" d={cable} />}
      {tool === 'clamp' ? (
        <>
          <path className="clamp-jaw" d={`M${n(tip.x - 8)},${n(tip.y + 9)} A12,12 0 1 1 ${n(tip.x + 8)},${n(tip.y + 9)}`} />
          <line className="grip-edge" x1={tip.x} y1={tip.y + 13} x2={grip.x} y2={grip.y} />
          <line className="grip" x1={tip.x} y1={tip.y + 13} x2={grip.x} y2={grip.y} />
        </>
      ) : (
        <>
          <line className="needle" x1={tip.x} y1={tip.y} x2={tip.x} y2={tip.y + 10} />
          <line className="grip-edge" x1={tip.x} y1={tip.y + 10} x2={grip.x} y2={grip.y} />
          <line className="grip" x1={tip.x} y1={tip.y + 10} x2={grip.x} y2={grip.y} />
        </>
      )}
      {/* Grabbed by the grip, below the tip: the pin or wire it touches can still be used. */}
      <rect className="tool-hit" x={tip.x - 10} y={tip.y + (tool === 'clamp' ? 14 : 9)} width="20" height="26" rx="6" />
    </>
  );
}

/** Where the soldering iron's stand stands, canvas pixels from the left: past the meter's display. */
const IRON_STAND_X = 290;
/** Which way the iron runs from its tip to its handle (up and to the right, as a right hand holds one), and across it. */
const IRON_ALONG = { x: Math.cos((40 * Math.PI) / 180), y: -Math.sin((40 * Math.PI) / 180) };
const IRON_ACROSS = { x: -IRON_ALONG.y, y: IRON_ALONG.x };
/** How far along the iron, from its tip, each piece of it reaches, pixels: its bit, its shaft, its guard, its handle. */
const IRON = { bit: 10, shaft: 30, guard: 35, handle: 80 } as const;
const ironPoint = (t: number, across = 0): Point => ({ x: IRON_ALONG.x * t + IRON_ACROSS.x * across, y: IRON_ALONG.y * t + IRON_ACROSS.y * across });
const tenth = (value: number) => String(Math.round(value * 10) / 10);

/** The iron's cable, from its handle's end (its tip at `tip`) hanging down to the back of its stand. */
function ironCableTo(tip: Point, stand: Point): string {
  const end = ironPoint(IRON.handle + 2);
  const from = { x: tip.x + end.x, y: tip.y + end.y };
  const to = { x: stand.x + 26, y: stand.y };
  const sag = Math.max(from.y, to.y) + 30;
  return `M${tenth(from.x)},${tenth(from.y)} C${tenth(from.x + 20)},${tenth(sag)} ${tenth(to.x + 20)},${tenth(sag)} ${tenth(to.x)},${tenth(to.y)}`;
}

/** A soldering iron, its tip at the origin: a tinned bit, the steel shaft, the guard, and a ridged grip. Hot, it glows. */
function IronShape({ hot }: { readonly hot: boolean }) {
  const p = ironPoint;
  const line = (from: number, to: number, className: string) => <line className={className} x1={p(from).x} y1={p(from).y} x2={p(to).x} y2={p(to).y} />;
  const bit = [p(0), p(IRON.bit, 2.6), p(IRON.bit, -2.6)].map((at) => `${tenth(at.x)},${tenth(at.y)}`).join(' ');
  return (
    <>
      {hot && <circle className="iron-glow" r="7" />}
      <polygon className="iron-bit" points={bit} />
      {line(IRON.bit, IRON.shaft, 'iron-shaft')}
      {line(IRON.shaft, IRON.guard, 'iron-guard')}
      {line(IRON.guard + 3, IRON.handle, 'iron-handle')}
      {[48, 55, 62, 69].map((t) => (
        <line key={t} className="iron-ridge" x1={p(t, -4.5).x} y1={p(t, -4.5).y} x2={p(t, 4.5).x} y2={p(t, 4.5).y} />
      ))}
      {hot && <circle className="iron-tip" r="1.6" />}
    </>
  );
}

/**
 * The soldering iron's stand by the meter's sockets, and the iron resting in it (taken out by its handle); while it's
 * `held`, the stand alone (a press on it puts the iron back).
 */
function IronStand(props: { readonly stand: Point; readonly rest: Point; readonly held: boolean }) {
  const { stand, rest, held } = props;
  const grip = [ironPoint(IRON.shaft, -8), ironPoint(IRON.handle + 6, -8), ironPoint(IRON.handle + 6, 8), ironPoint(IRON.shaft, 8)];
  const coil = (t: number) => ({ x: rest.x + ironPoint(t).x, y: rest.y + ironPoint(t).y });
  return (
    <g className="iron">
      {/* Its stand: a base, a damp sponge for the tip, and the coil the iron lies in. */}
      <g data-iron="stand" className="iron-stand">
        <rect className="iron-base" x={stand.x - 30} y={stand.y - 4} width="66" height="9" rx="3" />
        <rect className="iron-sponge" x={stand.x - 27} y={stand.y - 8} width="14" height="5" rx="1.5" />
        <line className="iron-coil" x1={stand.x + 4} y1={stand.y - 4} x2={coil(IRON.shaft).x} y2={coil(IRON.shaft).y} />
        {[IRON.shaft - 6, IRON.shaft, IRON.shaft + 6].map((t) => (
          <ellipse key={t} className="iron-coil" cx={coil(t).x} cy={coil(t).y} rx="4" ry="6.5" transform={`rotate(-40 ${tenth(coil(t).x)} ${tenth(coil(t).y)})`} />
        ))}
        {held && <rect className="iron-stand-hit" x={stand.x - 34} y={stand.y - 52} width="76" height="60" rx="8" />}
      </g>
      {!held && (
        <>
          <path className="iron-cable" d={ironCableTo(rest, stand)} />
          <g data-iron="rest" className="iron-resting" transform={`translate(${String(rest.x)} ${String(rest.y)})`}>
            <IronShape hot={false} />
            <polygon className="iron-hit" points={grip.map((at) => `${tenth(at.x)},${tenth(at.y)}`).join(' ')} />
          </g>
        </>
      )}
    </g>
  );
}

/** The meter's display beside its sockets, live: the reading, "?" until it's guessed, or "—" with nothing to read. */
function MeterChip(props: {
  readonly sim: BoardSim;
  readonly board: Board;
  readonly meter: MeterState;
  readonly hideReading: (key: string) => boolean;
  readonly at: Point;
}) {
  const snapshot = useSyncExternalStore(props.sim.subscribe, props.sim.getSnapshot);
  const measured = measure(props.meter, props.board, snapshot);
  const text =
    typeof measured === 'string'
      ? '—'
      : props.hideReading(measured.key)
        ? '?'
        : formatSI(measured.value, measured.unit, { floor: measured.unit === 'V' ? 1e-6 : 1e-9 });
  return (
    <g className="meter-chip" transform={`translate(${String(props.at.x)} ${String(props.at.y)})`}>
      <rect x="0" y="-13" width="86" height="26" rx="8" />
      <text x="43" y="4.5" textAnchor="middle">
        {text}
      </text>
    </g>
  );
}
