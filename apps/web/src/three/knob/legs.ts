import { GROUND, Potentiometer, type ModuleClasses } from '@bench/engine';
import type { CSSProperties } from 'react';
import { formatSI } from '../../format';

/** What the circuit says about the knob, when it's on the board and your model is written. */
export interface KnobLive {
  /** Volts from pin 1 to the wiper, and from the wiper to pin 3. */
  readonly volts: readonly [number, number];
  /** Amps out of the wiper. */
  readonly wiperAmps: number;
}

export const ohms = (value: number) => formatSI(value, 'Ω', { trim: true });
export const tinted = (color: string) => ({ '--tint': color }) as CSSProperties;

/** The two pieces of the track, by the knob's own legs() (written for you in its lesson, so this works before stamp is). */
export function legsAt(turn: number, potentiometer: ModuleClasses['potentiometer'] = Potentiometer): readonly [number, number] {
  return new potentiometer('3D', GROUND, GROUND, GROUND, turn).legs();
}
