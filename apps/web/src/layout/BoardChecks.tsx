import { useState } from 'react';
import type { Selection } from '../builder/selection';
import type { BoardCheck } from './checks';

interface BoardChecksProps {
  readonly checks: readonly BoardCheck[];
  /** Picks the parts a check is about. */
  readonly onSelect: (selection: Selection) => void;
}

/**
 * Bottom middle of the board: how many things there are to check, opening to the list. Each says what's wrong and
 * what to do; clicked, its parts are picked (and outlined on the board).
 */
export function BoardChecks({ checks, onSelect }: BoardChecksProps) {
  const [open, setOpen] = useState(false);
  if (checks.length === 0) return null;
  return (
    <div className={open ? 'board-checks open' : 'board-checks'}>
      {open && (
        <ul className="board-checks-list" aria-label="Things to check">
          {checks.map((check) => (
            <li key={check.id}>
              <button
                type="button"
                onClick={() => {
                  onSelect({ parts: check.parts, wires: [], boards: [] });
                }}
              >
                <strong>{check.title}</strong>
                <span>{check.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="board-checks-pill"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <span className="board-checks-mark" aria-hidden="true">
          !
        </span>
        {checks.length === 1 ? '1 thing to check' : `${String(checks.length)} things to check`}
      </button>
    </div>
  );
}
