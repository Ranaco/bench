/**
 * For the two voice workers (speak.worker.ts, hear.worker.ts): how a worker's scope is typed (the page's own types
 * don't know workers), and a model download's progress over all its files as one fraction.
 */

/** A worker's own scope, as much of it as they use. */
export interface Scope<Ask, Told> {
  postMessage(message: Told, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<Ask>) => void) | null;
}

/** What transformers.js says as it fetches a model's files (only what's used of it). */
interface Fetching {
  readonly status: string;
  readonly file?: string;
  readonly loaded?: number;
  readonly total?: number;
}

/**
 * Files smaller than this (configs, tokenizers) are left out of how far it's got: they're done in a moment, and
 * counted in they'd say "all done" before the weights had begun.
 */
const SMALL = 1024 * 1024;

/** A progress callback for transformers.js that tells `report` how far the whole download is, 0 to 1. */
export function downloads(report: (fraction: number) => void): (info: unknown) => void {
  const files = new Map<string, { loaded: number; total: number }>();
  return (info) => {
    const fetching = info as Fetching;
    if (fetching.file === undefined) return;
    if (fetching.status === 'progress' && typeof fetching.total === 'number' && fetching.total >= SMALL) {
      files.set(fetching.file, { loaded: fetching.loaded ?? 0, total: fetching.total });
    } else if (fetching.status === 'done') {
      const had = files.get(fetching.file);
      if (had) files.set(fetching.file, { loaded: had.total, total: had.total });
    } else return;
    let loaded = 0;
    let total = 0;
    for (const file of files.values()) {
      loaded += file.loaded;
      total += file.total;
    }
    if (total > 0) report(loaded / total);
  };
}
