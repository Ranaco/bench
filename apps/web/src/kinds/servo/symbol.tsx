import { useSyncExternalStore } from 'react';
import type { PlacedPart } from '../../builder/board';
import type { BoardSim } from '../../sim';
import { Strokes } from '../symbol';
import { SERVO_PIVOT } from './model';

/** Its case, seen from above, with its three wires and the shaft its arm turns on. */
export function ServoSymbol() {
  return (
    <>
      <Strokes paths={[{ d: 'M-60,-20 H-40 M-60,0 H-40 M-60,20 H-40 M-40,-28 H40 V28 H-40 Z' }]} />
      <circle className="symbol" cx={SERVO_PIVOT.x} cy={SERVO_PIVOT.y} r="6" />
    </>
  );
}

/** Its arm pointing at `angle` degrees: 90 straight up, 0 to the right, 180 to the left. */
export function ServoArm({ angle }: { readonly angle: number }) {
  const { x, y } = SERVO_PIVOT;
  return <path className="symbol servo-arm" d={`M${String(x)},${String(y)} V${String(y - 22)}`} transform={`rotate(${String(90 - angle)} ${String(x)} ${String(y)})`} />;
}

/** On its tile: the arm in the middle. */
export function ServoIcon() {
  return <ServoArm angle={90} />;
}

/** On the board: the arm where it points right now. */
export function LiveServoArm({ part, sim }: { readonly part: PlacedPart; readonly sim: BoardSim }) {
  const angle = useSyncExternalStore(sim.subscribe, () => sim.getSnapshot().parts[part.id]?.servo?.angle ?? 90);
  return <ServoArm angle={angle} />;
}
