import { describe, expect, it } from 'vitest';
import { reopen } from './unsaved';

describe('opening a file’s editor again', () => {
  it('shows the file the first time', () => {
    expect(reopen(undefined, undefined, 'on disk')).toEqual({ text: 'on disk', saved: 'on disk', changedOnDisk: false });
  });

  it('follows the file when the text was left as saved', () => {
    expect(reopen('old', 'old', 'new')).toEqual({ text: 'new', saved: 'new', changedOnDisk: false });
    expect(reopen('same', 'same', 'same')).toEqual({ text: 'same', saved: 'same', changedOnDisk: false });
  });

  it('keeps what you typed and hadn’t saved', () => {
    expect(reopen('typed', 'on disk', 'on disk')).toEqual({ text: 'typed', saved: 'on disk', changedOnDisk: false });
  });

  it('keeps both when the file changed meanwhile too, and says so', () => {
    expect(reopen('typed', 'was on disk', 'now on disk')).toEqual({ text: 'typed', saved: 'was on disk', changedOnDisk: true });
  });

  it('has nothing unsaved when the file now holds just what you typed', () => {
    expect(reopen('typed', 'was on disk', 'typed')).toEqual({ text: 'typed', saved: 'typed', changedOnDisk: false });
  });

  it('follows the file once what was kept has been forgotten (a project’s copy deleted, to go back to the base)', () => {
    expect(reopen('kept', undefined, 'on disk')).toEqual({ text: 'on disk', saved: 'on disk', changedOnDisk: false });
  });
});
