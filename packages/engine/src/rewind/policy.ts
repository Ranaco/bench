/**
 * How the engine's own objects are saved for a rewind (see state.ts): what's left as it is, and what's put back by
 * reference only.
 */
import { Circuit } from '../circuit';
import { Machine } from '../program/machine';
import { Vehicle } from '../vehicle/vehicle';
import type { Policy } from './state';

/**
 * Running sums kept only to be shown (a frame's average current, a meter's readout, how bright an LED looks): they're
 * emptied each time they're read, nothing in the circuit is worked out from them, and they change every tick, so
 * saving them would be most of what each save costs. Left as they are, they're right again within a frame.
 */
const CIRCUIT_SHOWN = new Set(['sums', 'seen', 'meterParts', 'meterVolts', 'meterSeconds']);
const MACHINE_SHOWN = new Set(['sums', 'sampled', 'supplySum', 'wasHigh']);

export const enginePolicy: Policy = (owner, key) => {
  if (owner instanceof Circuit) {
    // The solver's working memory is forgotten instead (Circuit.forgetSolver), and `worked` is the machine's own
    // time, not the circuit's. The last solve's answer is never changed once made: it's kept as it is.
    if (key === 'solver' || key === 'worked' || key === 'changes' || CIRCUIT_SHOWN.has(key)) return 'as-is';
    if (key === 'last') return 'reference';
  }
  if (owner instanceof Machine && MACHINE_SHOWN.has(key)) return 'as-is';
  // Where the program runs is put back as it was, and rebuilt another way (recorded.ts).
  if (owner instanceof Machine && key === 'program') return 'reference';
  // What the car is and the room it's in stay as they are now: the car as it's built now goes back in time. (Its
  // wheels can't be different ones: that's a change to the circuit's parts, and a rewind starts again after one.)
  if (owner instanceof Vehicle && (key === 'spec' || key === 'world')) return 'as-is';
  return undefined;
};
