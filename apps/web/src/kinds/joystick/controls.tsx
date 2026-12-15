import { useSyncExternalStore } from 'react';
import type { PlacedPart } from '../../builder/board';
import type { BoardSim } from '../../sim';
import { ADAFRUIT512, STICK_OUT } from '../../three/joystick/adafruit512';
import { STICK_CAP } from './model';
import { StickCap } from './symbol';

const AT_REST = { x: 0, y: 0, pressed: false };

/** Its cap, drawn where the stick's pushed, and the area you take hold of it by. */
export function Cap({ part, sim }: { readonly part: PlacedPart; readonly sim: BoardSim }) {
  const stick = useSyncExternalStore(sim.subscribe, () => sim.getSnapshot().parts[part.id]?.stick ?? AT_REST);
  return (
    <>
      <StickCap x={stick.x} y={stick.y} pressed={stick.pressed} />
      <circle className="actuator-hit" data-actuator={part.id} cx={STICK_CAP.x} cy={STICK_CAP.y} r={STICK_CAP.r + STICK_CAP.travel}>
        <title>Drag to push the stick; it springs back when you let go</title>
      </circle>
    </>
  );
}

/** How far the cap moves across, mm, pushed all the way: its stem tilting ADAFRUIT512.tilt from the dome's middle. */
const FOOTPRINT_TRAVEL =
  (ADAFRUIT512.domeHigh.mm + ADAFRUIT512.stemHigh.mm) * Math.sin((ADAFRUIT512.tilt.mm * Math.PI) / 180);

/** On a circuit board: its cap, true size over its dome, wherever it's pushed, and the area you take hold of it by. */
export function FootprintCap({ part, sim }: { readonly part: PlacedPart; readonly sim: BoardSim }) {
  const stick = useSyncExternalStore(sim.subscribe, () => sim.getSnapshot().parts[part.id]?.stick ?? AT_REST);
  const r = ADAFRUIT512.cap.mm / 2;
  return (
    <>
      <circle
        className={stick.pressed ? 'fp-stick-cap pressed' : 'fp-stick-cap'}
        cx={stick.x * FOOTPRINT_TRAVEL}
        cy={-STICK_OUT - stick.y * FOOTPRINT_TRAVEL}
        r={stick.pressed ? r * 0.94 : r}
      />
      <circle className="actuator-hit" data-actuator={part.id} cx={0} cy={-STICK_OUT} r={r + FOOTPRINT_TRAVEL}>
        <title>Drag to push the stick; it springs back when you let go</title>
      </circle>
    </>
  );
}
