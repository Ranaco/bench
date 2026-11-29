/**
 * The heat map's colours: a thermal camera's false colours. From a milliwatt to ten watts the scale runs through the
 * rainbow the way those pictures do, light blue, cyan, green, yellow, orange, red, and pink at the top. The table
 * everything stands on is blue, the cool ground of such a picture. Whatever gives off less than a milliwatt
 * is cold, and dark: a navy, darker than the table, which is darker than every step of the scale. Nothing glows:
 * every part is a solid colour.
 *
 * It is read by hue. That is what makes it look like heat, and it is also its weakness: someone who can't tell red
 * from green can't read the middle of it, and brightness doesn't rise steadily along it. So colour never stands
 * alone: the key (heat/HeatLegend.tsx) is always there, with every listed part's name and its watts in plain text.
 * A test holds the scale to what a rainbow can promise: its hues run one way, and each step can be told from the next.
 *
 * The colours are this project's own; none is copied from a camera maker's palette.
 */
import { heatLevel } from '../sim/heat';

/**
 * The scale's stops, evenly spaced along it: 1 mW, 4.6 mW, 22 mW, 100 mW, 460 mW, 2.2 W, 10 W (the scale is by the
 * number of zeros, so each stop is about 4.6 times the one before).
 */
export const HEAT_RAMP = ['#3db4ff', '#12dfd0', '#25d552', '#f4e61e', '#ff8f1f', '#f2281f', '#ff52c9'] as const;

/** The table, looked at for heat: a blue, as the cool ground of a thermal camera's picture is. */
export const HEAT_TABLE = '#1c2cb4';

/** Cold: a model in 3D that gives off less than a milliwatt. Dark, against the table: colder is darker. */
export const HEAT_COLD = '#141a78';

/** The darkest a cold model's sides go (three/board/heatLook.ts draws a model in bands). */
export const HEAT_DEEP = '#070936';

/**
 * Cold, for something thin: a wire in 3D, a symbol's lines in 2D. Violet, lighter than the table: a thin line as
 * dark as a cold model would read as black, and a board is mostly wires.
 */
export const HEAT_COLD_LINE = '#6650e8';

/**
 * The board's quieter words (part names, pin names), looked at for heat: lighter than usual, because the table
 * under them is. Still greys: words are never in a colour of the scale.
 */
export const HEAT_WORDS = { muted: '#dcdce4', faint: '#b4b6cc' } as const;

/** How many steps the scale is drawn in. A part is drawn again only when its heat moves to another step. */
export const HEAT_STEPS = 24;

type Triple = readonly [number, number, number];

const toLinear = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
const fromLinear = (channel: number) => (channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055);

/** A colour as the eye weighs it (OKLab, Björn Ottosson's): how light, and two axes of hue. */
export function oklabOf(hex: string): Triple {
  const [r, g, b] = [1, 3, 5].map((at) => toLinear(parseInt(hex.slice(at, at + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function hexOf([L, a, b]: Triple): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return `#${rgb.map((channel) => Math.round(Math.min(1, Math.max(0, fromLinear(channel))) * 255).toString(16).padStart(2, '0')).join('')}`;
}

const STOPS = HEAT_RAMP.map(oklabOf);

/** A colour part way from one to another, as the eye sees it (a straight line in OKLab). */
const between = (a: Triple, b: Triple, share: number): string => hexOf([a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, a[2] + (b[2] - a[2]) * share]);

/** The colour at a place on the scale, 0 to 1: between two stops, part way from one to the other. */
export function heatColour(level: number): string {
  const along = Math.min(1, Math.max(0, level)) * (STOPS.length - 1);
  const from = Math.min(STOPS.length - 2, Math.floor(along));
  return between(STOPS[from], STOPS[from + 1], along - from);
}

/** Which step of the scale some watts fall on: 0 for nothing worth showing (under a milliwatt), up to HEAT_STEPS. */
export function heatStep(watts: number): number {
  const level = heatLevel(watts);
  return level === 0 ? 0 : Math.max(1, Math.ceil(level * HEAT_STEPS));
}

const COLOURS = Array.from({ length: HEAT_STEPS + 1 }, (_, step) => heatColour(step / HEAT_STEPS));

/** A step's colour: the scale's at that step, from 1 to HEAT_STEPS. (Step 0 is cold: HEAT_COLD.) */
export const stepColour = (step: number): string => COLOURS[Math.min(HEAT_STEPS, Math.max(1, Math.round(step)))];

/**
 * In 3D a model is drawn in bands (three/board/heatLook.ts): its top in its own colour, its sides a band or more
 * colder. These are all the bands there are, coldest first: a few shades from the deepest dark up to cold's (a cold
 * part's sides), then cold, then the scale's steps. Cold is band HEAT_COLD_BAND, and step n the nth after it.
 */
export const HEAT_COLD_BAND = 6;
export const HEAT_BANDS: readonly string[] = [
  ...Array.from({ length: HEAT_COLD_BAND }, (_, i) => between(oklabOf(HEAT_DEEP), oklabOf(HEAT_COLD), i / HEAT_COLD_BAND)),
  HEAT_COLD,
  ...COLOURS.slice(1),
];
