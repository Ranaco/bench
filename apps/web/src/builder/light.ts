/**
 * The 3D view's sun (docs/3d.md): which way its light comes from and how bright it is, set from the Board window's
 * light dial. Plain numbers, no three.js: the dial is in the page, the light in the lazy 3D layer.
 */
export interface Light {
  /** Round the board, degrees: 0 from the board's bottom edge (towards you, from the 2D view), 90 from its right. */
  readonly azimuth: number;
  /** Up from the table, degrees: 0 along it, 90 straight down from above. */
  readonly elevation: number;
  /** As three.js's DirectionalLight counts it. */
  readonly intensity: number;
}

/** The lowest the sun goes, degrees: any lower and the table's shadows stretch past the board. */
export const MIN_ELEVATION = 10;
export const MAX_INTENSITY = 3;

/** Where the studio's sun is (three/stage/studio.ts, STUDIO_SUN at 0.3, 0.6, 0.4, brightness 1.2), as a Light. */
export const DEFAULT_LIGHT: Light = {
  azimuth: (Math.atan2(0.3, 0.4) * 180) / Math.PI,
  elevation: (Math.atan2(0.6, 0.5) * 180) / Math.PI,
  intensity: 1.2,
};

/** A light kept within what the dial allows. */
export function cleanLight(light: Light): Light {
  const azimuth = ((light.azimuth % 360) + 360) % 360;
  return {
    azimuth: Number.isFinite(azimuth) ? azimuth : DEFAULT_LIGHT.azimuth,
    elevation: Number.isFinite(light.elevation) ? Math.min(90, Math.max(MIN_ELEVATION, light.elevation)) : DEFAULT_LIGHT.elevation,
    intensity: Number.isFinite(light.intensity) ? Math.min(MAX_INTENSITY, Math.max(0, light.intensity)) : DEFAULT_LIGHT.intensity,
  };
}

/** Which way is towards the sun, a unit vector in the 3D view's world (board x, up, board y). */
export function towardsSun(light: Light): readonly [number, number, number] {
  const az = (light.azimuth * Math.PI) / 180;
  const el = (light.elevation * Math.PI) / 180;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
}
