import { useEffect, useState } from 'react';
import type { BoardSim, BoardSnapshot } from '../sim';

/** How often numbers that are only to be read change, ms: four times a second, as a meter's do. Faster can't be read. */
export const READ_EVERY_MS = 250;

/**
 * The circuit as it was at most `ms` ago: what's drawn from it changes that often, however fast the circuit runs.
 * For numbers to read (a part's callout), not for anything that has to move with the circuit.
 */
export function useSampled(sim: BoardSim, ms: number = READ_EVERY_MS): BoardSnapshot {
  const [sampled, setSampled] = useState(sim.getSnapshot);
  useEffect(() => {
    let timer: number | undefined;
    const take = () => {
      timer = undefined;
      setSampled(sim.getSnapshot());
    };
    const unsubscribe = sim.subscribe(() => {
      timer ??= window.setTimeout(take, ms);
    });
    return () => {
      unsubscribe();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [sim, ms]);
  return sampled;
}
