/**
 * Sharing a project as a link: its board and its ESP32s' programs. Packed (deflate, then base64url), the board is
 * kept on the site by /api/share (api/share.ts) under a short code: bench.ranax.co/s/<code>. If the site can't be
 * reached, the link carries the whole packed board after #/open/ instead, which never leaves the browser. Opening
 * either shows what it holds first; only "Open a copy" writes anything, as a new project.
 *
 * A project's own source for a part (projects/<slug>/parts/) is never shared: Bench builds part code on the page
 * itself, so a stranger's would run with everything this browser keeps for Bench. A copy runs Bench's own parts.
 * Programs are fine: each runs in a worker of its own, apart from the page.
 */
import type { Board } from '../builder/board';
import { parseBoard } from '../builder/save';
import type { FileStore } from '../files/store';
import { createProject, NAME_LENGTH, programPath, projectDir, readProject } from './projects';

/** What a link holds. */
export interface Shared {
  readonly name: string;
  readonly board: Board;
  /** Each ESP32's program, by its part id. */
  readonly programs: Readonly<Record<string, string>>;
}

/** Where a link opens when it's made on this computer's own Bench: the public one, where anyone can open it. */
export const PUBLIC_SITE = 'https://bench.ranax.co/';

/** The most a link's board and programs may unpack to: far more than any board, far less than would stall a page. */
const MAX_UNPACKED = 2_000_000;
/** The longest a link's packed part may be, before anything is unpacked. */
const MAX_PACKED = 1_000_000;
/** The longest one program may be. */
const MAX_PROGRAM = 200_000;

const VERSION = 1;

async function pack(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Unpacks, giving up (undefined) past `MAX_UNPACKED` bytes, so a crafted link can't fill the page's memory. */
async function unpack(bytes: Uint8Array): Promise<string | undefined> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_UNPACKED) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
  } catch {
    return undefined; // not packed by Bench, or cut short
  }
  return new TextDecoder().decode(await new Blob(chunks as BlobPart[]).arrayBuffer());
}

/** Bytes as base64url: no '/', which the address uses between its parts, and no '+' or '='. */
function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array | undefined {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return undefined;
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return undefined;
  }
}

/** A project's board and programs, packed for the address. */
export async function encodeShared(shared: Shared): Promise<string> {
  return toBase64Url(await pack(JSON.stringify({ v: VERSION, ...shared })));
}

/** What a link holds, checked as a saved board is, or undefined if it isn't a board Bench made. */
export async function decodeShared(packed: string): Promise<Shared | undefined> {
  if (packed.length === 0 || packed.length > MAX_PACKED) return undefined;
  const bytes = fromBase64Url(packed);
  if (!bytes) return undefined;
  const text = await unpack(bytes);
  if (text === undefined) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null) return undefined;
  const raw = value as { v?: unknown; name?: unknown; board?: unknown; programs?: unknown };
  if (raw.v !== VERSION) return undefined;
  const board = parseBoard(JSON.stringify(raw.board ?? null));
  if (!board) return undefined;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, NAME_LENGTH) : '';
  // Only a program for a chip on the board, by its id: nothing else comes in.
  const given = typeof raw.programs === 'object' && raw.programs !== null ? (raw.programs as Record<string, unknown>) : {};
  const programs: Record<string, string> = {};
  for (const part of board.parts) {
    const program = Object.hasOwn(given, part.id) ? given[part.id] : undefined;
    if (part.kind === 'esp32' && typeof program === 'string' && program.length <= MAX_PROGRAM) programs[part.id] = program;
  }
  return { name, board, programs };
}

/** What sharing a project gives: its link, whether it's a short one, and how many own parts' sources it left out. */
export interface Link {
  readonly url: string;
  /** Kept on the site (bench.ranax.co/s/<code>), rather than the whole board in the link. */
  readonly short: boolean;
  readonly leftOut: number;
}

/** Where a link should point: this Bench, unless it's this computer's own, which nobody else can reach. */
export function linkBase(location: Pick<Location, 'hostname' | 'origin' | 'pathname'>): string {
  const local = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(location.hostname);
  return local ? PUBLIC_SITE : `${location.origin}${location.pathname}`;
}

/** Keeps a packed board on the Bench at `base`, for a short link to it; undefined if that Bench can't be reached. */
export async function keepShared(packed: string, base: string): Promise<string | undefined> {
  try {
    const response = await fetch(`${base}api/share`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: packed });
    if (!response.ok) return undefined;
    const { code } = (await response.json()) as { code?: unknown };
    return typeof code === 'string' && /^[0-9A-Za-z]{8}$/.test(code) ? `${base}s/${code}` : undefined;
  } catch {
    return undefined;
  }
}

/** The board a short link's code finds, from the Bench at `base`; undefined if there's none, or it can't be reached. */
export async function fetchShared(code: string, base: string): Promise<Shared | undefined> {
  if (!/^[0-9A-Za-z]{8}$/.test(code)) return undefined;
  try {
    const response = await fetch(`${base}api/share?code=${code}`);
    return response.ok ? await decodeShared((await response.text()).trim()) : undefined;
  } catch {
    return undefined;
  }
}

/** A link to a copy of the project at `slug`, with `board` as it is now (what's on screen, saved or not). */
export async function shareLink(store: FileStore, slug: string, board: Board, base: string): Promise<Link> {
  const name = (await readProject(store, slug))?.meta.name ?? '';
  const programs: Record<string, string> = {};
  for (const part of board.parts) {
    if (part.kind !== 'esp32') continue;
    const program = await store.read(programPath(slug, part.id));
    if (program !== undefined) programs[part.id] = program;
  }
  const own = await store.list(`${projectDir(slug)}/parts`);
  const leftOut = own.filter((entry) => !entry.dir && entry.name.endsWith('.ts')).length;
  const packed = await encodeShared({ name, board, programs });
  const short = await keepShared(packed, base);
  return short === undefined ? { url: `${base}#/open/${packed}`, short: false, leftOut } : { url: short, short: true, leftOut };
}

/** Makes a project from a link: a copy of its board and programs, among your own. Returns its folder name. */
export async function openShared(store: FileStore, shared: Shared): Promise<string> {
  return createProject(store, { name: shared.name || undefined, board: shared.board, programs: shared.programs });
}

/** A few words on what a link holds: "6 parts, 1 program". */
export function describeShared(shared: Shared): string {
  const parts = shared.board.parts.filter((p) => p.kind !== 'junction' && p.kind !== 'hole').length;
  const programs = Object.keys(shared.programs).length;
  const plural = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? '' : 's'}`;
  return programs === 0 ? plural(parts, 'part') : `${plural(parts, 'part')}, ${plural(programs, 'program')}`;
}
