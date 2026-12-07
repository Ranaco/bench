import { useState, type MouseEvent, type PointerEvent } from 'react';
import type { Props } from '../kinds/kind';
import type { PartKind } from './board';

/** A part to carry onto the board: its kind, and the settings it comes with (the kind's own if left out). */
export interface Carried {
  readonly kind: PartKind;
  readonly props?: Props;
}

export interface CarryHandlers {
  /** The part is being carried over the screen at this point. */
  readonly onCarry: (kind: PartKind, clientX: number, clientY: number) => void;
  /** Let go: dropped at this point, or just clicked (dragged: false). */
  readonly onDrop: (kind: PartKind, clientX: number, clientY: number, dragged: boolean, props?: Props) => void;
  readonly onCancel: () => void;
}

interface Carry extends Carried {
  /** Which of the offered things it is, so only that one looks picked up. */
  readonly key: string;
  readonly pointer: number;
  readonly startX: number;
  readonly startY: number;
  readonly dragged: boolean;
}

/** How far, in pixels, a press has to move before it's a drag rather than a click. */
const DRAG_SLOP = 4;

/**
 * Picking parts up to put on the board: drag one onto it, or click it to have it put in the middle of the view (or
 * Enter or Space on it). For the parts box and the Add part picker alike.
 */
export function useCarry(handlers: CarryHandlers) {
  const [carry, setCarry] = useState<Carry | undefined>(undefined);

  /** What a button offering `part` needs; `key` tells it from the others offered. */
  const handle = (key: string, part: Carried) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || carry) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setCarry({ ...part, key, pointer: event.pointerId, startX: event.clientX, startY: event.clientY, dragged: false });
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (carry?.pointer !== event.pointerId) return;
      const dragged = carry.dragged || Math.hypot(event.clientX - carry.startX, event.clientY - carry.startY) > DRAG_SLOP;
      if (dragged !== carry.dragged) setCarry({ ...carry, dragged });
      if (dragged) handlers.onCarry(carry.kind, event.clientX, event.clientY);
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      if (carry?.pointer !== event.pointerId) return;
      handlers.onDrop(carry.kind, event.clientX, event.clientY, carry.dragged, carry.props);
      setCarry(undefined);
    },
    onPointerCancel: () => {
      setCarry(undefined);
      handlers.onCancel();
    },
    // Enter or Space on it: a click with no pointer behind it.
    onClick: (event: MouseEvent<HTMLElement>) => {
      if (event.detail === 0) handlers.onDrop(part.kind, 0, 0, false, part.props);
    },
  });

  /** Whether this one is being carried over the board just now. */
  const carried = (key: string) => carry?.key === key && carry.dragged;

  return { handle, carried };
}
