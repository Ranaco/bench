import { drawn, printed, type Size } from '../core/units';

/**
 * A USB-C socket in 3D: GCT's USB4125, power only, as KiCad's footprint for it draws it
 * (USB_C_Receptacle_GCT_USB4125-xx-x_6P_TopMnt_Horizontal, which cites GCT's drawing usb4125.pdf: Bench couldn't read
 * the drawing itself). The footprint gives its outline from above and where its pads and shell tabs are; it doesn't
 * give a height, and KiCad has no 3D model of it, so how tall it is is drawn.
 *
 * Built as its footprint lies (layout/footprints.ts): x towards its mouth, z along its row of pads, y up; the row at
 * x = 0.
 */
export const USB4125 = {
  wide: printed(8.94, 'the shell, across its row of pads (KiCad’s footprint, its outline)'),
  long: printed(6.8, 'the shell, back to front (KiCad’s footprint, its outline)'),
  ahead: printed(3.08, 'the shell’s middle, in front of its row of pads (KiCad’s footprint)'),
  tabsAcross: printed(8.64, 'its shell’s tabs, from one side’s to the other’s (KiCad’s footprint: ±4.32)'),
  tabBack: printed(0.08, 'its back tabs, in front of the row of pads (KiCad’s footprint: 3.08 − 3.0)'),
  tabFront: printed(3.88, 'its front tabs, in front of the row of pads (KiCad’s footprint: 3.08 + 0.8)'),
  tabLong: printed(1.2, 'each tab’s slot in the board, long (KiCad’s footprint: an oval hole 0.6 × 1.2)'),
  tabThick: printed(0.6, 'each tab’s slot in the board, wide (KiCad’s footprint)'),
  high: drawn(3.2, 'the shell, high: not in KiCad’s footprint, and no 3D model of it to measure'),
  wall: drawn(0.25, 'the shell’s steel, thick'),
  tabsDown: drawn(1.6, 'how far its tabs go down into the board: through a 1.6 mm board'),
  tongueWide: drawn(6.6, 'the tongue inside its mouth, wide'),
  tongueThick: drawn(0.7, 'the tongue, thick'),
  tongueShort: drawn(1.2, 'how far the tongue stops short of the mouth'),
  contactWide: drawn(0.25, 'each contact on the tongue, wide'),
  contactThick: drawn(0.05, 'each contact on the tongue, thick'),
  contactsApart: drawn(1, 'from one contact on the tongue to the next'),
  leadWide: drawn(0.3, 'each pin, where it lies on its pad'),
  leadThick: drawn(0.15, 'each pin, thick'),
  leadOut: drawn(0.6, 'how far each pin reaches back out of the shell, along its pad'),
} as const satisfies Record<string, Size>;
