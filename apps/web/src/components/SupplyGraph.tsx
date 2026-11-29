import { useId } from 'react';
import { useSize } from './useSize';

/** A line drawn across a strip, at a voltage that matters: what a supply should be, or where something gives up. */
export interface SupplyMark {
  readonly volts: number;
  readonly label: string;
  /** A warning line (where the chip resets), rather than a reference. */
  readonly warn?: boolean;
}

/** One supply's strip: its name, its voltage over time (the lowest in each step), and the lines that matter on it. */
export interface SupplyRow {
  readonly name: string;
  readonly times: readonly number[];
  readonly volts: readonly number[];
  /** The top of its scale, V. */
  readonly top: number;
  readonly marks: readonly SupplyMark[];
  /** What it is now, in words. */
  readonly now: string;
}

interface SupplyGraphProps {
  readonly rows: readonly SupplyRow[];
  /** Circuit time now, s: the right-hand edge. */
  readonly now: number;
  /** How many seconds back the left-hand edge is. */
  readonly span: number;
}

const LEFT = 58;
const RIGHT = 96;
const ROW = 64;
const GAP = 12;
const TOP = 8;
const BOTTOM = 24;

const n = (value: number) => (Math.round(value * 10) / 10).toString();

/**
 * A board's supplies over the last few seconds, one strip each, each on its own scale: where a dip too quick for any
 * meter to read still shows, since each point is the lowest of its step.
 */
export function SupplyGraph({ rows, now, span }: SupplyGraphProps) {
  const clip = useId();
  const [plot, { width: W }] = useSize();
  const H = TOP + rows.length * (ROW + GAP) - GAP + BOTTOM;
  const x = (t: number) => LEFT + ((t - (now - span)) / span) * (W - LEFT - RIGHT);
  const yIn = (row: number, top: number, volts: number) => TOP + row * (ROW + GAP) + ROW - (Math.min(Math.max(volts, 0), top) / top) * ROW;

  return (
    <figure className="iv pin-graph supply-graph">
      <div className="iv-plot pin-plot" ref={plot} style={{ minHeight: H }}>
        {W > LEFT + RIGHT && (
          <svg width={W} height={H} viewBox={`0 0 ${String(W)} ${String(H)}`} role="img" aria-label="The board's supplies over the last few seconds">
            <defs>
              <clipPath id={clip}>
                <rect x={LEFT} y={0} width={W - LEFT - RIGHT} height={H} />
              </clipPath>
            </defs>
            {rows.map((row, i) => {
              let gap = true;
              const line = row.times
                .map((t, k) => {
                  const volts = row.volts[k] ?? Number.NaN;
                  if (!Number.isFinite(volts)) {
                    gap = true;
                    return '';
                  }
                  const step = `${gap ? 'M' : 'L'}${n(x(t))},${n(yIn(i, row.top, volts))}`;
                  gap = false;
                  return step;
                })
                .filter(Boolean)
                .join(' ');
              return (
                <g key={row.name}>
                  <line className="iv-grid" x1={LEFT} x2={W - RIGHT} y1={yIn(i, row.top, 0)} y2={yIn(i, row.top, 0)} />
                  {row.marks.map((mark) => (
                    <g key={mark.label}>
                      <line
                        className={mark.warn ? 'supply-warn' : 'iv-grid'}
                        x1={LEFT}
                        x2={W - RIGHT}
                        y1={yIn(i, row.top, mark.volts)}
                        y2={yIn(i, row.top, mark.volts)}
                      />
                      <text className={mark.warn ? 'iv-tick supply-warn-label' : 'iv-tick'} x={W - RIGHT + 6} y={yIn(i, row.top, mark.volts) + 3.5}>
                        {mark.label}
                      </text>
                    </g>
                  ))}
                  <text className="iv-label" x={LEFT - 8} y={yIn(i, row.top, row.top / 2) + 3.5} textAnchor="end">
                    {row.name}
                  </text>
                  <text className="iv-tick" x={W - RIGHT + 6} y={yIn(i, row.top, 0) + 3.5}>
                    0 V
                  </text>
                  {/* Low in the strip, where a supply that's doing its job never is. */}
                  <text className="pin-now" x={LEFT + 6} y={yIn(i, row.top, 0) - 5}>
                    {row.now}
                  </text>
                  <g clipPath={`url(#${clip})`}>{line && <path className="charge-line" d={line} />}</g>
                </g>
              );
            })}
            <text className="iv-label" x={(LEFT + W - RIGHT) / 2} y={H - 6} textAnchor="middle">
              {`the last ${String(span)} seconds`}
            </text>
          </svg>
        )}
      </div>
    </figure>
  );
}
