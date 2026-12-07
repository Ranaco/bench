import { useState, useSyncExternalStore } from 'react';
import { HistoryStore } from './history';

/**
 * Undo and redo over plain values, for a component: a HistoryStore (history.ts) kept for the component's life, drawn
 * again whenever it changes. Its `commit`, `undo` and `redo` work on the latest value whenever they're called.
 */
export function useHistory<T>(initial: () => T) {
  const [store] = useState(() => new HistoryStore(initial()));
  const history = useSyncExternalStore(store.subscribe, store.snapshot);
  return {
    store,
    present: history.present,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    commit: store.commit,
    undo: store.undo,
    redo: store.redo,
  };
}
