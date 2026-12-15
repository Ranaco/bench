import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_BOARD } from '../builder/board';
import { place } from '../builder/fixtures';
import type { Entry, FileStore } from '../files/store';
import { lessonBoardKey, seedLesson } from './seed';

/** A home folder in memory: just what seeding uses. */
function memoryStore(files: Record<string, string>): FileStore & { readonly files: Record<string, string> } {
  return {
    kind: 'browser',
    home: undefined,
    files,
    read: (path) => Promise.resolve(files[path]),
    write: (path, text) => {
      files[path] = text;
      return Promise.resolve();
    },
    remove: () => Promise.resolve(),
    list: (dir) => {
      const entries: Entry[] = Object.keys(files)
        .filter((path) => path.startsWith(`${dir}/`) && !path.slice(dir.length + 1).includes('/'))
        .map((path) => ({ name: path.slice(dir.length + 1), dir: false }));
      return Promise.resolve(entries);
    },
    removeDir: () => Promise.resolve(),
    copyDir: () => Promise.resolve(),
    onChange: () => () => undefined,
  };
}

/** This browser's storage, in memory. */
function memoryStorage(): Storage {
  const kept = new Map<string, string>();
  return {
    get length() {
      return kept.size;
    },
    clear: () => {
      kept.clear();
    },
    getItem: (key) => kept.get(key) ?? null,
    key: (index) => [...kept.keys()][index] ?? null,
    removeItem: (key) => {
      kept.delete(key);
    },
    setItem: (key, value) => {
      kept.set(key, value);
    },
  };
}

const CAR = place(EMPTY_BOARD, 'esp32').board;

beforeEach(() => {
  vi.stubGlobal('window', { localStorage: memoryStorage() });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a lesson that starts from another', () => {
  it('gets your Lesson 11 car and its programs the first time, leaving Lesson 11’s alone', async () => {
    window.localStorage.setItem(lessonBoardKey('car'), JSON.stringify(CAR));
    const store = memoryStore({ 'lessons/car/programs/p1.ts': 'export function loop() {}' });
    await seedLesson(store, 'remote');
    expect(JSON.parse(window.localStorage.getItem(lessonBoardKey('remote')) ?? 'null')).toEqual(JSON.parse(window.localStorage.getItem(lessonBoardKey('car')) ?? ''));
    expect(store.files['lessons/remote/programs/p1.ts']).toBe('export function loop() {}');
    expect(store.files['lessons/car/programs/p1.ts']).toBe('export function loop() {}');
  });

  it('keeps a board of its own, and programs of its own', async () => {
    window.localStorage.setItem(lessonBoardKey('car'), JSON.stringify(CAR));
    const own = place(EMPTY_BOARD, 'joystick').board;
    window.localStorage.setItem(lessonBoardKey('remote'), JSON.stringify(own));
    const store = memoryStore({ 'lessons/car/programs/p1.ts': 'car', 'lessons/remote/programs/p1.ts': 'mine' });
    await seedLesson(store, 'remote');
    expect(window.localStorage.getItem(lessonBoardKey('remote'))).toBe(JSON.stringify(own));
    expect(store.files['lessons/remote/programs/p1.ts']).toBe('mine');
  });

  it('starts empty with no Lesson 11 board, and seeds nothing for a lesson that starts afresh', async () => {
    const store = memoryStore({});
    await seedLesson(store, 'remote');
    expect(window.localStorage.getItem(lessonBoardKey('remote'))).toBeNull();
    window.localStorage.setItem(lessonBoardKey('car'), JSON.stringify(CAR));
    await seedLesson(store, 'steering');
    expect(window.localStorage.getItem(lessonBoardKey('steering'))).toBeNull();
  });
});
