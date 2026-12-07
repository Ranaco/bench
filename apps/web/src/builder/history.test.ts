import { describe, expect, it } from 'vitest';
import { addPart, EMPTY_BOARD } from './board';
import { HistoryStore } from './history';

describe('the undo history', () => {
  it('keeps two changes made one straight after the other, each on the latest board, each its own undo step', () => {
    const history = new HistoryStore(EMPTY_BOARD);
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      history.commit((b) => {
        const added = addPart(b, 'resistor', i * 100, 0, { ohms: 330 });
        ids.push(added.id);
        return added.board;
      });
    }
    // Two parts, two ids, two labels: the second built on the first.
    expect(ids).toEqual(['p1', 'p2']);
    expect(history.present.parts.map((p) => p.label)).toEqual(['R1', 'R2']);
    expect(history.undo()).toBe(true);
    expect(history.present.parts.map((p) => p.label)).toEqual(['R1']);
    expect(history.redo()).toBe(true);
    expect(history.present.parts).toHaveLength(2);
  });

  it('says when a change changed nothing, and adds no undo step for it', () => {
    const history = new HistoryStore(EMPTY_BOARD);
    expect(history.commit((b) => b)).toBe(false);
    expect(history.canUndo).toBe(false);
    expect(history.undo()).toBe(false);
  });

  it('merges a run of changes with the same key into one step, and tells whoever listens of each change', () => {
    const history = new HistoryStore(0);
    let heard = 0;
    const stop = history.subscribe(() => heard++);
    history.commit((n) => n + 1, 'drag');
    history.commit((n) => n + 1, 'drag');
    history.commit((n) => n + 1);
    expect(history.present).toBe(3);
    expect(heard).toBe(3);
    history.undo();
    expect(history.present).toBe(2);
    history.undo();
    expect(history.present).toBe(0);
    stop();
    history.redo();
    expect(heard).toBe(5);
  });
});
