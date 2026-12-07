/**
 * Finding a part by what you'd call it. A search looks at each part's name, the plain words people use for it
 * ("light" for an LED, "pot" for a knob: two people pick the same word for a thing less than a fifth of the time,
 * Furnas et al. 1987), the group it's in, and the values it comes in: "1k" is a resistor already set to 1 kΩ, "9v" a
 * 9 V battery. Every word typed has to match (a search for two words narrows, it never widens).
 */
import { CAPACITOR_VALUES } from '../kinds/capacitor/model';
import type { Props } from '../kinds/kind';
import { MOTOR_MODELS } from '../kinds/motor/model';
import { RESISTOR_VALUES } from '../kinds/resistor/model';
import { formatSI } from '../format';
import { SUPPLIES } from '../kit';
import type { PartKind } from './board';
import { CATALOG } from './catalog';

/** A part to add: its kind, and the settings it comes with. */
export interface PartChoice {
  readonly kind: PartKind;
  /** Its settings: the kind's own defaults, or with a value already chosen when the search named one ("1k"). */
  readonly props: Props;
  /** What it's called: "Resistor", or "Resistor, 1 kΩ". */
  readonly title: string;
  /** The value it comes with, in words ("1 kΩ"), when the search chose one. */
  readonly value?: string;
}

type Unit = 'ohm' | 'uf' | 'v';

/** One of the values a kind comes in, and what a search can call it by. */
interface Variant {
  readonly props: Props;
  /** The value, in words: "1 kΩ", "9 V battery". */
  readonly value: string;
  /** Its size, for a number typed in a search ("1k", "470uf", "6v"). */
  readonly amount?: { readonly number: number; readonly unit: Unit };
  /** Words it's found by besides its size ("tt", "worn", "usb"). */
  readonly words: readonly string[];
}

/** A resistor's value in words: 1000 → "1 kΩ". */
export const ohmsText = (ohms: number) => formatSI(ohms, 'Ω', { trim: true });

/** A supply in words, its voltage once: "9 V battery", "4 × AA, 6 V". */
const supplyText = (label: string, detail: string) => (detail.includes(label) ? detail : `${detail}, ${label}`);

const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z0-9.]+/)
    .filter((word) => word !== '');

/** The values a kind comes in, where there's a choice to make before it's placed. */
function variantsOf(kind: PartKind): readonly Variant[] {
  switch (kind) {
    case 'resistor':
      return RESISTOR_VALUES.map((ohms) => ({ props: { ohms }, value: ohmsText(ohms), amount: { number: ohms, unit: 'ohm' }, words: [] }));
    case 'capacitor':
      return CAPACITOR_VALUES.map((uf) => ({ props: { uf }, value: `${String(uf)} µF`, amount: { number: uf, unit: 'uf' }, words: [] }));
    case 'battery':
      return SUPPLIES.map((supply) => ({
        props: { supply: supply.id },
        value: supplyText(supply.label, supply.detail),
        amount: { number: Number.parseFloat(supply.label), unit: 'v' },
        words: [...wordsOf(supply.detail), supply.id],
      }));
    case 'motor':
      return MOTOR_MODELS.map((model) => ({ props: { model: model.id }, value: model.label, words: [...wordsOf(model.label), ...wordsOf(model.detail), model.id] }));
    default:
      return [];
  }
}

/** The value a part's settings give it, in words ("1 kΩ", "TT gear motor"), or undefined for a kind with no choice. */
export function valueText(kind: PartKind, props: Props): string | undefined {
  const variants = variantsOf(kind);
  const key = Object.keys(variants.at(0)?.props ?? {}).at(0);
  if (key === undefined) return undefined;
  const value = props[key] ?? CATALOG[kind].defaults[key];
  return variants.find((variant) => variant.props[key] === value)?.value;
}

const MULTIPLIERS: Readonly<Record<string, number>> = { k: 1e3, m: 1e6 };
const UNITS: Readonly<Record<string, Unit>> = { 'ω': 'ohm', ohm: 'ohm', ohms: 'ohm', r: 'ohm', uf: 'uf', 'µf': 'uf', 'μf': 'uf', v: 'v' };

/**
 * A word typed as a size: "470", "1k", "4.7k", "2k2" (the way a value's printed on a drawing), "100uf", "9v".
 * Undefined if it isn't one.
 */
export function amountOf(word: string): { readonly number: number; readonly unit: Unit | undefined } | undefined {
  const match = /^(\d+(?:\.\d+)?)(k|m)?(\d+)?(ω|ohms?|r|uf|µf|μf|v)?$/.exec(word);
  if (!match) return undefined;
  // The optional parts may not be there: read as such.
  const parts: readonly (string | undefined)[] = match;
  const [, whole = '', prefix, rest, unit] = parts;
  // "2k2" is 2.2 k: the multiplier stands where the decimal point would be.
  if (rest !== undefined && (prefix === undefined || whole.includes('.'))) return undefined;
  const number = Number.parseFloat(rest === undefined ? whole : `${whole}.${rest}`) * (prefix === undefined ? 1 : MULTIPLIERS[prefix]);
  // A prefix only makes sense for ohms here (a "1m" capacitor or a "1kv" battery isn't on offer).
  const unitOf = unit === undefined ? undefined : UNITS[unit];
  if (prefix !== undefined && unitOf !== undefined && unitOf !== 'ohm') return undefined;
  return { number, unit: unitOf ?? (prefix === undefined ? undefined : 'ohm') };
}

const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));

/**
 * How well one typed word fits a list of words: whole word 3, the start of one 2, inside one 1, none 0. A number
 * fits only as a value (amountOf), never as the start of a word: "9" isn't "9v".
 */
function fit(term: string, words: readonly string[]): number {
  if (amountOf(term) !== undefined) return 0;
  if (words.includes(term)) return 3;
  if (words.some((word) => word.startsWith(term))) return 2;
  if (term.length >= 3 && words.some((word) => word.includes(term))) return 1;
  return 0;
}

/**
 * Everything a kind is found by, in single words: its name, its tile's and the words it's known by. Not its group's:
 * "brain" should find the ESP32, not every part in "Chips & brains" (the groups are there to browse instead).
 */
function kindWords(kind: PartKind): string[] {
  const model = CATALOG[kind];
  const aliases = model.aliases ?? [];
  return [...wordsOf(model.name), ...wordsOf(model.tile ?? ''), ...aliases.flatMap(wordsOf), ...aliases.map((alias) => alias.toLowerCase())];
}

/** The words a search is made of, lower case, with a value's unit kept to its number ("1 k" is "1k"). */
export function termsOf(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/(\d)\s+(k|m|ω|ohms?|uf|µf|μf|v)\b/g, '$1$2')
    .split(/[\s,]+/)
    .filter((term) => term !== '');
}

/**
 * The parts a search finds among `kinds`, best first. A kind is found by its words; one of the values it comes in by
 * its size or its own words too, and then it's offered with that value already set. Empty for an empty search.
 */
export function searchParts(query: string, kinds: readonly PartKind[]): PartChoice[] {
  const terms = termsOf(query);
  if (terms.length === 0) return [];
  const found: { choice: PartChoice; score: number; order: number }[] = [];
  kinds.forEach((kind, kindIndex) => {
    const model = CATALOG[kind];
    if (model.group === undefined) return;
    const words = kindWords(kind);
    // The kind as it comes: every word has to be one of its own.
    const plain = terms.map((term) => fit(term, words));
    if (plain.every((score) => score > 0)) {
      found.push({ choice: { kind, props: model.defaults, title: model.name }, score: plain.reduce((a, b) => a + b, 0), order: kindIndex * 100 });
    }
    // One of its values: every word is its own or the value's, and at least one is the value's.
    variantsOf(kind).forEach((variant, variantIndex) => {
      let own = 0;
      let total = 0;
      for (const term of terms) {
        const amount = amountOf(term);
        const sized = amount !== undefined && variant.amount !== undefined && (amount.unit === undefined || amount.unit === variant.amount.unit) && same(amount.number, variant.amount.number);
        // A bare number isn't a battery's voltage: "9" is more likely a part count or a pin than 9 V.
        const unitless = amount?.unit === undefined && variant.amount?.unit === 'v';
        const byValue = sized && !unitless ? 3 : fit(term, variant.words);
        const byKind = fit(term, words);
        if (byValue === 0 && byKind === 0) return;
        if (byValue > 0) own += 1;
        total += Math.max(byValue, byKind);
      }
      if (own === 0) return;
      const choice = { kind, props: { ...model.defaults, ...variant.props }, title: `${model.name}, ${variant.value}`, value: variant.value };
      found.push({ choice, score: total + 1, order: kindIndex * 100 + variantIndex + 1 });
    });
  });
  return found.sort((a, b) => b.score - a.score || a.order - b.order).map((one) => one.choice);
}
