import type { MouseEvent } from 'react';
import { GROUPS } from '../kinds/groups';
import type { Board } from './board';
import { CATALOG } from './catalog';
import { valueText } from './partSearch';
import { only, toggle, type ItemKind, type Selection } from './selection';
import { PaletteIcon } from './symbols';
import { BoardIcon } from '../layout/BoardIcon';
import { kindInfo } from '../layout/boards';
import { layoutOf, type CircuitBoardDoc } from '../layout/doc';

interface ProjectListProps {
  readonly board: Board;
  readonly selection: Selection;
  readonly onSelect: (selection: Selection) => void;
  /** Takes the view to these parts. */
  readonly onShow: (ids: readonly string[]) => void;
}

/** Labels in the order a person counts them: R2 before R10. */
const byLabel = (a: { readonly label: string }, b: { readonly label: string }) => a.label.localeCompare(b.label, undefined, { numeric: true });

/** A circuit board's size, as its row says it: "165.1 × 54.6 mm". */
const sizeOf = (doc: CircuitBoardDoc) => `${String(Math.round(doc.width * 10) / 10)} × ${String(Math.round(doc.height * 10) / 10)} mm`;

/**
 * Everything on the board, by group: what each part is called, what it is and its value. Clicking one selects it and
 * takes the view to it (Ctrl or Shift adds it to what's selected, or takes it away). As a board grows past what fits
 * on the screen, this is where a part is found again. (KiCad 8's Search panel and parts table work the same way.)
 */
export function ProjectList({ board, selection, onSelect, onShow }: ProjectListProps) {
  const parts = board.parts.filter((part) => CATALOG[part.kind].group !== undefined);
  const circuits = [...layoutOf(board).boards].sort(byLabel);
  if (parts.length === 0 && circuits.length === 0) {
    return <p className="pane-note">Nothing on the board yet. Add parts with + Add part, or drag them in from the Parts window.</p>;
  }
  const groups = GROUPS.map((group) => ({ ...group, parts: parts.filter((part) => CATALOG[part.kind].group === group.id).sort(byLabel) })).filter(
    (group) => group.parts.length > 0,
  );

  const pick = (kind: ItemKind, id: string) => (event: MouseEvent<HTMLButtonElement>) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      onSelect(toggle(selection, kind, id));
      return;
    }
    onSelect(only(kind, id));
    onShow([id]);
  };

  return (
    <div className="project-list">
      {circuits.length > 0 && (
        <section aria-label="Circuit boards">
          <h3>
            Circuit boards
            <span className="parts-group-count">{circuits.length}</span>
          </h3>
          <ul>
            {circuits.map((doc) => {
              const picked = selection.boards.includes(doc.id);
              return (
                <li key={doc.id}>
                  <button type="button" className={picked ? 'project-row picked' : 'project-row'} aria-pressed={picked} onClick={pick('board', doc.id)}>
                    <BoardIcon kind={doc.kind} />
                    <span className="project-label">{doc.label}</span>
                    <span className="project-what">
                      {kindInfo(doc.kind).name}
                      <span className="project-value">{sizeOf(doc)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {groups.map((group) => (
        <section key={group.id} aria-label={group.title}>
          <h3>
            {group.title}
            <span className="parts-group-count">{group.parts.length}</span>
          </h3>
          <ul>
            {group.parts.map((part) => {
              const picked = selection.parts.includes(part.id);
              // Your name for it first, if it has one; then what it is and its value.
              const detail = [part.name ? CATALOG[part.kind].name : undefined, valueText(part.kind, part.props)].filter(Boolean).join(', ');
              return (
                <li key={part.id}>
                  <button type="button" className={picked ? 'project-row picked' : 'project-row'} aria-pressed={picked} onClick={pick('part', part.id)}>
                    <PaletteIcon kind={part.kind} />
                    <span className="project-label">{part.label}</span>
                    <span className="project-what">
                      {part.name ?? CATALOG[part.kind].name}
                      {detail !== '' && <span className="project-value">{detail}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="project-count">
        {circuits.length > 0 && `${circuits.length === 1 ? '1 circuit board' : `${String(circuits.length)} circuit boards`} · `}
        {parts.length === 1 ? '1 part' : `${String(parts.length)} parts`} · {board.wires.length === 1 ? '1 wire' : `${String(board.wires.length)} wires`}
      </p>
    </div>
  );
}
