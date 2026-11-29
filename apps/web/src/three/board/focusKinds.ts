import type { PartKind } from '../../builder/board';
import { useCapacitorPlace } from '../capacitor/useCapacitorPlace';
import { useDevKitCPlace } from '../esp32/useDevKitCPlace';
import { useKnobPlace } from '../knob/useKnobPlace';
import { useTransistorPlace } from '../transistor/useTransistorPlace';
import type { UsePlaceExtras } from './focusExtras';

/**
 * What each kind adds to a part in focus, of its own (focusExtras.ts). A kind left out is taken apart and gone
 * through piece by piece like any other, and no more.
 */
export const PLACE_EXTRAS: Partial<Readonly<Record<PartKind, UsePlaceExtras>>> = {
  knob: useKnobPlace,
  capacitor: useCapacitorPlace,
  transistor: useTransistorPlace,
  esp32: useDevKitCPlace,
};
