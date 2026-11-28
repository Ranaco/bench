import { useSyncExternalStore } from 'react';
import type { PlacedPart, WireDoc } from '../builder/board';
import type { BoardSim } from '../sim';
import { HEAT_COLD_LINE, HEAT_TABLE, HEAT_WORDS, heatStep, stepColour } from './palette';

/**
 * The heat map on the 2D board (and so on the 3D view's table, which is the same drawing laid flat): every part's
 * symbol is drawn in the scale's colour for the power it's turning into heat, and every wire likewise. A part or
 * wire under a milliwatt is cold's colour. Nothing glows: a colour is a solid line, as in a thermal camera's picture.
 *
 * The symbols aren't drawn again for it. Each takes its ink from one value (`--part` in the stylesheet), and this
 * sets that value part by part, in a few lines of style that change only when a part's step of the scale does.
 * Labels and pin names keep their own colours: they're words, not heat. So does a part that's burnt out or not
 * written yet: it has no heat to show. A part over its limit is the exception: its warning colour is an orange, which
 * here would be read as so many milliwatts, so its symbol takes its heat's colour like any other, and its warning
 * stays where it is in words (its temperature over it, and the Inspector).
 */

/** A part's id as it can be written in a style rule. */
const inRule = (id: string) => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id.replace(/[^\w-]/g, '\\$&'));

/**
 * Everything cold until it's known to be warm: symbols, pins, and wires (but a picked wire keeps its own colour).
 * A symbol's hollows (a knob's dial, a pin's ring, a switch's contacts) are filled with the page's own dark as a
 * rule, to hide what's under them: here they're filled with the table's colour, or they'd be black blobs on it.
 * The board's quieter words are a lighter grey, for the blue table they're on, and what glows blue as a rule
 * (the ring a picked part is turned by, a wire's bend handles) is white: that blue is a colour of the scale.
 */
const COLD = `.board.heat-on{--muted:${HEAT_WORDS.muted};--faint:${HEAT_WORDS.faint};--holo:#ffffff}.board.heat-on .part,.board.heat-on .pin-group{--part:${HEAT_COLD_LINE};--bg:${HEAT_TABLE};--surface:${HEAT_TABLE}}.board.heat-on .wire-line:not(.selected){stroke:${HEAT_COLD_LINE}}.board.heat-on .part.over .symbol{stroke:var(--part)}`;

export function HeatLayer(props: {
  readonly sim: BoardSim;
  readonly parts: ReadonlyMap<string, PlacedPart>;
  readonly routes: readonly { readonly wire: WireDoc; readonly d: string }[];
}) {
  const heat = useSyncExternalStore(props.sim.subscribe, () => props.sim.getSnapshot().heat);
  const warm = heat
    ? [...props.parts.keys()].flatMap((id) => {
        const step = id in heat.parts ? heatStep(heat.parts[id].watts) : 0;
        return step === 0 ? [] : [`.board.heat-on .part[data-part="${inRule(id)}"]{--part:${stepColour(step)}}`];
      })
    : [];
  return (
    <g className="heat" aria-hidden="true">
      <style>{COLD + warm.join('')}</style>
      {heat &&
        props.routes.map(({ wire, d }) => {
          const step = wire.id in heat.wires ? heatStep(heat.wires[wire.id]) : 0;
          return step === 0 ? null : <path key={wire.id} className="heat-wire" d={d} stroke={stepColour(step)} />;
        })}
    </g>
  );
}
