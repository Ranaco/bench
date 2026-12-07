import { Strokes } from '../symbol';

/** A box with its USB-C port in its right end, its cable's three wires (VBUS, CC, GND) out of the port. */
export function PowerBankSymbol() {
  return (
    <>
      <Strokes paths={[{ d: 'M-80,-44 H80 V44 H-80 Z M70,-26 H80 M70,26 H80 M70,-26 V26 M80,-20 H100 M80,0 H100 M80,20 H100' }]} />
      <text className="chip-title" x="-6" y="0" textAnchor="middle">
        Power bank
      </text>
      <text className="chip-subtitle" x="-6" y="18" textAnchor="middle">
        USB-C · 5 V
      </text>
    </>
  );
}
