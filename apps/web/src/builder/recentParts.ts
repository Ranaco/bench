/**
 * The parts added last, newest first, kept in this browser across visits: what the Add part picker offers before
 * anything's typed. (KiCad's chooser lost its list on every restart once, and its users called that a bug.)
 */
import type { Props } from '../kinds/kind';
import type { PartKind } from './board';
import { CATALOG } from './catalog';

export interface RecentPart {
  readonly kind: PartKind;
  readonly props: Props;
}

const KEY = 'bench.parts.recent';
/** How many are kept. */
export const RECENT_COUNT = 6;

const listeners = new Set<() => void>();
let cached: readonly RecentPart[] | undefined;

const isRecent = (value: unknown): value is RecentPart =>
  typeof value === 'object' &&
  value !== null &&
  'kind' in value &&
  typeof value.kind === 'string' &&
  Object.hasOwn(CATALOG, value.kind) &&
  'props' in value &&
  typeof value.props === 'object' &&
  value.props !== null;

function read(): readonly RecentPart[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter(isRecent).slice(0, RECENT_COUNT) : [];
  } catch {
    return [];
  }
}

/** The parts added last, newest first. */
export function recentParts(): readonly RecentPart[] {
  cached ??= read();
  return cached;
}

/** Two of the same kind with the same settings are the same recent part. */
const sameAs = (a: RecentPart, b: RecentPart) => a.kind === b.kind && JSON.stringify(a.props) === JSON.stringify(b.props);

/** Puts a part at the front of the list, once. */
export function rememberPart(part: RecentPart): void {
  if (part.kind === 'junction' || part.kind === 'hole') return;
  cached = [part, ...recentParts().filter((one) => !sameAs(one, part))].slice(0, RECENT_COUNT);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(cached));
  } catch {
    // Private windows can refuse storage: the list lasts as long as the page.
  }
  for (const listener of listeners) listener();
}

/** For useSyncExternalStore. */
export function subscribeRecent(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
