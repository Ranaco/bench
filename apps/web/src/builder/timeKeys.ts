import { useEffect } from 'react';
import { FRAME, type BoardSim } from '../sim/sim';
import { typingOrMenu } from './stickKeys';

/**
 * The time bar's keys, as a video player's: K plays or pauses; . and , pause and move a frame on or back (held, they
 * keep stepping). Anywhere on the page but while typing or in a menu, a part in focus included.
 */
export function useTimeKeys(sim: BoardSim): void {
  useEffect(() => {
    const onDown = (event: KeyboardEvent) => {
      // Wherever the page's focus is (a window's tab, the board, the time bar), but not while typing or in a menu.
      if (event.ctrlKey || event.metaKey || event.altKey || typingOrMenu(event)) return;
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
