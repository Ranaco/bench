import { useEffect } from 'react';
import { FRAME, type BoardSim } from '../sim/sim';
import { boardMayTake } from './keys';

/**
 * The time bar's keys, as a video player's: K plays or pauses; . and , pause and move a frame on or back (held, they
 * keep stepping). The board's keys, so not while typing or in a menu; they still work while a part is in focus.
 */
export function useTimeKeys(sim: BoardSim): void {
  useEffect(() => {
    const onDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !boardMayTake(event)) return;
      const key = event.key.toLowerCase();
      if (key === 'k') {
        event.preventDefault();
        if (!event.repeat) sim.setPlaying(!sim.isPlaying());
      } else if (key === '.') {
        event.preventDefault();
        sim.setPlaying(false);
        void sim.stepFrame();
      } else if (key === ',') {
        event.preventDefault();
        sim.setPlaying(false);
        void sim.seek(sim.getTimeline().now - FRAME);
      }
    };
    window.addEventListener('keydown', onDown);
    return () => {
      window.removeEventListener('keydown', onDown);
    };
  }, [sim]);
}
