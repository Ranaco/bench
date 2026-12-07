import { useSyncExternalStore } from 'react';
import type { PlacedPart } from '../../builder/board';
import type { BoardSim } from '../../sim';
import { Strokes } from '../symbol';
import { AXLE_DRAWN } from './model';

const { halfTrack, wheelLength, wheelWidth } = AXLE_DRAWN;
/** Its knuckles' arms reach back this far from the wheels' pivots, and its tie rod joins their ends (drawn). */
const ARM = 0.35 * wheelLength;

/** Its beam across, the arms back from each pivot, and the tie rod joining them: drawn from above, facing +x. */
export function AxleSymbol() {
  const h = String(halfTrack);
  const back = String(-ARM);
  const inner = String(halfTrack - wheelWidth);
  return (
    <>
      <Strokes paths={[{ d: `M0,-${h} V${h} M0,-${h} L${back},-${inner} M0,${h} L${back},${inner} M${back},-${inner} V${inner}` }]} />
      <circle className="symbol" cx={0} cy={-halfTrack} r={4} />
      <circle className="symbol" cx={0} cy={halfTrack} r={4} />
    </>
  );
}

/** Its two wheels, each turned about its pivot: + to the car's left (anticlockwise here, with y down the screen). */
export function AxleWheels({ left, right }: { readonly left: number; readonly right: number }) {
  const wheel = (y: number, angle: number) => (
    <rect
      className="symbol axle-wheel"
      x={-wheelLength / 2}
      y={y - wheelWidth / 2}
      width={wheelLength}
      height={wheelWidth}
      rx={wheelWidth / 3}
      transform={`rotate(${String(-angle)} 0 ${String(y)})`}
    />
  );
  return (
    <>
      {wheel(-halfTrack, left)}
      {wheel(halfTrack, right)}
    </>
  );
}

/** On its tile: straight ahead. */
export function AxleIcon() {
  return <AxleWheels left={0} right={0} />;
}

/** On the board: its wheels where the servo has turned them. */
export function LiveAxleWheels({ part, sim }: { readonly part: PlacedPart; readonly sim: BoardSim }) {
  const left = useSyncExternalStore(sim.subscribe, () => sim.getSnapshot().parts[part.id]?.axle?.left ?? 0);
  const right = useSyncExternalStore(sim.subscribe, () => sim.getSnapshot().parts[part.id]?.axle?.right ?? 0);
  return <AxleWheels left={left} right={right} />;
}
