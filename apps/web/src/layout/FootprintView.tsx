/**
 * A part on a circuit board, drawn as itself seen from above, true size, in millimetres about the middle of its legs
 * (the caller turns and places it, and scales it to the board's units). The colours stand in for the real parts' (the
 * 3D models have the measured ones); the sizes are the footprint's, from the datasheets.
 */
import type { PartKind } from '../builder/board';
import { bandsFor } from '../bands';
import type { Props } from '../kinds/kind';
import { UNITS_PER_MM } from '../three/board/scale';
import { BOB15100, BOB_ROW } from '../three/usbcbreakout/bob15100';
import type { BodyShape, Footprint } from './footprints';

interface FootprintViewProps {
  readonly kind: PartKind;
  readonly props: Props;
  readonly footprint: Footprint;
  /** Its legs (pin ids) that aren't in a hole: drawn red, joined to nothing. */
  readonly loose?: readonly string[];
  /** How far it's turned, clockwise: what it prints is kept the right way up (KiCad's "keep upright"). */
  readonly rotation?: number;
}

/** A leg's dot, mm: smaller on a part with small pads (a USB-C socket's, 1 mm apart), so the dots stay apart. */
const legRadius = (footprint: Footprint, loose: boolean) => (footprint.pad === undefined ? (loose ? 0.8 : 0.45) : footprint.pad * (loose ? 0.6 : 0.3));

export function FootprintView({ kind, props, footprint, loose = [], rotation = 0 }: FootprintViewProps) {
  const legs = [...Object.entries(footprint.pins), ...(footprint.extraLegs ?? []).map((leg) => ['', leg] as const)];
  return (
    <g className={`footprint fp-${kind}`} transform={`scale(${String(UNITS_PER_MM)})`}>
      {/* Leads from the body to where they go into the board (an axial part's run out along it). */}
      {(kind === 'resistor' || kind === 'diode') && <Leads footprint={footprint} />}
      <Body kind={kind} props={props} body={footprint.body} rotation={rotation} />
      {legs.map(([pin, leg], i) => (
        <circle key={i} className={loose.includes(pin) ? 'fp-leg loose' : 'fp-leg'} cx={leg.x} cy={leg.y} r={legRadius(footprint, loose.includes(pin))} />
      ))}
    </g>
  );
}

/** An axial part's two leads, from its pins to its body's ends. */
function Leads({ footprint }: { readonly footprint: Footprint }) {
  const [a, b] = [Object.values(footprint.pins).at(0), Object.values(footprint.pins).at(1)];
  return a && b ? <line className="fp-lead" x1={a.x} y1={a.y} x2={b.x} y2={b.y} /> : null;
}

function shapeOf(body: BodyShape, className: string) {
  const at = body.at ?? { x: 0, y: 0 };
  return body.type === 'circle' ? (
    <circle className={className} cx={at.x} cy={at.y} r={body.diameter / 2} />
  ) : (
    <rect className={className} x={at.x - body.width / 2} y={at.y - body.height / 2} width={body.width} height={body.height} rx={Math.min(body.width, body.height) * 0.18} />
  );
}

function Body({ kind, props, body, rotation }: { readonly kind: PartKind; readonly props: Props; readonly body: BodyShape; readonly rotation: number }) {
  switch (kind) {
    case 'resistor': {
      if (body.type !== 'rect') return null;
      const bands = bandsFor(Number(props.ohms));
      const step = body.width / 6;
      return (
        <g>
          {shapeOf(body, 'fp-body fp-resistor-body')}
          {bands.map((band, i) => (
            <rect key={i} x={-body.width / 2 + step * (i === bands.length - 1 ? 4.6 : 0.9 + i)} y={-body.height / 2} width={step * 0.55} height={body.height} fill={band.color} />
          ))}
        </g>
      );
    }
    case 'diode':
      // The band marks the cathode end (+y).
      return body.type === 'rect' ? (
        <g>
          {shapeOf(body, 'fp-body fp-dark')}
          <rect className="fp-band" x={-body.width / 2} y={body.height / 2 - 1.1} width={body.width} height={0.7} />
        </g>
      ) : null;
    case 'led':
      return shapeOf(body, 'fp-body fp-led-body');
    case 'capacitor':
      // The stripe marks the minus lead (+y).
      return body.type === 'circle' ? (
        <g>
          {shapeOf(body, 'fp-body fp-capacitor-body')}
          <path className="fp-stripe" d={`M ${String(-body.diameter / 2)} ${String(body.diameter * 0.22)} A ${String(body.diameter / 2)} ${String(body.diameter / 2)} 0 0 0 ${String(body.diameter / 2)} ${String(body.diameter * 0.22)} Z`} />
        </g>
      ) : null;
    case 'knob':
      return (
        <g>
          {shapeOf(body, 'fp-body fp-knob-body')}
          <circle className="fp-shaft" cx={body.at?.x ?? 0} cy={body.at?.y ?? 0} r={3} />
        </g>
      );
    case 'switch':
      return body.type === 'rect' ? (
        <g>
          {shapeOf(body, 'fp-body fp-dark')}
          <rect className="fp-slider" x={-body.width / 2 + 0.6} y={props.side === 'b' ? 0.4 : -2.4} width={body.width - 1.2} height={2} rx={0.3} />
        </g>
      ) : null;
    case 'button':
      return (
        <g>
          {shapeOf(body, 'fp-body fp-dark')}
          <circle className="fp-cap" r={1.75} />
        </g>
      );
    case 'driver':
      return (
        <g>
          {shapeOf(body, 'fp-body fp-carrier')}
          <text className="fp-print" y={0.6}>
            TB6612
          </text>
        </g>
      );
    case 'esp32':
      return body.type === 'rect' ? (
        <g>
          {shapeOf(body, 'fp-body fp-dark')}
          {/* The module's can, at the antenna end (pin 1's), its antenna reaching past the board. */}
          <rect className="fp-can" x={-9} y={-body.height / 2 - 6.04} width={18} height={25.5} rx={0.6} />
          <text className="fp-print" y={6}>
            ESP32
          </text>
        </g>
      ) : null;
    case 'usbcbreakout':
      return body.type === 'rect' ? <Breakout body={body} rotation={rotation} /> : null;
    default:
      return shapeOf(body, 'fp-body fp-dark');
  }
}

/**
 * SparkFun's USB-C breakout from above (three/usbcbreakout/bob15100.ts): its board, its two mounting holes, its two
 * 5.1 kΩ resistors, and its socket, the mouth reaching past the far edge.
 */
function Breakout({ body, rotation }: { readonly body: Extract<BodyShape, { type: 'rect' }>; readonly rotation: number }) {
  const b = BOB15100;
  const at = body.at ?? { x: 0, y: 0 };
  const edge = at.y - body.height / 2;
  const holeX = body.width / 2 - b.mountIn.mm;
  // The names read up from their pins; turned so they'd read downwards or upside down, they're turned the other way.
  const facing = (((rotation - 90) % 360) + 360) % 360;
  const flipped = facing >= 90 && facing < 270;
  return (
    <g>
      {/* Square-cornered, as its outline in the board file is. */}
      <rect className="fp-body fp-sparkfun" x={at.x - body.width / 2} y={edge} width={body.width} height={body.height} rx={0.3} />
      {[-1, 1].map((side) => (
        <circle key={`hole${String(side)}`} className="fp-hole" cx={side * holeX} cy={edge + b.mountIn.mm} r={b.mountHole.mm / 2} />
      ))}
      {[-1, 1].map((side) => (
        <rect
          key={`r${String(side)}`}
          className="fp-dark"
          x={(side * b.resistorsApart.mm) / 2 - b.resistorWide.mm / 2}
          y={-b.resistorsIn.mm - b.resistorLong.mm / 2}
          width={b.resistorWide.mm}
          height={b.resistorLong.mm}
        />
      ))}
      <rect className="fp-body fp-can" x={-b.socketWide.mm / 2} y={edge - b.socketOut.mm} width={b.socketWide.mm} height={b.socketLong.mm} rx={0.8} />
      {/* Each pin's name printed beside it, as the board's silkscreen has them, reading up from the pin. */}
      {BOB_ROW.map((name, i) => {
        const x = (i - (BOB_ROW.length - 1) / 2) * b.pitch.mm;
        return (
          <text key={name} className="fp-silk" dominantBaseline="central" textAnchor={flipped ? 'end' : 'start'} transform={`translate(${String(x)} -1.15) rotate(${flipped ? '90' : '-90'})`}>
            {name}
          </text>
        );
      })}
    </g>
  );
}
