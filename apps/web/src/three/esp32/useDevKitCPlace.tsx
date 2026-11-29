import type { PlaceLabel, UsePlaceExtras } from '../board/focusExtras';
import { activePins, besidePin, pinsNow } from './pinLabels';
import type { DkPiece } from './pieces';

/**
 * An ESP32 board in focus, on the board: the pins your program has set up are named where they stand, each with
 * what it's doing now (driving HIGH, reading LOW), and so are its USB socket, 3V3 and GND; the card for its chip,
 * can or module lists them.
 *
 * A pin's label is beside it, off the edge of the board on the pin's own side: its tip, where its own view hangs
 * the label, is under the table here.
 */
export const useDevKitCPlace: UsePlaceExtras = ({ model, reading, piece, hidden }) => {
  const chip = reading?.written ? reading.chip : undefined;
  // As the Inspector reads them while a program runs: steadied, as a meter would, not pin by pin as they switch.
  const live = chip && { pins: chip.readout?.pins ?? chip.pins, supplyAmps: chip.readout?.supplyAmps ?? chip.supplyAmps };
  const active = activePins(live, (id) => Object.hasOwn(model.anchors, id));

  const labels: PlaceLabel[] = [];
  if (!hidden.has('usb')) labels.push({ key: 'usb', anchor: 'usb', text: 'USB' });
  if (!hidden.has('frontHeader')) {
    labels.push({ key: 'v3', anchor: besidePin('v3'), text: '3V3', beside: 'v3' });
    labels.push({ key: 'gnd', anchor: besidePin('gnd'), text: 'GND', beside: 'gnd' });
  }
  for (const pin of active) labels.push({ key: pin.id, anchor: besidePin(pin.id), text: `GPIO${String(pin.gpio)} · ${pin.state}`, beside: pin.id });

  const selected = piece as DkPiece | undefined;
  return {
    labels,
    cardExtra: live && (selected === 'chip' || selected === 'can' || selected === 'module') && <p className="viewer-live">{pinsNow(active)}</p>,
  };
};
