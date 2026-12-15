/**
 * Wi-Fi addresses (MACs): six bytes, written as "24:0A:C4:12:34:56". Bench's own, kept out of 'bench/arduino', so a
 * program sees only what a real sketch has.
 */

/** Every chip on the air: the address a message to all of them goes to. */
export const BROADCAST = 'FF:FF:FF:FF:FF:FF';

/** What WiFi.macAddress() reads before Wi-Fi has started. */
export const NO_ADDRESS = '00:00:00:00:00:00';

/**
 * Espressif's first three bytes (an OUI registered to Espressif, on many of its chips), and three made from the
 * part's id: each ESP32 on a board keeps its own address, as a real one does from the factory.
 */
const ESPRESSIF = [0x24, 0x0a, 0xc4] as const;

/** A part's ESP32's address, from its id: the same id, the same address. */
export function addressFor(id: string): string {
  // FNV-1a, 32 bits: well spread, and simple. The low 24 bits make the address's last three bytes.
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return textOf([...ESPRESSIF, (hash >>> 16) & 0xff, (hash >>> 8) & 0xff, hash & 0xff]);
}

/** Six bytes as an address; undefined unless it's six whole numbers from 0 to 255. */
export function addressOf(bytes: ArrayLike<number> | null | undefined): string | undefined {
  if (bytes === null || bytes === undefined || typeof bytes !== 'object' || bytes.length !== 6) return undefined;
  const all = Array.from({ length: 6 }, (_, i) => bytes[i]);
  if (!all.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)) return undefined;
  return textOf(all);
}

/** An address's six bytes. */
export function bytesOf(address: string): Uint8Array {
  return Uint8Array.from(address.split(':').map((part) => Number.parseInt(part, 16)));
}

function textOf(bytes: readonly number[]): string {
  return bytes.map((byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join(':');
}
