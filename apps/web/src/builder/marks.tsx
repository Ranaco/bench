import type { KeyboardEvent } from 'react';
import type { Point } from '../geometry';

/** Small marks drawn on the board: a burn-out, and the button to replace what burnt. */

function activate(action: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      action();
    }
  };
}

/**
 * A flash, then a few puffs of smoke. `scale`: smaller than a symbol's for a part on a circuit board, which is drawn
 * true size, as its label is.
 */
export function Burst({ at, scale = 1 }: { readonly at: Point; readonly scale?: number }) {
  return (
    <g className="burst" aria-hidden="true" transform={`translate(${String(at.x)} ${String(at.y)}) scale(${String(scale)})`}>
      <circle className="flash" r="26" />
      <circle className="puff" r="7" />
      <circle className="puff" r="9" />
      <circle className="puff" r="6" />
    </g>
  );
}

/** The button to replace what burnt, its top-left at `at`; `scale` as Burst's. */
export function ReplaceButton(props: { readonly at: Point; readonly label: string; readonly onPress: () => void; readonly scale?: number }) {
  const { at, label, onPress, scale = 1 } = props;
  return (
    <g
      className="pill"
      role="button"
      tabIndex={0}
      aria-label={label}
      transform={`translate(${String(at.x)} ${String(at.y)}) scale(${String(scale)})`}
      onClick={onPress}
      onKeyDown={activate(onPress)}
    >
      <rect width="76" height="26" rx="13" />
      <text x="38" y="17.5" textAnchor="middle">
        Replace
      </text>
    </g>
  );
}
