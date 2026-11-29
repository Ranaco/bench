import { useSyncExternalStore } from 'react';
import type { Board } from '../builder/board';
import { watts } from '../kinds/view';
import type { BoardSim } from '../sim';
import { HEAT_FROM, HEAT_TO, heatLevel } from '../sim/heat';
import { HEAT_COLD, HEAT_STEPS, heatStep, stepColour } from './palette';

/** The scale's marks: every power of ten from one end to the other. */
const MARKS = [0.001, 0.01, 0.1, 1, 10] as const;
const markLabel = (mark: number) => watts(mark).replace(/\.0+ /, ' ');

/** How many parts are listed as the hottest. */
const LISTED = 3;

/**
 * The heat map's key, over the bottom right of the board: the scale and what it measures, what cold looks like, the
 * board's total, the hottest parts by name, and the heat of whatever's picked. Colour never stands alone here: every
 * swatch has its part's name and its watts beside it, in plain text.
 */
export function HeatLegend({ sim, board, selected }: { readonly sim: BoardSim; readonly board: Board; readonly selected: readonly string[] }) {
  const heat = useSyncExternalStore(sim.subscribe, () => sim.getSnapshot().heat);
  const labelOf = new Map(board.parts.map((part) => [part.id, part.label]));
  const named = Object.entries(heat?.parts ?? {}).flatMap(([id, part]) => {
    const label = labelOf.get(id);
    return label === undefined ? [] : [{ id, label, watts: part.watts, spots: part.spots }];
  });
  const hottest = named
    .filter((part) => part.watts > HEAT_FROM)
    .sort((a, b) => b.watts - a.watts)
    .slice(0, LISTED);
  const picked = named.filter((part) => selected.includes(part.id)).slice(0, LISTED);
  const bar = `linear-gradient(to right, ${Array.from({ length: HEAT_STEPS }, (_, i) => stepColour(i + 1)).join(', ')})`;
  const row = (part: (typeof named)[number]) => (
    <li key={part.id}>
      <span className="heat-swatch" style={{ background: heatStep(part.watts) === 0 ? HEAT_COLD : stepColour(heatStep(part.watts)) }} aria-hidden="true" />
      <span className="heat-name">{part.label}</span>
      <span className="heat-watts">{part.watts > 1e-9 ? watts(part.watts) : 'none'}</span>
      {part.spots && part.watts > HEAT_FROM && (
        <span className="heat-spots">
          {Object.entries(part.spots)
            .map(([spot, share]) => `${spot} ${watts(share)}`)
            .join(' · ')}
        </span>
      )}
    </li>
  );
  return (
    <section className="heat-legend" aria-label="Heat map key">
      <h3>Heat</h3>
      <p className="heat-what">Power turning into heat, in each part and wire.</p>
      <div className="heat-scale">
        <div className="heat-bar" style={{ background: bar }} aria-hidden="true" />
        <ol aria-label={`From ${markLabel(HEAT_FROM)} to ${markLabel(HEAT_TO)}`}>
          {MARKS.map((mark) => (
            <li key={mark} style={{ left: `${String(heatLevel(mark) * 100)}%` }}>
              {markLabel(mark)}
            </li>
          ))}
        </ol>
      </div>
      <p className="heat-cold">
        <span className="heat-swatch" style={{ background: HEAT_COLD }} aria-hidden="true" />
        Cold: under {markLabel(HEAT_FROM)}
      </p>
      {heat ? (
        <>
          <dl>
            <dt>Whole board</dt>
            <dd>{watts(heat.total)}</dd>
          </dl>
          {hottest.length > 0 ? (
            <>
              <h4>Hottest</h4>
              <ul>{hottest.map(row)}</ul>
            </>
          ) : (
            <p className="heat-what">Nothing here is giving off a milliwatt.</p>
          )}
          {picked.length > 0 && (
            <>
              <h4>Picked</h4>
              <ul>{picked.map(row)}</ul>
            </>
          )}
        </>
      ) : (
        <p className="heat-what">Measuring…</p>
      )}
    </section>
  );
}
