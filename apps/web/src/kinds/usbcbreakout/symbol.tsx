import { Strokes } from '../symbol';
import { BREAKOUT_BODY, BREAKOUT_PIN_Y, BREAKOUT_PINS } from './model';

/** Its box, the socket's mouth in its top edge, a lead down to each pin with the pin's name up the inside. */
export function UsbCBreakoutSymbol() {
  const { left, right, top, bottom } = BREAKOUT_BODY;
  const middle = (left + right) / 2;
  const s = String;
  return (
    <>
      <Strokes
        paths={[
          {
            d: [
              `M${s(left)},${s(top)} H${s(right)} V${s(bottom)} H${s(left)} Z`,
              // The socket's mouth, open at the board's edge.
              `M${s(middle - 22)},${s(top)} V${s(top + 9)} H${s(middle + 22)} V${s(top)}`,
              ...BREAKOUT_PINS.map((p) => `M${s(p.x)},${s(BREAKOUT_PIN_Y)} V${s(bottom)}`),
            ].join(' '),
          },
        ]}
      />
      <text className="chip-title" x={middle} y={top + 30} textAnchor="middle">
        USB-C
      </text>
      <text className="chip-subtitle" x={middle} y={top + 46} textAnchor="middle">
        breakout
      </text>
      {BREAKOUT_PINS.map((p) => (
        <text
          key={p.id}
          className={p.used ? 'pin-name' : 'pin-name unused'}
          x={p.x + 3.5}
          y={bottom - 4}
          textAnchor="start"
          transform={`rotate(-90 ${s(p.x + 3.5)} ${s(bottom - 4)})`}
        >
          {p.name}
        </text>
      ))}
    </>
  );
}
