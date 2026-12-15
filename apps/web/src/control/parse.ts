/** Reads Claude's command lines (commands.ts) into commands, or says in plain words what couldn't be read. */
import type { Point } from '../geometry';
import { GRAMMAR, type Command, type Into } from './commands';

export type Parsed = { readonly command: Command } | { readonly error: string };

/** A line's words: quoted runs kept whole ("a name with spaces"). */
function words(line: string): string[] {
  const out: string[] = [];
  for (const match of line.matchAll(/"(?<quoted>[^"]*)"|(?<plain>\S+)/g)) out.push(match.groups?.quoted ?? match.groups?.plain ?? '');
  return out;
}

/** `12.5,30` (or `12.5, 30` split in two words) as a point, mm. */
function point(text: string | undefined): Point | undefined {
  if (text === undefined) return undefined;
  const parts = text.split(',').map((part) => part.trim());
  if (parts.length !== 2 || parts[0] === '' || parts[1] === '') return undefined;
  const p = { x: Number(parts[0]), y: Number(parts[1]) };
  return Number.isFinite(p.x) && Number.isFinite(p.y) ? p : undefined;
}

/** `WxH` (or `W×H`) as a size, mm. */
function size(text: string | undefined): { width: number; height: number } | undefined {
  const [w, h, ...rest] = (text ?? '').split(/[x×]/i);
  const s = { width: Number(w), height: Number(h) };
  return rest.length === 0 && Number.isFinite(s.width) && Number.isFinite(s.height) && s.width > 0 && s.height > 0 ? s : undefined;
}

/** `ohms=330`, `supply=9v`: a number where it reads as one. */
function setting(word: string): [string, string | number] | undefined {
  const at = word.indexOf('=');
  if (at <= 0) return undefined;
  const key = word.slice(0, at);
  const value = word.slice(at + 1);
  const n = Number(value);
  return [key, value !== '' && Number.isFinite(n) ? n : value];
}

/** Takes a point that may have been written as `X,Y` or as `X, Y` (two words). */
function takePoint(rest: string[]): Point | undefined {
  const first = rest.shift();
  if (first === undefined) return undefined;
  if (first.endsWith(',') && rest.length > 0) return point(first + (rest.shift() ?? ''));
  return point(first);
}

/** `into BB1 e15 [pin anode]` (or `into BB1.e15`), from the words after `into`. */
function takeInto(rest: string[]): Into | undefined {
  const first = rest.shift();
  if (first === undefined) return undefined;
  let board = first;
  let hole: string | undefined;
  if (first.includes('.')) [board, hole] = first.split('.', 2);
  else hole = rest.shift();
  if (hole === undefined || hole === '') return undefined;
  if (rest[0]?.toLowerCase() === 'pin') {
    rest.shift();
    const pin = rest.shift();
    if (pin === undefined) return undefined;
    return { board, hole, pin };
  }
  return { board, hole };
}

/** The words before `to` and after it: `wire R1.a to BB1 e15`. A board and hole in two words become `BB1.e15`. */
function split(rest: readonly string[], on: string): [string, string] | undefined {
  const at = rest.findIndex((word) => word.toLowerCase() === on);
  if (at <= 0 || at === rest.length - 1) return undefined;
  return [rest.slice(0, at).join('.'), rest.slice(at + 1).join('.')];
}

const fail = (line: string, why: string): Parsed => ({ error: `${why} (in “${line}”). Commands look like: ${GRAMMAR.join(' | ')}` });

/** One command line. Empty lines and `#` comments are nothing. */
export function parse(line: string): Parsed | undefined {
  const text = line.trim();
  if (text === '' || text.startsWith('#')) return undefined;
  const [head, ...rest] = words(text);
  const op = head.toLowerCase();
  switch (op) {
    case 'projects':
    case 'lessons':
    case 'home':
    case 'where':
    case 'help':
    case 'undo':
    case 'redo':
    case 'checks':
      return { command: { op } };
    case 'open':
    case 'new':
      return rest.length > 0 ? { command: { op, name: rest.join(' ') } } : fail(text, `${op} needs a project's name`);
    case 'lesson':
      return rest.length > 0 ? { command: { op, which: rest.join(' ') } } : fail(text, 'lesson needs a number or a name');
    case 'read':
      return { command: rest.length > 0 ? { op, what: rest.join(' ') } : { op } };
    case 'show':
      return { command: rest.length > 0 ? { op, what: rest.join(' ') } : { op } };
    case 'select':
      return { command: { op, what: rest } };
    case 'say':
      return { command: { op, text: rest.join(' ') } };
    case 'put':
      return rest[0]?.toLowerCase() === 'back' ? { command: { op: 'putback' } } : fail(text, 'put back puts the car back where it started');
    case 'putback':
      return { command: { op: 'putback' } };
    case 'pause':
      return { command: { op } };
    case 'play': {
      if (rest.length === 0) return { command: { op } };
      const match = rest[0]?.toLowerCase() === 'at' ? /^(\d+(?:\.\d+)?)x$/i.exec(rest[1] ?? '') : null;
      return match ? { command: { op, rate: Number(match[1]) } } : fail(text, 'play, or play at 0.5x (¼× to 4×)');
    }
    case 'step': {
      const back = rest[0]?.toLowerCase() === 'back';
      const count = back ? rest.slice(1) : rest;
      if (count.length === 0) return { command: { op, frames: back ? -1 : 1 } };
      const match = /^(\d+)$/.exec(count[0] ?? '');
      return match && Number(match[1]) >= 1 ? { command: { op, frames: (back ? -1 : 1) * Number(match[1]) } } : fail(text, 'step, step 5, or step back 5 (frames of 20 ms)');
    }
    case 'rewind':
    case 'forward': {
      const match = /^(\d+(?:\.\d+)?)(ms|s)?$/i.exec(rest[0] ?? '');
      if (!match) return fail(text, `${op} takes a time: ${op} 5s, ${op} 500ms`);
      const seconds = Number(match[1]) / ((match[2] as string | undefined)?.toLowerCase() === 'ms' ? 1000 : 1);
      return { command: { op: 'rewind', seconds: op === 'rewind' ? seconds : -seconds } };
    }
    case 'wait': {
      const match = /^(\d+(?:\.\d+)?)(ms|s)?$/i.exec(rest[0] ?? '');
      if (!match) return fail(text, 'wait takes a time: wait 500ms, wait 2s');
      const unit = (match[2] as string | undefined)?.toLowerCase();
      return { command: { op, ms: Number(match[1]) * (unit === 's' ? 1000 : 1) } };
    }
    case 'add': {
      const kind = rest.shift();
      if (kind === undefined) return fail(text, 'add needs a kind of part');
      const settings: Record<string, string | number> = {};
      let at: Point | undefined;
      let into: Into | undefined;
      let turn: number | undefined;
      while (rest.length > 0) {
        const word = rest.shift() ?? '';
        const lower = word.toLowerCase();
        const pair = setting(word);
        if (pair) settings[pair[0]] = pair[1];
        else if (lower === 'at') {
          at = takePoint(rest);
          if (!at) return fail(text, 'at takes a point in mm: at 40,20');
        } else if (lower === 'into') {
          into = takeInto(rest);
          if (!into) return fail(text, 'into takes a board and a hole: into BB1 e15');
        } else if (lower === 'turn') {
          turn = Number(rest.shift());
          if (![0, 90, 180, 270].includes(turn)) return fail(text, 'turn is 0, 90, 180 or 270');
        } else return fail(text, `I don't know “${word}” here`);
      }
      return { command: { op, kind, settings, ...(at ? { at } : {}), ...(into ? { into } : {}), ...(turn === undefined ? {} : { turn }) } };
    }
    case 'move': {
      const what = rest.shift();
      const how = rest.shift()?.toLowerCase();
      if (what === undefined) return fail(text, 'move needs a part');
      if (how === 'to') {
        const to = takePoint(rest);
        return to ? { command: { op, what, to } } : fail(text, 'move … to takes a point in mm: move R1 to 40,20');
      }
      if (how === 'into') {
        const into = takeInto(rest);
        return into ? { command: { op, what, into } } : fail(text, 'move … into takes a board and a hole: move R1 into BB1 e15');
      }
      return fail(text, 'move R1 to X,Y, or move R1 into BB1 e15');
    }
    case 'turn': {
      const what = rest.shift();
      if (what === undefined) return fail(text, 'turn needs a part or a board');
      if (rest[0]?.toLowerCase() === 'to') {
        const to = Number(rest[1]);
        return [0, 90, 180, 270].includes(to) ? { command: { op, what, to } } : fail(text, 'turn … to is 0, 90, 180 or 270');
      }
      return { command: { op, what } };
    }
    case 'delete':
    case 'remove':
      return rest.length > 0 ? { command: { op: 'delete', what: rest } } : fail(text, 'delete needs something to take away');
    case 'set': {
      const what = rest.shift();
      const settings = Object.fromEntries(rest.map(setting).filter((pair) => pair !== undefined));
      return what !== undefined && Object.keys(settings).length > 0 ? { command: { op, what, settings } } : fail(text, 'set R1 ohms=470');
    }
    case 'name': {
      const what = rest.shift();
      return what !== undefined && rest.length > 0 ? { command: { op, what, name: rest.join(' ') } } : fail(text, 'name R1 "Limiter"');
    }
    case 'flip':
      return rest[0] ? { command: { op, what: rest[0] } } : fail(text, 'flip SW1 (a switch) or flip M2 (a TT motor)');
    case 'walk': {
      const match = /^(\d+(?:\.\d+)?)\s*m$/i.exec(rest[0] ?? '');
      const walls = rest.length > 1 ? /^(\d)$/.exec(rest[1] ?? '') : null;
      if (!match || (rest.length > 1 && (!walls || !/^walls?$/i.test(rest[2] ?? '')))) return fail(text, 'walk 150m [2 walls]');
      return { command: { op, metres: Number(match[1]), walls: walls ? Number(walls[1]) : 0 } };
    }
    case 'push': {
      const what = rest.shift();
      const [x, y] = (rest.join('') || '').split(',').map(Number);
      return what !== undefined && Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 1 && Math.abs(y) <= 1
        ? { command: { op, what, x, y } }
        : fail(text, 'push JS1 X,Y, each from −1 to 1: x right, y away from its header');
    }
    case 'press':
    case 'hold':
      return rest[0] ? { command: { op: 'press', what: rest[0], down: true } } : fail(text, 'press S1 (a push button or a thumbstick)');
    case 'release':
      return rest[0] ? { command: { op: 'press', what: rest[0], down: false } } : fail(text, 'release S1');
    case 'let':
      return rest[0]?.toLowerCase() === 'go' && rest[1] ? { command: { op: 'press', what: rest[1], down: false } } : fail(text, 'let go S1');
    case 'wire': {
      const ends = split(rest, 'to');
      return ends ? { command: { op, from: ends[0], to: ends[1] } } : fail(text, 'wire R1.a to BB1 e15');
    }
    case 'board': {
      const kind = rest.shift()?.toLowerCase();
      let at: Point | undefined;
      let dims: { width: number; height: number } | undefined;
      while (rest.length > 0) {
        const word = rest.shift()?.toLowerCase();
        if (word === 'at') at = takePoint(rest);
        else if (word === 'size') dims = size(rest.shift());
        else return fail(text, `I don't know “${word ?? ''}” here`);
      }
      if (kind === undefined || !at || !dims) return fail(text, 'board pcb at X,Y size WxH');
      return { command: { op, kind, at, size: dims } };
    }
    case 'solder': {
      const board = rest.shift();
      if (board === undefined || rest.length === 0) return fail(text, 'solder PB1 all, or solder PB1 e15 e16, or solder PCB1 USB1');
      return { command: { op, board, what: rest.length === 1 && rest[0].toLowerCase() === 'all' ? 'all' : rest } };
    }
    case 'cut': {
      const [board, hole] = rest[0]?.includes('.') ? rest[0].split('.', 2) : [rest[0], rest[1]];
      return board && hole ? { command: { op, board, hole } } : fail(text, 'cut SB1 c12');
    }
    case 'track': {
      const pcb = rest.shift();
      const via: Point[] = [];
      let width: number | undefined;
      const viaAt = rest.findIndex((word) => word.toLowerCase() === 'via');
      const widthAt = rest.findIndex((word) => word.toLowerCase() === 'width');
      if (widthAt >= 0) {
        width = Number(rest[widthAt + 1]);
        if (!Number.isFinite(width) || width <= 0) return fail(text, 'width is mm: width 0.5');
        rest.splice(widthAt, 2);
      }
      if (viaAt >= 0) {
        const points = rest.splice(viaAt).slice(1);
        for (const word of points) {
          const p = point(word);
          if (!p) return fail(text, 'via takes points in mm: via 40,20 40,30');
          via.push(p);
        }
      }
      const ends = split(rest, 'to');
      if (pcb === undefined || !ends) return fail(text, 'track PCB1 USB1.vbus to R1.a');
      return { command: { op, pcb, from: ends[0], to: ends[1], via, ...(width === undefined ? {} : { width }) } };
    }
    case 'plug': {
      const what = rest.shift();
      if (what === undefined || rest.shift()?.toLowerCase() !== 'into' || rest.length === 0) return fail(text, 'plug BANK1 into USB1 [flipped]');
      return { command: { op, what, into: rest[0], flipped: rest.slice(1).some((word) => /^(flipped|over|turned)$/i.test(word)) } };
    }
    case 'unplug':
      return rest[0] ? { command: { op, what: rest[0] } } : fail(text, 'unplug BANK1');
    default:
      return fail(text, `I don't know the command “${head}”`);
  }
}

/** Every line of a script: what each says, and the first that couldn't be read, if any. */
export function parseAll(lines: readonly string[]): { readonly commands: { readonly line: string; readonly command: Command }[]; readonly error?: string } {
  const commands: { line: string; command: Command }[] = [];
  for (const line of lines) {
    const parsed = parse(line);
    if (!parsed) continue;
    if ('error' in parsed) return { commands, error: parsed.error };
    commands.push({ line: line.trim(), command: parsed.command });
  }
  return { commands };
}
