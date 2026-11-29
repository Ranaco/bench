import { useEffect, useRef, useState, type RefObject } from 'react';
import type { CanvasApi } from '../builder/BoardCanvas';
import type { FlatView } from '../builder/homography';
import { boardMayTake } from '../builder/keys';
import type { Lens } from '../builder/lens';
import { cleanLight, DEFAULT_LIGHT, type Light } from '../builder/light';
import { OPENING, reducedMotion, TableCamera } from '../builder/tilt';
import { cantTilt, FrameMeter, onTouchOnly, SLOWEST_FPS } from '../builder/tiltCheck';

/** Flat, as a schematic, or tilted into a table with the real parts standing on it. */
export type Space = '2d' | '3d';

/** The sway the board is watched through a second time (see `choose`): how far round, and how long each way, ms. */
const SWAY = (6 * Math.PI) / 180;
const SWAY_MS = 450;
/** How many looks the board gets, at most, before it's called too slow for 3D. */
const LOOKS = 3;

export interface BoardView {
  /** What's chosen: the board glides there. */
  readonly space: Space;
  /** The camera, while the board is tilted (on its way into 3D, in it, or on its way back): undefined when flat. */
  readonly tilt: TableCamera | undefined;
  /** Why 3D can't be chosen in this browser, once that's known. */
  readonly blocked: string | undefined;
  /** A one-line note to show for a while: what can be done in 3D, or why the board just went back to 2D. */
  readonly note: string | undefined;
  readonly choose: (space: Space) => void;
  /**
   * In 3D, whether the 2D drawing is shown faintly under the models, like tracing paper. Off, a part with a model shows
   * only that (and its label, and its wired pins); a part without one keeps its symbol. Key: T. Remembered.
   */
  readonly trace: boolean;
  readonly setTrace: (on: boolean) => void;
  /**
   * How the board is looked at, in 2D or 3D: as it is, or for heat (key: H, and H again to go back). Like 2D or 3D
   * itself, it isn't remembered: every board opens as it is. Heat hides an LED's own light, and a lesson that asks
   * for an LED to light shouldn't open on one that looks dark.
   */
  readonly lens: Lens;
  readonly setLens: (lens: Lens) => void;
  /** In 3D, where the sun is and how bright: set from the light dial. Remembered. */
  readonly light: Light;
  readonly setLight: (light: Light) => void;
}

/** Where the light dial's setting is remembered, in this browser. */
const LIGHT_KEY = 'bench.view.light';

function storedLight(): Light {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(LIGHT_KEY) ?? 'null');
    if (typeof saved === 'object' && saved !== null) return cleanLight({ ...DEFAULT_LIGHT, ...(saved as Partial<Light>) });
  } catch {
    // Nothing saved, or not readable: the studio's sun.
  }
  return DEFAULT_LIGHT;
}

/** Where the 2D trace setting is remembered, in this browser. */
const TRACE_KEY = 'bench.view.trace';

function storedTrace(): boolean {
  try {
    return localStorage.getItem(TRACE_KEY) === 'on';
  } catch {
    return false;
  }
}

/** Shown the first time the board goes 3D: what can be done there. */
const HINT_3D =
  'Drag a part to move it. Click one, then drag its blue ring to turn it. Point at a part to see its pins: drag from one to another to wire them. Drag empty table to look around, or with Shift held to select what’s in a box. Double-click a part to focus on it. T shows the 2D drawing.';
/** The same on a phone or tablet, in a finger's words, and short: the board there is small. */
const HINT_3D_TOUCH = 'Drag a part to move it. Tap one to pick it. Drag empty table to look around, pinch to come closer. Double-tap a part to focus on it.';

/** Loads the 3D parts' code ahead of time: when the pointer heads for the 3D button. */
export const preload3d = () => import('../three/board/Board3d');

/**
 * The Board window's 2D/3D switch (docs/3d.md). Going 3D, the board starts straight down at exactly the 2D view and
 * leans back; going 2D, it turns back to straight down and lands on the 2D view of what it was looking at. Nothing on
 * the board changes either way: no undo step, no save. Keys: 2 and 3.
 *
 * `beforeSwitch` is called just before the board goes from one to the other, while the view is still the old one's:
 * for whoever has moved the view meanwhile and should put it back first (a part in focus, focusDive.ts). If it has
 * just put the 2D view somewhere, it says where: the 2D view itself only moves when the page is next drawn.
 */
export function useBoardView(canvas: RefObject<CanvasApi | null>, beforeSwitch?: RefObject<(() => FlatView | undefined) | undefined>): BoardView {
  const [camera] = useState(() => new TableCamera());
  const [space, setSpace] = useState<Space>('2d');
  const [tilted, setTilted] = useState(false);
  const [blocked, setBlocked] = useState<string | undefined>(undefined);
  const [note, setNote] = useState<string | undefined>(undefined);
  const [trace, setTraceState] = useState(storedTrace);
  const [lens, setLens] = useState<Lens>('normal');
  const [light, setLightState] = useState(storedLight);
  const setLight = (next: Light) => {
    const clean = cleanLight(next);
    setLightState(clean);
    try {
      localStorage.setItem(LIGHT_KEY, JSON.stringify(clean));
    } catch {
      // Not remembered, then: it still works for now.
    }
  };
  const setTrace = (on: boolean) => {
    setTraceState(on);
    try {
      localStorage.setItem(TRACE_KEY, on ? 'on' : 'off');
    } catch {
      // Not remembered, then: it still works for now.
    }
  };
  /** Whether this browser has been seen drawing the tilted board fast enough. */
  const timed = useRef(false);
  /** Whether what can be done in 3D has been said yet. */
  const hinted = useRef(false);

  const flatten = (glide: boolean) => {
    const land = () => {
      canvas.current?.jumpTo(camera.flat());
      setTilted(false);
    };
    setSpace('2d');
    if (glide) camera.glideTo({ polar: 0, azimuth: 0 }, land);
    else {
      camera.set({ ...camera.getPose(), polar: 0, azimuth: 0 });
      land();
    }
  };

  // X-ray is a way of looking at the 3D board only: in 2D (or sent back to it) the board is looked at as it is.
  const shownLens: Lens = lens === 'xray' && space !== '3d' ? 'normal' : lens;
  const choose = (to: Space) => {
    const api = canvas.current;
    if (to === space || !api) return;
    // An x-ray left behind by a board that went back to 2D doesn't come back with the next look in 3D.
    if (lens === 'xray' && space !== '3d') setLens('normal');
    if (to === '2d') {
      setNote(undefined);
      beforeSwitch?.current?.();
      flatten(true);
      return;
    }
    const reason = blocked ?? cantTilt();
    if (reason) {
      setBlocked(reason);
      setNote(reason);
      return;
    }
    const from = beforeSwitch?.current?.() ?? api.view();
    camera.resize(api.size());
    camera.lookDown(from);
    setTilted(true);
    setSpace('3d');
    if (!hinted.current) {
      hinted.current = true;
      setNote(onTouchOnly() ? HINT_3D_TOUCH : HINT_3D);
    }
    // The first time, watch how fast the browser draws the board leaning back: too slow, and it goes back to 2D. (With
    // "reduce motion" there's no leaning back to watch, only a cut.)
    const meter = timed.current || reducedMotion() ? undefined : new FrameMeter();
    const settle = (fps: number) => {
      if (fps >= SLOWEST_FPS) {
        timed.current = true;
        return;
      }
      const why = `This browser draws the tilted board too slowly (about ${String(Math.round(fps))} frames a second), so it stays 2D.`;
      setBlocked(why);
      setNote(why);
      flatten(false);
    };
    // The first look is the board leaning back, which is also when the 3D parts are fetched, built and first drawn:
    // on a big board that takes a moment, and says nothing about how fast the browser draws once they're there. So a
    // look that came out slow, or saw too few frames to tell, is taken again, swaying a little to one side and back,
    // up to LOOKS times in all: the best of them is what counts.
    let best = 0;
    const look = (taken: number, watched: FrameMeter) => {
      best = Math.max(best, watched.stop());
      if (best >= SLOWEST_FPS || taken >= LOOKS) {
        settle(best);
        return;
      }
      const again = new FrameMeter();
      again.start();
      camera.glideTo(
        { azimuth: OPENING.azimuth - SWAY },
        () => {
          camera.glideTo(
            OPENING,
            () => {
              look(taken + 1, again);
            },
            SWAY_MS,
          );
        },
        SWAY_MS,
      );
    };
    meter?.start();
    camera.glideTo(OPENING, () => {
      if (meter) look(1, meter);
    });
  };

  /** Chooses how the board is looked at. X-ray takes the board to 3D first, if it can go. */
  const chooseLens = (to: Lens) => {
    if (to === 'xray' && space !== '3d') choose('3d');
    setLens(to);
  };

  // The note goes after a while.
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => {
      setNote(undefined);
    }, 8000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [note]);

  // 2 and 3, wherever focus is, as the board's other keys; T, in 3D; H for the heat map; X for x-ray.
  const chooseRef = useRef(choose);
  const traceRef = useRef<() => void>(() => undefined);
  const heatRef = useRef<() => void>(() => undefined);
  const xrayRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    chooseRef.current = choose;
    traceRef.current = () => {
      if (space === '3d') setTrace(!trace);
    };
    heatRef.current = () => {
      setLens(shownLens === 'heat' ? 'normal' : 'heat');
    };
    xrayRef.current = () => {
      chooseLens(shownLens === 'xray' ? 'normal' : 'xray');
    };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !boardMayTake(event)) return;
      if (event.key === 't' || event.key === 'T') {
        traceRef.current();
        return;
      }
      if (event.key === 'h' || event.key === 'H') {
        heatRef.current();
        return;
      }
      if (event.key === 'x' || event.key === 'X') {
        xrayRef.current();
        return;
      }
      if (event.key !== '2' && event.key !== '3') return;
      event.preventDefault();
      chooseRef.current(event.key === '2' ? '2d' : '3d');
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  return { space, tilt: tilted ? camera : undefined, blocked, note, choose, trace, setTrace, lens: shownLens, setLens: chooseLens, light, setLight };
}
