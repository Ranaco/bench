import manifest from '../three/shells/manifest.json';

/**
 * The 3D models Bench reuses from others (docs/3d.md §1), for the Credits in Settings: generated from the shells'
 * manifest (written by tools/models/convert.js), so it lists exactly the files Bench ships, with where each came from.
 * Everything else in the 3D view is Bench's own, built from the parts' datasheets.
 */
export interface Credit {
  readonly id: string;
  /** What it is, in plain words. */
  readonly name: string;
  /** Where Bench uses it. */
  readonly usedFor: string;
  readonly library: string;
  /** The exact file, at the commit it was taken from. */
  readonly source: string;
  readonly commit: string;
  readonly licence: string;
  readonly licenceUrl: string;
  readonly copyright: string;
  readonly changes: string;
}

const LIBRARIES: Readonly<Partial<Record<string, { readonly name: string; readonly licenceUrl: string }>>> = {
  kicad: { name: 'KiCad 3D model library', licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' },
  adafruit: { name: 'Adafruit CAD Parts', licenceUrl: 'https://opensource.org/license/mit' },
};

const ABOUT: Readonly<Partial<Record<string, { readonly name: string; readonly usedFor: string }>>> = {
  'pinheader-1x08': { name: '1 × 8 pin header, 2.54 mm', usedFor: 'The motor driver’s two strips of pins.' },
  'resistor-axial': { name: 'Axial resistor (DIN0207)', usedFor: 'Not on the board yet: for the resistor’s model, to come.' },
  'motor-tt': { name: 'TT gear motor', usedFor: 'Not on the board yet: for the TT motor’s model, to come.' },
};

export const CREDITS: readonly Credit[] = manifest.map((shell) => ({
  id: shell.id,
  name: ABOUT[shell.id]?.name ?? shell.id,
  usedFor: ABOUT[shell.id]?.usedFor ?? '',
  library: LIBRARIES[shell.library]?.name ?? shell.library,
  source: shell.source,
  commit: shell.commit,
  licence: shell.licence,
  licenceUrl: LIBRARIES[shell.library]?.licenceUrl ?? '',
  copyright: shell.copyright,
  changes: shell.changes,
}));
