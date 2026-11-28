import { drawn, printed, type Size } from '../core/units';

/**
 * The servo in 3D: TowerPro's SG90, from the six sizes on TowerPro's own page for it (towerpro.com.tw, sg90-7;
 * docs/3d-sizes.md). The one-page "SG90 9 g Micro Servo" sheet that goes round differs from these by fractions of a
 * millimetre and gives no tolerances either; where the two differ, this is TowerPro's.
 *
 * Adafruit's model of a micro servo (CAD Parts 1143) is a different servo, 31.3 mm across its tabs where the SG90's
 * two sheets print 32.3 and 32.2, so it isn't reused (tools/models/sources.json, `rejected`): Bench builds it.
 *
 * It stands as it's mounted: its output shaft up, its body's length along x, the shaft towards +x.
 */
export const SG90 = {
  long: printed(22.7, 'body, long (B)'),
  wide: printed(12.2, 'body, wide (D)'),
  acrossTabs: printed(32.3, 'across the two mounting tabs (E)'),
  shaftTop: printed(30.3, 'base to the top of the output shaft (A)'),
  caseTop: printed(27, 'base to the top of the case (C)'),
  tabs: printed(17, 'base to the mounting tabs (F)'),
} as const satisfies Record<string, Size>;

/** What neither sheet dimensions: every one of these is drawn. */
export const SHAPE = {
  tabThick: drawn(2.5, 'each mounting tab, thick: drawn up from the height the sheet gives'),
  shoulder: drawn(22.5, 'base to the case’s flat top, beside the raised part the gears are under'),
  turret: drawn(11.8, 'the raised part round the output shaft, across'),
  shaftFromEnd: drawn(6, 'the output shaft’s middle, from the body’s end'),
  shaft: drawn(4.8, 'the output shaft, across'),
  hornLong: drawn(14, 'the arm, from the shaft’s middle to its tip'),
  hornWide: drawn(5, 'the arm, wide at the shaft'),
  hornThick: drawn(1.5, 'the arm, thick'),
  wire: drawn(1, 'each wire, across'),
  wirePitch: drawn(1.27, 'from one wire to the next, where they leave the case'),
  endsPitch: drawn(2.54, 'from one wire’s end to the next: spread as far apart as the pins of the plug a servo’s cable ends in, so each can be pointed at'),
  wireLong: drawn(8, 'how much of each wire is drawn: the sheet says they’re 25 cm long'),
  wireUp: drawn(2, 'the wires, above the base'),
} as const satisfies Record<string, Size>;
