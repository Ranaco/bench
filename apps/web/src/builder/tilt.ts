import type { Point } from '../geometry';
import { apply, boardToScreen, inverse, MAX_POLAR, poseToView, viewToPose, type FlatView, type Pose, type Size } from './homography';

/**
 * The 3D view's camera, as the board knows it (docs/3d.md): where it looks from, and how dragging, the wheel and
 * the buttons move it. It holds no three.js: the board tilts itself to match this pose (builder/homography.ts), and
 * the 3D parts' own camera is set from the same pose, so the two can't drift apart.
 */

/** What a model under the pointer is: the part it belongs to, and whether that spot works it (a knob's shaft). */
export interface Picked {
  readonly part: string;
  readonly actuator: boolean;
  readonly piece?: string;
  /**
   * With the board looked through (x-ray): the piece inside the part that the pointer is on, where it's on one. The
   * outside round it is no longer in the way of pointing at it (three/board/through.ts).
   */
  readonly inside?: string;
  /** How high above the board the pointer meets the model, drawing units: a drag holds it at that height. */
  readonly height: number;
  /** The handle above a selected model that raises and lowers it, rather than the model itself. */
  readonly handle?: 'lift';
  /** A wire in 3D, rather than a part (then `part` is empty). */
  readonly wire?: string;
  /** One of the part's pins, where a wire joins it in 3D, rather than its body: a wire starts or ends there. */
  readonly pin?: string;
}

/**
 * What a meter's lead touches in 3D: a pin, where a wire joins its part's model; or a place along a wire, as a share
 * of its length from its first end (the same share the 2D board counts along its route, so a lead stays on the same
 * place of the same wire when the board goes from one to the other).
 */
export type Touched = { readonly pin: { readonly part: string; readonly pin: string } } | { readonly wire: string; readonly t: number };

/**
 * What the 3D parts' layer says of where things are, for what's done over the board in flat screen space (the
 * meter's leads, a selection box). What's asked with a place on the canvas (in pixels) is asked while the view is
 * still. Where a thing is, is said as a place on the board and a height above it: whoever draws from it works out
 * where that is in the view itself, from the view as it is that moment (`screenAt`), since the 3D layer's own
 * camera is a frame behind the board's while the view moves.
 */
export interface Drawn {
  /** The pin's point within a lead's reach of a place on the canvas. */
  pin(at: Point): { readonly part: string; readonly pin: string } | undefined;
  /** The wire within a lead's reach of a place on the canvas, and how far along it. */
  wire(at: Point): { readonly wire: string; readonly t: number } | undefined;
  /** Where a pin's point, or a place along a wire, is: along the board, and how far up from it. Undefined if it isn't there. */
  spot(touched: Touched): { readonly x: number; readonly y: number; readonly up: number } | undefined;
  /** The parts whose models, and the wires, are drawn at least partly inside a box of the canvas. */
  within(box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }): { readonly parts: string[]; readonly wires: string[] };
}

/**
 * The box round a part's model as it stands on the table, in drawing units: `x` and `y` along the board, `up` above
 * it. Round all of it that's drawn: its pieces where they've risen to, if it's taken apart.
 */
export interface ModelBox {
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
  readonly up: readonly [number, number];
}

/** Radians the view turns for a drag right across it. */
const TURN_PER_VIEW = Math.PI;
/** The zoom the 2D view allows, kept the same here: screen pixels to a drawing unit, in the middle of the view. */
const ZOOM = { min: 0.2, max: 6 };
/** Where the camera settles when the board first tilts: leaning back, a little round to the right. */
export const OPENING = { polar: (50 * Math.PI) / 180, azimuth: (-18 * Math.PI) / 180 };
/** How long a glide takes, ms. */
const GLIDE_MS = 650;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** An angle brought within half a turn of zero, so a glide back to it goes the short way. */
const wrap = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOut = (t: number) => 1 - (1 - t) ** 3;

export class TableCamera {
  private pose: Pose = { cx: 0, cy: 0, distance: 1000, polar: 0, azimuth: 0 };
  private size: Size = { width: 1, height: 1 };
  private readonly listeners = new Set<() => void>();
  private gliding = 0;
  private picker: ((clientX: number, clientY: number) => Picked | undefined) | undefined;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly getPose = () => this.pose;
  readonly getSize = () => this.size;

  /** Which 3D model is under a point on the page, once the 3D parts are there to say. */
  pick(clientX: number, clientY: number): Picked | undefined {
    return this.picker?.(clientX, clientY);
  }

  private drawnBy: Drawn | undefined;
  /** Where models, pins and wires are drawn in 3D, once the 3D parts are there to say. */
  drawn(): Drawn | undefined {
    return this.drawnBy;
  }

  /** The 3D parts' layer says where things are drawn from now on; the function returned stops it. */
  offerDrawn(drawn: Drawn): () => void {
    this.drawnBy = drawn;
    return () => {
      if (this.drawnBy === drawn) this.drawnBy = undefined;
    };
  }

  private router: ((wire: string) => readonly Point[] | undefined) | undefined;

  /** Where a wire runs along the table in 3D, end to end, once the 3D parts are there to say: for its bend handles. */
  routeOf(wire: string): readonly Point[] | undefined {
    return this.router?.(wire);
  }

  private tops: ((part: string) => number | undefined) | undefined;
  private readonly topListeners = new Set<() => void>();
  private topsSeen = 0;

  /**
   * How high a part's model stands above the table when it's resting on it, drawing units, once the 3D parts are
   * there to say. It changes only when the model does (it has loaded, or another has taken its place).
   */
  topOf(part: string): number | undefined {
    return this.tops?.(part);
  }

  /** The closest it goes, screen pixels to a drawing unit: the board's own limit, unless it's let closer. */
  private closest = ZOOM.max;
  /**
   * Lets the camera closer than the board's own limit (for a part in focus: a small one is small even at that), or
   * (undefined) holds it to the limit again. A camera that's closer than the limit when it's held to it again stays
   * where it is until it's next moved.
   */
  setClosest(zoom: number | undefined): void {
    this.closest = Math.max(ZOOM.max, zoom ?? ZOOM.max);
  }

  private boxes: ((part: string) => ModelBox | undefined) | undefined;
  /** The box round a part's model as it stands now; undefined if it has none standing. */
  boxOf(part: string): ModelBox | undefined {
    return this.boxes?.(part);
  }

  /** The 3D parts' layer says where the models stand from now on; the function returned stops it. */
  offerBoxes(boxes: (part: string) => ModelBox | undefined): () => void {
    this.boxes = boxes;
    return () => {
      if (this.boxes === boxes) this.boxes = undefined;
    };
  }

  /** The 3D parts' layer says how tall the models stand from now on; the function returned stops it. */
  offerTops(tops: (part: string) => number | undefined): () => void {
    this.tops = tops;
    return () => {
      if (this.tops === tops) this.tops = undefined;
    };
  }

  /** For whoever draws from the models' heights (a part's callout): told when a model has come, gone or changed. */
  readonly subscribeTops = (listener: () => void) => {
    this.topListeners.add(listener);
    return () => {
      this.topListeners.delete(listener);
    };
  };
  readonly getTopsSeen = () => this.topsSeen;
  /** The 3D parts' layer says a model has come, gone or changed. */
  topsMoved(): void {
    this.topsSeen++;
    for (const listener of this.topListeners) listener();
  }

  private readonly routeListeners = new Set<() => void>();
  private routesSeen = 0;
  /** For whoever draws from the wires' routes: told when they've changed, so as to draw from the new ones. */
  readonly subscribeRoutes = (listener: () => void) => {
    this.routeListeners.add(listener);
    return () => {
      this.routeListeners.delete(listener);
    };
  };
  readonly getRoutesSeen = () => this.routesSeen;
  /** The 3D parts' layer says its wires lie somewhere else than they did. */
  routesMoved(): void {
    this.routesSeen++;
    for (const listener of this.routeListeners) listener();
  }

  /** The 3D parts' layer says where wires run from now on; the function returned stops it. */
  offerRoutes(router: (wire: string) => readonly Point[] | undefined): () => void {
    this.router = router;
    return () => {
      if (this.router === router) this.router = undefined;
    };
  }

  /** The 3D parts' layer says what's under the pointer from now on; the function returned stops it. */
  offerPicker(picker: (clientX: number, clientY: number) => Picked | undefined): () => void {
    this.picker = picker;
    return () => {
      if (this.picker === picker) this.picker = undefined;
    };
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  /** The pose, kept within what the camera may do: above the board, no further over than MAX_POLAR, within the zoom. */
  private within(pose: Pose): Pose {
    const height = Math.max(this.size.height, 1);
    const atZoom = (zoom: number) => viewToPose({ cx: 0, cy: 0, zoom }, { width: 1, height }).distance;
    return {
      cx: pose.cx,
      cy: pose.cy,
      distance: clamp(pose.distance, atZoom(this.closest), atZoom(ZOOM.min)),
      polar: clamp(pose.polar, 0, MAX_POLAR),
      azimuth: pose.azimuth,
    };
  }

  /** Puts the camera somewhere, at once: anything gliding stops. */
  set(pose: Pose): void {
    cancelAnimationFrame(this.gliding);
    this.pose = this.within(pose);
    this.changed();
  }

  /** The view's size on the page changed: the board keeps its size on screen, as the 2D view does. */
  resize(size: Size): void {
    if (size.width === this.size.width && size.height === this.size.height) return;
    const zoom = poseToView(this.pose, this.size).zoom;
    this.size = size;
    this.pose = this.within({ ...this.pose, distance: viewToPose({ cx: 0, cy: 0, zoom }, size).distance });
    this.changed();
  }

  /** Straight down on exactly what a 2D view shows. */
  lookDown(view: FlatView): void {
    this.set(viewToPose(view, this.size));
  }

  /** The 2D view of what the camera looks at now. */
  flat(): FlatView {
    return poseToView(this.pose, this.size);
  }

  /** Glides to a pose (a cut, with "reduce motion"), then calls `done`. */
  glideTo(target: Partial<Pose>, done?: () => void, ms = GLIDE_MS): void {
    cancelAnimationFrame(this.gliding);
    const from = this.pose;
    const to = this.within({ ...from, ...target });
    // Round the short way: never more than half a turn.
    const turn = wrap(to.azimuth - from.azimuth);
    if (reducedMotion() || ms <= 0) {
      this.pose = to;
      this.changed();
      done?.();
      return;
    }
    const began = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / ms);
      const e = easeOut(t);
      this.pose =
        t === 1
          ? to
          : {
              cx: from.cx + (to.cx - from.cx) * e,
              cy: from.cy + (to.cy - from.cy) * e,
              // Distance glides evenly in ratio, as the 2D zoom does.
              distance: from.distance * (to.distance / from.distance) ** e,
              polar: from.polar + (to.polar - from.polar) * e,
              azimuth: from.azimuth + turn * e,
            };
      this.changed();
      if (t < 1) this.gliding = requestAnimationFrame(step);
      else done?.();
    };
    this.gliding = requestAnimationFrame(step);
  }

  /** The board point under a point of the view, in pixels from its corner: on the board, or on a level above it. */
  boardAt(point: Point, height = 0): Point {
    return apply(inverse(boardToScreen(this.pose, this.size, height)), point);
  }

  /**
   * Where a board point is in the view, in pixels from its corner: a point on the board, or `height` above it.
   * Undefined for a point behind the camera, which is nowhere in the view (the sums would put it somewhere in it,
   * mirrored).
   */
  screenAt(point: Point, height = 0): Point | undefined {
    const map = boardToScreen(this.pose, this.size, height);
    // How far in front of the camera it is: the bottom row of the map.
    const ahead = map[6] * point.x + map[7] * point.y + map[8];
    return ahead > 1e-9 ? apply(map, point) : undefined;
  }

  /**
   * How high up the upright line standing on board point `at` the pointer is, in drawing units: where on it the ray
   * through `point` (pixels from the view's corner) passes closest. Undefined looking straight down, where every
   * height is under the same pixel.
   */
  heightAt(point: Point, at: Point): number | undefined {
    const LEVEL = 100;
    // Two points on the ray: where it crosses the board, and where it crosses a level above it.
    const low = this.boardAt(point, 0);
    const high = this.boardAt(point, LEVEL);
    const across = { x: high.x - low.x, y: high.y - low.y };
    const flat = across.x * across.x + across.y * across.y;
    if (flat < 1e-6) return undefined;
    // The ray rises LEVEL for each `across` it goes along the board: at its nearest to the line, it has gone this far.
    const along = ((at.x - low.x) * across.x + (at.y - low.y) * across.y) / flat;
    return along * LEVEL;
  }

  /** Which way the camera is from what it looks at, along the board: a unit step towards the viewer. */
  towards(): Point {
    return { x: Math.sin(this.pose.azimuth), y: Math.cos(this.pose.azimuth) };
  }

  /** Turns the view round what it looks at, and tips it: for a drag of (dx, dy) pixels. */
  orbitBy(dx: number, dy: number): void {
    const perPixel = TURN_PER_VIEW / Math.max(this.size.width, 1);
    this.set({ ...this.pose, azimuth: this.pose.azimuth - dx * perPixel, polar: this.pose.polar - dy * perPixel });
  }

  /** Slides the view so the board point `grabbed` sits under the screen point `at`: the board follows the pointer. */
  dragTo(grabbed: Point, at: Point): void {
    const under = this.boardAt(at);
    this.set({ ...this.pose, cx: this.pose.cx + grabbed.x - under.x, cy: this.pose.cy + grabbed.y - under.y });
  }

  /** Moves in (factor above 1) or out, keeping the board point under `at` where it is on screen. */
  dollyAt(factor: number, at: Point): void {
    const held = this.boardAt(at);
    cancelAnimationFrame(this.gliding);
    this.pose = this.within({ ...this.pose, distance: this.pose.distance / factor });
    this.dragTo(held, at);
  }

  /** Moves in or out about the middle of the view, gliding: the zoom buttons. */
  zoomBy(factor: number): void {
    this.glideTo({ distance: this.pose.distance / factor }, undefined, 240);
  }

  /** Turns the view by a quarter of a quarter turn: the rotate buttons, for when dragging isn't possible. */
  turnBy(steps: number): void {
    this.glideTo({ azimuth: this.pose.azimuth + (steps * Math.PI) / 8 }, undefined, 240);
  }

  /** Frames a box of the board from where the camera is now. */
  frame(box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | undefined, margin = 48): void {
    if (!box) return;
    const fit = Math.min((this.size.width - 2 * margin) / box.width, (this.size.height - 2 * margin) / box.height, 1);
    const flat = viewToPose({ cx: box.x + box.width / 2, cy: box.y + box.height / 2, zoom: clamp(fit, ZOOM.min, ZOOM.max) }, this.size);
    // Leaning back shows less of the far side: stand off a little further the more it leans.
    this.glideTo({ cx: flat.cx, cy: flat.cy, distance: flat.distance * (1 + 0.6 * Math.sin(this.pose.polar)) });
  }

  /** How far the view is zoomed, as the 2D view counts it, in percent. */
  zoomPercent(): number {
    return Math.round(this.flat().zoom * 100);
  }
}
