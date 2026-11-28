/**
 * For tests only: the reused outsides, read from their own files with no browser and no network. A file imported
 * `?inline` is a data: address holding its bytes; imported `?url`, it's the address the app fetches it from.
 */
import { vi } from 'vitest';
import motor from './adafruit/motor-tt.glb?inline';
import motorUrl from './adafruit/motor-tt.glb?url';
import button from './kicad/button-6mm.glb?inline';
import buttonUrl from './kicad/button-6mm.glb?url';
import diode from './kicad/diode-do41.glb?inline';
import diodeUrl from './kicad/diode-do41.glb?url';
import led from './kicad/led-5mm.glb?inline';
import ledUrl from './kicad/led-5mm.glb?url';
import header from './kicad/pinheader-1x08.glb?inline';
import headerUrl from './kicad/pinheader-1x08.glb?url';
import resistor from './kicad/resistor-axial.glb?inline';
import resistorUrl from './kicad/resistor-axial.glb?url';
import { parseShell, type Shell } from './load';

/** The bytes of a file imported `?inline`. */
export function bytesOf(inline: string): ArrayBuffer {
  const binary = atob(inline.slice(inline.indexOf(',') + 1));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0)).buffer;
}

/** Every shell Bench ships, by its id in the manifest. */
export const SHELL_FILES = { 'button-6mm': button, 'diode-do41': diode, 'led-5mm': led, 'motor-tt': motor, 'pinheader-1x08': header, 'resistor-axial': resistor } as const;
export type ShellId = keyof typeof SHELL_FILES;

/** A shell, read straight from its file. */
export const shellOf = (id: ShellId): Promise<Shell> => parseShell(bytesOf(SHELL_FILES[id]));

/** Each shell the app fetches, by the address it asks for. */
const SERVED: ReadonlyMap<string, string> = new Map([
  [motorUrl, motor],
  [buttonUrl, button],
  [diodeUrl, diode],
  [ledUrl, led],
  [headerUrl, header],
  [resistorUrl, resistor],
]);

/** Runs `load` with every shell's address answering with that file's own bytes, as the app's server would. */
export async function withShellsServed<T>(load: () => Promise<T>): Promise<T> {
  vi.stubGlobal('fetch', (address: string) => {
    const file = SERVED.get(address);
    return Promise.resolve(file === undefined ? new Response(null, { status: 404, statusText: 'not a shell' }) : new Response(bytesOf(file)));
  });
  try {
    return await load();
  } finally {
    vi.unstubAllGlobals();
  }
}
