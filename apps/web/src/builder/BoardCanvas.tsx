import { RED_LED } from '@bench/engine';
import {
  useEffect,
  useImperativeHandle,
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
import { useCamera } from '../components/useCamera';
import { flowSpeed, ledGlow } from '../flow';
import { HeatLayer } from '../heat/HeatLayer';
import { HEAT_TABLE } from '../heat/palette';
import type { Lens } from './lens';
import { formatSI } from '../format';
import type { Point } from '../geometry';
import {
  cleanRaised,
  moveParts,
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
} from './board';
import { doublePresses } from './doublePress';
import { boardMayTake } from './keys';
import { MM_PER_UNIT } from '../three/board/scale';
import { CATALOG, GRID, pinAt, snap } from './catalog';
import { boardRoutesWithin, draftRoute } from './detour';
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
  /** Back to 100%: one drawing unit to one pixel. */
  actualSize(): void;
  /** The 2D view as it stands, and the canvas's size on the page: where the 3D view starts from. */
  view(): FlatView;
  size(): Size;
  /** Puts the 2D view somewhere, at once: where the 3D view left off. */
  jumpTo(view: FlatView): void;
}

/** The board as it's drawn, for the 3D parts standing on it: a part being dragged or turned is where it would land. */
export interface Shown {
  readonly parts: readonly PlacedPart[];
  /** The part whose 3D model is under the pointer. */
  readonly hovered: string | undefined;
  /** Parts being dragged or turned: held up off the table. */
  readonly held: readonly string[];
  /** The part with a handle above its model to raise and lower it: the one selected. */
  readonly lifter: string | undefined;
  /** The wires, as drawn: each a jumper in 3D, from pin to pin. */
  readonly wires: readonly WireDoc[];
  readonly selectedWires: readonly string[];
  /** Whether the 2D drawing is shown under the models (then every model pin gets a stem down to its pin on it). */
  readonly trace: boolean;
  /** The parts whose pins show as points to wire from: every part's, while a wire is being drawn. */
  readonly pads: readonly string[] | 'all';
  /** A wire being drawn in 3D: from this pin to that one, or to where the pointer is on the table. */
  readonly draft: { readonly from: PinRef; readonly to: PinRef | undefined; readonly at: Point } | undefined;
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
export type MenuTarget = { readonly kind: 'part' | 'wire'; readonly id: string } | { readonly kind: 'board' };

interface BoardCanvasProps {
  readonly ref: Ref<CanvasApi>;
  readonly board: Board;
  readonly sim: BoardSim;
  readonly selection: Selection;
  readonly onSelect: (selection: Selection) => void;
  /** Moves a group of parts, once, when a drag ends. */
  readonly onMove: (ids: readonly string[], dx: number, dy: number) => void;
  /** A new wire between two landings: pins, or points along wires (which get a junction). */
  readonly onConnect: (a: Landing, b: Landing) => void;
  readonly onReplace: (id: string) => void;
  /** A click on a slide switch's lever. */
  readonly onFlip: (id: string) => void;
  /** A push button's cap pressed down (true) or let go (false). */
  readonly onPress: (id: string, down: boolean) => void;
  /** Turns a knob to `turn`, 0 to 1. A whole drag is one undo step. */
  readonly onTurn: (id: string, turn: number) => void;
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
}

type Gesture =
  | {
      readonly type: 'move';
      /** Everything moving: the whole selection when the pressed part is in it. */
      readonly ids: readonly string[];
      readonly pressed: string;
      readonly pointer: number;
      readonly start: Point;
      /** How far it's moved, in whole grid steps. */
      readonly delta: Point;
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
      readonly part: string;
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
      readonly part: string;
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
/** How far the turn ring sits outside a part's outline, drawing units. */
const RING_GAP = 18;
/** How far PgUp and PgDn raise and lower the selected parts in 3D, mm. */
const RAISE_STEP = 5;

/** An angle brought within half a turn of zero. */
const wrapAngle = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
/** The pointer's angle round a part's middle, radians, clockwise on the board from its right. */
const angleRound = (part: PlacedPart, point: Point) => Math.atan2(point.y - part.y, point.x - part.x);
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
  const first =
    spot.stack === 'up'
      ? spot.at.y - (count - 1) * LINE_HEIGHT
      : spot.stack === 'down'
        ? spot.at.y + 12
        : spot.at.y + 4 - ((count - 1) * LINE_HEIGHT) / 2;
  return { x: spot.at.x, y: first + index * LINE_HEIGHT };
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
        const at = target && drawn.spot(target.kind === 'pin' ? { pin: target.pin } : { wire: target.wire, t: target.t });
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
  const shown =
    gesture?.type === 'move' && gesture.moved
      ? moveParts(board, gesture.ids, gesture.delta.x, gesture.delta.y)
      : gesture?.type === 'spin'
        ? turnPartTo(board, gesture.part, gesture.rotation)
        : gesture?.type === 'raise'
          ? raiseParts(board, [gesture.part], gesture.raised - gesture.from)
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
  const routes = shown.wires.flatMap((wire) => {
    const points = routed.get(wire.id);
    return points ? [{ wire, id: wire.id, points, d: roundedPath(points) }] : [];
  });
  const connected = new Set(shown.wires.flatMap((w) => [pinKey(w.a), pinKey(w.b)]));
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
    actualSize: () => {
      if (tilt) tilt.zoomBy(1 / tilt.flat().zoom);
      else camera.actualSize();
    },
    view: () => camera.view,
    size: () => camera.size,
    jumpTo: camera.jumpTo,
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

  /**
   * Where a wire end dropped at `point` would land: a pin within reach (pins win,
   * so a drop near a wire's end lands on its pin), else a grid point along a wire.
   */
  const landingAt = (point: Point, from: Landing | undefined, pointer: { readonly clientX: number; readonly clientY: number }): Landing | undefined => {
    const reach = scaleAt(point);
    const notFrom = (pin: PinRef) => !(from && 'pin' in from && samePin(pin, from.pin));
    if (tilt) {
      // In 3D: a pin's point on its model, or, for a part with no model (or with the 2D drawing traced), its pin on
      // the table. Never a pin that isn't shown, and not into the middle of a wire, for now.
      const pad = tilt.pick(pointer.clientX, pointer.clientY);
      if (pad?.pin !== undefined) return notFrom({ part: pad.part, pin: pad.pin }) ? { pin: { part: pad.part, pin: pad.pin } } : undefined;
      const shownPins = [...parts.values()].filter((p) => drawnAs(p.id) !== 'modelled');
      const onTable = pinNear(shownPins, point, PIN_REACH / reach);
      return onTable && notFrom(onTable) ? { pin: onTable } : undefined;
    }
    const pin = pinNear(parts.values(), point, PIN_REACH / reach);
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
    return { parts: [...caught.parts, ...flat.map((part) => part.id)], wires: caught.wires };
  };

  /** Where a lead's tip touches: a pin (not for the clamp, which closes round wires), or a point along a wire. */
  const leadTargetAt = (at: Point, tool: Tool): ProbeTarget | undefined => {
    const reach = LEAD_REACH / scaleAt(at);
    if (tilt) {
      // In 3D: a pin's point on its model, or (a part with no model, or with the 2D drawing traced) its pin on the
      // table; else a wire where it's drawn, up off the table. Found where the tip is drawn, as the 3D layer has them.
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
      }
      const wire = probes?.wire(on);
      return wire && { kind: 'wire', wire: wire.wire, t: wire.t };
    }
    if (tool !== 'clamp') {
      const pin = pinNear(parts.values(), at, reach);
      if (pin) return { kind: 'pin', pin };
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
    // The 3D layer says where it is; where that is in the view is worked out here, from the view as it is now.
    const there = tilt?.drawn()?.spot(target.kind === 'pin' ? { pin: target.pin } : { wire: target.wire, t: target.t });
    const drawn = there && tilt?.screenAt({ x: there.x, y: there.y }, there.up);
    if (drawn) return drawn;
    const at = targetPoint(target);
    return at && toCanvas(at);
  };
  const held = (tool: Tool) => (gesture?.type === 'lead' && gesture.tool === tool ? gesture.at : undefined);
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

    // Tilted, a 3D model under the pointer stands for its part, whatever of the board is drawn beneath it; a wire in 3D
    // for that wire.
    const hit = tilt?.pick(event.clientX, event.clientY);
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
        pressed: partId,
        pointer: event.pointerId,
        start: toLevel(event, height),
        delta: { x: 0, y: 0 },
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
    if (fingers.current.has(event.pointerId)) fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const press = rightPress.current;
    if (press && !press.moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) > DRAG_SLOP) {
      rightPress.current = { ...press, moved: true };
    }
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
      setGesture({ ...gesture, delta, moved: gesture.moved || dragged(gesture.start, point) });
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
      const part = board.parts.find((p) => p.id === gesture.part);
      const rect = canvas.current?.getBoundingClientRect();
      const at = { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
      const height = part && tilt.heightAt(at, part);
      if (height === undefined) return;
      setGesture({ ...gesture, raised: cleanRaised(height * MM_PER_UNIT - gesture.grip), at });
      return;
    }
    if (gesture?.type === 'spin' && gesture.pointer === event.pointerId) {
      const part = board.parts.find((p) => p.id === gesture.part);
      if (!part) return;
      const angle = angleRound(part, toDrawing(event));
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
      if (moved) props.onSelect(union(gesture.base, inBox(parts.values(), routes, boxBetween(gesture.start, point))));
      return;
    }
    // In 3D, with nothing held: what's under the pointer, so it can show what a press would take hold of.
    if (tilt && !gesture && event.pointerType !== 'touch') {
      const under = tilt.pick(event.clientX, event.clientY);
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
      if (gesture.moved && (gesture.delta.x !== 0 || gesture.delta.y !== 0)) props.onMove(gesture.ids, gesture.delta.x, gesture.delta.y);
      else if (!gesture.moved && gesture.again && props.onFocus) {
        if (!(includes(selection, 'part', gesture.pressed) && size(selection) === 1)) props.onSelect(only('part', gesture.pressed));
        props.onFocus(gesture.pressed, { x: event.clientX, y: event.clientY });
      } else if (!gesture.moved && gesture.flip) props.onFlip(gesture.pressed);
      else if (!gesture.moved && gesture.collapse) props.onSelect(only('part', gesture.pressed));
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
      } else if (!gesture.moved && 'pin' in gesture.from) {
        setGesture({ ...gesture, pointer: undefined }); // a click on a pin: now click the other end
      } else {
        setGesture(undefined);
      }
      return;
    }
    if (gesture?.type === 'turn' && gesture.pointer === event.pointerId) {
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'bend' && gesture.pointer === event.pointerId) {
      if (gesture.moved) props.onBend(gesture.wire, gesture.path, tilt ? '3d' : '2d');
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'raise' && gesture.pointer === event.pointerId) {
      if (gesture.raised !== gesture.from) props.onRaise([gesture.part], gesture.raised - gesture.from);
      setGesture(undefined);
      return;
    }
    if (gesture?.type === 'spin' && gesture.pointer === event.pointerId) {
      // Let go: turned to where it was shown, or, for a click on the ring, a quarter turn on (as R does).
      const to = gesture.moved ? gesture.rotation : quarters(gesture.from, 1);
      if (to !== gesture.from) props.onRotate(gesture.part, to);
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
    const hit = handled === undefined ? tilt?.pick(event.clientX, event.clientY) : undefined;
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
    return part && part.kind !== 'junction' ? part : undefined;
  })();
  const lifted = gesture?.type === 'move' && gesture.moved ? gesture.ids : spinning ? [spinning.part] : [];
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
    gesture?.type === 'move' && gesture.moved && 'moving',
    spinning && 'spinning',
    raising && 'raising',
    gesture?.type === 'bend' && 'bending',
    gesture?.type === 'lead' && 'dragging',
    wiring && 'wiring',
    boxing && 'boxing',
  ];

  return (
    <div
      className="canvas"
      ref={canvas}
      data-hover={hoverWork}
      onPointerEnter={() => {
        hovering.current = true;
      }}
      onPointerLeave={() => {
        hovering.current = false;
        setHoverModel(undefined);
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

          {routes.map(({ wire, d }) => (
            <path
              key={wire.id}
              className={selection.wires.includes(wire.id) ? 'wire-line selected' : 'wire-line'}
              d={d}
            />
          ))}
          {routes.map(({ wire, d }) => (
            <path key={wire.id} className="wire-hit" data-wire={wire.id} d={d} aria-label={`Wire ${wire.label}`} />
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
              focused={props.focus === part.id}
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
            const junction = parts.get(ref.part)?.kind === 'junction';
            // In 3D, a model's pins are its own: its wires meet them there, not on the table.
            const hidden = drawnAs(ref.part) === 'modelled';
            const className = ['pin-group', junction ? 'junction-pin' : connected.has(key) ? 'connected' : 'open', lit && 'lit', hidden && 'unshown']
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
          {ringFor && <TurnRing part={ringFor} toward={tilt?.towards() ?? { x: 0, y: 1 }} spin={spinning} />}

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
        wires: shown.wires,
        selectedWires: selection.wires,
        hovered: hoverModel?.wire === undefined ? hoverModel?.part : undefined,
        held: lifted,
        lifter: spinning ? undefined : ringFor?.id,
        trace,
        // A part's pins show where wires join it while it's pointed at or selected; every part's, while a wire's drawn.
        // None while a part is in focus: nothing is wired then.
        pads: props.focus !== undefined ? [] : wiring ? 'all' : [...selection.parts, ...(hoverModel && hoverModel.wire === undefined ? [hoverModel.part] : [])],
        draft: wiring && 'pin' in wiring.from ? { from: wiring.from.pin, to: wiring.target && 'pin' in wiring.target ? wiring.target.pin : undefined, at: wiring.at } : undefined,
        pointed: pointedPiece,
      })}

      {padNamed && padPart && <PadTip sim={sim} part={padPart} pin={padNamed.pin.pin} at={padNamed.at} />}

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
        {gesture?.type === 'lead' && gesture.target && tilt && <SnapMark at={spotOf(gesture.target)} radius={9} />}
        {tools.map((tool) => {
          const inHand = held(tool) !== undefined;
          return (
            <g key={tool} className={inHand ? `tool tool-${tool} held` : `tool tool-${tool}`} data-tool={tool}>
              <ToolShape tool={tool} tip={tipOnCanvas(tool)} jack={jack(tool)} resting={!inHand && !placed(tool)} />
            </g>
          );
        })}
      </svg>

      <div className="zoom" role="group" aria-label={tilt ? 'View' : 'Zoom'}>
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
  /** Whether it's the part in focus: the one part that still answers while one is. */
  readonly focused: boolean;
  /** Enter selects just this part; Shift+Enter adds it to (or takes it from) the selection. */
  readonly onSelect: (additive: boolean) => void;
}) {
  const { part, sim, selected } = props;
  // Re-renders only when the part's state changes (fine → over its rating → burnt), not every frame.
  const status = useSyncExternalStore(sim.subscribe, () => statusOf(sim.getSnapshot().parts[part.id]));
  const lines = labelLines(part);
  const spot = labelSpot(part);
  const outline = partBox(part);
  const { box, name } = CATALOG[part.kind];
  const { Actuator } = VIEWS[part.kind];

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      props.onSelect(event.shiftKey);
    }
  };

  return (
    <g
      className={`part ${part.kind} ${status}${selected ? ' selected' : ''}${props.focused ? ' in-focus' : ''}${props.drawn === 'plain' ? '' : ` ${props.drawn}`}`}
      data-part={part.id}
      role="button"
      tabIndex={0}
      aria-label={`${partTitle(part)}, ${name}${lines[1] ? ` ${lines[1]}` : ''}`}
      aria-pressed={selected}
      onKeyDown={onKeyDown}
    >
      <rect
        className="selection"
        x={outline.x - 8}
        y={outline.y - 8}
        width={outline.width + 16}
        height={outline.height + 16}
        rx="10"
      />
      <g transform={placeAt(part)}>
        <rect className="part-hit" x={box.x} y={box.y} width={box.width} height={box.height} />
        <PartSymbol kind={part.kind} />
        {Actuator && <Actuator part={part} sim={sim} />}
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
        // The Replace pill takes the extra line's place: under the label, or over it when the label's on top.
        const pillTop = spot.stack === 'up' ? tempAt.y - PILL_HEIGHT + 6 : tempAt.y - 6;
        const warm = reading.celsius !== undefined && !reading.burnt && reading.celsius >= 35;
        return (
          <g key={part.id}>
            {part.kind === 'led' && reading.written && !reading.burnt && (
              <g className={`symbol-light ${props.drawnAs(part.id)}`} transform={placeAt(part)} aria-hidden="true">
                <LedLight brightness={ledGlow(reading.glowAmps ?? reading.amps)} />
              </g>
            )}
            {warm && (
              <text className={reading.over ? 'temperature hot' : 'temperature'} x={tempAt.x} y={tempAt.y} textAnchor={spot.anchor}>
                {`${String(Math.round(reading.celsius))} °C`}
              </text>
            )}
            {reading.burnt && <Burst at={{ x: part.x, y: part.y }} />}
            {reading.burnt && (
              <ReplaceButton
                at={{ x: tempAt.x - (spot.anchor === 'end' ? PILL_WIDTH : spot.anchor === 'middle' ? PILL_WIDTH / 2 : 0), y: pillTop }}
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
  const part = parts.get(landing.pin.part);
  if (!part) return undefined;
  return { at: pinAt(part, landing.pin.pin), facing: part.kind === 'junction' ? undefined : pinFacing(part, landing.pin.pin) };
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
const outAt = (part: PlacedPart, radius: number, angle: number): Point => ({ x: part.x + radius * Math.cos(angle), y: part.y + radius * Math.sin(angle) });

/**
 * In 3D, a ring on the table round the selected part, to turn it by: drag anywhere on it and the part turns a quarter
 * at a time as the pointer goes round; click it and it turns one quarter, as R does. Its grip sits on the side nearest
 * you, where no model stands in front of it; while turning, the grip follows the pointer and an arc shows how far.
 */
function TurnRing(props: { readonly part: PlacedPart; readonly toward: Point; readonly spin: Extract<Gesture, { type: 'spin' }> | undefined }) {
  const { part, spin } = props;
  // The part as it was when the turn began: the ring stays put while the part turns inside it.
  const radius = ringRadius(part);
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
      <circle className="turn-hit" cx={part.x} cy={part.y} r={radius} data-turn={part.id}>
        <title>Drag round to turn it · click to turn it a quarter (R)</title>
      </circle>
      <path className="turn-chevron" d={`${chevron(1)} ${chevron(-1)}`} />
      <circle className="turn-grip" cx={at.x} cy={at.y} r="7" data-turn={part.id} />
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
