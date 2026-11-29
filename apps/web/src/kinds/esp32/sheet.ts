import { AMS1117_33, DIODES_BAT760, ESP32_CHIP, ESP32_GPIO, THERMAL_VOLTAGE } from '@bench/engine';

/** The board's USB diode's forward drop at `amps`, from its fitted junction and series resistance. */
export const usbDiodeVolts = (amps: number) =>
  DIODES_BAT760.ideality * THERMAL_VOLTAGE * Math.log1p(amps / DIODES_BAT760.saturationAmps) + amps * DIODES_BAT760.seriesOhms;
import { field, type SpecSheet } from '../sheet';

/** The ESP32's pins: Espressif's DC characteristics, the numbers your pin model is written from. */
const ESP32_SHEET: SpecSheet = {
  maker: 'Espressif',
  model: 'ESP32-DevKitC V4',
  description:
    'A development board: the ESP32 chip on a WROOM-32E module. Its power comes in at 5 V, from USB through a diode or from a battery on its 5V pin, and an AMS1117 regulator makes the chip’s 3.3 V from it. Bench models its power and its pins.',
  document:
    'ESP32 Series Datasheet v5.3: Table 5-2 (supply), the power consumption table, and Table 5-3 (DC characteristics, at 3.3 V and 25 °C); ESP32 Technical Reference Manual v5.9 §9.3.5 (brownout); the DevKitC V4 schematic; AMS1117 and BAT760 datasheets',
  sections: [
    {
      title: 'Power in',
      fields: [
        field('Regulator holds', AMS1117_33.volts, 'V', 1, 'datasheet', 'AMS1117-3.3, typical: the 3V3 pin, while it has room.', 'VOUT'),
        field('Room it needs', AMS1117_33.dropout, 'V', 1, 'datasheet', 'Typical, at 0.8 A: below 3.3 + 1.1 = 4.4 V in, its output is its input less this. The sheet gives no other load, so Bench uses it at every load.', 'dropout'),
        field('Its own draw', AMS1117_33.quiescentAmps, 'mA', 1e-3, 'datasheet', 'Typical, at 4.8 V in: taken as a resistance, so it falls as its input does.', 'IQ'),
        field('Most on the 5V pin', AMS1117_33.maxInputVolts, 'V', 1, 'datasheet', 'The regulator’s absolute maximum. Bench warns past it.'),
        field('USB diode, at 100 mA', usbDiodeVolts(0.1), 'V', 1, 'fitted', 'BAT760 Schottky: so a battery on the 5V pin can’t push into the computer. It costs USB about 0.3 V. Fitted through its datasheet’s 245, 320 and 495 mV (typical) at 10 mA, 100 mA and 1 A.', 'VF'),
      ],
    },
    {
      title: 'The chip',
      fields: [
        field('Supply', ESP32_GPIO.supplyVolts, 'V', 1, 'datasheet', 'Typical; from the regulator.', 'VDD'),
        field('Draws, running', ESP32_CHIP.runningAmps, 'mA', 1e-3, 'datasheet', 'The top of 30 to 68 mA for both cores at 240 MHz with the radio off. Taken as the resistance that draws it at 3.3 V, so it falls as the supply sags.'),
        field('Resets below', ESP32_CHIP.brownoutVolts, 'V', 1, 'datasheet', 'The brownout detector’s level 0, what Arduino and ESP-IDF set: below it the chip stops and holds still until its supply is back.'),
        field('Starting up again', ESP32_CHIP.bootSeconds, 's', 1, 'estimate', 'From its supply coming back to your setup(): Espressif doesn’t publish it, so this is Bench’s estimate.'),
      ],
    },
    {
      title: 'Reading a pin',
      fields: [
        field('HIGH at or above', ESP32_GPIO.highAbove, 'V', 1, 'datasheet', '0.75 × VDD.', 'VIH'),
        field(
          'LOW at or below',
          ESP32_GPIO.lowBelow,
          'V',
          1,
          'datasheet',
          '0.25 × VDD. Between the two a real chip could read either; Bench reads the nearer side, and the Serial Monitor says so.',
          'VIL',
        ),
        field(
          'Leak, at most',
          ESP32_GPIO.leakAmps,
          'nA',
          1e-9,
          'datasheet',
          'In or out of a pin that’s reading. Through a big enough resistance, even this much can move the pin anywhere: it floats.',
          'IIH, IIL',
        ),
        field('Pull-up and pull-down', ESP32_GPIO.pullOhms, 'kΩ', 1e3, 'datasheet', 'Typical: what INPUT_PULLUP and INPUT_PULLDOWN switch in.', 'RPU, RPD'),
      ],
    },
    {
      title: 'Driving a pin (OUTPUT)',
      fields: [
        field(
          'Current out, driving HIGH',
          ESP32_GPIO.sourceAmps,
          'mA',
          1e-3,
          'datasheet',
          'Typical, with the pin still at 2.64 V or above, at the maximum drive strength: less, down to about 29 mA each, with more pins sourcing at once. Bench warns past it.',
          'IOH',
        ),
        field('Current in, driving LOW', ESP32_GPIO.sinkAmps, 'mA', 1e-3, 'datasheet', 'Typical, with the pin at 0.495 V, at the maximum drive strength. Bench warns past it.', 'IOL'),
        field('Driving HIGH, as a resistance', ESP32_GPIO.highOhms, 'Ω', 1, 'worked-out', '(3.3 − 2.64) V ÷ 40 mA: the drop at the typical current.'),
        field('Driving LOW, as a resistance', ESP32_GPIO.lowOhms, 'Ω', 1, 'worked-out', '0.495 V ÷ 28 mA.'),
      ],
    },
    {
      title: 'Limits (warned, not simulated)',
      fields: [
        field('Most on a pin', ESP32_GPIO.maxVolts, 'V', 1, 'datasheet', 'VDD + 0.3 V, the top of VIH; and no lower than −0.3 V, the bottom of VIL.'),
      ],
    },
  ],
};

export { ESP32_SHEET };
