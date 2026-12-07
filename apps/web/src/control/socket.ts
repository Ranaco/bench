/**
 * The dev server's socket as the page has it (`import.meta.hot`), for the control host and the voice: what's sent
 * before it's connected (the page has only just loaded) or while it's away is kept, and sent once it's back. Vite
 * throws on those instead ("send was called before connect"), and what was sent would be lost.
 */
type Hot = NonNullable<ImportMeta['hot']>;

/** The most kept while it's away: the oldest go first (the voice's log lines, mostly). */
const KEPT = 200;

export interface Sender {
  send(event: string, data: unknown): void;
  dispose(): void;
}

export function senderOf(hot: Hot): Sender {
  const waiting: [string, unknown][] = [];
  const flush = () => {
    while (waiting.length > 0) {
      const [event, data] = waiting[0] ?? ['', undefined];
      try {
        hot.send(event, data);
      } catch {
        return; // still away: it's tried again when it's back
      }
      waiting.shift();
    }
  };
  hot.on('vite:ws:connect', flush);
  return {
    send(event, data) {
      waiting.push([event, data]);
      if (waiting.length > KEPT) waiting.shift();
      flush();
    },
    dispose() {
      hot.off('vite:ws:connect', flush);
    },
  };
}
