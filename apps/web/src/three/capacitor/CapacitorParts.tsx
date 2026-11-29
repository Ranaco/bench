import { formatSI } from '../../format';
import type { CapPiece } from './pieces';

/**
 * What a capacitor's card adds for its roll and the layers in it, in its own view and in focus on the board alike:
 * the charge it's holding right now. Nothing, while it isn't on the board or its model isn't written.
 */
export function CapacitorCharge({ selected, held, farads }: { readonly selected: CapPiece | undefined; readonly held: number | undefined; readonly farads: number }) {
  if (held === undefined || !(selected === 'anode' || selected === 'cathode' || selected === 'paper' || selected === 'roll')) return null;
  const charge = farads * held;
  return (
    <p className="viewer-live">
      {`Holding ${formatSI(held, 'V')} right now: ${formatSI(Math.abs(charge), 'C', { digits: 3 })} of charge moved from one plate to the other (farads × volts).`}
    </p>
  );
}
