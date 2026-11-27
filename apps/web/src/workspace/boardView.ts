import { useEffect, useRef, useState, type RefObject } from 'react';
import type { CanvasApi } from '../builder/BoardCanvas';
import { boardMayTake } from '../builder/keys';
import { OPENING, reducedMotion, TableCamera } from '../builder/tilt';
import { cantTilt, FrameMeter, onTouchOnly, SLOWEST_FPS } from '../builder/tiltCheck';

/** Flat, as a schematic, or tilted into a table with the real parts standing on it. */
export type Space = '2d' | '3d';

export interface BoardView {
  /** What's chosen: the board glides there. */
  readonly space: Space;
  /** The camera, while the board is tilted (on its way into 3D, in it, or on its way back): undefined when flat. */
  readonly tilt: TableCamera | undefined;
  /** Why 3D can't be chosen in this browser, once that's known. */
  readonly blocked: string | undefined;
  /** False on a phone: 3D isn't offered there until it's been tried on one. */
  readonly offered: boolean;
  /** A one-line note to show for a while: what can be done in 3D, or why the board just went back to 2D. */
  readonly note: string | undefined;
  readonly choose: (space: Space) => void;
}

/** Shown the first time the board goes 3D: what can be done there. */
const HINT_3D = 'Drag a part to move it. Click one, then drag its blue ring to turn it. Drag empty table to look around.';

/** Loads the 3D parts' code ahead of time: when the pointer heads for the 3D button. */
export const preload3d = () => import('../three/board/Board3d');

/**
 * The Board window's 2D/3D switch (docs/3d.md). Going 3D, the board starts straight down at exactly the 2D view and
 * leans back; going 2D, it turns back to straight down and lands on the 2D view of what it was looking at. Nothing on
 * the board changes either way: no undo step, no save. Keys: 2 and 3.
 */
export function useBoardView(canvas: RefObject<CanvasApi | null>): BoardView {
  const [camera] = useState(() => new TableCamera());
  const [space, setSpace] = useState<Space>('2d');
  const [tilted, setTilted] = useState(false);
  const [blocked, setBlocked] = useState<string | undefined>(undefined);
  const [note, setNote] = useState<string | undefined>(undefined);
  const [offered] = useState(() => !onTouchOnly());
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

  const choose = (to: Space) => {
    const api = canvas.current;
    if (to === space || !api) return;
    if (to === '2d') {
      setNote(undefined);
      flatten(true);
      return;
    }
    const reason = blocked ?? cantTilt();
    if (reason) {
      setBlocked(reason);
      setNote(reason);
      return;
    }
    camera.resize(api.size());
    camera.lookDown(api.view());
    setTilted(true);
    setSpace('3d');
    if (!hinted.current) {
      hinted.current = true;
      setNote(HINT_3D);
    }
    // The first time, watch how fast the browser draws the board leaning back: too slow, and it goes back to 2D. (With
    // "reduce motion" there's no leaning back to watch, only a cut.)
    const meter = timed.current || reducedMotion() ? undefined : new FrameMeter();
    meter?.start();
    camera.glideTo(OPENING, () => {
      const fps = meter?.stop();
      if (fps === undefined) return;
      if (fps >= SLOWEST_FPS) {
        timed.current = true;
        return;
      }
      const why = `This browser draws the tilted board too slowly (about ${String(Math.round(fps))} frames a second), so it stays 2D.`;
      setBlocked(why);
      setNote(why);
      flatten(false);
    });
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

  // 2 and 3, wherever focus is, as the board's other keys.
  const chooseRef = useRef(choose);
  useEffect(() => {
    chooseRef.current = choose;
  });
  useEffect(() => {
    if (!offered) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !boardMayTake(event)) return;
      if (event.key !== '2' && event.key !== '3') return;
      event.preventDefault();
      chooseRef.current(event.key === '2' ? '2d' : '3d');
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [offered]);

  return { space, tilt: tilted ? camera : undefined, blocked, offered, note, choose };
}
