import { describe, expect, it } from 'vitest';
import { EMPTY_BOARD, type Board, type PartKind } from '../builder/board';
import { partOf, run } from '../builder/fixtures';
import { KINDS } from '../kinds/models';
import { ALL_BOARD_KINDS } from '../layout/boards';
import { boardChecks } from '../layout/checks';
import { layoutOf } from '../layout/doc';
import { BoardSim } from '../sim';
import { apply, type ApplyContext } from './apply';
import { changesBoard } from './commands';
import { parse, parseAll } from './parse';
import { readBoard } from './read';

const EVERYTHING: ApplyContext = { parts: Object.keys(KINDS) as PartKind[], boards: ALL_BOARD_KINDS };

/** Runs command lines on a board, one after another, as Claude's would be: stops at the first refused. */
function script(lines: readonly string[], board: Board = EMPTY_BOARD, ctx: ApplyContext = EVERYTHING) {
  const { commands, error } = parseAll(lines);
  if (error) throw new Error(error);
  const said: string[] = [];
  let now = board;
  for (const { line, command } of commands) {
    if (!changesBoard(command)) continue;
    const done = apply(now, command, ctx);
    if ('error' in done) return { board: now, said, error: `${line}: ${done.error}` };
    now = done.board;
    said.push(done.says);
  }
  return { board: now, said, error: undefined };
}

/** The USB-C lamp on a breadboard, as breakout.test.ts builds it by hand, here from command lines only. */
const LAMP = [
  'board breadboard at 0,0 size 165.1x54.6',
  'add usbcbreakout into BB1 a27 pin vbus',
  'add resistor ohms=330 into BB1 e25',
  'add led into BB1 c23 pin anode turn 90',
  'wire BB1 b24 to BB1 b28',
  'add powerbank at -135,135',
  'add ground at -135,225',
  'wire BANK1.gnd to GND1.pin',
];

function ledAmps(board: Board) {
  const sim = new BoardSim();
  sim.sync(board);
  run(sim, 0.3);
  const led = board.parts.find((p) => p.label === 'D1');
  return led ? (partOf(sim, led.id).amps ?? 0) : 0;
}

describe('Claude’s commands', () => {
  it('build the USB-C lamp on a breadboard, every part where the hand-built one has it, and it lights either way up', () => {
    const built = script(LAMP);
    expect(built.error).toBeUndefined();
    expect(boardChecks(built.board)).toEqual([]);
    const read = readBoard(built.board, undefined);
    expect(read).toContain('USB1: USB-C breakout, on BB1: cc2 a32, dplus a31, dminus a30, cc1 a29, gnd a28, vbus a27');
    expect(read).toContain('R1: Resistor (ohms 330), on BB1: a e27, b e23');
    expect(read).toContain('on BB1: anode c23, cathode c24');
    // Unplugged, it's dark; plugged in either way up, it's lit (about 9.4 mA).
    expect(Math.abs(ledAmps(built.board))).toBeLessThan(1e-9);
    for (const way of ['plug BANK1 into USB1', 'plug BANK1 into USB1 flipped']) {
      const plugged = script([way], built.board);
      expect(plugged.error).toBeUndefined();
      const amps = ledAmps(plugged.board);
      expect(amps, way).toBeGreaterThan(0.007);
      expect(amps, way).toBeLessThan(0.011);
    }
  });

  it('say what they did in a sentence', () => {
    const built = script(LAMP.slice(0, 3));
    expect(built.said).toEqual([
      'Drew BB1, a breadboard 165.1 × 54.6 mm, its corner at (0.0, 0.0).',
      'Added USB1 (USB-C breakout), on BB1: cc2 a32, dplus a31, dminus a30, cc1 a29, gnd a28, vbus a27.',
      'Added R1 (Resistor), on BB1: a e27, b e23.',
    ]);
  });

  it('refuse in plain words, changing nothing: a part or a hole that isn’t there, a pin a part hasn’t, a setting it hasn’t', () => {
    const built = script(LAMP.slice(0, 3));
    const refused = (line: string) => {
      const parsed = parse(line);
      if (!parsed || 'error' in parsed || !changesBoard(parsed.command)) throw new Error(`not a board command: ${line}`);
      const done = apply(built.board, parsed.command, EVERYTHING);
      return 'error' in done ? done.error : undefined;
    };
    expect(refused('wire R7.a to BB1 e15')).toBe("There's no R7. Parts here: USB1, R1.");
    expect(refused('wire R1.a to BB1 z99')).toBe('BB1 has no hole z99.');
    expect(refused('wire R1.gate to BB1 e15')).toBe('R1 has no pin gate. Its pins: a, b.');
    expect(refused('set R1 farads=2')).toMatch(/^A Resistor has no setting farads/);
    expect(refused('add servo into BB2 a1')).toMatch(/^There's no circuit board BB2/);
    expect(refused('unplug USB1')).toBe("USB1 isn't plugged in.");
  });

  it('put one plug in a socket: a second is refused till the first is out', () => {
    const built = script(LAMP);
    const both = script(['add powerbank at -135,-100', 'plug BANK1 into USB1', 'plug BANK2 into USB1 flipped'], built.board);
    expect(both.error).toBe('plug BANK2 into USB1 flipped: USB1 has BANK1 in it already, and a socket takes one plug. Unplug BANK1 first.');
    const swapped = script(['add powerbank at -135,-100', 'plug BANK1 into USB1', 'unplug BANK1', 'plug BANK2 into USB1'], built.board);
    expect(swapped.error).toBeUndefined();
    expect(readBoard(swapped.board, undefined)).toContain('USB-C cables: BANK2 plugged into USB1.');
  });

  it('keep to a lesson’s parts, and its having no circuit boards', () => {
    const lesson: ApplyContext = { parts: ['battery', 'resistor', 'led'], boards: [] };
    expect(script(['add servo'], EMPTY_BOARD, lesson).error).toMatch(/isn't among the parts here/);
    expect(script(['board pcb at 0,0 size 40x30'], EMPTY_BOARD, lesson).error).toMatch(/aren’t part of this lesson/);
    expect(script(['add resistor ohms=220'], EMPTY_BOARD, lesson).error).toBeUndefined();
  });

  it('draw a PCB, put a socket and a resistor on it, run tracks pad to pad, solder, and take a track away', () => {
    const built = script([
      'board pcb at 0,0 size 60x40',
      'add usbc at 30,34 turn 90',
      'add resistor ohms=5100 at 22,20 turn 90',
      'track PCB1 USB1.cc2 to R1.b',
      'track PCB1 R1.a to USB1.gnd via 10,5 50,5',
      'solder PCB1 all',
    ]);
    expect(built.error).toBeUndefined();
    const pcb = layoutOf(built.board).boards[0];
    expect(pcb.tracks).toHaveLength(2);
    const gone = script(['delete PCB1.T1'], built.board);
    expect(layoutOf(gone.board).boards[0].tracks?.map((t) => t.id)).toEqual([pcb.tracks?.[1].id]);
  });

  it('take a part’s solder away with it: a new part put in its place starts unsoldered, and the count is right', () => {
    const built = script(['board pcb at 0,0 size 60x40', 'add resistor ohms=5100 at 22,20 turn 90', 'add led at 40,20', 'solder PCB1 all', 'delete R1']);
    expect(built.error).toBeUndefined();
    expect(layoutOf(built.board).boards[0].joints).toEqual(built.board.parts.filter((p) => p.label === 'D1').flatMap((p) => [`${p.id}.anode`, `${p.id}.cathode`]));
    const again = script(['add resistor ohms=5100 at 22,20 turn 90'], built.board);
    // (It takes the name the one taken away had.)
    expect(boardChecks(again.board).map((check) => check.title)).toContain("R1 isn't soldered");
  });

  it('refuse a track to a part that isn’t on the PCB (it would end on its symbol, joining nothing)', () => {
    const off = script(['board pcb at 0,0 size 60x40', 'add usbc at -30,20', 'add resistor at 22,20 turn 90', 'track PCB1 USB1.vbus to R1.a']);
    expect(off.error).toMatch(/USB1 isn't on PCB1, so a track can't reach its pins/);
  });

  it('refuse a part put over a PCB whose pads would hang off its edge', () => {
    // The socket's pads are a row 5.5 mm long down its middle: at the PCB's very corner, half of them are off it.
    const edge = script(['board pcb at 0,0 size 60x40', 'add usbc at 1,1']);
    expect(edge.error).toMatch(/doesn't fit on PCB1 at \(1, 1\): every one of its pads has to be over the board/);
    expect(script(['board pcb at 0,0 size 60x40', 'add usbc at 10,20']).error).toBeUndefined();
  });
});

describe('reading Claude’s command lines', () => {
  it('reads every kind of command, and says what one it can’t', () => {
    const lines = [
      'projects',
      'open My lamp',
      'new "Night light"',
      'lesson 3',
      'add led into BB1.c23 pin anode turn 90',
      'add resistor ohms=330 at 40, 20',
      'move R1 into BB1 e25',
      'turn R1 to 90',
      'delete R1 W2 PCB1.T1',
      'wire R1.a to BB1 e15',
      'track PCB1 USB1.vbus to R1.a via 10,5 20,5 width 1',
      'plug BANK1 into USB1 flipped',
      'solder PB1 all',
      'wait 2s',
      'say "Now the LED"',
      '# a comment',
      '',
    ];
    const { commands, error } = parseAll(lines);
    expect(error).toBeUndefined();
    expect(commands.map((c) => c.command.op)).toEqual(['projects', 'open', 'new', 'lesson', 'add', 'add', 'move', 'turn', 'delete', 'wire', 'track', 'plug', 'solder', 'wait', 'say']);
    expect(commands[4].command).toEqual({ op: 'add', kind: 'led', settings: {}, into: { board: 'BB1', hole: 'c23', pin: 'anode' }, turn: 90 });
    expect(commands[5].command).toEqual({ op: 'add', kind: 'resistor', settings: { ohms: 330 }, at: { x: 40, y: 20 } });
    expect(commands[10].command).toEqual({ op: 'track', pcb: 'PCB1', from: 'USB1.vbus', to: 'R1.a', via: [{ x: 10, y: 5 }, { x: 20, y: 5 }], width: 1 });
    expect(commands[13].command).toEqual({ op: 'wait', ms: 2000 });
    expect(parseAll(['fly R1 to the moon']).error).toMatch(/^I don't know the command “fly”/);
  });
});
