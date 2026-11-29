import type * as THREE from 'three';
import { box } from '../core/geometry';
import { materialFor, type FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { EG1218, INSIDE, SHAPE } from './eg1218';
import { SWITCH_PIECES, type SwitchPiece } from './pieces';

/**
 * The slide switch as three.js meshes (docs/3d.md), one group per piece, built from E-Switch's EG1218 drawing
 * (eg1218.ts). Its three terminals are in a row along x, terminal 1 (side A) at the origin; its slider slides along x.
 */
export interface Switch3d extends Model3d<SwitchPiece> {
  /** Slides it to one side or the other. */
  setSide(side: 'a' | 'b'): void;
  /** The slider's own mesh, which moves. */
  readonly knob: THREE.Mesh;
  /** The bridge's mesh, which the slider carries. */
  readonly bridge: THREE.Mesh;
}

/**
 * What each piece is made of (docs/3d.md §4): the terminals' silver plate and the black slider are the drawing's; the
 * body's finish is a stand-in, light enough to be seen on a dark table (the drawing names no material for it).
 */
const MADE_OF: Readonly<Record<SwitchPiece, FinishName>> = {
  housing: 'steel',
  slider: 'blackBody',
  terminalA: 'silver',
  common: 'silver',
  terminalB: 'silver',
  bridge: 'silver',
};

export function buildSwitch(): Switch3d {
  // Taken apart: the slider lifts out of the top, and the bridge after it; the terminals stay in the base.
  const lift: Record<SwitchPiece, number> = { housing: 0, terminalA: 0, common: 0, terminalB: 0, bridge: 5, slider: 8 };
  const k = kit(SWITCH_PIECES, MADE_OF, lift);
  const { add, addInside } = k;
  const e = EG1218;
  const pitch = e.pitch.mm;
  /** The middle of the body: over the middle terminal. */
  const mid = pitch;

  // The body, on a base a little darker, with the slot the slider runs in drawn on its top.
  add('housing', box(e.long.mm, e.high.mm - SHAPE.base.mm, e.wide.mm, mid, (e.high.mm + SHAPE.base.mm) / 2, 0));
  add('housing', box(e.long.mm, SHAPE.base.mm, e.wide.mm, mid, SHAPE.base.mm / 2, 0), k.own(materialFor('blackBody')));
  add('housing', box(e.slider.mm + e.travel.mm, SHAPE.slot.mm, e.slider.mm, mid, e.high.mm + SHAPE.slot.mm / 2, 0), k.own(materialFor('blackBody')));

  // The slider: built in the middle of its slot, and moved half its travel to one side or the other.
  const tall = e.sliderHigh.mm + SHAPE.into.mm;
  const knob = add('slider', box(e.slider.mm, tall, e.slider.mm, mid, e.high.mm + e.sliderHigh.mm - tall / 2, 0));

  // The three terminals, down through the board and a little way up into the base.
  const long = e.below.mm + SHAPE.into.mm;
  const terminal = (x: number) => box(e.terminalWide.mm, long, e.terminalThick.mm, x, SHAPE.into.mm - long / 2, 0);
  add('terminalA', terminal(0));
  add('common', terminal(pitch));
  add('terminalB', terminal(2 * pitch));

  // What's in the body (eg1218.ts, INSIDE): the bridge, lying on the terminals' tops, and the slider's own stem
  // down to it, no wider than the slider. Both are built in the middle and slide with it.
  const i = INSIDE;
  const tops = SHAPE.into.mm;
  const bridge = addInside('bridge', box(i.bridge.mm, i.bridgeThick.mm, i.bridgeWide.mm, mid, tops + i.bridgeThick.mm / 2, 0));
  const stemFoot = tops + i.bridgeThick.mm;
  const stemHead = e.high.mm + e.sliderHigh.mm - tall;
  const stem = addInside('slider', box(e.slider.mm, stemHead - stemFoot, e.slider.mm, mid, (stemHead + stemFoot) / 2, 0));

  const anchors = {
    a: k.anchor('terminalA', 0, -e.below.mm - 1, 0),
    common: k.anchor('common', pitch, -e.below.mm - 1, 0),
    b: k.anchor('terminalB', 2 * pitch, -e.below.mm - 1, 0),
  };
  const pin = (id: string, name: string, x: number): PinDecl => ({ id, name, at: [x, 0, 0], direction: [0, -1, 0], widthMm: e.terminalWide.mm });
  const base = k.model([0, 0, 0], [pin('a', 'side A', 0), pin('common', 'common', pitch), pin('b', 'side B', 2 * pitch)], anchors);
  const setSide = (side: 'a' | 'b') => {
    const along = ((side === 'a' ? -1 : 1) * e.travel.mm) / 2;
    for (const sliding of [knob, stem, bridge]) sliding.position.x = along;
  };
  setSide('a');
  return { ...base, setSide, knob, bridge };
}
