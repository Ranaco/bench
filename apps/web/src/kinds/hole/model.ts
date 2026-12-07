import { Junction } from '@bench/engine';
import { defineKind } from '../kind';

/**
 * A wire's end in a circuit board's hole: a point, like a junction, sitting in the hole (`onBoard` is the board,
 * `hole` which hole). It never comes from the parts box: a wire dropped on a hole makes one, and it goes when its
 * wires do. What joins it to the rest of the hole's strip is the board's (sim/boardCopper.ts).
 */
export const hole = defineKind<Junction>({
  kind: 'hole',
  name: 'Hole',
  blurb: 'A hole in a circuit board with a wire in it',
  pins: [{ id: 'pin', x: 0, y: 0, name: 'hole' }],
  box: { x: -3, y: -3, width: 6, height: 6 },
  defaults: { hole: '' },
  // Wiring, not a part with code of its own.
  modules: [],
  create: (label, nodes) => new Junction(label, nodes.pin),
});
