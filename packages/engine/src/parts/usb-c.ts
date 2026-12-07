import type { Branch, Node, Part, Readings, Stamp } from '../types';
import { USB_CABLE_OHMS, USB_VOLTS } from './esp32';

/**
 * USB Type-C power, as a charger or a power bank gives it: from its port, through the cable's VBUS, GND and CC wires,
 * to the socket on a board. A USB-C port doesn't put 5 V on VBUS just because a cable's in it. It pulls its CC wire
 * up (Rp), and watches it: only when something on the far end pulls it down through Rd, a sink asking for power, does
 * it turn VBUS on. A board with a USB-C socket and nothing on CC (no Rd) gets nothing from a USB-C charger: the classic
 * first mistake.
 *
 *   Rp: 56 kΩ to 5 V, what a port giving "Default USB Power" pulls CC up with (the pull-up Chromium's notes on USB-C
 *     give for it; TI's TUSB320 does the same with an 80 µA current source, SLLSEN9F §6.5).
 *   Rd, on the board: 5.1 kΩ (TUSB320, SLLSEN9F §6.5: 4.6 to 5.6 kΩ). With Rp it holds CC at about 0.42 V.
 *   attachBelow: under 1.6 V on CC, a sink's attached (TUSB320's VTH_DFP_CC_USB, for a port advertising default
 *     current: 1.51 to 1.64 V). Open, CC rises to the port's 5 V.
 *   raBelow: under 0.2 V, it isn't a sink asking: it's Ra (about 1 kΩ), the mark a cable with a chip in it (or an
 *     audio adapter) puts on CC, which a port doesn't give VBUS for. So CC tied straight to GND gets no power either:
 *     only Rd, between the two, does. (Linux's driver for the FUSB302 port chip tells Ra from Rd at 210 mV, its step
 *     nearest 0.2 V, and open from Rd at 1638 mV, for a port advertising default current: fusb302.c, ra_mda_value
 *     and rd_mda_value.)
 *   debounceSeconds: CC has to hold there for tCCDebounce before the port turns VBUS on: 100 to 200 ms (USB Type-C
 *     spec Table 4-31, as Zephyr's usbc_tc.h quotes it); Bench takes the least it may wait. Let go, VBUS goes off at
 *     once (the spec allows up to 650 ms, tVBUSOFF).
 *   VBUS: 5 V (USB_VOLTS) through the cable's copper (USB_CABLE_OHMS), as an ESP32 board's USB socket gets it. Off,
 *     the port's VBUS switch is open (offOhms, a gigohm: Bench's, as good as open) on a source at 0 V, so VBUS reads
 *     nothing and a board's own supply on VBUS isn't loaded by it. Its CC pull-up stays on whether VBUS is on or not.
 */
export const USB_C = {
  rpOhms: 56e3,
  rdOhms: 5.1e3,
  attachBelow: 1.6,
  raBelow: 0.2,
  debounceSeconds: 0.1,
  offOhms: 1e9,
} as const;

/**
 * A USB-C charger's port (or a power bank's), at the end of its cable: VBUS, GND and the one CC wire a cable carries.
 * VBUS stays off until CC's been pulled down through Rd for the debounce time; then it gives 5 V. Pulled lower than
 * Rd would (Ra, or a wire straight to GND), it stays off.
 */
export class UsbCSource implements Part {
  /** Whether it's seen a sink on CC for long enough, and turned VBUS on. */
  attached = false;
  private since: number | undefined;
  private branch = 0 as Branch;
  private out: Node | undefined;

  constructor(
    readonly name: string,
    readonly vbus: Node,
    readonly gnd: Node,
    readonly cc: Node,
    readonly volts: number = USB_VOLTS,
    readonly cableOhms: number = USB_CABLE_OHMS,
  ) {}

  // On or off, its equations keep their shape: what its VBUS source gives (5 V or 0) and how well its switch conducts
  // change, nothing else, so the solver goes on as it was.
  stamp(s: Stamp): void {
    const pull = s.internal('pull');
    s.voltageSource(pull, this.gnd, this.volts);
    s.conductance(pull, this.cc, 1 / USB_C.rpOhms);
    const out = s.internal('out');
    this.out = out;
    this.branch = s.voltageSource(out, this.gnd, this.attached ? this.volts : 0);
    s.conductance(out, this.vbus, 1 / this.ohms());
  }

  /** From its source to VBUS: the cable, or the open switch. */
  private ohms(): number {
    return this.attached ? this.cableOhms : USB_C.offOhms;
  }

  /** Amps out along VBUS. */
  current(r: Readings): number {
    if (this.out === undefined) return r.branchCurrent(this.branch);
    return r.across(this.out, this.vbus) / this.ohms();
  }

  /** CC watched after every step: held where Rd holds it for the debounce time, VBUS on; anywhere else, off. */
  settle(r: Readings): void {
    const cc = r.across(this.cc, this.gnd);
    if (cc >= USB_C.raBelow && cc < USB_C.attachBelow) {
      this.since ??= r.time;
      if (!this.attached && r.time - this.since >= USB_C.debounceSeconds - 1e-9) this.attached = true;
    } else {
      this.since = undefined;
      this.attached = false;
    }
  }
}

/**
 * A USB-C socket on a board, power only: its two VBUS pins, its two GND pins, and CC1 and CC2. A plug's own VBUS pins
 * are one, and its GND pins: in a socket with a plug in, each pair is joined through it (taken as nothing, as a
 * breadboard's clip is). CC1 and CC2 are apart: a plug's one CC pin meets one or the other, as it's put in either way
 * up, which is why a board puts Rd on both.
 */
export class UsbCReceptacle implements Part {
  constructor(
    readonly name: string,
    readonly vbus: Node,
    readonly vbus2: Node,
    readonly gnd: Node,
    readonly gnd2: Node,
    readonly cc1: Node,
    readonly cc2: Node,
  ) {}

  stamp(s: Stamp): void {
    s.conductance(this.vbus, this.vbus2, 1 / JOINED_OHMS);
    s.conductance(this.gnd, this.gnd2, 1 / JOINED_OHMS);
  }

  /** Amps from one VBUS pin to the other. */
  current(r: Readings): number {
    return r.across(this.vbus, this.vbus2) / JOINED_OHMS;
  }
}

/** Two of a socket's pins joined through the plug in it, Ω: taken as nothing (but not zero, for the solver). */
const JOINED_OHMS = 0.145e-3;

/**
 * What a USB board may be given on VBUS: 4.75 to 5.5 V at the connector, as USB 2.0 and 3.1 hold it (TI's TPS25810-Q1
 * datasheet, SLVSD95, power supply recommendations). Over it, a board made for USB's 5 V is being over-volted.
 */
export const USB_VBUS = { min: 4.75, max: 5.5 } as const;

/**
 * A USB-C plug on two bare wires: VBUS (red) and GND (black) to wire any supply to, and the plug's CC pulled up to
 * VBUS through 56 kΩ, as a plain cable's plug is (a USB-A to USB-C cable's: Rp, USB_C.rpOhms). So a USB-C board's Rd
 * sees a source on CC; and whatever is wired to the red and black wires is what reaches the board's VBUS and GND: no
 * converter, no switch. A 9 V battery on it puts 9 V on a board made for 5.
 */
export class UsbCPlugLead implements Part {
  constructor(
    readonly name: string,
    readonly vbus: Node,
    readonly gnd: Node,
    readonly cc: Node,
  ) {}

  stamp(s: Stamp): void {
    s.conductance(this.vbus, this.cc, 1 / USB_C.rpOhms);
  }

  /** Amps from VBUS out along CC, through the pull-up. */
  current(r: Readings): number {
    return r.across(this.vbus, this.cc) / USB_C.rpOhms;
  }
}

/**
 * A USB-C breakout: a small board with a USB-C socket on it, its pins brought out to a row of header pins 0.1 in apart
 * that go into a breadboard (or any board with holes). The board does what a USB-C board has to: 5.1 kΩ from CC1 to
 * GND and from CC2 to GND, so a charger gives it 5 V whichever way up the plug goes in, and the socket's two VBUS
 * contacts joined on its copper, and its two GND. As SparkFun's USB-C Breakout (BOB-15100) is built: its board file,
 * USB-C-Breakout.brd, has R1 (CC2) and R4 (CC1), both 5.1k, to GND. Its D+ and D− pins carry USB data, which Bench
 * doesn't simulate: they're joined to nothing.
 */
export class UsbCBreakout implements Part {
  constructor(
    readonly name: string,
    readonly vbus: Node,
    readonly gnd: Node,
    readonly cc1: Node,
    readonly cc2: Node,
    readonly rdOhms: number = USB_C.rdOhms,
  ) {}

  stamp(s: Stamp): void {
    s.conductance(this.cc1, this.gnd, 1 / this.rdOhms);
    s.conductance(this.cc2, this.gnd, 1 / this.rdOhms);
  }

  /** Amps down its two pull-downs, from CC1 and CC2 to GND: what a plug's CC wire sends it. */
  current(r: Readings): number {
    return (r.across(this.cc1, this.gnd) + r.across(this.cc2, this.gnd)) / this.rdOhms;
  }
}
