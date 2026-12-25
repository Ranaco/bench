import { partTitle, type PlacedPart } from '../builder/board';

/**
 * A board's ESP32s as tabs, when it has more than one: which one a window is showing (its program, what it prints),
 * and the others to go to. Choosing one changes what's being worked on (builder/working.ts), not what's picked on the
 * board, so the arrow keys still push the thumbstick.
 */
export function ChipTabs({
  chips,
  shown,
  label,
  onPick,
  unsaved,
}: {
  readonly chips: readonly PlacedPart[];
  /** The chip being shown, by its part id. */
  readonly shown: string;
  /** What the tabs are, for a screen reader: "Programs". */
  readonly label: string;
  readonly onPick: (id: string) => void;
  /** Whether a chip has changes typed and not saved: its tab is marked. */
  readonly unsaved?: (chip: PlacedPart) => boolean;
}) {
  if (chips.length < 2) return null;
  return (
    <div className="code-tabs" role="tablist" aria-label={label}>
      {chips.map((chip) => {
        const changed = unsaved?.(chip) ?? false;
        return (
          <button
            key={chip.id}
            type="button"
            role="tab"
            aria-selected={chip.id === shown}
            aria-label={changed ? `${partTitle(chip)}, changes not saved` : undefined}
            title={changed ? 'Changes not saved' : undefined}
            className="code-tab"
            onClick={() => {
              onPick(chip.id);
            }}
          >
            {partTitle(chip)}
            {changed && <span className="code-tab-unsaved" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}
