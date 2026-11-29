/** Sharing a project as a link: what goes in it, what comes out, and what a crafted link can't do. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addPart, EMPTY_BOARD, namePart } from '../builder/board';
import { CATALOG } from '../builder/catalog';
import { memoryStorage } from '../files/fixtures';
import { BrowserStore } from '../files/store';
import { parseHash, shortLinkToHash } from '../routes';
import { createProject, listProjects, programPath, readProject } from './projects';
import { decodeShared, describeShared, encodeShared, fetchShared, keepShared, linkBase, openShared, PUBLIC_SITE, shareLink } from './share';

const knob = addPart(EMPTY_BOARD, 'knob', 0, 0, CATALOG.knob.defaults);
const chip = addPart(namePart(knob.board, knob.id, 'Steering'), 'esp32', 200, 0, CATALOG.esp32.defaults);
const BOARD = chip.board;
const PROGRAM = "export function setup(): void {}\nexport function loop(): void {}\n";

/** Packs `value` as a link would, without Bench's checks: what a crafted link could hold. */
async function packRaw(value: unknown): Promise<string> {
  const stream = new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The site, as far as /api/share goes: keeps what it's sent under a code, and gives it back. Records each ask. */
function fakeSite() {
  const kept = new Map<string, string>();
  const asked: string[] = [];
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    asked.push(`${init?.method ?? 'GET'} ${url}`);
    if (init?.method === 'POST') {
      const code = `Code${String(kept.size).padStart(4, '0')}`;
      kept.set(code, typeof init.body === 'string' ? init.body : '');
      return Promise.resolve(new Response(JSON.stringify({ code })));
    }
    const code = new URL(url).searchParams.get('code') ?? '';
    const packed = kept.get(code);
    return Promise.resolve(packed === undefined ? new Response('{}', { status: 404 }) : new Response(packed));
  });
  vi.stubGlobal('fetch', fetch);
  return { kept, asked };
}

/** No site at all: every ask fails, as offline. */
function noSite() {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('A share link', () => {
  it('carries the board, names and all, and each chip’s program', async () => {
    const packed = await encodeShared({ name: 'Car', board: BOARD, programs: { [chip.id]: PROGRAM } });
    const shared = await decodeShared(packed);
    expect(shared?.name).toBe('Car');
    expect(shared?.board).toEqual(BOARD);
    expect(shared?.board.parts[0]?.name).toBe('Steering');
    expect(shared?.programs).toEqual({ [chip.id]: PROGRAM });
    expect(describeShared(shared ?? { name: '', board: EMPTY_BOARD, programs: {} })).toBe('2 parts, 1 program');
  });

  it('fits the address: nothing a split on "/" or "#" would cut, and it reads back as an open screen', async () => {
    const packed = await encodeShared({ name: 'Car', board: BOARD, programs: { [chip.id]: PROGRAM } });
    expect(packed).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(parseHash(`#/open/${packed}`)).toEqual({ kind: 'open', packed });
  });

  it('is made from the project as it stands, and points at the public Bench when made on this computer', async () => {
    noSite();
    const store = new BrowserStore(memoryStorage());
    const slug = await createProject(store, { name: 'Car', board: EMPTY_BOARD, programs: { [chip.id]: PROGRAM } });
    await store.write(`projects/${slug}/parts/resistor.ts`, 'export class Resistor {}');
    // The board on screen, not the one last saved (still empty).
    const link = await shareLink(store, slug, BOARD, linkBase({ hostname: 'localhost', origin: 'http://localhost:5180', pathname: '/' }));
    expect(link.url.startsWith(`${PUBLIC_SITE}#/open/`)).toBe(true);
    expect(link.short).toBe(false);
    expect(link.leftOut).toBe(1);
    const shared = await decodeShared(link.url.slice(link.url.indexOf('#/open/') + '#/open/'.length));
    expect(shared?.board.parts).toHaveLength(2);
    expect(shared?.programs[chip.id]).toBe(PROGRAM);
    expect(JSON.stringify(shared)).not.toContain('class Resistor');
    expect(linkBase({ hostname: 'bench.ranax.co', origin: 'https://bench.ranax.co', pathname: '/' })).toBe('https://bench.ranax.co/');
  });

  it('opens as a new project of your own, beside one with the same name', async () => {
    const store = new BrowserStore(memoryStorage());
    await createProject(store, { name: 'Car' });
    const shared = await decodeShared(await encodeShared({ name: 'Car', board: BOARD, programs: { [chip.id]: PROGRAM } }));
    if (!shared) throw new Error('unreadable');
    const slug = await openShared(store, shared);
    expect(slug).toBe('car-2');
    expect((await readProject(store, slug))?.board).toEqual(BOARD);
    expect(await store.read(programPath(slug, chip.id))).toBe(PROGRAM);
    expect((await listProjects(store)).map((p) => p.name).sort()).toEqual(['Car', 'Car']);
  });

  it('takes nothing but a board and its chips’ programs from a crafted link', async () => {
    const packed = await packRaw({
      v: 1,
      name: 'x'.repeat(500),
      board: BOARD,
      programs: { [chip.id]: PROGRAM, [knob.id]: 'not a chip', '../../lessons/led.ts': 'nope', __proto__: 'x' },
      parts: { resistor: 'export class Resistor {}' },
    });
    const shared = await decodeShared(packed);
    expect(Object.keys(shared?.programs ?? {})).toEqual([chip.id]);
    expect(shared?.name.length).toBeLessThanOrEqual(60);
    expect(JSON.stringify(shared)).not.toContain('Resistor');
  });

  it('turns away anything that isn’t a board Bench packed', async () => {
    expect(await decodeShared('')).toBeUndefined();
    expect(await decodeShared('not/base64')).toBeUndefined();
    expect(await decodeShared('AAAA')).toBeUndefined();
    expect(await decodeShared(await packRaw({ v: 2, board: BOARD }))).toBeUndefined();
    expect(await decodeShared(await packRaw({ v: 1, board: { version: 1 } }))).toBeUndefined();
    // A link that unpacks to far more than any board: given up on, not unpacked into memory.
    expect(await decodeShared(await packRaw({ v: 1, board: BOARD, name: 'y'.repeat(3_000_000) }))).toBeUndefined();
  });
});

describe('A short link', () => {
  it('keeps the board on the site and is just its code: bench.ranax.co/s/<code>', async () => {
    const site = fakeSite();
    const store = new BrowserStore(memoryStorage());
    const slug = await createProject(store, { name: 'Car', board: BOARD, programs: { [chip.id]: PROGRAM } });
    const link = await shareLink(store, slug, BOARD, PUBLIC_SITE);
    expect(link).toEqual({ url: 'https://bench.ranax.co/s/Code0000', short: true, leftOut: 0 });
    expect(site.asked).toEqual(['POST https://bench.ranax.co/api/share']);
    const shared = await fetchShared('Code0000', PUBLIC_SITE);
    expect(shared?.board).toEqual(BOARD);
    expect(shared?.programs).toEqual({ [chip.id]: PROGRAM });
  });

  it('falls back to the whole board in the link when the site can’t keep it', async () => {
    noSite();
    expect(await keepShared('abc', PUBLIC_SITE)).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{"error":"no"}', { status: 400 }))));
    expect(await keepShared('abc', PUBLIC_SITE)).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{"code":"../../x"}'))));
    expect(await keepShared('abc', PUBLIC_SITE)).toBeUndefined();
  });

  it('finds nothing for a code that isn’t one, or one the site doesn’t have, without asking for odd ones', async () => {
    const site = fakeSite();
    expect(await fetchShared('Code9999', PUBLIC_SITE)).toBeUndefined();
    expect(await fetchShared('../api', PUBLIC_SITE)).toBeUndefined();
    expect(site.asked).toEqual(['GET https://bench.ranax.co/api/share?code=Code9999']);
  });

  it('arrives as a path and becomes the same screen after #', () => {
    const replaced: string[] = [];
    shortLinkToHash({ pathname: '/s/k7Xp2mQa', hash: '' }, (url) => replaced.push(url));
    shortLinkToHash({ pathname: '/', hash: '#/build' }, (url) => replaced.push(url));
    expect(replaced).toEqual(['/#/s/k7Xp2mQa']);
    expect(parseHash('#/s/k7Xp2mQa')).toEqual({ kind: 'short', code: 'k7Xp2mQa' });
  });
});
