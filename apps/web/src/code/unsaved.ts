/**
 * Changes you haven't saved, kept while the editor shows something else. The Code window shows one file at a time, and
 * going to another (the car's program from the remote's) takes the first one's editor away. Its text stays in memory, as
 * you left it; this says what the editor opens with when it comes back, so nothing typed is lost to a click elsewhere.
 */

/** What a file's editor opens with. */
export interface Reopened {
  /** The text to show. */
  readonly text: string;
  /** What the file is taken to hold: text that differs from it is "not saved". */
  readonly saved: string;
  /** The file has changed since, and what's shown is your own unsaved text: which to keep is yours to say. */
  readonly changedOnDisk: boolean;
}

/**
 * Opening a file's editor again. `kept` is the text it was left with (undefined the first time), `saved` what the file
 * held when that text was last in step with it, and `file` what the file holds now.
 *
 * Text left as it was saved just follows the file. Text with changes of its own is kept; if the file has changed
 * meanwhile too (saved from your own editor, or a backup restored), both are kept and the editor asks.
 */
export function reopen(kept: string | undefined, saved: string | undefined, file: string): Reopened {
  if (kept === undefined || saved === undefined || kept === saved || kept === file) return { text: file, saved: file, changedOnDisk: false };
  return { text: kept, saved, changedOnDisk: file !== saved };
}
