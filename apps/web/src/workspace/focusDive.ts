import { useEffect, useRef, type RefObject } from 'react';
import type { PlacedPart } from '../builder/board';
import type { CanvasApi } from '../builder/BoardCanvas';
import { CATALOG, rotate } from '../builder/catalog';
import { cameraFrame, poseToView, type FlatView, type Pose, type Size } from '../builder/homography';
import { reducedMotion, type ModelBox, type TableCamera } from '../builder/tilt';
import type { Point } from '../geometry';
import type { BoardSim } from '../sim';

/**
 * Going down to a part as it's focused on (docs/3d.md §12): the board's view moves in on the part where it is, and
 * the whole board runs in slow motion for as long as it's in focus. Leaving puts both back as they were.
 */

/** How fast the board runs while a part is focused on, of full speed: a tenth. */
export const FOCUS_SPEED = 0.1;
/** How long going down to the part takes, and coming back up, ms. */
export const DIVE_MS = 560;
/** How much of the view's shorter side the part takes up once the view has gone down to it. */
const DIVE_FILL = 0.5;
/** Taken apart, its pieces take up more of the view: there's more to see, and less round it that matters. */
const APART_FILL = 0.72;
/**
 * However big that makes it, no corner of its box is drawn further out than this, of the way from the middle of the
 * view to its edge: a tall thin part taken apart would otherwise run off the top, its top being nearer the camera.
 */
const WITHIN = 0.9;
/** In 2D it always goes in by at least this much, however big the part's symbol already is in the view. */
const DIVE_LEAST = 1.35;
/** The closest the board's views go by themselves: screen pixels to a drawing unit (the same in 2D and 3D). */
const CLOSEST = 6;
/**
 * The closest the 3D view goes to a model in focus: four times closer than the board goes by itself, where a
 * transistor is still only a thumbnail.
 */
export const FOCUS_CLOSEST = 24;
/** A symbol smaller than this (a wire tap) is gone down to as if it were this big, drawing units. */
const SMALLEST = 60;
/** …and a model smaller than this, as if it were this big. */
const SMALLEST_MODEL = 10;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** The middle of a part's symbol on the board, turned as the part is. */
export function middleOf(part: PlacedPart): Point {
  const box = CATALOG[part.kind].box;
  const middle = rotate({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, part.rotation);
  return { x: part.x + middle.x, y: part.y + middle.y };
}

/**
 * In 2D, where the board's view ends up when it has gone down to a part: the middle of its symbol in the middle of
 * the view, close enough that the symbol takes up half the view's shorter side, never further out than it was, and
 * never closer than the board's views go.
 */
export function diveView(part: PlacedPart, from: FlatView, size: Size): FlatView {
  const box = CATALOG[part.kind].box;
  const middle = middleOf(part);
  const across = Math.max(box.width, box.height, SMALLEST);
  const fits = (Math.min(size.width, size.height) * DIVE_FILL) / across;
  const zoom = Math.min(CLOSEST, Math.max(fits, from.zoom * DIVE_LEAST));
  return { cx: middle.x, cy: middle.y, zoom: Math.max(zoom, from.zoom) };
}

type Along = readonly [number, number, number];
const along = (a: Along, b: Along) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * In 3D, where the camera goes to look at a model: from the same side and as far over as it is now, with the middle
 * of the model's box (half-way up it) in the middle of the view, and near enough that the box, corner to corner,
 * would take up `fill` of the view's shorter side if it lay where the camera looks. Never nearer than
 * FOCUS_CLOSEST; and never so near that a corner of the box is drawn outside the view (WITHIN): the top of a tall
 * part is nearer the camera than its foot, and is drawn bigger than its size alone says.
 */
export function poseOn(box: ModelBox, from: Pose, size: Size, fill: number): Pose {
  const middle = { x: (box.x[0] + box.x[1]) / 2, y: (box.y[0] + box.y[1]) / 2 };
  // The camera looks along a line down to a spot on the table. For the model's middle, which is `half` above the
  // table, to be on that line, the spot is further from the camera than the model: by `half` times how far the
  // line goes along the table for each unit it comes down. (Straight down, that's nothing, and the spot is under
  // the model's middle.) Exact however far the view leans and however tall the model stands.
  const half = (box.up[0] + box.up[1]) / 2;
  const { back, right, up } = cameraFrame(from);
  const spot = { x: middle.x - (half * back[0]) / back[1], y: middle.y - (half * back[2]) / back[1] };
  // Screen pixels to a drawing unit, one unit in front of the camera: the zoom is this over how far off it is.
  const scale = from.distance * poseToView(from, size).zoom;
  const diagonal = Math.max(Math.hypot(box.x[1] - box.x[0], box.y[1] - box.y[0], box.up[1] - box.up[0]), SMALLEST_MODEL);
  const zoom = Math.min(FOCUS_CLOSEST, (Math.min(size.width, size.height) * fill) / diagonal);
  let distance = scale / zoom;
  // A corner that's `nearer` the camera than the spot, and `off` to one side of the line it looks along, is drawn
  // scale × off / (distance - nearer) from the middle of the view. So each corner says how far back the camera has
  // to be for it to be inside the view, across it and up it; the camera goes no nearer than any of them says.
  for (const height of box.up) {
    for (const x of box.x) {
      for (const y of box.y) {
        const corner = [x - spot.x, height, y - spot.y] as const;
        const nearer = along(back, corner);
        const across = (scale * Math.abs(along(right, corner))) / ((WITHIN * size.width) / 2);
        const upward = (scale * Math.abs(along(up, corner))) / ((WITHIN * size.height) / 2);
        distance = Math.max(distance, nearer + across, nearer + upward);
      }
    }
  }
  return { ...from, cx: spot.x, cy: spot.y, distance };
}

/** The view part of the way from one 2D view to another: its zoom evenly in ratio, as the wheel zooms. */
export function viewBetween(from: FlatView, to: FlatView, share: number): FlatView {
  return { cx: from.cx + (to.cx - from.cx) * share, cy: from.cy + (to.cy - from.cy) * share, zoom: from.zoom * (to.zoom / from.zoom) ** share };
}

const speeding = new WeakMap<BoardSim, number>();

/** Brings a board to a speed over a while (at once, with "reduce motion"): from whatever speed it's at now. */
export function easeSpeed(sim: BoardSim, to: number, ms: number): void {
  cancelAnimationFrame(speeding.get(sim) ?? 0);
  const from = sim.getSpeed();
  if (reducedMotion() || ms <= 0 || from === to) {
    sim.setSpeed(to);
    return;
  }
  const began = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - began) / ms);
    sim.setSpeed(from + (to - from) * easeInOut(t));
    if (t < 1) speeding.set(sim, requestAnimationFrame(step));
  };
  speeding.set(sim, requestAnimationFrame(step));
}

/** Where the board's view was before it went down to a part: a pose in 3D, a flat view in 2D. */
type Home = { readonly pose: Pose } | { readonly view: FlatView };

/**
 * While `part` is in focus: the board's view goes down to it and the board runs in slow motion; when it no longer
 * is (let go of, deleted, another project opened), the view goes back to where it was and the board to full speed.
 * Each time its shape has changed and settled (`shape.changes`, in 3D: its pieces have risen as it's taken apart, or
 * are back; its kind has brought something out beside it, or put it away), the view is fitted to it as it stands
 * then: with more of the view while it's apart (`apart`) or reaches past its own outside (`shape.extended`).
 *
 * It's tied to the part being in focus, not to the button that lets go of it: whatever ends it puts things back.
 * Where the view was is kept until it's all the way back there, so letting go and focusing again half-way still
 * comes back to the same place.
 *
 * Going from 2D to 3D or back ends it too (the board's window sees to that). The move between the two is the
 * board's own, and starts from wherever the view is: so the function this gives back puts the view where it was at
 * once, for the board to call just before it goes (boardView.ts), and nothing here moves the view after that.
 */
export function useFocusDive(part: PlacedPart | undefined, space: '2d' | '3d', tilt: TableCamera | undefined, canvas: RefObject<CanvasApi | null>, sim: BoardSim, apart: boolean, shape: { readonly changes: number; readonly extended: boolean }): () => FlatView | undefined {
  const home = useRef<Home | undefined>(undefined);
  const gliding = useRef(0);
  /** What was in focus when this last acted, and whether the board was in 2D or 3D then. */
  const acted = useRef<{ readonly id: string; readonly space: '2d' | '3d' } | undefined>(undefined);
  const latest = useRef({ part, tilt });
  useEffect(() => {
    latest.current = { part, tilt };
  });
  const id = part?.id;

  useEffect(() => {
    const board = canvas.current;
    const { part: subject, tilt: camera } = latest.current;
    const was = acted.current;
    acted.current = id === undefined ? undefined : { id, space };
    if (was?.id === id && was?.space === space) return;

    /** Moves the 2D view from where it is to `to`, a frame at a time. */
    const glideFlat = (to: FlatView, done?: () => void) => {
      cancelAnimationFrame(gliding.current);
      if (!board) return;
      const from = board.view();
      if (reducedMotion()) {
        board.jumpTo(to);
        done?.();
        return;
      }
      const began = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - began) / DIVE_MS);
        board.jumpTo(t === 1 ? to : viewBetween(from, to, easeInOut(t)));
        if (t < 1) gliding.current = requestAnimationFrame(step);
        else done?.();
      };
      gliding.current = requestAnimationFrame(step);
    };

    if (id === undefined || !subject) {
      // Let go of: the board is back to speed, and the view goes back to where it was.
      easeSpeed(sim, 1, DIVE_MS);
      const back = home.current;
      const arrived = () => {
        home.current = undefined;
      };
      // The camera is held to the board's own limit again: on its way back, and from then on.
      camera?.setClosest(undefined);
      // Unless the board has gone from 2D to 3D or back since: the view is the other one's now, on a move of its own.
      if (!back || was?.space !== space) arrived();
      else if ('pose' in back && camera) camera.glideTo(back.pose, arrived, DIVE_MS);
      else if ('view' in back && !camera) glideFlat(back.view, arrived);
      else arrived();
      return;
    }

    // In focus: the view goes down to it, and the board slows.
    if (board) {
      const size = board.size();
      if (camera) {
        const pose = camera.getPose();
        home.current ??= { pose };
        camera.setClosest(FOCUS_CLOSEST);
        const box = camera.boxOf(id);
        if (box) camera.glideTo(poseOn(box, pose, size, DIVE_FILL), undefined, DIVE_MS);
        else {
          // No model of it standing (a part with only a symbol): its symbol, as in 2D.
          const flat = camera.flat();
          const to = diveView(subject, flat, size);
          camera.glideTo({ cx: to.cx, cy: to.cy, distance: pose.distance * (flat.zoom / to.zoom) }, undefined, DIVE_MS);
        }
      } else {
        const flat = board.view();
        home.current ??= { view: flat };
        glideFlat(diveView(subject, flat, size));
      }
    }
    easeSpeed(sim, FOCUS_SPEED, DIVE_MS);
  }, [id, space, canvas, sim]);

  /**
   * Puts the view back where it was before the part came into focus, at once: no glide. Gives back the 2D view it
   * put the board at, if that's what it did: the board's 2D view only moves when the page is next drawn.
   */
  const restore = (): FlatView | undefined => {
    cancelAnimationFrame(gliding.current);
    const camera = latest.current.tilt;
    camera?.setClosest(undefined);
    const back = home.current;
    home.current = undefined;
    if (!back) return undefined;
    if ('pose' in back) {
      camera?.set(back.pose);
      return undefined;
    }
    canvas.current?.jumpTo(back.view);
    return back.view;
  };

  // The board's window going away while a part is in focus: the board is at full speed again, at once. (And if the
  // window comes straight back, as React does to every effect once while developing, the focus is taken up afresh.)
  useEffect(
    () => () => {
      cancelAnimationFrame(gliding.current);
      easeSpeed(sim, 1, 0);
      acted.current = undefined;
    },
    [sim],
  );

  // Taken apart, it stands far taller: the view is fitted to all of it once its pieces have risen, and to the part
  // as it stands closed once they're back. And again whenever its kind has changed its shape (a capacitor's foil
  // unrolled, a transistor's chip sketched beside it). Each time the board's 3D layer says the change has settled
  // (`shape.changes`), not a guessed while after it was asked for: a part with something still out is put together
  // only once that's back.
  const { changes, extended } = shape;
  const fitted = useRef({ id, changes });
  useEffect(() => {
    const was = fitted.current;
    fitted.current = { id, changes };
    // Another part in focus, or none: where the view goes for that is seen to above.
    if (id === undefined || was.id !== id || was.changes === changes) return;
    const camera = latest.current.tilt;
    const size = canvas.current?.size();
    const box = camera?.boxOf(id);
    // Bigger than its own outside (apart, or with something out beside it), it takes up more of the view.
    if (camera && size && box) camera.glideTo(poseOn(box, camera.getPose(), size, apart || extended ? APART_FILL : DIVE_FILL), undefined, DIVE_MS);
  }, [id, apart, changes, extended, canvas]);

  return restore;
}
