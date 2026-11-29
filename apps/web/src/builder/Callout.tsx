import { useSyncExternalStore } from 'react';
import { partTitle, type PlacedPart } from './board';
import { calloutOf, inView, keepOff, NARROWEST_FOR_CALLOUT, panelSize, placeCallout, type Box } from './calloutPlan';
import { CATALOG } from './catalog';
import type { Lens } from './lens';
import type { TableCamera } from './tilt';
import { useSampled } from './useSampled';
import type { Dial } from '../kinds/view';
import type { BoardSim } from '../sim';
import { UNITS_PER_MM } from '../three/board/scale';

/** How far up the model the leader points, as a share of its height: into its body, under the handle that raises it. */
const INTO = 0.55;

/** The dial's arc: half a circle, this big, px. */
const ARC = { radius: 34 };
const ARC_LONG = Math.PI * ARC.radius;
/** A point on the arc, `share` of the way round from its left end to its right, in the dial's own drawing. */
const onArc = (share: number, radius = ARC.radius) => {
  const angle = Math.PI * (1 - Math.min(1, Math.max(0, share)));
  return { x: 40 + radius * Math.cos(angle), y: 40 - radius * Math.sin(angle) };
};

/**
 * A dial: how far round something is of the range printed for it, as an arc that fills, with the reading in words
 * beside it and what the full arc stands for under that. Past the end of its range the arc is full and takes the
 * warning's colour: the words still give the number.
 */
function DialFace({ dial }: { readonly dial: Dial }) {
  const past = dial.share > 1;
  const filled = Math.min(1, Math.max(0, dial.share)) * ARC_LONG;
  const [from, to] = [onArc(0), onArc(1)];
  const arc = `M ${String(from.x)} ${String(from.y)} A ${String(ARC.radius)} ${String(ARC.radius)} 0 0 1 ${String(to.x)} ${String(to.y)}`;
  const target = dial.target === undefined ? undefined : ([onArc(dial.target, ARC.radius - 6), onArc(dial.target, ARC.radius + 6)] as const);
  return (
    <div className={past ? 'callout-dial past' : 'callout-dial'}>
      <svg viewBox="0 0 80 46" width="80" height="46">
        <path className="track" d={arc} />
        <path className="value" d={arc} strokeDasharray={`${String(filled)} ${String(ARC_LONG)}`} />
        {target && <line className="target" x1={target[0].x} y1={target[0].y} x2={target[1].x} y2={target[1].y} />}
      </svg>
      <p>
        <strong>{dial.text}</strong>
        <span>{dial.full}</span>
      </p>
    </div>
  );
}

interface CalloutProps {
  readonly tilt: TableCamera;
  readonly sim: BoardSim;
  /** The one part selected, as the board draws it. */
  readonly part: PlacedPart;
  /** How the board is looked at: for heat and through x-ray its line is white, as everything that glows is then. */
  readonly lens: Lens;
  /** Where the row that says what's in focus is, while there is one, px from the view's corner: the panel goes under it. */
  readonly under?: Box | undefined;
}

/**
 * The callout (docs/3d.md §13): beside the one part selected in 3D, what it's doing right now, with a line to it.
 * It says what the Inspector says, the first few rows of it, four times a second. It's only to look at: presses go
 * through it to the board, and the Inspector is where a screen reader hears the same numbers.
 */
export function Callout({ tilt, sim, part, lens, under }: CalloutProps) {
  // Drawn again as the camera moves, and when the 3D layer says how tall the part's model is.
  useSyncExternalStore(tilt.subscribe, tilt.getPose);
  useSyncExternalStore(tilt.subscribeTops, tilt.getTopsSeen);
  const text = calloutOf(part, useSampled(sim));
  if (!text) return null;

  const raised = (part.raised ?? 0) * UNITS_PER_MM;
  const anchor = tilt.screenAt({ x: part.x, y: part.y }, raised + (tilt.topOf(part.id) ?? 0) * INTO);
  const view = tilt.getSize();
  // No room for it on a board this narrow.
  if (view.width < NARROWEST_FOR_CALLOUT) return null;
  // The part has left the view (zoomed in on something else, or it's behind the camera): nothing to point at.
  if (!anchor || !inView(anchor, view)) return null;
  const size = panelSize(`${partTitle(part)} ${CATALOG[part.kind].name}`, text);
  const place = placeCallout(anchor, size, view, keepOff(view, lens === 'heat'), under ? [under] : []);
  const left = place.side === 'right' ? place.corner.x : place.corner.x - size.width;

  return (
    <div className={lens === 'normal' ? 'callout' : 'callout plain'} aria-hidden="true">
      <svg className="callout-leader">
        <polyline points={`${String(anchor.x)},${String(anchor.y)} ${String(place.elbow.x)},${String(place.elbow.y)} ${String(place.corner.x)},${String(place.corner.y)}`} />
        <circle cx={anchor.x} cy={anchor.y} r="3.5" />
      </svg>
      <div className="callout-panel" style={{ left, bottom: `calc(100% - ${String(place.corner.y)}px)`, width: size.width }}>
        <p className="callout-title">
          <strong>{partTitle(part)}</strong>
          <span>{CATALOG[part.kind].name}</span>
        </p>
        {text.flag && <p className="callout-flag">{text.flag}</p>}
        {text.dial && <DialFace dial={text.dial} />}
        <dl>
          {text.rows.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
