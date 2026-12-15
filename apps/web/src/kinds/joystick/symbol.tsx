import { Strokes } from '../symbol';
import { STICK_BODY, STICK_CAP, STICK_PIN_Y, STICK_PINS } from './model';

/**
 * Its board, corners cut as the real one's are, a lead down to each pin with the pin's name up the inside, and the
 * stick's square gimbal in the middle. The cap is drawn by StickCap, wherever it's pushed.
 */
export function StickSymbol() {
  const { left, right, top, bottom } = STICK_BODY;
  const cut = 10;
  const gimbal = 30;
  const s = String;
  return (
    <>
      <Strokes
        paths={[
          {
            d: [
              `M${s(left + cut)},${s(top)} H${s(right - cut)} L${s(right)},${s(top + cut)} V${s(bottom - cut)} L${s(right - cut)},${s(bottom)} H${s(left + cut)} L${s(left)},${s(bottom - cut)} V${s(top + cut)} Z`,
              `M${s(STICK_CAP.x - gimbal)},${s(STICK_CAP.y - gimbal)} h${s(2 * gimbal)} v${s(2 * gimbal)} h${s(-2 * gimbal)} Z`,
              ...STICK_PINS.map((p) => `M${s(p.x)},${s(STICK_PIN_Y)} V${s(bottom)}`),
            ].join(' '),
          },
        ]}
      />
      {STICK_PINS.map((p) => (
        <text
          key={p.id}
          className="pin-name"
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

/** The stick's cap, pushed to (x, y) (each −1 to 1, y up), and dark while it's pressed in. */
export function StickCap({ x, y, pressed }: { readonly x: number; readonly y: number; readonly pressed: boolean }) {
  const cx = STICK_CAP.x + x * STICK_CAP.travel;
  const cy = STICK_CAP.y - y * STICK_CAP.travel;
  return (
    <>
      {/* Its stem, from the gimbal's middle out to the cap. */}
      <line className="symbol" x1={STICK_CAP.x} y1={STICK_CAP.y} x2={cx} y2={cy} />
      <circle className={pressed ? 'symbol dial stick-cap pressed' : 'symbol dial stick-cap'} cx={cx} cy={cy} r={STICK_CAP.r * (pressed ? 0.85 : 1)} />
      <circle className="symbol" cx={cx} cy={cy} r={STICK_CAP.r * 0.45} />
    </>
  );
}

/** On a palette tile: at rest. */
export function StickIcon() {
  return <StickCap x={0} y={0} pressed={false} />;
}
