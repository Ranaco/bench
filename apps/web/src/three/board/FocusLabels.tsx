import { useEffect, useRef, type CSSProperties } from 'react';
import type { TableCamera } from '../../builder/tilt';
import type { BoardScene } from './BoardScene';
import type { PlaceLabel } from './focusExtras';
import { keepOff, spread, stagger } from './labelSpread';

interface FocusLabelsProps {
  readonly scene: BoardScene;
  readonly tilt: TableCamera;
  /** The part in focus. */
  readonly part: string;
  readonly labels: readonly PlaceLabel[];
}

/** How far clear of its point a label that runs on from it starts, and how far labels are kept from each other, px. */
const CLEAR = 5;
const BETWEEN = 2;

/** Where a label sits by its point: across it, or starting from it and running one way. */
type Sits = 'across' | 'left' | 'right' | 'above' | 'below';

/** A label about to be put somewhere: its box's corner in the view, and its size. */
interface Placing {
  readonly tag: HTMLElement;
  readonly sits: Sits;
  readonly left: number;
  top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Labels on the part in focus (docs/3d.md §12): words at the model's own label points, drawn over the board where
 * each point is in the view. They go where the model goes: as the view moves, and as the piece a point is on lifts
 * away when the part is taken apart. A label whose point is behind the camera isn't drawn.
 *
 * One whose point is beside what it names (`beside`) starts at its point and runs on away from the thing: to the
 * side if that's the way off it as they're seen, under or over it (and centred on its point) if that is. Those are
 * kept off each other (labelSpread.ts): pins in a row are closer together than a label is tall, so labels down one
 * side move along it, as little as it takes, in their pins' order; and labels under or over a row that runs across
 * the view drop into further rows. And they're kept off the part's callout, which is drawn over them: a label that
 * would be under it goes below it, or a row further out.
 *
 * Moved, not laid out again, every frame: nothing else is drawn again for it. Nothing a press can land on.
 */
export function FocusLabels({ scene, tilt, part, labels }: FocusLabelsProps) {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const pane = holder.current?.closest('.pane-board');
    const place = () => {
      // The part's callout, in the labels' own pixels, with the room kept round it: it's drawn over the labels.
      const here = holder.current?.getBoundingClientRect();
      const panel = pane?.querySelector('.callout-panel')?.getBoundingClientRect();
      const callout = here && panel ? { left: panel.left - here.left - BETWEEN, top: panel.top - here.top - BETWEEN, right: panel.right - here.left + BETWEEN, bottom: panel.bottom - here.top + BETWEEN } : undefined;
      const placing: Placing[] = [];
      for (const tag of holder.current?.children ?? []) {
        if (!(tag instanceof HTMLElement)) continue;
        const at = scene.anchorAt(part, tag.dataset.anchor ?? '');
        const seen = at && tilt.screenAt({ x: at.x, y: at.y }, at.up);
        tag.style.visibility = seen ? 'visible' : 'hidden';
        if (!at || !seen) continue;
        // The thing it's beside, at the label's own height: which way off it the label's point is, as they're seen.
        const thing = tag.dataset.beside === undefined ? undefined : scene.anchorAt(part, tag.dataset.beside);
        const from = thing && tilt.screenAt({ x: thing.x, y: thing.y }, at.up);
        const off = from && { x: seen.x - from.x, y: seen.y - from.y };
        const sits: Sits = !off ? 'across' : Math.abs(off.x) >= Math.abs(off.y) ? (off.x < 0 ? 'left' : 'right') : off.y < 0 ? 'above' : 'below';
        const width = tag.offsetWidth;
        const height = tag.offsetHeight;
        placing.push({
          tag,
          sits,
          left: sits === 'right' ? seen.x + CLEAR : sits === 'left' ? seen.x - CLEAR - width : seen.x - width / 2,
          top: sits === 'below' ? seen.y + CLEAR : sits === 'above' ? seen.y - CLEAR - height : seen.y - height / 2,
          width,
          height,
        });
      }
      // Down one side: along it, each as near its own pin as the others leave room for.
      for (const side of ['left', 'right'] as const) {
        const down = placing.filter((one) => one.sits === side);
        if (down.length < 2) continue;
        const size = Math.max(...down.map((one) => one.height)) + BETWEEN;
        const tops = keepOff(
          spread(
            down.map((one) => one.top),
            size,
          ),
          size,
          callout && { from: callout.top, to: callout.bottom },
          down.map((one) => callout !== undefined && one.left < callout.right && callout.left < one.left + one.width),
        );
        down.forEach((one, index) => {
          one.top = tops[index];
        });
      }
      // Along a row: the ones that would run into each other, a row further out.
      for (const side of ['above', 'below'] as const) {
        const along = placing.filter((one) => one.sits === side);
        if (along.length < 2) continue;
        const rows = stagger(
          along.map((one) => ({ from: one.left, to: one.left + one.width })),
          BETWEEN,
        );
        along.forEach((one, index) => {
          const step = (side === 'below' ? 1 : -1) * (one.height + BETWEEN);
          one.top += rows[index] * step;
          // Under the callout: further out, a row at a time, until it's clear of it (or it plainly won't be).
          for (let more = 0; more < 12 && callout && one.left < callout.right && callout.left < one.left + one.width && one.top < callout.bottom && callout.top < one.top + one.height; more++) one.top += step;
        });
      }
      for (const one of placing) one.tag.style.transform = `translate(${one.left.toFixed(1)}px, ${one.top.toFixed(1)}px)`;
      frame = requestAnimationFrame(place);
    };
    place();
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [scene, tilt, part]);
  return (
    <div ref={holder} className="focus-labels" aria-hidden="true">
      {labels.map((label) => (
        <span
          key={label.key}
          className={label.tint ? 'viewer-tag piece' : 'viewer-tag'}
          data-anchor={label.anchor}
          data-beside={label.beside}
          style={label.tint ? ({ '--tint': label.tint } as CSSProperties) : undefined}
        >
          {label.text}
        </span>
      ))}
    </div>
  );
}
