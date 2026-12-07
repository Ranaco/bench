/**
 * The groups parts are found under, in the parts box and the Add part picker: a few, in plain words, so there's
 * something to browse when you don't know what a part is called (and search for when you do).
 */
export type PartGroup = 'power' | 'passive' | 'controls' | 'output' | 'chips' | 'boards';

export const GROUPS: readonly { readonly id: PartGroup; readonly title: string }[] = [
  { id: 'power', title: 'Power' },
  { id: 'passive', title: 'Passive' },
  { id: 'controls', title: 'Switches & controls' },
  { id: 'output', title: 'Light & motion' },
  { id: 'chips', title: 'Chips & brains' },
  { id: 'boards', title: 'Circuit boards' },
];
