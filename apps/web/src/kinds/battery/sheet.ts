import type { Props } from '../kind';
import { SUPPLIES, type Supply } from '../../kit';
import { field, type Source, type SpecSheet } from '../sheet';
import { supplyFor } from './model';

/** What an AA pack is in the 3D view: the same for two cells or four, new or worn. */
const AA_IN_3D =
  'In 3D the cells are the size Energizer’s E91 datasheet prints (14.1 mm across, 50 mm long with the nub). The holder they lie in, its metal strips and its two terminals are drawn: Bench’s packs name no holder.';

/** What the USB supply is in the 3D view. */
const USB_IN_3D =
  'In 3D it’s the end of a USB cable: a Micro-B plug the sizes the Micro-USB specification prints (shell 6.85 × 1.8 mm), and the two power wires Bench wires it by, red for + and black for −, bared out of the cable. The cable, the moulding’s length and the wires are drawn.';

function sheetOf(supply: Supply): SpecSheet {
  const sheet = (maker: string, model: string, description: string, document: string, volts: readonly [Source, string], ohms: readonly [Source, string]): SpecSheet => ({
    maker,
    model,
    description,
    document,
    ...(supply.id === 'aa' || supply.id === '4aa' || supply.id === '4aa-worn' ? { in3d: AA_IN_3D } : supply.id === 'usb' ? { in3d: USB_IN_3D } : {}),
    sections: [
      {
        title: 'Electrical',
        fields: [
          field('Voltage with nothing connected', supply.volts, 'V', 1, volts[0], volts[1], 'V'),
          field('Resistance inside it', supply.ohms, 'Ω', 1, ohms[0], ohms[1], 'R'),
        ],
      },
    ],
  });
  switch (supply.id) {
    case 'aa':
      return sheet(
        'Energizer',
        'E91 × 2',
        'Two AA alkaline cells in series, fresh',
        'E91 datasheet (EBC-1102Q)',
        ['datasheet', '1.5 V a cell, where its light-load test curves start; two cells in series.'],
        ['datasheet', '“150 to 300 milliohms (fresh)” a cell: the middle of that range, twice.'],
      );
    case '4aa':
      return sheet(
        'Energizer',
        'E91 × 4',
        'Four AA alkaline cells in series, fresh: what a robot kit’s battery holder takes',
        'E91 datasheet (EBC-1102Q)',
        ['datasheet', '1.5 V a cell, where its light-load test curves start; four cells in series.'],
        ['datasheet', '“150 to 300 milliohms (fresh)” a cell: the middle of that range, four times.'],
      );
    case '4aa-worn':
      return sheet(
        'Energizer',
        'AA × 4, worn',
        'Four AA alkaline cells well into their life, about three quarters of the way to flat',
        'Energizer Alkaline Handbook, fig. 10 (internal resistance as an AA discharges at 50 mA)',
        ['estimate', 'About 1.2 V a cell some 40 hours into the handbook’s 50 mA test: read off its curve.'],
        ['estimate', 'About 0.5 Ω a cell by then, up from about 0.13 Ω fresh: read off the same curve. A worn cell’s resistance is what pulls it down under a load.'],
      );
    case 'usb':
      return sheet(
        'USB',
        'USB port + cable',
        '5 V from a USB port, through a 1 m cable',
        'The USB standard, and wire maths for the cable',
        ['standard', 'The USB standard’s supply voltage.'],
        [
          'worked-out',
          'The cable’s 28 AWG copper power and ground wires, 1 m each: copper’s resistivity (IEC 60028) × length ÷ cross-section (ASTM B258). The port’s own small output resistance isn’t included.',
        ],
      );
    default:
      return sheet(
        'Energizer',
        '522',
        '9 V alkaline battery, fresh',
        'Engineering data sheet EBC-1108E',
        ['worked-out', 'Its fresh 9.3 V under light loads, plus the little those loads cost inside it.'],
        ['datasheet', 'Typical at 20 °C, fresh. Its chart rises to about 12 Ω as it goes flat.'],
      );
  }
}

const BATTERY_SHEETS = new Map(SUPPLIES.map((supply) => [supply.id, sheetOf(supply)]));

/** A battery's sheet: its supply's. */
export const batterySheet = (props: Props) => BATTERY_SHEETS.get(supplyFor(props.supply).id);
