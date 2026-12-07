/**
 * How heavy each thing on a car is, and where that figure comes from: a maker's sheet where there is one, Bench's
 * estimate where there isn't (said so). A car's weight decides how hard its tyres can push before they slip, and how
 * quickly its motors get it going.
 */
import type { PlacedPart } from '../builder/board';
import { boardThickness, type Placed } from '../layout/boards';
import { motorModelFor } from '../kinds/motor/model';

export interface Mass {
  readonly grams: number;
  /** Printed by its maker, or Bench's own estimate. */
  readonly source: 'datasheet' | 'estimate';
  readonly note: string;
}

/** Adafruit's thin white TT wheel (product 3763): "Product Weight: 31.5g". */
export const WHEEL_GRAMS = 31.5;

const of = (grams: number, source: Mass['source'], note: string): Mass => ({ grams, source, note });

/** Energizer's sheets: E91 (AA) "Typical weight 23.0 g", 522 (9 V) "Typical weight 45 g". */
const AA = 23;
const NINE_VOLT = 45;

/** A part's own weight, with its wheel if it has one. */
export function massOf(part: PlacedPart): Mass {
  switch (part.kind) {
    case 'motor': {
      const model = motorModelFor(part.props);
      const own = model.id === 'tt' ? of(30.6, 'datasheet', 'Adafruit 3777: “Weight: 30.6g”.') : of(13, 'datasheet', 'Faulhaber 1516 SR: “Mass 13 g”.');
      return hasWheel(part) ? of(own.grams + WHEEL_GRAMS, own.source, `${own.note} Its wheel, Adafruit 3763: “Product Weight: 31.5g”.`) : own;
    }
    case 'servo':
      return of(9, 'datasheet', 'TowerPro SG90: “Weight: 9g”.');
    case 'axle':
      return of(2 * WHEEL_GRAMS + 12, 'estimate', 'Its two wheels (Adafruit 3763, 31.5 g each), and 12 g for its beam, knuckles and tie rod: Bench’s estimate.');
    case 'battery':
      switch (part.props.supply) {
        case 'aa':
          return of(2 * AA + 8, 'estimate', 'Two AAs (Energizer E91, 23.0 g each) and 8 g of holder: the holder is Bench’s estimate.');
        case '4aa':
        case '4aa-worn':
          return of(4 * AA + 15, 'estimate', 'Four AAs (Energizer E91, 23.0 g each) and 15 g of holder: the holder is Bench’s estimate.');
        case 'usb':
          return of(0, 'estimate', 'USB power comes down a cable: nothing on the car.');
        default:
          return of(NINE_VOLT, 'datasheet', 'Energizer 522: “Typical weight 45 g”.');
      }
    case 'powerbank':
      return of(75, 'estimate', 'An 18650 cell and its case: Bench’s estimate.');
    case 'esp32':
      return of(10, 'estimate', 'An ESP32-DevKitC: Espressif publishes no weight; Bench’s estimate.');
    case 'driver':
      return of(1.5, 'estimate', 'Pololu’s TB6612FNG carrier: a small board; Bench’s estimate.');
    case 'knob':
      return of(5, 'estimate', 'A 10 kΩ panel knob: Bench’s estimate.');
    case 'usbcplug':
      return of(10, 'estimate', 'A plug and its leads: Bench’s estimate.');
    case 'ground':
    case 'junction':
    case 'hole':
      return of(0, 'estimate', 'Not a thing you can weigh.');
    default:
      return of(0.5, 'estimate', 'A small part: half a gram, Bench’s estimate.');
  }
}

/** Whether a motor has a wheel on its shaft. */
export const hasWheel = (part: PlacedPart) => part.kind === 'motor' && part.props.wheel === WHEEL_ID && motorModelFor(part.props).id === 'tt';

/** The one wheel Bench has, for a TT motor's shaft: Adafruit's 3763. */
export const WHEEL_ID = 'adafruit-3763';

/**
 * A board's own weight, from how big it is. A chassis: acrylic, 1.19 g/cm³ (the figure acrylic sheet's makers give:
 * Röhm's PLEXIGLAS). A perfboard, a stripboard or a PCB: FR-4 glass-epoxy, about 1.85 g/cm³ (Bench's estimate, from
 * the usual range). A breadboard: Bench's estimate from its size, its plastic hollow under its strips.
 */
export function boardMass(board: Placed): Mass {
  const area = board.width * board.height;
  switch (board.kind) {
    case 'chassis':
      return of((area * boardThickness(board) * 1.19) / 1000, 'estimate', `A ${String(boardThickness(board))} mm acrylic plate, 1.19 g/cm³ (Röhm’s PLEXIGLAS).`);
    case 'breadboard':
      return of(area * 0.006, 'estimate', 'Bench’s estimate from its size: 6 g for every 1000 mm².');
    default:
      return of((area * boardThickness(board) * 1.85) / 1000, 'estimate', `A ${String(boardThickness(board))} mm glass-epoxy board, about 1.85 g/cm³: Bench’s estimate.`);
  }
}
