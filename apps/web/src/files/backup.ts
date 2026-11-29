/**
 * All your work in one file, to keep, or to take to another Bench: from your computer's to the one on the web, or to
 * another browser. It holds the part code you write in lessons, each lesson's board and progress, every project, and
 * your two settings. Nothing else goes in, and nothing else comes out of one: only the paths and names below.
 *
 * Restoring replaces this Bench's copy of what the backup holds and leaves everything else alone. A project comes
 * back whole: its folder here is emptied first, so nothing left over in it changes what the restored board runs.
 */
import type { FileStore } from './store';

/** Browser storage, as much of it as a backup needs. */
export type BrowserStorage = Pick<Storage, 'getItem' | 'setItem' | 'key' | 'length'>;

export interface Backup {
  readonly bench: 'backup';
  readonly version: 1;
  /** When it was made, as an ISO date. */
  readonly made: string;
  /** Files by path in the home folder: lessons/… and projects/… */
  readonly files: Readonly<Record<string, string>>;
  /** Browser storage by key: each lesson's board and progress, and the settings. */
  readonly settings: Readonly<Record<string, string>>;
}

const SLUG = '[a-z0-9-]+';
const PART_ID = '[A-Za-z0-9_-]+';

/** The files a backup may hold: your lesson code and lesson programs, and each project's files. */
const FILE_PATHS = [
  new RegExp(`^lessons/${SLUG}\\.ts$`),
  new RegExp(`^lessons/${SLUG}/programs/${PART_ID}\\.ts$`),
  new RegExp(`^projects/${SLUG}/(project|board)\\.json$`),
  new RegExp(`^projects/${SLUG}/programs/${PART_ID}\\.ts$`),
  new RegExp(`^projects/${SLUG}/parts/${SLUG}\\.ts$`),
];

/** The browser storage a backup may hold: each lesson's board and progress, and two settings. */
const SETTING_KEYS = [new RegExp(`^bench\\.lesson\\.${SLUG}\\.(board|done)$`), /^bench\.guessFirst$/, /^bench\.editor\.vim$/];

const fileAllowed = (path: string) => FILE_PATHS.some((shape) => shape.test(path));
const settingAllowed = (key: string) => SETTING_KEYS.some((shape) => shape.test(key));

/** Every file under `dir`, by path. */
async function walk(store: FileStore, dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await store.list(dir)) {
    const path = `${dir}/${entry.name}`;
    if (entry.dir) found.push(...(await walk(store, path)));
    else found.push(path);
  }
  return found;
}

/** A backup of everything in `store` and `storage` that a backup may hold. */
export async function makeBackup(store: FileStore, storage: BrowserStorage, now = new Date()): Promise<Backup> {
  const files: Record<string, string> = {};
  for (const path of [...(await walk(store, 'lessons')), ...(await walk(store, 'projects'))]) {
    if (!fileAllowed(path)) continue;
    const text = await store.read(path);
    if (text !== undefined) files[path] = text;
  }
  const settings: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    const value = key === null ? null : storage.getItem(key);
    if (key !== null && value !== null && settingAllowed(key)) settings[key] = value;
  }
  return { bench: 'backup', version: 1, made: now.toISOString(), files, settings };
}

/** A day as it is where you are (not in UTC): 2026-11-27. */
export function localDay(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** What a backup file would be called, made `now`: bench-backup-2026-11-27.json. */
export const backupName = (now = new Date()) => `bench-backup-${localDay(now)}.json`;

/** A backup read back from its file, keeping only what a backup may hold; undefined if it isn't one. */
export function readBackup(text: string): Backup | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null) return undefined;
  const raw = value as { bench?: unknown; version?: unknown; made?: unknown; files?: unknown; settings?: unknown };
  if (raw.bench !== 'backup' || raw.version !== 1) return undefined;
  const pick = (from: unknown, allowed: (key: string) => boolean) => {
    const kept: Record<string, string> = {};
    if (typeof from !== 'object' || from === null) return kept;
    for (const [key, text] of Object.entries(from)) if (typeof text === 'string' && allowed(key)) kept[key] = text;
    return kept;
  };
  return {
    bench: 'backup',
    version: 1,
    made: typeof raw.made === 'string' ? raw.made : '',
    files: pick(raw.files, fileAllowed),
    settings: pick(raw.settings, settingAllowed),
  };
}

/** A project in a backup: its folder, its name, and whether restoring it replaces one here. */
export interface BackupProject {
  readonly slug: string;
  readonly name: string;
  readonly replaces: boolean;
}

/** A lesson in a backup: how many of its steps are done, and whether its board is in it. */
export interface BackupLesson {
  readonly id: string;
  readonly done: number;
  readonly board: boolean;
}

/** What restoring a backup brings in, to say before it's done. */
export interface BackupSummary {
  /** Your code for each lesson's part, by file: led.ts, switch.ts… */
  readonly lessonCode: readonly string[];
  /** Each lesson with progress or a board in it. */
  readonly lessons: readonly BackupLesson[];
  readonly projects: readonly BackupProject[];
}

const projectSlugs = (backup: Backup) =>
  [...new Set(Object.keys(backup.files).flatMap((path) => (path.startsWith('projects/') ? [path.split('/')[1] ?? ''] : [])))].filter(Boolean);

function nameOf(backup: Backup, slug: string): string {
  try {
    const meta = JSON.parse(backup.files[`projects/${slug}/project.json`] ?? '{}') as { name?: unknown };
    return typeof meta.name === 'string' && meta.name !== '' ? meta.name : slug;
  } catch {
    return slug;
  }
}

export async function summarize(backup: Backup, store: FileStore): Promise<BackupSummary> {
  const here = new Set((await store.list('projects')).filter((e) => e.dir).map((e) => e.name));
  const lessons = new Map<string, { done: number; board: boolean }>();
  for (const [key, value] of Object.entries(backup.settings)) {
    const found = /^bench\.lesson\.(.+)\.(board|done)$/.exec(key);
    if (!found) continue;
    const [, id = '', what] = found;
    const lesson = lessons.get(id) ?? { done: 0, board: false };
    if (what === 'board') lesson.board = true;
    else lesson.done = stepsDone(value);
    lessons.set(id, lesson);
  }
  return {
    lessonCode: Object.keys(backup.files)
      .filter((path) => /^lessons\/[^/]+\.ts$/.test(path))
      .map((path) => path.slice('lessons/'.length))
      .sort(),
    lessons: [...lessons].map(([id, lesson]) => ({ id, ...lesson })),
    projects: projectSlugs(backup).map((slug) => ({ slug, name: nameOf(backup, slug), replaces: here.has(slug) })),
  };
}

/** How many steps a lesson's saved progress has done. */
function stepsDone(saved: string): number {
  try {
    const done: unknown = JSON.parse(saved);
    return Array.isArray(done) ? done.length : 0;
  } catch {
    return 0;
  }
}

/** Restores a backup: its lesson code, boards, progress and settings, and each of its projects, whole. */
export async function restoreBackup(store: FileStore, storage: BrowserStorage, backup: Backup): Promise<void> {
  for (const [key, value] of Object.entries(backup.settings)) storage.setItem(key, value);
  for (const [path, text] of Object.entries(backup.files)) if (path.startsWith('lessons/')) await store.write(path, text);
  for (const slug of projectSlugs(backup)) {
    await store.removeDir(`projects/${slug}`);
    for (const [path, text] of Object.entries(backup.files)) if (path.startsWith(`projects/${slug}/`)) await store.write(path, text);
  }
}
