import { useLayoutEffect, useRef } from 'react';
import type { PlacedPart } from '../../builder/board';
import type { Point } from '../../geometry';
import { KIND3D } from './registry';

interface PieceTipProps {
  readonly part: PlacedPart;
  /** The piece of its model the pointer is on. */
  readonly piece: string;
  /** Where the pointer was when it came onto it, in pixels from the board's corner. */
  readonly at: Point;
}

/** How far from the pointer its corner is, in pixels: clear of the pointer's own shape. */
const GAP = 16;

/**
 * With the board looked through (x-ray, docs/3d.md §11): what the piece under the pointer is, beside the pointer. Its
 * name, and what it does: the first lines of the card it has close up (Focus), where the rest is. It goes where the
 * pointer goes over the board, on whichever side of it there's room, and is nothing a press can land on.
 *
 * Nothing about how the piece is drawn changes: it stays as looked through as everything round it.
 */
export function PieceTip({ part, piece, at }: PieceTipProps) {
  const tip = useRef<HTMLDivElement>(null);
  const info = KIND3D[part.kind]?.info[piece];
  // It follows the pointer by itself, moved and not laid out again, so nothing else is drawn again as it goes. Only
  // over the board: a pointer that's on something over the board (a menu) isn't pointing at the piece any more.
  useLayoutEffect(() => {
    const element = tip.current;
    const around = element?.offsetParent;
    if (!element || !around) return;
    const put = (x: number, y: number) => {
      const room = around.getBoundingClientRect();
      const [wide, high] = [element.offsetWidth, element.offsetHeight];
      const left = x + GAP + wide <= room.width ? x + GAP : Math.max(0, x - GAP - wide);
      const top = y + GAP + high <= room.height ? y + GAP : Math.max(0, y - GAP - high);
      element.style.transform = `translate(${String(Math.round(left))}px, ${String(Math.round(top))}px)`;
    };
    put(at.x, at.y);
    const follow = (event: PointerEvent) => {
      const room = around.getBoundingClientRect();
      put(event.clientX - room.left, event.clientY - room.top);
    };
    const board = around as HTMLElement;
    board.addEventListener('pointermove', follow, { passive: true });
    return () => {
      board.removeEventListener('pointermove', follow);
    };
  }, [at]);
  if (!info) return null;
  return (
    <div ref={tip} className="piece-tip" aria-hidden="true" data-part={part.id} data-piece={piece}>
      <p className="piece-tip-name">
        <strong>{info.name}</strong>
        <span>{part.label}</span>
      </p>
      <p className="piece-tip-does">{info.does}</p>
    </div>
  );
}
