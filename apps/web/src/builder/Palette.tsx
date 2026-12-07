import { useState } from 'react';
import { GROUPS, type PartGroup } from '../kinds/groups';
import type { PartKind } from './board';
import { CATALOG } from './catalog';
import { searchParts } from './partSearch';
import { PaletteIcon } from './symbols';
import { useCarry, type CarryHandlers } from './useCarry';
import { boardsOffered, searchBoards } from '../layout/boardChoices';
import { BoardIcon } from '../layout/BoardIcon';
import { ALL_BOARD_KINDS, type BoardKind, type BoardKindInfo } from '../layout/boards';

interface PaletteProps extends CarryHandlers {
  /** The parts on offer: all of them in Build, the ones a lesson has unlocked in a lesson. */
  readonly kinds: readonly PartKind[];
  /** Circuit boards for the Layout, where there's one (Build): click one to draw it on the table. */
  readonly onAddBoard?: (kind: BoardKind) => void;
  /** The kinds of circuit board on offer: all of them unless given. */
  readonly boards?: readonly BoardKind[];
}

const FOLDED_KEY = 'bench.parts.folded';

function readFolded(): ReadonlySet<PartGroup> {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(FOLDED_KEY) ?? '[]');
    return new Set(Array.isArray(saved) ? saved.filter((id): id is PartGroup => GROUPS.some((group) => group.id === id)) : []);
  } catch {
    return new Set();
  }
}

/**
 * The parts box: a search, then the parts in groups that fold away (remembered). Drag a part onto the board, or click
 * it to put one in the middle of the view. A search finds parts by the words people use for them, and the values they
 * come in: "1k" offers a resistor already set to 1 kΩ.
 */
export function Palette(props: PaletteProps) {
  const { handle, carried } = useCarry(props);
  const [query, setQuery] = useState('');
  const [folded, setFolded] = useState(readFolded);

  const fold = (id: PartGroup) => {
    const next = new Set(folded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setFolded(next);
    try {
      window.localStorage.setItem(FOLDED_KEY, JSON.stringify([...next]));
    } catch {
      // Private windows can refuse storage: the groups just open again next time.
    }
  };

  const tile = (key: string, kind: PartKind, name: string, value?: string, settings?: Readonly<Record<string, string | number>>) => (
    <button
      key={key}
      type="button"
      className={carried(key) ? 'palette-item carried' : 'palette-item'}
      data-kind={kind}
      title={`${CATALOG[kind].name}${value ? `, ${value}` : ''}: ${CATALOG[kind].blurb}. Drag onto the board, or click to add.`}
      aria-label={value ? `${CATALOG[kind].name}, ${value}` : CATALOG[kind].name}
      {...handle(key, { kind, props: settings })}
    >
      <PaletteIcon kind={kind} />
      <span className="palette-name" aria-hidden="true">
        {name}
      </span>
      {value && (
        <span className="palette-value" aria-hidden="true">
          {value}
        </span>
      )}
    </button>
  );

  const found = query.trim() === '' ? undefined : searchParts(query, props.kinds);
  const { onAddBoard } = props;
  const boardKinds = props.boards ?? ALL_BOARD_KINDS;
  const offered = boardsOffered(boardKinds);
  const boardsFound = query.trim() === '' || !onAddBoard ? [] : searchBoards(query, boardKinds);
  /** A kind of circuit board's tile: clicked, it's the kind drawn on the Layout. */
  const boardTile = (choice: BoardKindInfo) => (
    <button
      key={`board-${choice.kind}`}
      type="button"
      className="palette-item"
      data-board-kind={choice.kind}
      title={`${choice.name}: ${choice.blurb}. Click it, then drag on the Layout's table to draw one.`}
      aria-label={choice.name}
      onClick={() => {
        onAddBoard?.(choice.kind);
      }}
    >
      <BoardIcon kind={choice.kind} />
      <span className="palette-name" aria-hidden="true">
        {choice.name}
      </span>
    </button>
  );
  // A lesson offers a few parts: only the groups they're in.
  const groups = GROUPS.map((group) => ({ ...group, kinds: props.kinds.filter((kind) => CATALOG[kind].group === group.id) })).filter((group) => group.kinds.length > 0);

  return (
    <div className="parts-box">
      {props.kinds.length > 6 && (
        <input
          type="search"
          className="parts-search"
          placeholder="Search parts"
          aria-label="Search parts"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query !== '') {
              setQuery('');
              event.stopPropagation();
            }
          }}
        />
      )}
      {found ? (
        found.length === 0 && boardsFound.length === 0 ? (
          <p className="parts-none">Nothing called that. Try another word: “light”, “pot”, “1k”.</p>
        ) : (
          <div className="palette" role="group" aria-label="Parts found">
            {found.map((choice, index) => tile(`found-${String(index)}`, choice.kind, CATALOG[choice.kind].tile ?? CATALOG[choice.kind].name, choice.value, choice.props))}
            {boardsFound.map(boardTile)}
          </div>
        )
      ) : (
        groups.map((group) => (
          <section key={group.id} className="parts-group" aria-label={group.title}>
            <button
              type="button"
              className="parts-group-head"
              aria-expanded={!folded.has(group.id)}
              onClick={() => {
                fold(group.id);
              }}
            >
              <svg className="parts-group-chevron" viewBox="0 0 12 12" aria-hidden="true">
                <path d="M3 4.5l3 3 3-3" />
              </svg>
              {group.title}
              <span className="parts-group-count">{group.kinds.length}</span>
            </button>
            {!folded.has(group.id) && (
              <div className="palette" role="group" aria-label={group.title}>
                {group.kinds.map((kind) => tile(kind, kind, CATALOG[kind].tile ?? CATALOG[kind].name))}
              </div>
            )}
          </section>
        ))
      )}
      {!found && onAddBoard && (
        <section className="parts-group" aria-label="Circuit boards">
          <button
            type="button"
            className="parts-group-head"
            aria-expanded={!folded.has('boards')}
            onClick={() => {
              fold('boards');
            }}
          >
            <svg className="parts-group-chevron" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M3 4.5l3 3 3-3" />
            </svg>
            Circuit boards
            <span className="parts-group-count">{offered.length}</span>
          </button>
          {!folded.has('boards') && (
            <div className="palette" role="group" aria-label="Circuit boards">
              {offered.map(boardTile)}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
