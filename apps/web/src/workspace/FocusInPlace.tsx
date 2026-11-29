import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { PlacedPart } from '../builder/board';
import { CATALOG } from '../builder/catalog';
import type { TableCamera } from '../builder/tilt';
import { UNITS_PER_MM } from '../three/board/scale';
import { barPlace } from './focusBarPlace';
import { middleOf } from './focusDive';

/**
 * Focus, in place (docs/3d.md §12): the part stays where it is on the board, and everything else on the board goes
 * a little out of focus round it. Nothing is lifted out, covered or put in a box: the board is all still there, and
 * still works.
 */

/** The least the sharp place round a part is across, in pixels: a part far off or tiny still has room round it. */
const LEAST_SPOT = 44;

/**
 * Where the part is drawn in the board's view, and how far round it is kept sharp: a circle, in pixels from the
 * view's corner. In 3D it's round the model as it stands (from the table up to its top); in 2D, round its symbol.
 * Undefined if the part isn't in front of the camera, or isn't drawn.
 */
function spotOf(part: PlacedPart, tilt: TableCamera | undefined, layer: HTMLElement): { readonly x: number; readonly y: number; readonly r: number } | undefined {
  if (tilt) {
    const box = tilt.boxOf(part.id);
    if (box) {
      // Round the model as it's drawn: the eight corners of its box, wherever each is in the view. A corner behind
      // the camera (the top of a part taken apart, for the moment before the view has backed off) isn't in the view
      // at all: round the rest.
      let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const x of box.x) {
        for (const y of box.y) {
          for (const up of box.up) {
            const at = tilt.screenAt({ x, y }, up);
            if (!at) continue;
            left = Math.min(left, at.x);
            right = Math.max(right, at.x);
            top = Math.min(top, at.y);
            bottom = Math.max(bottom, at.y);
          }
        }
      }
      if (left > right) return undefined;
      return { x: (left + right) / 2, y: (top + bottom) / 2, r: Math.max(Math.hypot(right - left, bottom - top) * 0.55, LEAST_SPOT) };
    }
    // No model of it standing: round its symbol on the table.
    const symbol = CATALOG[part.kind].box;
    const middle = middleOf(part);
    const lifted = (part.raised ?? 0) * UNITS_PER_MM;
    const foot = tilt.screenAt(middle, lifted);
    const side = tilt.screenAt({ x: middle.x + Math.max(symbol.width, symbol.height) / 2, y: middle.y }, lifted);
    if (!foot || !side) return undefined;
    return { x: foot.x, y: foot.y, r: Math.max(Math.hypot(side.x - foot.x, side.y - foot.y) * 1.2, LEAST_SPOT) };
  }
  const symbol = document.querySelector(`.part[data-part="${CSS.escape(part.id)}"] .part-hit`)?.getBoundingClientRect();
  if (!symbol || symbol.width === 0) return undefined;
  const around = layer.getBoundingClientRect();
  return { x: symbol.x + symbol.width / 2 - around.x, y: symbol.y + symbol.height / 2 - around.y, r: Math.max(Math.hypot(symbol.width, symbol.height) * 0.6, LEAST_SPOT) };
}

interface FocusBlurProps {
  readonly part: PlacedPart;
  /** The 3D camera, in 3D. */
  readonly tilt: TableCamera | undefined;
  /** On its way out: it fades as the view goes back to where it was. */
  readonly leaving: boolean;
}

/**
 * The board going out of focus round the part that's focused on: a little blurred and a little darker everywhere
 * but a soft-edged circle round the part, which is as sharp and as bright as ever. It's over the board's drawing
 * and under everything said about it (the part's callout, a pin's name), and nothing a press can land on.
 *
 * The sharp place follows the part: as the view goes down to it, as the view is turned, as the part is moved.
 */
export function FocusBlur({ part, tilt, leaving }: FocusBlurProps) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    let last = '';
    const place = () => {
      const element = layer.current;
      if (element) {
        // Nowhere in the view just now (all of it behind the camera, for a moment): the place stays where it was.
        const spot = spotOf(part, tilt, element);
        const next = spot ? `${spot.x.toFixed(1)} ${spot.y.toFixed(1)} ${spot.r.toFixed(1)}` : last;
        if (spot && next !== last) {
          last = next;
          element.style.setProperty('--focus-x', `${String(spot.x)}px`);
          element.style.setProperty('--focus-y', `${String(spot.y)}px`);
          element.style.setProperty('--focus-r', `${String(spot.r)}px`);
        }
      }
      frame = requestAnimationFrame(place);
    };
    place();
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [part, tilt]);
  return <div ref={layer} className={leaving ? 'focus-blur leaving' : 'focus-blur'} aria-hidden="true" data-part={part.id} />;
}

interface FocusBarProps {
  readonly part: PlacedPart;
  /** Whether it's taken apart, where it stands. */
  readonly apart: boolean;
  /** Takes it apart, or puts it back together: only where there's a model of it standing (in 3D). */
  readonly onApart: (() => void) | undefined;
  readonly onLeave: () => void;
  /** Told the place in the row where the part's kind puts buttons of its own (unroll a capacitor's foil). */
  readonly toolsRef: (place: HTMLElement | null) => void;
  /** Told where the row is each time it's placed, px from the board's corner, and that it's gone: the part's callout keeps under it. */
  readonly onPlaced: Placed;
}

/**
 * What else is at the top of the board, that the row keeps off: the zoom buttons at the right, and at the left the
 * view switch, a row of it at a time (they're different widths, and the row may fit beside the shorter of them).
 */
const AT_THE_TOP = '.zoom, .view-switch > *';
/** What changes size when any of that does. */
const HOLDING_THEM = '.zoom, .view-switch';

type Placed = (box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | undefined) => void;

/**
 * A row (the ref it gives back is for it) put in the middle of the top of the board where there's room for it there, and under or beside what's in
 * its way where there isn't (see `barPlace`): measured, since how wide the row is depends on the part and on what's
 * said in it, and how wide the board is depends on how the windows are laid out. Measured again whenever any of that
 * changes size.
 */
function usePlacedAtTop(onPlaced: Placed | undefined): RefObject<HTMLDivElement | null> {
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = row.current;
    const board = bar?.offsetParent;
    if (!bar || !(board instanceof HTMLElement)) return;
    let placed = '';
    const place = () => {
      const around = board.getBoundingClientRect();
      const taken = [...board.querySelectorAll(AT_THE_TOP)]
        .map((one) => one.getBoundingClientRect())
        .filter((box) => box.width > 0 && box.height > 0)
        .map((box) => ({ from: box.left - around.left, to: box.right - around.left, top: box.top - around.top, bottom: box.bottom - around.top }));
      // Its size as it's laid out: moving it to one side (below) doesn't change that.
      const size = { width: bar.offsetWidth, height: bar.offsetHeight };
      const at = barPlace(around.width, size, taken);
      const [top, shift] = [at.top, Math.round(at.shift)];
      const next = `${String(top)} ${String(shift)} ${String(size.width)} ${String(size.height)}`;
      if (next === placed) return;
      // The first time, it's put there: it doesn't slide down from the top row as it appears.
      if (placed === '') bar.style.transition = 'none';
      bar.style.top = `${String(top)}px`;
      // To one side of the middle by moving it as drawn: it's laid out in the middle whatever, so how wide it is
      // (what's measured here) doesn't depend on where this put it last time.
      bar.style.transform = shift === 0 ? '' : `translateX(${String(shift)}px)`;
      if (placed === '') {
        // Read back, so the browser has it there before it's allowed to slide again.
        bar.getBoundingClientRect();
        bar.style.transition = '';
      }
      placed = next;
      // What goes under the row is told where it ends (the note that the circuit is running slowly) and where it
      // is (the part's callout).
      board.style.setProperty('--focus-bar-bottom', `${String(top + size.height)}px`);
      onPlaced?.({ x: (around.width - size.width) / 2 + shift, y: top, width: size.width, height: size.height });
    };
    const watch = new ResizeObserver(place);
    for (const one of [board, bar, ...board.querySelectorAll(HOLDING_THEM)]) watch.observe(one);
    place();
    return () => {
      watch.disconnect();
      board.style.removeProperty('--focus-bar-bottom');
      onPlaced?.(undefined);
    };
  }, [onPlaced]);
  return row;
}

/** While a part is in focus: which one, taking it apart where it stands, what its kind adds, and the way back. */
export function FocusBar({ part, apart, onApart, onLeave, toolsRef, onPlaced }: FocusBarProps) {
  const row = usePlacedAtTop(onPlaced);
  return (
    <div ref={row} className="focus-bar" role="toolbar" aria-label={`${part.label} is in focus`}>
      <p>
        <strong>{part.label}</strong>
        <span>in focus</span>
      </p>
      {onApart && (
        <button type="button" className={apart ? 'chip on' : 'chip'} aria-pressed={apart} onClick={onApart}>
          {apart ? 'Put it together' : 'Take it apart'}
        </button>
      )}
      <span ref={toolsRef} className="focus-bar-tools" />
      <button type="button" className="chip" aria-keyshortcuts="Escape" onClick={onLeave}>
        Back
      </button>
    </div>
  );
}

/**
 * On a phone or tablet, with one part picked and nothing in focus: a Focus button, where the row above would be.
 * A finger has a double tap for it, but on a knob, a push button, a switch's lever or a motor's shaft a double tap
 * works the part; and there's no F key, and a long press opens a menu on some phones and not on others.
 */
export function FocusOffer({ part, onFocus }: { readonly part: PlacedPart; readonly onFocus: () => void }) {
  const row = usePlacedAtTop(undefined);
  return (
    <div ref={row} className="focus-bar focus-offer" role="toolbar" aria-label={`${part.label} is picked`}>
      <p>
        <strong>{part.label}</strong>
      </p>
      <button type="button" className="chip" onClick={onFocus}>
        Focus
      </button>
    </div>
  );
}
