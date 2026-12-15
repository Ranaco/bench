/**
 * A lesson that carries on from an earlier one starts from your board there: Lesson 12's remote is for your Lesson 11
 * car. The first time it opens with no board of its own, it gets a copy of the earlier lesson's board and programs.
 * The earlier lesson's are never touched, and a lesson that already has a board, or programs, keeps them.
 */
import { loadBoard, saveBoard } from '../builder/save';
import { programsDir } from '../code/useBoardCode';
import type { FileStore } from '../files/store';

/** Which lesson each starts from, by id. */
export const STARTS_FROM: Readonly<Partial<Record<string, string>>> = {
  remote: 'car',
};

/** Where a lesson's board is kept in this browser. */
export const lessonBoardKey = (id: string) => `bench.lesson.${id}.board`;

/** Gives lesson `id` the board and programs of the lesson it starts from, if it has no board yet. */
export async function seedLesson(store: FileStore, id: string): Promise<void> {
  const from = STARTS_FROM[id];
  if (from === undefined || loadBoard(lessonBoardKey(id)) !== undefined) return;
  const board = loadBoard(lessonBoardKey(from));
  if (!board) return;
  // The programs first: the board's chips look for theirs as it opens.
  const target = programsDir({ lesson: id });
  if ((await store.list(target)).length === 0) {
    const source = programsDir({ lesson: from });
    for (const entry of await store.list(source)) {
      if (!entry.name.endsWith('.ts')) continue;
      const text = await store.read(`${source}/${entry.name}`);
      if (text !== undefined) await store.write(`${target}/${entry.name}`, text);
    }
  }
  saveBoard(lessonBoardKey(id), board);
}
