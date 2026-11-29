/** What /api/share accepts and keeps, and the codes it gives boards. */
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { allowedOrigin, isShareCode, MAX_PACKED, problemWith, shareCode, sharePath } from './shares.js';

/** Packs `value` as the page packs a board. */
const pack = (value: unknown) => deflateRawSync(Buffer.from(JSON.stringify(value))).toString('base64url');
const BOARD = { version: 1, parts: [{ id: 'p1', kind: 'knob', label: 'RV1', x: 0, y: 0, rotation: 0, props: {} }], wires: [], nextId: 2 };

describe('A short link', () => {
  it('keeps a board Bench packed, under a code made from it: the same board, the same code', () => {
    const packed = pack({ v: 1, name: 'Car', board: BOARD, programs: { p2: 'export function loop() {}' } });
    expect(problemWith(packed)).toBeUndefined();
    const code = shareCode(packed);
    expect(isShareCode(code)).toBe(true);
    expect(shareCode(packed)).toBe(code);
    expect(shareCode(pack({ v: 1, name: 'Car 2', board: BOARD }))).not.toBe(code);
    expect(sharePath(code)).toBe(`shares/${code}.txt`);
  });

  it('turns away anything that isn’t a board Bench packed', () => {
    expect(problemWith('')).toBeDefined();
    expect(problemWith('not/base64+')).toBeDefined();
    expect(problemWith('AAAA')).toBeDefined();
    expect(problemWith(Buffer.from('hello').toString('base64url'))).toBeDefined();
    expect(problemWith(pack({ hello: 'world' }))).toBeDefined();
    expect(problemWith(pack({ v: 2, board: BOARD }))).toBeDefined();
    expect(problemWith(pack({ v: 1, board: { version: 1, parts: 'many' } }))).toBeDefined();
    expect(problemWith(pack({ v: 1, board: BOARD, programs: { p2: 42 } }))).toBeDefined();
    expect(problemWith(pack({ v: 1, board: BOARD, name: { evil: true } }))).toBeDefined();
    expect(problemWith('A'.repeat(MAX_PACKED + 1))).toBeDefined();
  });

  it('won’t unpack one that swells past what any board could be', () => {
    expect(problemWith(pack({ v: 1, board: BOARD, name: 'x'.repeat(3_000_000) }))).toBeDefined();
  });

  it('answers only the public Bench and this computer’s own', () => {
    expect(allowedOrigin('https://bench.ranax.co')).toBe('https://bench.ranax.co');
    expect(allowedOrigin('http://localhost:5180')).toBe('http://localhost:5180');
    expect(allowedOrigin('http://127.0.0.1:5197')).toBe('http://127.0.0.1:5197');
    expect(allowedOrigin('https://evil.example')).toBeUndefined();
    expect(allowedOrigin('http://localhost.evil.example')).toBeUndefined();
    expect(allowedOrigin(null)).toBeUndefined();
  });
});
