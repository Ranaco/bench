/**
 * Whether this browser can show the board in 3D (docs/3d.md), checked when 3D is first chosen, so a browser that
 * can't keeps a working 2D board and a one-line reason instead of a broken picture.
 */

/** Below this many frames a second while the tilted board moves, 3D is too slow to use. */
export const SLOWEST_FPS = 20;
/** Fewer frames than this in a glide are too few to take a middle from. */
const ENOUGH_FRAMES = 5;

/** Why the board can't be shown in 3D here, or undefined if nothing rules it out before trying. */
export function cantTilt(): string | undefined {
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
  if (!gl) return 'This browser can’t draw in 3D (it has no WebGL), so the board stays 2D.';
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  if (!perspectiveWorks()) return 'This browser can’t tilt the board in perspective, so it stays 2D.';
  return undefined;
}

/**
 * Tilts a hidden square back in perspective and measures it. Leaning back, its near edge comes towards you and
 * widens (to about 122 pixels here); a browser that leaves out perspective keeps it at 100.
 */
function perspectiveWorks(): boolean {
  const square = document.createElement('div');
  square.style.cssText = 'position:fixed;left:0;top:0;width:100px;height:100px;visibility:hidden;pointer-events:none;transform:perspective(200px) rotateX(45deg)';
  document.body.append(square);
  const width = square.getBoundingClientRect().width;
  square.remove();
  return width > 110;
}

/**
 * A phone or tablet: touch and no mouse. The board is the same there; what differs is what a finger can't do (a
 * double tap on a knob turns it, and there's no F key), so a picked part is offered a Focus button, and what's said
 * about 3D is said in a finger's words.
 */
export function onTouchOnly(): boolean {
  return window.matchMedia('(hover: none) and (pointer: coarse)').matches;
}

/** Counts frames while something moves, to tell how fast the browser draws it. */
export class FrameMeter {
  private readonly gaps: number[] = [];
  private last = 0;
  private running = 0;
  private began = 0;

  start(): void {
    this.began = performance.now();
    const tick = (now: number) => {
      if (this.last > 0) this.gaps.push(now - this.last);
      this.last = now;
      this.running = requestAnimationFrame(tick);
    };
    this.running = requestAnimationFrame(tick);
  }

  /**
   * Stops, and gives the frames a second it saw: from the middle frame time, so one slow frame (the 3D parts
   * loading) doesn't count against it. Too few frames for a middle is itself slow: then, frames over the time taken.
   */
  stop(): number {
    cancelAnimationFrame(this.running);
    if (this.gaps.length < ENOUGH_FRAMES) return (1000 * this.gaps.length) / Math.max(performance.now() - this.began, 1);
    const sorted = [...this.gaps].sort((a, b) => a - b);
    return 1000 / sorted[Math.floor(sorted.length / 2)];
  }
}
