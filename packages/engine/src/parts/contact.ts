import type { Node, Part, Readings, Stamp } from '../types';

/**
 * Contact: a fixed, small resistance between two nodes: a lead pressed into a breadboard's spring clip, or a run of a
 * stripboard's copper. It doesn't warm or wear; the resistance is whatever its maker (or its copper) says.
 */
export class Contact implements Part {
  constructor(
    readonly name: string,
    readonly a: Node,
    readonly b: Node,
    readonly ohms: number,
  ) {
    if (!(ohms > 0)) throw new RangeError(`${name}: a contact's resistance must be more than 0 Ω, not ${String(ohms)}`);
  }

  stamp(s: Stamp): void {
    s.conductance(this.a, this.b, 1 / this.ohms);
  }

  current(r: Readings): number {
    return r.across(this.a, this.b) / this.ohms;
  }
}
