/**
 * The page's end of Claude's control channel, in the dev server only (main.tsx loads it then): says to the dev server
 * that this tab is here (and whether you're looking at it), runs the command lines it's sent, one script at a time, and
 * answers. Only Esc or Stop (or telling it to, voice/voice.ts) stops a script: nothing more is done, and what's done
 * stays (undo it). Using Bench meanwhile doesn't: look round, click, change the board as it works, and its next step is
 * planned on the board as you've left it (runner.ts). Stopping a script stops the answer Claude's giving as well, or it
 * would just carry on with the next thing, and stops it talking.
 */
import { Voice } from '../voice/voice';
import { senderOf } from './socket';
import { HandLayer } from './hand/hand';
import { Runner, type Speed } from './runner';

const TAB_KEY = 'bench.claude.tab';
const SPEEDS: readonly Speed[] = ['instant', 'fast', 'normal', 'slow'];

/** This tab's id: kept across reloads (so a reload mid-script is noticed), new for each tab. */
function tabId(): string {
  try {
    const had = window.sessionStorage.getItem(TAB_KEY);
    if (had) return had;
    const made = crypto.randomUUID();
    window.sessionStorage.setItem(TAB_KEY, made);
    return made;
  } catch {
    return crypto.randomUUID();
  }
}

interface Order {
  readonly id: string;
  readonly lines: readonly string[];
  readonly speed: string;
}

const isOrder = (data: unknown): data is Order =>
  typeof data === 'object' && data !== null && typeof (data as Order).id === 'string' && Array.isArray((data as Order).lines) && typeof (data as Order).speed === 'string';

export function startHost(): () => void {
  const hot = import.meta.hot;
  if (!hot) return () => undefined;
  const tab = tabId();
  const socket = senderOf(hot);
  let focusedAt = document.hasFocus() ? Date.now() : 0;
  const hello = (fresh: boolean) => {
    socket.send('bench:control-hello', { tab, visible: document.visibilityState === 'visible', focusedAt, fresh });
  };
  const onFocus = () => {
    focusedAt = Date.now();
    hello(false);
  };
  const onVisible = () => {
    hello(false);
  };
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisible);
  hello(true);

  let running: AbortController | undefined;
  const stopScript = () => {
    running?.abort();
  };
  const voice = new Voice(hot, { stopScript });
  /** You stopped it: the script, Claude's answer (if it's giving one), and its voice. */
  const stop = () => {
    if (!running) return;
    stopScript();
    socket.send('bench:assistant-cancel', {});
    voice.hush();
  };
  const hand = new HandLayer(stop, (caption) => {
    voice.narrate(caption);
  });
  const runner = new Runner();
  runner.setHand(hand);

  // Esc stops a script, before anything else takes it. Any other key, or a press, is yours to use Bench with: it
  // doesn't stop Claude (a person working beside you doesn't stop because you touched the bench).
  const onKey = (event: KeyboardEvent) => {
    if (!running || event.key !== 'Escape') return;
    event.stopImmediatePropagation();
    event.preventDefault();
    stop();
  };
  window.addEventListener('keydown', onKey, true);

  let queue: Promise<void> = Promise.resolve();
  const onOrder = (data: unknown) => {
    if (!isOrder(data)) return;
    queue = queue.then(async () => {
      const controller = new AbortController();
      running = controller;
      const speed = SPEEDS.find((one) => one === data.speed) ?? 'normal';
      // Reduced motion: shown at once, nothing moving.
      const shown = window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.visibilityState !== 'visible' ? 'instant' : speed;
      if (shown !== 'instant') hand.begin(shown);
      try {
        const result = await runner.run(data.lines, shown, controller.signal);
        socket.send('bench:control-done', { id: data.id, ...result });
      } catch (error) {
        socket.send('bench:control-done', { id: data.id, ok: false, steps: [{ line: '', ok: false, says: `Something went wrong: ${error instanceof Error ? error.message : String(error)}` }] });
      } finally {
        running = undefined;
        hand.end();
      }
    });
  };
  hot.on('bench:control-do', onOrder);

  return () => {
    stopScript();
    voice.dispose();
    socket.dispose();
    hot.off('bench:control-do', onOrder);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('keydown', onKey, true);
    hand.dispose();
  };
}

// Edited while the page is open: the old host goes, the new one starts.
if (import.meta.hot) {
  const stopHost = startHost();
  import.meta.hot.dispose(stopHost);
}
