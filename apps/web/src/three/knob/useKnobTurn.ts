import { KNOB_10K } from '@bench/engine';
import { invalidate } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import * as THREE from 'three';
import type { DragHandler } from '../stage/PartStage';
import type { KnobModel } from './buildKnob';
import { angleStep, settle, turnForDegrees, turnForDrag } from './knob3d';
import { TURNS_IT } from './pieces';

/** A drag that's turning the shaft: where it started, and how it's being measured. */
interface Turning {
  readonly from: number;
  /** Round the shaft (seen from near its tip), or straight across it (seen from the side). */
  readonly around: boolean;
  /** −1 seen from underneath, where clockwise on screen is anticlockwise for the knob. */
  readonly sign: number;
  readonly cx: number;
  readonly cy: number;
  readonly x: number;
  readonly y: number;
  angle: number;
  sum: number;
  sent: number;
}

const degreesAt = (x: number, y: number, cx: number, cy: number) => (Math.atan2(y - cy, x - cx) * 180) / Math.PI;

/**
 * Turning a knob's model by hand, wherever it's shown close up (its own view, and Focus): a drag on its shaft, and
 * the arrow keys. `onTurn` is told each new turn; the model is turned at once, without waiting to be told back.
 */
export function useKnobTurn(model: KnobModel, turn: number, onTurn: (turn: number) => void) {
  const [dragging, setDragging] = useState(false);
  const turning = useRef<Turning | undefined>(undefined);
  const latest = useRef({ turn, onTurn });
  useEffect(() => {
    latest.current = { turn, onTurn };
  });

  // Dragging the shaft turns it. Seen from near its tip, drag round it; seen from the side, drag across it, like the
  // dial on the board (docs/3d.md §6). Past a stop it doesn't wind up.
  const drag = useMemo((): DragHandler => {
    const centre = new THREE.Vector3();
    const toCamera = new THREE.Vector3();
    return {
      pieces: TURNS_IT,
      start(event, { camera, rect }) {
        model.shaftCentre.getWorldPosition(centre);
        toCamera.copy(camera.position).sub(centre).normalize();
        const facing = toCamera.y;
        centre.project(camera);
        const cx = rect.left + ((centre.x + 1) / 2) * rect.width;
        const cy = rect.top + ((1 - centre.y) / 2) * rect.height;
        const from = latest.current.turn;
        turning.current = {
          from,
          around: Math.abs(facing) > 0.45,
          sign: facing >= 0 ? 1 : -1,
          cx,
          cy,
          x: event.clientX,
          y: event.clientY,
          angle: degreesAt(event.clientX, event.clientY, cx, cy),
          sum: 0,
          sent: from,
        };
        setDragging(true);
      },
      move(event) {
        const t = turning.current;
        if (!t) return;
        let next: number;
        if (t.around) {
          const angle = degreesAt(event.clientX, event.clientY, t.cx, t.cy);
          t.sum += angleStep(t.angle, angle) * t.sign;
          t.angle = angle;
          next = settle(t.from + turnForDegrees(t.sum));
          t.sum = (next - t.from) * KNOB_10K.turnDegrees;
        } else {
          next = settle(t.from + turnForDrag(event.clientX - t.x, event.clientY - t.y));
        }
        if (next === t.sent) return;
        t.sent = next;
        model.setTurn(next);
        invalidate();
        latest.current.onTurn(next);
      },
      end() {
        turning.current = undefined;
        setDragging(false);
      },
    };
  }, [model]);

  const nudge = (by: number) => {
    const next = settle(turn + by);
    if (next !== turn) onTurn(next);
  };
  /** The arrow keys turn it a hundredth of the way; with Shift, a tenth. */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = event.shiftKey ? 0.1 : 0.01;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') nudge(by);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') nudge(-by);
    else return;
    event.preventDefault();
  };

  return { drag, dragging, onKeyDown };
}
