import { Strokes } from '../symbol';

/** Its two bare wires coming in from the left (red VBUS, black GND) into a sleeve; out of it on the right, its cable. */
export function UsbCPlugSymbol() {
  return (
    <>
      <Strokes paths={[{ d: 'M-40,-32 H20 V32 H-40 Z M-60,-20 H-40 M-60,20 H-40 M20,0 H60' }]} />
      <text className="chip-title" x="-10" y="-2" textAnchor="middle">
        USB-C
      </text>
      <text className="chip-subtitle" x="-10" y="14" textAnchor="middle">
        plug lead
      </text>
      <text className="pin-name" x="-36" y="-16" textAnchor="start">
        +
      </text>
      <text className="pin-name" x="-36" y="24" textAnchor="start">
        −
      </text>
    </>
  );
}
