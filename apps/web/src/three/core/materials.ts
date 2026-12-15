import * as THREE from 'three';

/**
 * Materials for parts in 3D (docs/3d.md §4). Metals are metalness 1 with
 * colours measured for the physicallybased.info database (CC0, v2, updated
 * 2026-11-03): linear RGB, so they're set with setRGB, never as hex. Nothing
 * measures tin, plastics, rubber or circuit boards, or any roughness: those are
 * stand-ins, marked `standIn`, from the nearest database entry or KiCad's
 * library colours (sRGB hex).
 */

export interface Finish {
  /** Linear RGB for measured metals, or an sRGB hex for everything else. */
  readonly color: readonly [number, number, number] | string;
  readonly metalness: 0 | 1;
  readonly roughness: number;
  /** Not measured: the nearest stand-in. */
  readonly standIn: boolean;
  /** Where it comes from. */
  readonly source: string;
}

const DB = 'physicallybased.info';

export const FINISHES = {
  aluminium: { color: [0.916, 0.923, 0.924], metalness: 1, roughness: 0.35, standIn: false, source: `${DB} "Aluminum"` },
  copper: { color: [0.932, 0.623, 0.522], metalness: 1, roughness: 0.3, standIn: false, source: `${DB} "Copper"` },
  silver: { color: [0.991, 0.985, 0.974], metalness: 1, roughness: 0.3, standIn: false, source: `${DB} "Silver"` },
  steel: { color: [0.669, 0.639, 0.598], metalness: 1, roughness: 0.3, standIn: false, source: `${DB} "Stainless Steel"` },
  brass: { color: [0.91, 0.778, 0.423], metalness: 1, roughness: 0.3, standIn: false, source: `${DB} "Brass"` },
  // The database counts silicon with the metals (metalness 1); its roughness, like every roughness, isn't measured.
  silicon: { color: [0.345, 0.369, 0.426], metalness: 1, roughness: 0.25, standIn: false, source: `${DB} "Silicon"` },
  // Gold's red is above 1 in linear sRGB: as measured.
  gold: { color: [1.059, 0.773, 0.307], metalness: 1, roughness: 0.3, standIn: false, source: `${DB} "Gold"` },
  // A capacitor's foils: aluminium etched until it's dull (its maker's notes say rough, 30 to 100 times the area of
  // flat foil). The measured metal's colour; and a roughness set high, so it doesn't mirror what's round it as
  // polished aluminium does. Like every roughness here it isn't measured, and this one is plainly a guess.
  etchedFoil: { color: [0.916, 0.923, 0.924], metalness: 1, roughness: 0.8, standIn: true, source: `${DB} "Aluminum", drawn dull for etched foil: how dull is a stand-in` },
  // Tin isn't in any database; zinc is the nearest pale grey metal measured.
  tin: { color: [0.808, 0.844, 0.865], metalness: 1, roughness: 0.25, standIn: true, source: `${DB} "Zinc", for tin` },
  // Phosphor bronze isn't either; brass is the nearest measured copper alloy.
  bronze: { color: [0.91, 0.778, 0.423], metalness: 1, roughness: 0.3, standIn: true, source: `${DB} "Brass", for phosphor bronze` },
  blackBody: { color: '#262525', metalness: 0, roughness: 0.55, standIn: true, source: 'KiCad 3D colours, "black body"' },
  whiteBody: { color: '#e4e3cf', metalness: 0, roughness: 0.55, standIn: true, source: 'KiCad 3D colours, "white body"' },
  greyBody: { color: '#464646', metalness: 0, roughness: 0.55, standIn: true, source: 'KiCad 3D colours, "dark grey body"' },
  lightPlastic: { color: '#b0a998', metalness: 0, roughness: 0.5, standIn: true, source: 'KiCad 3D colours, "light brown label"' },
  // The TT gear motor's case: the colour Adafruit's own model of it gives, kept inside the 30–240 range.
  yellowBody: { color: '#f0e23c', metalness: 0, roughness: 0.55, standIn: true, source: 'Adafruit’s model of its TT motor, the case’s colour' },
  // An AA cell's label: no maker's colours, a plain grey light enough to tell the cells from their black holder.
  greyLabel: { color: '#8a8d91', metalness: 0, roughness: 0.45, standIn: true, source: 'an illustration: a cell’s label, in no maker’s colours' },
  // The SG90's case: it's "the blue servo", and no more is published of its colour than its picture.
  blueBody: { color: '#2f62b0', metalness: 0, roughness: 0.4, standIn: true, source: 'an illustration: the SG90’s blue case, by eye from TowerPro’s picture' },
  // A carbon film resistor's coat: the datasheet only says "tan color lacquer".
  tanLacquer: { color: '#e1b57e', metalness: 0, roughness: 0.5, standIn: true, source: 'KiCad 3D colours, "light brown body"' },
  // A red LED's tinted epoxy, unlit. KiCad's red is 179, 25, 13: its green and blue are raised to stay inside 30–240.
  redEpoxy: { color: '#b31e1e', metalness: 0, roughness: 0.35, standIn: true, source: 'KiCad’s model of a 5 mm red LED, its colour' },
  rubber: { color: [0.023, 0.023, 0.023], metalness: 0, roughness: 0.7, standIn: true, source: `${DB} "Tire", for rubber` },
  carbon: { color: [0.02, 0.02, 0.02], metalness: 0, roughness: 1, standIn: true, source: `${DB} "Charcoal", for carbon` },
  paper: { color: '#cdbf9f', metalness: 0, roughness: 0.85, standIn: true, source: 'an illustration: no paper is measured' },
  phenolic: { color: '#6e4b2c', metalness: 0, roughness: 0.75, standIn: true, source: 'an illustration: no board material is measured' },
  greenMask: { color: '#003700', metalness: 0, roughness: 0.45, standIn: true, source: 'Pololu’s 3D model of its TB6612FNG carrier, the board’s colour' },
  blueMask: { color: '#1d5fc4', metalness: 0, roughness: 0.45, standIn: true, source: 'an illustration: Adafruit’s blue, by eye from its photo of the board; this blue isn’t measured' },
  redMask: { color: '#a4161e', metalness: 0, roughness: 0.45, standIn: true, source: 'an illustration: SparkFun’s boards are red; this red isn’t measured' },
  ceramic: { color: '#ff9d36', metalness: 0, roughness: 0.6, standIn: true, source: 'Pololu’s 3D model of its TB6612FNG carrier, its capacitors’ colour' },
  // An alkaline cell's anode is zinc powder in a gel, which nothing measures: a grey to tell it from the cathode.
  zincGel: { color: '#9aa0a6', metalness: 0, roughness: 0.8, standIn: true, source: 'an illustration: zinc powder in gel, in no measured colour' },
  // What an LED's chip looks like isn't measured or printed: a colour to tell it from the metal it sits on.
  ledChip: { color: '#d98a2b', metalness: 0, roughness: 0.4, standIn: true, source: 'an illustration: an LED’s chip, in no measured colour' },
  // N and P silicon look alike: these only tell a transistor's layers apart.
  nSilicon: { color: '#5d7fa3', metalness: 0, roughness: 0.6, standIn: true, source: 'an illustration: N-type silicon, coloured to tell it from P' },
  pSilicon: { color: '#b08a5e', metalness: 0, roughness: 0.6, standIn: true, source: 'an illustration: P-type silicon, coloured to tell it from N' },
} as const satisfies Record<string, Finish>;

export type FinishName = keyof typeof FINISHES;

/** A material for a finish: one per piece, so a piece can be lit up on its own. */
export function materialFor(name: FinishName, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const finish: Finish = FINISHES[name];
  const color = new THREE.Color();
  if (typeof finish.color === 'string') color.set(finish.color);
  else color.setRGB(...finish.color, THREE.LinearSRGBColorSpace);
  return new THREE.MeshStandardMaterial({ color, metalness: finish.metalness, roughness: finish.roughness, ...extra });
}
