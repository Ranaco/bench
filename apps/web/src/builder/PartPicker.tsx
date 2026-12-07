import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { GROUPS } from '../kinds/groups';
import type { Props } from '../kinds/kind';
import type { Board, PartKind } from './board';
import { CATALOG } from './catalog';
import { searchParts, valueText, type PartChoice } from './partSearch';
import { recentParts, subscribeRecent } from './recentParts';
import { PaletteIcon } from './symbols';
import { useCarry, type CarryHandlers } from './useCarry';
import { boardsOffered, searchBoards } from '../layout/boardChoices';
import { BoardIcon } from '../layout/BoardIcon';
import { ALL_BOARD_KINDS, type BoardKind, type BoardKindInfo } from '../layout/boards';

interface PartPickerProps extends CarryHandlers {
  /** The parts on offer: all of them in Build, the ones a lesson has unlocked in a lesson. */
  readonly kinds: readonly PartKind[];
  /** Circuit boards for the Layout, where there's one (Build): pick the kind to draw on the table. */
  readonly onAddBoard?: (kind: BoardKind) => void;
  /** The kinds of circuit board on offer: all of them unless given. */
  readonly boards?: readonly BoardKind[];
  readonly board: Board;
  /** Clicked, or Enter: put one on the board. */
  readonly onPlace: (kind: PartKind, props: Props) => void;
  readonly onClose: () => void;
}

/** Something a search found: a part for the diagram, or a circuit board for the Layout. */
type Found = { readonly type: 'part'; readonly choice: PartChoice } | { readonly type: 'board'; readonly choice: BoardKindInfo };

/** A choice as the picker offers it: what it is, and how it's told from the others offered. */
const choiceOf = (kind: PartKind, props: Props): PartChoice => {
  const value = valueText(kind, props);
  return { kind, props, title: value ? `${CATALOG[kind].name}, ${value}` : CATALOG[kind].name, value };
};

/** Each kind with its settings once: the parts already on the board, as choices to add another like them. */
function inProject(board: Board, kinds: readonly PartKind[]): PartChoice[] {
  const seen = new Set<string>();
  const choices: PartChoice[] = [];
  for (const part of board.parts) {
    if (!kinds.includes(part.kind) || CATALOG[part.kind].group === undefined) continue;
    const choice = choiceOf(part.kind, { ...CATALOG[part.kind].defaults, ...part.props });
    const key = choice.title;
    if (seen.has(key)) continue;
    seen.add(key);
    choices.push(choice);
  }
  return choices;
}

/**
 * Add part: one place to find any part, opened with + or / (or its button). Typing searches what parts are called, the
 * plain words for them and the values they come in ("1k" is a resistor set to 1 kΩ); before anything's typed it offers
 * the parts used last, the kinds already on the board, and every part by group to browse. A part's put where the
 * pointer was (or in the middle of the view), or dragged where you want it.
 */
export function PartPicker(props: PartPickerProps) {
  const { onClose } = props;
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const recent = useSyncExternalStore(subscribeRecent, recentParts);
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const { handle, carried } = useCarry({
    onCarry: props.onCarry,
    // Dragged onto the board, it lands there; clicked, it goes where the picker was opened from.
    onDrop: (kind, clientX, clientY, dragged, settings) => {
      if (dragged) props.onDrop(kind, clientX, clientY, true, settings);
      else props.onPlace(kind, settings ?? CATALOG[kind].defaults);
      onClose();
    },
    onCancel: props.onCancel,
  });

  // Open means typing: the picker is asked for to find something. Not on a touch screen, where the keyboard would
  // come up over the groups you're more likely to tap: tap the search to type. Closed, the keys go back to what had
  // them before (the + Add part button, say), as a dialog's do.
  useEffect(() => {
    const before = document.activeElement;
    const picker = box.current;
    if (!window.matchMedia('(pointer: coarse)').matches) search.current?.focus();
    return () => {
      // Only if the keys were in it as it went (not if something else was clicked to close it).
      const lost = document.activeElement === document.body || picker?.contains(document.activeElement) === true;
      if (lost && before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);

  // Anywhere else pressed: it's closed, as a menu is (its own button toggles it instead).
  useEffect(() => {
    const away = (event: PointerEvent) => {
      if (event.target instanceof Element && (box.current?.contains(event.target) || event.target.closest('[data-picker-toggle]'))) return;
      onClose();
    };
    window.addEventListener('pointerdown', away, true);
    return () => {
      window.removeEventListener('pointerdown', away, true);
    };
  }, [onClose]);

  const { onAddBoard } = props;
  /** What a search finds: parts, then circuit boards (where they're on offer). */
  const found: readonly Found[] | undefined =
    query.trim() === ''
      ? undefined
      : [
          ...searchParts(query, props.kinds).map((choice): Found => ({ type: 'part', choice })),
          ...(onAddBoard ? searchBoards(query, props.boards ?? ALL_BOARD_KINDS).map((choice): Found => ({ type: 'board', choice })) : []),
        ];
  /** Which of what's found Enter would add: the one gone to with the arrows, or pointed at. */
  const at = found ? Math.max(0, Math.min(active, found.length - 1)) : 0;
  const shown = found?.[at];

  const place = (choice: PartChoice) => {
    props.onPlace(choice.kind, choice.props);
    onClose();
  };
  const addBoard = (choice: BoardKindInfo) => {
    onAddBoard?.(choice.kind);
    onClose();
  };
  const take = (one: Found) => {
    if (one.type === 'part') place(one.choice);
    else addBoard(one.choice);
  };

  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && found) {
      setActive((at) => Math.min(at + 1, found.length - 1));
    } else if (event.key === 'ArrowUp' && found) {
      setActive((at) => Math.max(at - 1, 0));
    } else if (event.key === 'Enter' && shown) {
      take(shown);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const chip = (key: string, choice: PartChoice, label: string) => (
    <button
      key={key}
      type="button"
      className={carried(key) ? 'picker-chip carried' : 'picker-chip'}
      title={`${choice.title}: ${CATALOG[choice.kind].blurb}`}
      {...handle(key, { kind: choice.kind, props: choice.props })}
    >
      <PaletteIcon kind={choice.kind} />
      {label}
    </button>
  );

  const recentChoices = recent.filter((one) => props.kinds.includes(one.kind)).map((one) => choiceOf(one.kind, { ...CATALOG[one.kind].defaults, ...one.props }));
  const projectChoices = inProject(props.board, props.kinds);
  const groups = GROUPS.map((group) => ({ ...group, kinds: props.kinds.filter((kind) => CATALOG[kind].group === group.id) })).filter((group) => group.kinds.length > 0);

  return (
    <div
      ref={box}
      className="part-picker"
      role="dialog"
      aria-label="Add a part"
      // Esc closes it wherever the keys are in it: the search, or a part gone to with Tab. Only it: the board doesn't
      // also let go of what's selected.
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="picker-search">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="7" cy="7" r="5" />
          <path d="M11 11l4 4" />
        </svg>
        <input
          ref={search}
          type="search"
          placeholder="Search parts: try “light”, “1k”, “motor”"
          aria-label="Search parts"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={keys}
          role="combobox"
          aria-expanded={found !== undefined}
          aria-controls="picker-results"
          aria-activedescendant={shown ? `picker-result-${String(at)}` : undefined}
        />
      </div>
      {found ? (
        <div className="picker-body">
          {found.length === 0 ? (
            <p className="picker-none">Nothing called that. Try another word: “light”, “pot”, “1k”, “9v”.</p>
          ) : (
            <>
              <ul id="picker-results" className="picker-results" role="listbox" aria-label="Parts found">
                {found.map((one, index) => {
                  const key = `found-${String(index)}`;
                  const point = () => {
                    setActive(index);
                  };
                  if (one.type === 'board') {
                    return (
                      <li
                        key={key}
                        id={`picker-result-${String(index)}`}
                        role="option"
                        aria-selected={one === shown}
                        className={one === shown ? 'picker-result on' : 'picker-result'}
                        onPointerEnter={point}
                        onClick={() => {
                          addBoard(one.choice);
                        }}
                      >
                        <BoardIcon kind={one.choice.kind} />
                        <span className="picker-result-name">
                          {one.choice.name}
                          <span className="picker-value">Draw it on the Layout</span>
                        </span>
                        {one === shown && <kbd>Enter</kbd>}
                      </li>
                    );
                  }
                  const choice = one.choice;
                  return (
                    <li
                      key={key}
                      id={`picker-result-${String(index)}`}
                      role="option"
                      aria-selected={one === shown}
                      className={`${one === shown ? 'picker-result on' : 'picker-result'}${carried(key) ? ' carried' : ''}`}
                      onPointerEnter={point}
                      {...handle(key, { kind: choice.kind, props: choice.props })}
                    >
                      <PaletteIcon kind={choice.kind} />
                      <span className="picker-result-name">
                        {CATALOG[choice.kind].name}
                        {choice.value && <span className="picker-value">{choice.value}</span>}
                      </span>
                      {one === shown && <kbd>Enter</kbd>}
                    </li>
                  );
                })}
              </ul>
              {shown?.type === 'part' && (
                <aside className="picker-detail" aria-live="polite">
                  <PaletteIcon kind={shown.choice.kind} />
                  <h3>{shown.choice.title}</h3>
                  <p>{CATALOG[shown.choice.kind].blurb}.</p>
                </aside>
              )}
              {shown?.type === 'board' && (
                <aside className="picker-detail" aria-live="polite">
                  <BoardIcon kind={shown.choice.kind} />
                  <h3>{shown.choice.name}</h3>
                  <p>{shown.choice.blurb}. Drag on the Layout's table to draw it, as big as you like.</p>
                </aside>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="picker-body picker-browse">
          {recentChoices.length > 0 && (
            <section aria-label="Recent">
              <h4>Recent</h4>
              <div className="picker-chips">{recentChoices.map((choice, index) => chip(`recent-${String(index)}`, choice, choice.value ?? CATALOG[choice.kind].tile ?? CATALOG[choice.kind].name))}</div>
            </section>
          )}
          {projectChoices.length > 0 && (
            <section aria-label="In this project">
              <h4>In this project</h4>
              <div className="picker-chips">{projectChoices.map((choice, index) => chip(`project-${String(index)}`, choice, choice.value ?? CATALOG[choice.kind].tile ?? CATALOG[choice.kind].name))}</div>
            </section>
          )}
          {groups.map((group) => (
            <section key={group.id} aria-label={group.title}>
              <h4>{group.title}</h4>
              <div className="picker-chips">{group.kinds.map((kind) => chip(`${group.id}-${kind}`, choiceOf(kind, CATALOG[kind].defaults), CATALOG[kind].tile ?? CATALOG[kind].name))}</div>
            </section>
          ))}
          {onAddBoard && (
            <section aria-label="Circuit boards">
              <h4>Circuit boards</h4>
              <div className="picker-chips">
                {boardsOffered(props.boards ?? ALL_BOARD_KINDS).map((choice) => (
                  <button
                    key={choice.kind}
                    type="button"
                    className="picker-chip"
                    title={`${choice.name}: ${choice.blurb}. Pick it, then drag on the Layout's table to draw one.`}
                    onClick={() => {
                      addBoard(choice);
                    }}
                  >
                    <BoardIcon kind={choice.kind} />
                    {choice.name}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
      <footer className="picker-foot" aria-hidden="true">
        {found ? (
          <>
            <span>↑↓ choose</span>
            <span>Enter add</span>
          </>
        ) : (
          <span>Type to search</span>
        )}
        <span>Click to add, or drag it where you want it</span>
        <span>Esc close</span>
      </footer>
    </div>
  );
}
