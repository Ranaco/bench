import { useSyncExternalStore } from 'react';
import { lessonById, type Lesson } from './lessons/lessons';

/**
 * Where you are, kept in the address's #: a reload (including the one after
 * saving a part model) lands on the same screen, browser Back works, and a
 * fresh tab opens the main menu.
 */
export type Screen =
  | { readonly kind: 'home' }
  | { readonly kind: 'lessons' }
  | { readonly kind: 'lesson'; readonly lesson: Lesson }
  | { readonly kind: 'boards' }
  | { readonly kind: 'build'; readonly id: string }
  /** A board someone shared: what it holds, packed into the address (projects/share.ts). */
  | { readonly kind: 'open'; readonly packed: string }
  /** A board someone shared by a short link (bench.ranax.co/s/<code>), kept on the site. */
  | { readonly kind: 'short'; readonly code: string }
  | { readonly kind: 'settings' };

export const HREF = {
  home: '#/',
  lessons: '#/lessons',
  lesson: (lesson: Lesson) => `#/lessons/${lesson.id}`,
  boards: '#/build',
  board: (id: string) => `#/build/${encodeURIComponent(id)}`,
  open: (packed: string) => `#/open/${packed}`,
  settings: '#/settings',
} as const;

export function parseHash(hash: string): Screen {
  const [, first, second] = hash.replace(/^#/, '').split('/');
  if (first === 'settings') return { kind: 'settings' };
  if (first === 'build') return second ? { kind: 'build', id: decodeURIComponent(second) } : { kind: 'boards' };
  if (first === 'open' && second) return { kind: 'open', packed: second };
  if (first === 's' && second) return { kind: 'short', code: second };
  if (first === 'lessons') {
    const lesson = second ? lessonById(second) : undefined;
    return lesson ? { kind: 'lesson', lesson } : { kind: 'lessons' };
  }
  return { kind: 'home' };
}

/**
 * A short link arrives as a path (/s/<code>, which the site serves its page for): turned into the same screen's
 * address after #, as every other screen's is, before anything reads it.
 */
export function shortLinkToHash(location: Pick<Location, 'pathname' | 'hash'>, replace: (url: string) => void): void {
  const code = /^\/s\/([0-9A-Za-z]+)\/?$/.exec(location.pathname)?.[1];
  if (code !== undefined) replace(`/#/s/${code}`);
}

export function useScreen(): Screen {
  const hash = useSyncExternalStore(
    (changed) => {
      window.addEventListener('hashchange', changed);
      return () => {
        window.removeEventListener('hashchange', changed);
      };
    },
    () => window.location.hash,
  );
  return parseHash(hash);
}
