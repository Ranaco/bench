import { Strokes } from '../symbol';
import { USBC_BODY, USBC_PINS } from './model';

/** Its box, a lead in to each pin with the pin's name, and USB-C written on it. */
export function UsbCSymbol() {
  const { left, right, top, bottom } = USBC_BODY;
  return (
    <>
      <Strokes
        paths={[
          {
            d: [`M${String(left)},${String(top)} H${String(right)} V${String(bottom)} H${String(left)} Z`, ...USBC_PINS.map((p) => `M${String(p.x)},${String(p.y)} H${String(left)}`)].join(' '),
          },
        ]}
      />
      <text className="chip-title" x={right - 8} y="-4" textAnchor="end">
        USB-C
      </text>
      <text className="chip-subtitle" x={right - 8} y="12" textAnchor="end">
        socket
      </text>
      {USBC_PINS.map((p) => (
        <text key={p.id} className="pin-name" x={left + 6} y={p.y + 3.5} textAnchor="start">
          {p.name}
        </text>
      ))}
    </>
  );
}
