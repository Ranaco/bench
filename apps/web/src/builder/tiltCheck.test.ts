/** How fast the browser draws the tilted board, as the 3D switch judges it on first use. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FrameMeter, SLOWEST_FPS } from './tiltCheck';

/** A pretend browser: frames come when `frame` is called, at the time it's given. */
let now = 0;
let pending: ((time: number) => void) | undefined;
const frame = (at: number) => {
  now = at;
  const callback = pending;
  pending = undefined;
  callback?.(at);
};

beforeEach(() => {
  now = 0;
  pending = undefined;
  vi.stubGlobal('requestAnimationFrame', (callback: (time: number) => void) => {
    pending = callback;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {
    pending = undefined;
  });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the frame meter', () => {
  it('sees 60 frames a second when frames come every 16.7 ms', () => {
    const meter = new FrameMeter();
    meter.start();
    for (let i = 1; i <= 39; i++) frame(i * 16.7);
    expect(meter.stop()).toBeCloseTo(60, 0);
  });

  it('isn’t put off by one long frame (the 3D parts loading)', () => {
    const meter = new FrameMeter();
    meter.start();
    let t = 0;
    for (let i = 1; i <= 30; i++) frame((t += i === 5 ? 300 : 16.7));
    expect(meter.stop()).toBeGreaterThan(SLOWEST_FPS);
  });

  it('calls a browser too slow when it fits only a few frames into the glide', () => {
    // Firefox, headless, drawing the tilted board: a frame every 700 ms or so.
    const meter = new FrameMeter();
    meter.start();
    for (const at of [156, 178, 389, 800]) frame(at);
    now = 820;
    expect(meter.stop()).toBeLessThan(SLOWEST_FPS);
  });

  it('gives the middle frame time once it has seen a handful of frames', () => {
    const meter = new FrameMeter();
    meter.start();
    for (let i = 1; i <= 6; i++) frame(i * 100);
    expect(meter.stop()).toBeCloseTo(10, 0);
  });
});
