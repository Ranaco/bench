/**
 * How the board is looked at: as it is; for heat, as through a thermal camera (every part and wire in the colour for
 * the power it's turning into heat: heat/palette.ts), in 2D or 3D alike; or through x-ray, in 3D only, where every
 * piece is see-through white, as on an X-ray, and what's inside a part shows through it (three/board/xrayLook.ts).
 */
export type Lens = 'normal' | 'heat' | 'xray';
