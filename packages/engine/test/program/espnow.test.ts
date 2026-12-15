/**
 * ESP-NOW between two ESP32s: what a program can do with Wi-Fi and esp_now_*, as arduino-esp32 3.3 has them, and the
 * air that carries their messages (src/program/air.ts), with Bench's radio link.
 */
import { describe, expect, it } from 'vitest';
import { Air, Circuit, Esp32, ESP32_CHIP, ESP32_RADIO, Machine, Machines, ProgramRunner, RadioLink, type Antenna, type Program, type RadioModel } from '../../src/index';
import { Source } from '../fixtures';
import {
  analogRead,
  delay,
  ESP_ERR_ESPNOW_ARG,
  ESP_ERR_ESPNOW_EXIST,
  ESP_ERR_ESPNOW_NOT_FOUND,
  ESP_ERR_ESPNOW_NOT_INIT,
  ESP_NOW_MAX_DATA_LEN,
  ESP_NOW_SEND_SUCCESS,
  ESP_OK,
  esp_now_add_peer,
  esp_now_init,
  esp_now_register_recv_cb,
  esp_now_register_send_cb,
  esp_now_send,
  millis,
  WiFi,
  WIFI_STA,
  type EspNowRecvInfo,
} from '../../src/program/arduino';
import { addressFor, bytesOf } from '../../src/program/address';

/** Two ESP32s on USB, U1 and U2, each running its program, the air between them, and where each one's antenna is. */
function twoChips(one: Program, two: Program, { metres = 1, walls = 0 }: { metres?: number; walls?: number } = {}) {
  const c = new Circuit();
  const chip = (name: string) => {
    const gnd = c.ground;
    const pins = { 4: c.node(`${name} GPIO4`), 34: c.node(`${name} GPIO34`) };
    // Both read pins held at 1.5 V, so a read of 0 can only be Wi-Fi's doing.
    c.add(new Source(`${name} V4`, pins[4], gnd, 1.5));
    c.add(new Source(`${name} V34`, pins[34], gnd, 1.5));
    return c.add(new Esp32(name, c.node(`${name} 3V3`), gnd, pins, { v5: c.node(`${name} 5V`) }));
  };
  const machines = new Machines(c);
  const make = (name: string, program: Program) => {
    const machine = new Machine(c, chip(name), new ProgramRunner(program), { 4: 2, 34: 1 });
    machines.add(machine);
    return machine;
  };
  const u1 = make('U1', one);
  const u2 = make('U2', two);
  const where = { metres, walls };
  const antennas = new Map<Machine, () => Antenna>([
    [u1, () => ({ x: 0, y: 0, height: 1 })],
    [u2, () => ({ x: where.metres, y: 0, height: 0.05 })],
  ]);
  const link = { current: new RadioLink('air') as RadioModel };
  machines.air = new Air(() => link.current, {
    antenna: (machine) => antennas.get(machine)?.() ?? { x: 0, y: 0, height: 1 },
    walls: () => where.walls,
  });
  const run = async (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) await machines.step(1 / 60);
  };
  return { c, u1, u2, machines, run, where, link };
}

const U2 = [...bytesOf(addressFor('U2'))];

/** Sends a counter to U2 every `every` ms, counting the sends its peer said it got. */
function sender(every = 50) {
  const log = { ok: 0, failed: 0, statuses: [] as number[] };
  let count = 0;
  const program: Program = {
    setup() {
      WiFi.mode(WIFI_STA);
      esp_now_init();
      esp_now_register_send_cb((_info, status) => {
        log.statuses.push(status);
        if (status === ESP_NOW_SEND_SUCCESS) log.ok++;
        else log.failed++;
      });
      esp_now_add_peer({ peer_addr: U2, channel: 0, encrypt: false });
    },
    async loop() {
      count = (count + 1) & 0xff;
      esp_now_send(U2, [count, 7], 2);
      await delay(every);
    },
  };
  return { program, log };
}

/** Keeps everything it hears, waiting a second at a time in loop() meanwhile. */
function listener() {
  const heard: { bytes: number[]; rssi: number; from: string; at: number }[] = [];
  const program: Program = {
    setup() {
      WiFi.mode(WIFI_STA);
      esp_now_init();
      esp_now_register_recv_cb((info: EspNowRecvInfo, data: Uint8Array, len: number) => {
        heard.push({ bytes: [...data.subarray(0, len)], rssi: info.rx_ctrl.rssi, from: [...info.src_addr].join(','), at: millis() });
      });
    },
    async loop() {
      await delay(1000);
    },
  };
  return { program, heard };
}

describe('ESP-NOW between two ESP32s', () => {
  it('carries a message to its peer, whose callback gets it even while its loop() waits in a delay()', async () => {
    const send = sender();
    const listen = listener();
    const { run } = twoChips(send.program, listen.program);
    await run(1);
    expect(listen.heard.length).toBeGreaterThan(15);
    expect(listen.heard[0].bytes).toEqual([1, 7]);
    expect(listen.heard[0].from).toBe([...bytesOf(addressFor('U1'))].join(','));
    // A metre apart, the link says about −42 dBm: give or take its fading.
    const strength = new RadioLink('air').strength({ metres: 1, heights: [1, 0.05], walls: 0 });
    const mean = listen.heard.reduce((sum, h) => sum + h.rssi, 0) / listen.heard.length;
    expect(Math.abs(mean - strength)).toBeLessThan(3);
    // Every message arrived, and each send callback said so.
    expect(send.log.ok).toBeGreaterThan(15);
    expect(send.log.failed).toBe(0);
  });

  it('fails a send to a chip that isn’t listening: its ESP-NOW never started', async () => {
    const send = sender();
    const { run } = twoChips(send.program, { loop: () => undefined });
    await run(0.5);
    expect(send.log.ok).toBe(0);
    expect(send.log.failed).toBeGreaterThan(5);
  });

  it('loses messages far away, the car’s antenna near the floor: none at 400 m, all at 50 m', async () => {
    const far = sender();
    const farListen = listener();
    await twoChips(far.program, farListen.program, { metres: 400 }).run(1);
    expect(farListen.heard).toHaveLength(0);
    expect(far.log.ok).toBe(0);
    const near = sender();
    const nearListen = listener();
    await twoChips(near.program, nearListen.program, { metres: 50 }).run(1);
    expect(near.log.failed).toBe(0);
  });

  it('drops some, not all, at the edge, and the same run twice drops the same ones', async () => {
    // Where the link comes to the ESP32's sensitivity, −98 dBm, for a 1 m hand and a 5 cm car: about 194 m.
    const edge = 194;
    expect(new RadioLink('air').strength({ metres: edge, heights: [1, 0.05], walls: 0 })).toBeCloseTo(ESP32_RADIO.sensitivity, 0);
    const once = async () => {
      const send = sender(20);
      const listen = listener();
      await twoChips(send.program, listen.program, { metres: edge }).run(2);
      return listen.heard.map((h) => `${String(h.at)}:${String(h.rssi)}`);
    };
    const first = await once();
    const second = await once();
    expect(first.length).toBeGreaterThan(10);
    expect(first.length).toBeLessThan(90);
    expect(second).toEqual(first);
  });

  it('takes a wall’s loss off for each wall between', () => {
    const open = new RadioLink('air').strength({ metres: 10, heights: [1, 0.05], walls: 0 });
    const walled = new RadioLink('air').strength({ metres: 10, heights: [1, 0.05], walls: 2 });
    expect(open - walled).toBeCloseTo(2 * ESP32_RADIO.wallLoss, 9);
  });

  it('draws the radio’s listening current once Wi-Fi is on', async () => {
    const { c, u1, run } = twoChips(
      {
        async setup() {
          await delay(100);
          WiFi.mode(WIFI_STA);
        },
        loop: () => undefined,
      },
      { loop: () => undefined },
    );
    await run(0.05);
    const before = c.currentThrough(u1.chip) ?? 0;
    await run(0.1);
    const after = c.currentThrough(u1.chip) ?? 0;
    expect(before).toBeCloseTo(ESP32_CHIP.runningAmps, 2);
    expect(after).toBeCloseTo(ESP32_CHIP.listeningAmps, 2);
  });
});

describe('when the air can’t carry a message', () => {
  it('fails every send with no air at all, and the outbox doesn’t pile up', async () => {
    const send = sender();
    const listen = listener();
    const { machines, u1, run } = twoChips(send.program, listen.program);
    machines.air = undefined;
    await run(0.5);
    expect(listen.heard).toHaveLength(0);
    expect(send.log.ok).toBe(0);
    expect(send.log.failed).toBeGreaterThan(5);
    expect(u1.takeOutbox()).toHaveLength(0);
  });

  it('keeps the circuit going when your link throws, or gives something that isn’t a number, and says which', async () => {
    for (const [strength, said] of [
      [() => (undefined as unknown as { x: number }).x, /strength\(\) failed: .*undefined/],
      [() => '-40' as unknown as number, /gave a string, not a number of dBm/],
      [() => Number.NaN, /gave NaN/],
    ] as const) {
      const send = sender();
      const listen = listener();
      const { machines, run, link } = twoChips(send.program, listen.program);
      link.current = { spec: ESP32_RADIO, strength };
      await run(0.3);
      expect(listen.heard).toHaveLength(0);
      expect(send.log.failed).toBeGreaterThan(2);
      expect(machines.air?.failed).toMatch(said);
      // Written again, it gets through, and the failure's gone.
      link.current = new RadioLink('air');
      await run(0.3);
      expect(listen.heard.length).toBeGreaterThan(2);
      expect(machines.air?.failed).toBeUndefined();
    }
  });
});

describe('ESP-NOW’s calls, as a program sees them', () => {
  /** Runs `body` once in setup() on U1, with U2 doing nothing; what it printed, and the machine. */
  async function inSetup(body: () => void | Promise<void>) {
    const { u1, run } = twoChips({ setup: body, loop: () => undefined }, { loop: () => undefined });
    await run(0.1);
    return u1;
  }

  it('gives all zeros for the address until Wi-Fi is on, then the chip’s own', async () => {
    const seen: string[] = [];
    await inSetup(() => {
      seen.push(WiFi.macAddress());
      WiFi.mode(WIFI_STA);
      seen.push(WiFi.macAddress());
    });
    expect(seen).toEqual(['00:00:00:00:00:00', addressFor('U1')]);
  });

  it('returns ESP-IDF’s codes: not started, a peer never added, one added twice, a message too long', async () => {
    const codes: number[] = [];
    await inSetup(() => {
      codes.push(esp_now_send(U2, [1], 1));
      WiFi.mode(WIFI_STA);
      codes.push(esp_now_init());
      codes.push(esp_now_send(U2, [1], 1));
      codes.push(esp_now_add_peer({ peer_addr: U2 }));
      codes.push(esp_now_add_peer({ peer_addr: U2 }));
      codes.push(esp_now_send(U2, new Uint8Array(ESP_NOW_MAX_DATA_LEN + 1), ESP_NOW_MAX_DATA_LEN + 1));
      codes.push(esp_now_add_peer({ peer_addr: [1, 2, 3] }));
      codes.push(esp_now_send(U2, new Uint8Array(ESP_NOW_MAX_DATA_LEN), ESP_NOW_MAX_DATA_LEN));
    });
    expect(codes).toEqual([
      ESP_ERR_ESPNOW_NOT_INIT,
      ESP_OK,
      ESP_ERR_ESPNOW_NOT_FOUND,
      ESP_OK,
      ESP_ERR_ESPNOW_EXIST,
      ESP_ERR_ESPNOW_ARG,
      ESP_ERR_ESPNOW_ARG,
      ESP_OK,
    ]);
  });

  it('stops a program that starts ESP-NOW before Wi-Fi', async () => {
    const u1 = await inSetup(() => {
      esp_now_init();
    });
    expect(String(u1.failure)).toMatch(/WiFi\.mode\(WIFI_STA\) before esp_now_init/);
  });

  it('stops a program whose receive callback waits in a delay(), or is async', async () => {
    const waits: Program = {
      setup() {
        WiFi.mode(WIFI_STA);
        esp_now_init();
        esp_now_register_recv_cb(() => {
          void delay(10);
        });
      },
      loop: () => undefined,
    };
    const send = sender();
    const { u2, run } = twoChips(send.program, waits);
    await run(0.3);
    expect(String(u2.failure)).toMatch(/delay\(\) inside an ESP-NOW callback/);

    const asyncOne: Program = {
      setup() {
        WiFi.mode(WIFI_STA);
        esp_now_init();
        // An async callback, on purpose: Bench has to catch it.
        // eslint-disable-next-line @typescript-eslint/no-misused-promises
        esp_now_register_recv_cb(async () => {
          await Promise.resolve();
        });
      },
      loop: () => undefined,
    };
    const again = twoChips(sender().program, asyncOne);
    await again.run(0.3);
    expect(String(again.u2.failure)).toMatch(/callback is async/);
  });

  it('reads 0 from an ADC2 pin once Wi-Fi is on, from the same turn, and says so; ADC1 pins read as before', async () => {
    const reads: number[][] = [];
    const { u1: chip, run } = twoChips(
      {
        async setup() {
          reads.push([analogRead(4), analogRead(34)]);
          WiFi.mode(WIFI_STA);
          reads.push([analogRead(4), analogRead(34)]);
          await delay(10);
          reads.push([analogRead(4), analogRead(34)]);
        },
        loop: () => undefined,
      },
      { loop: () => undefined },
    );
    await run(0.1);
    expect(chip.wifi).toBe(true);
    // 1.5 V of 3.3 is about 1860 of 4095, give or take the ESP32's ADC: well above 0.
    expect(reads[0][0]).toBeGreaterThan(1500);
    expect(reads[0][1]).toBeGreaterThan(1500);
    expect(reads[1][0]).toBe(0);
    expect(reads[2][0]).toBe(0);
    expect(reads[1][1]).toBeGreaterThan(1500);
    expect(reads[2][1]).toBeGreaterThan(1500);
    expect(chip.blockedPins.has(4)).toBe(true);
    expect(chip.blockedPins.has(34)).toBe(false);
  });

  it('gives each chip its own address, from its part id', () => {
    const { u1, u2 } = twoChips({ loop: () => undefined }, { loop: () => undefined });
    expect(u1.mac).toBe(addressFor('U1'));
    expect(u2.mac).toBe(addressFor('U2'));
    expect(u1.mac).not.toBe(u2.mac);
    expect(u1.mac).toMatch(/^24:0A:C4(:[0-9A-F]{2}){3}$/);
  });

  it('starts a new program with Wi-Fi off: the chip stops drawing the radio’s current, and stops listening', async () => {
    const { c, u1, machines, run } = twoChips({ setup: () => void WiFi.mode(WIFI_STA), loop: () => undefined }, { loop: () => undefined });
    await run(0.05);
    expect(u1.chip.radioOn).toBe(true);
    // As Bench does when your code changes: the old program's Machine goes, a new one starts on the same chip.
    machines.delete(u1);
    const next = new Machine(c, u1.chip, new ProgramRunner({ loop: () => undefined }), { 4: 2, 34: 1 });
    machines.add(next);
    expect(u1.chip.radioOn).toBe(false);
    expect(next.listening).toBe(false);
    await run(0.05);
    expect(c.currentThrough(u1.chip) ?? 0).toBeCloseTo(ESP32_CHIP.runningAmps, 2);
  });
});
