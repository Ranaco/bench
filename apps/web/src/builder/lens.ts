/**
 * How the board is looked at: as it is, or for heat, as through a thermal camera (every part and wire in the colour
 * for the power it's turning into heat: heat/palette.ts). In 2D or 3D alike.
 */
export type Lens = 'normal' | 'heat';
