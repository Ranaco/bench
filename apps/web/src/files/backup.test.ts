/** Backups: everything Bench keeps for you, out to one file and back, and nothing else either way. */
import { describe, expect, it } from 'vitest';
import { addPart, EMPTY_BOARD } from '../builder/board';
import { CATALOG } from '../builder/catalog';
import { createProject, listProjects, readProject } from '../projects/projects';
import { backupName, makeBackup, readBackup, restoreBackup, summarize } from './backup';
import { memoryStorage } from './fixtures';
import { BrowserStore } from './store';

const BOARD = addPart(EMPTY_BOARD, 'knob', 0, 0, CATALOG.knob.defaults).board;
const REGULATOR = 'export class Regulator { regulate(vin: number) { return vin; } }';
const LOOP = 'export function loop() {}';

/** A Bench with some work in it: lesson code, a lesson program, progress, two projects and the settings. */
async function workedOn() {
  const store = new BrowserStore(memoryStorage());
  const settings = memoryStorage({
    'bench.lesson.power.done': '["battery","measure"]',
    'bench.lesson.power.board': JSON.stringify(BOARD),
    'bench.lesson.motors.done': '[]',
    'bench.guessFirst': 'off',
    'bench.editor.vim': 'on',
    'bench.layout.build': '{"layout":1}',
    'bench.projects.broughtOver': '1',
    'bench.board': '{}',
  });
  await store.write('lessons/regulator.ts', REGULATOR);
  await store.write('lessons/power/programs/p1.ts', LOOP);
  await store.write('lessons/notes.txt', 'not one of Bench’s');
  await createProject(store, { name: 'Car', board: BOARD, programs: { p2: LOOP } });
  await createProject(store, { name: 'Night light' });
  await store.write('projects/car/parts/resistor.ts', 'export class Resistor {}');
  return { store, settings };
}

describe('A backup', () => {
  it('holds your lesson code, lesson boards and progress, projects and settings, and nothing else', async () => {
    const { store, settings } = await workedOn();
    const backup = await makeBackup(store, settings, new Date('2026-11-27T10:00:00Z'));
    expect(Object.keys(backup.files).sort()).toEqual([
      'lessons/power/programs/p1.ts',
      'lessons/regulator.ts',
      'projects/car/board.json',
      'projects/car/parts/resistor.ts',
      'projects/car/programs/p2.ts',
      'projects/car/project.json',
      'projects/night-light/board.json',
      'projects/night-light/project.json',
    ]);
    expect(Object.keys(backup.settings).sort()).toEqual([
      'bench.editor.vim',
      'bench.guessFirst',
      'bench.lesson.motors.done',
      'bench.lesson.power.board',
      'bench.lesson.power.done',
    ]);
    expect(backup.made).toBe('2026-11-27T10:00:00.000Z');
    expect(backupName(new Date('2026-11-27T10:00:00Z'))).toBe('bench-backup-2026-11-27.json');
  });

  it('comes back in another Bench whole: lessons, progress, projects and their programs', async () => {
    const { store, settings } = await workedOn();
    const text = JSON.stringify(await makeBackup(store, settings));
    const files = memoryStorage();
    const there = new BrowserStore(files);
    const thereSettings = memoryStorage();
    const backup = readBackup(text);
    if (!backup) throw new Error('unreadable');
    expect(await summarize(backup, there)).toEqual({
      lessonCode: ['regulator.ts'],
      lessons: [
        { id: 'power', done: 2, board: true },
        { id: 'motors', done: 0, board: false },
      ],
      projects: [
        { slug: 'car', name: 'Car', replaces: false },
        { slug: 'night-light', name: 'Night light', replaces: false },
      ],
    });
    await restoreBackup(there, thereSettings, backup);
    // Straight from the storage: not through a store that might fall back on a build's own copy.
    expect(files.items.get('bench.files:lessons/regulator.ts')).toBe(REGULATOR);
    expect(files.items.get('bench.files:projects/car/programs/p2.ts')).toBe(LOOP);
    expect(thereSettings.items.get('bench.lesson.power.done')).toBe('["battery","measure"]');
    expect(thereSettings.items.get('bench.guessFirst')).toBe('off');
    expect((await listProjects(there)).map((p) => p.name).sort()).toEqual(['Car', 'Night light']);
    expect((await readProject(there, 'car'))?.board).toEqual(BOARD);
  });

  it('replaces a project of the same folder whole, and leaves the rest of this Bench alone', async () => {
    const { store, settings } = await workedOn();
    const backup = readBackup(JSON.stringify(await makeBackup(store, settings)));
    if (!backup) throw new Error('unreadable');
    const files = memoryStorage();
    const there = new BrowserStore(files);
    await createProject(there, { name: 'Car' }); // an empty one, with a program the backup doesn't have
    await there.write('projects/car/programs/p9.ts', 'left over');
    await createProject(there, { name: 'Mine' });
    expect((await summarize(backup, there)).projects[0]).toEqual({ slug: 'car', name: 'Car', replaces: true });
    await restoreBackup(there, memoryStorage(), backup);
    expect(files.items.has('bench.files:projects/car/programs/p9.ts')).toBe(false);
    expect((await readProject(there, 'car'))?.board).toEqual(BOARD);
    expect((await listProjects(there)).map((p) => p.name).sort()).toEqual(['Car', 'Mine', 'Night light']);
  });

  it('takes in only Bench’s own paths and settings, from a file that holds more', () => {
    const backup = readBackup(
      JSON.stringify({
        bench: 'backup',
        version: 1,
        files: {
          'lessons/led.ts': 'ok',
          '../outside.ts': 'no',
          'lessons/../../x.ts': 'no',
          'projects/car/.git/config': 'no',
          'projects/Car/board.json': 'no',
          'other/file.ts': 'no',
          'projects/car/board.json': 42,
        },
        settings: { 'bench.lesson.power.done': '[]', 'bench.layout.build': 'no', 'bench.files:lessons/led.ts': 'no', other: 'no' },
      }),
    );
    expect(backup?.files).toEqual({ 'lessons/led.ts': 'ok' });
    expect(backup?.settings).toEqual({ 'bench.lesson.power.done': '[]' });
  });

  it('turns away a file that isn’t one', () => {
    expect(readBackup('not json')).toBeUndefined();
    expect(readBackup('{"bench":"backup","version":2}')).toBeUndefined();
    expect(readBackup('[]')).toBeUndefined();
  });
});
