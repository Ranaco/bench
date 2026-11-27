/**
 * Short share links: what the /api/share function keeps, and how it names it. A shared board arrives packed as the
 * page packs a long link (deflate-raw, then base64url: see apps/web/src/projects/share.ts), and is kept only if it
 * unpacks to a Bench board, so the store holds boards and nothing else. Its code is the first 8 base62 digits of the
 * packed board's SHA-256: the same board shared twice gets the same link.
 *
 * In a folder starting with an underscore, so Vercel doesn't serve this file as a function of its own.
 */
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';

/** The longest a packed board may be: far more than any real board with its programs. */
export const MAX_PACKED = 200_000;
/** The most it may unpack to, so a crafted one can't fill the function's memory. */
export const MAX_UNPACKED = 2_000_000;
/** The most parts and wires a board may have. */
const MAX_PARTS = 2_000;
const MAX_WIRES = 10_000;

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const CODE_LENGTH = 8;

/** A link's code: 8 letters and digits. */
export const isShareCode = (code: string) => new RegExp(`^[0-9A-Za-z]{${String(CODE_LENGTH)}}$`).test(code);

/** The code for a packed board. */
export function shareCode(packed: string): string {
  let n = BigInt(`0x${createHash('sha256').update(packed).digest('hex')}`);
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += BASE62[Number(n % 62n)];
    n /= 62n;
  }
  return code;
}

/** Where a board is kept in the store. */
export const sharePath = (code: string) => `shares/${code}.txt`;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** What's wrong with a packed board, in a few words, or undefined if it's one Bench made. */
export function problemWith(packed: string): string | undefined {
  if (packed.length === 0) return 'Nothing was sent.';
  if (packed.length > MAX_PACKED) return 'That board is bigger than a link can hold.';
  if (!/^[A-Za-z0-9_-]+$/.test(packed)) return 'That isn’t a packed board.';
  let text: string;
  try {
    text = inflateRawSync(Buffer.from(packed, 'base64url'), { maxOutputLength: MAX_UNPACKED }).toString('utf8');
  } catch {
    return 'That isn’t a packed board.';
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return 'That isn’t a packed board.';
  }
  if (!isObject(value) || value.v !== 1) return 'That isn’t a board Bench made.';
  const { board, programs, name } = value;
  if (!isObject(board) || board.version !== 1 || !Array.isArray(board.parts) || !Array.isArray(board.wires)) {
    return 'That isn’t a board Bench made.';
  }
  if (board.parts.length > MAX_PARTS || board.wires.length > MAX_WIRES) return 'That board has more parts than Bench allows.';
  if (name !== undefined && typeof name !== 'string') return 'That isn’t a board Bench made.';
  if (programs !== undefined && (!isObject(programs) || Object.values(programs).some((p) => typeof p !== 'string'))) {
    return 'That isn’t a board Bench made.';
  }
  return undefined;
}

/** The public Bench, and this computer's own (whose Share makes links to the public one). */
export function allowedOrigin(origin: string | null): string | undefined {
  if (origin === null) return undefined;
  if (origin === 'https://bench.ranax.co') return origin;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ? origin : undefined;
}
