/**
 * The callout: it says what the Inspector says and nothing else, flags what's wrong before any number, sizes its
 * panel from its words, and stands beside the part inside the view, clear of the view's own controls.
 */
import { ADAFRUIT_3777_TT, FAULHABER_1516_009SR, TOWERPRO_SG90 } from '@bench/engine';
import { describe, expect, it } from 'vitest';
import { EMPTY_BOARD, addWire, type Board, type PartKind, type PlacedPart } from './board';
import { CALLOUT_ROWS, OFF_VIEW, PANEL, STAND_OFF, calloutFlag, calloutOf, calloutRows, inView, keepOff, panelSize, placeCallout } from './calloutPlan';
import { CATALOG } from './catalog';
import { place, run } from './fixtures';
import { hasModel } from './modelled';
import { VIEWS } from '../kinds/views';
import type { PartReading } from '../sim';
import { BoardSim } from '../sim/sim';

/** One of every kind of part that has a model, on one board, with a battery across a motor so that something runs. */
function everyKind(motor: 'faulhaber-1516' | 'tt' = 'faulhaber-1516') {
  let board: Board = EMPTY_BOARD;
  const ids = new Map<PartKind, string>();
  for (const kind of Object.keys(CATALOG) as PartKind[]) {
    if (!hasModel(kind)) continue;
    const made = kind === 'motor' ? place(board, kind, 0, 0, { model: motor }) : place(board, kind);
    board = made.board;
    ids.set(kind, made.id);
  }
  const [battery, spinning] = [ids.get('battery') ?? '', ids.get('motor') ?? ''];
  board = addWire(board, { part: battery, pin: 'plus' }, { part: spinning, pin: 'plus' });
  board = addWire(board, { part: spinning, pin: 'minus' }, { part: battery, pin: 'minus' });
  const sim = new BoardSim();
  sim.sync(board);
  run(sim, 2);
  const part = (kind: PartKind): PlacedPart => {
    const found = board.parts.find((one) => one.id === ids.get(kind));
    if (!found) throw new Error(`no ${kind} on the board`);
    return found;
  };
  return { board, sim, part };
}

describe('what a callout says', () => {
  const { board, sim, part } = everyKind();
  const snapshot = sim.getSnapshot();

  it('is the Inspector’s own rows, a few of them, in the Inspector’s own words: never a number of its own', () => {
    for (const one of board.parts) {
      const reading = snapshot.parts[one.id];
      if (!reading) throw new Error(`${one.kind} has no reading`);
      const pin = (id: string) => snapshot.pins[`${one.id}.${id}`] ?? 0;
      const inspector = VIEWS[one.kind].rows?.(one, reading, pin) ?? [];
      const text = calloutOf(one, snapshot);
      if (!text) throw new Error(`${one.kind} has no callout`);
      expect(text.rows.length, one.kind).toBeGreaterThan(0);
      expect(text.rows.length, one.kind).toBeLessThanOrEqual(CALLOUT_ROWS);
      for (const row of text.rows) expect(inspector, `${one.kind}: ${row[0]}`).toContainEqual(row);
      // Nothing it's rated for: that's the same whatever it's doing.
      for (const [name] of text.rows) expect(name, one.kind).not.toMatch(/rated for/i);
    }
  });

  it('has every row its kind names for it: a row renamed in the Inspector isn’t quietly dropped here', () => {
    for (const one of board.parts) {
      const named = VIEWS[one.kind].callout;
      if (!named) continue;
      const rows = calloutOf(one, snapshot)?.rows ?? [];
      expect(rows.map(([name]) => named.find((start) => name.startsWith(start))), one.kind).toEqual(named);
    }
  });

  it('gives a motor a dial of its speed against the fastest it’s made to turn, and a servo one of its arm’s travel', () => {
    const motor = calloutOf(part('motor'), snapshot);
    const rpm = snapshot.parts[part('motor').id]?.motor?.rpm ?? 0;
    expect(rpm).toBeGreaterThan(1000);
    expect(motor?.dial?.share).toBeCloseTo(rpm / FAULHABER_1516_009SR.maxRpm, 9);
    expect(motor?.dial?.full).toBe('of 15,000 rpm, the fastest it’s made for');
    // Running free on a fresh battery it's near the end of its dial, not past it.
    expect(motor?.dial?.share).toBeGreaterThan(0.8);
    expect(motor?.dial?.share).toBeLessThan(1);
    // What it reads is what the Inspector's Speed row reads.
    expect(motor?.rows.find(([name]) => name === 'Speed')?.[1]).toBe(motor?.dial?.text);
    const servo = calloutOf(part('servo'), snapshot);
    const angle = snapshot.parts[part('servo').id]?.servo?.angle ?? -1;
    expect(servo?.dial?.share).toBeCloseTo(angle / TOWERPRO_SG90.travelDegrees, 9);
    expect(servo?.dial?.full).toBe('of 180° of travel');
    expect(servo?.rows.find(([name]) => name === 'Arm')?.[1].startsWith(servo.dial?.text ?? '?')).toBe(true);
    // Nothing else turns.
    for (const one of board.parts) if (one.kind !== 'motor' && one.kind !== 'servo') expect(calloutOf(one, snapshot)?.dial, one.kind).toBeUndefined();
  });

  it('reads a gear motor’s dial at its output, where its wheel is', () => {
    const geared = everyKind('tt');
    const now = geared.sim.getSnapshot();
    const dial = calloutOf(geared.part('motor'), now)?.dial;
    const rpm = now.parts[geared.part('motor').id]?.motor?.rpm ?? 0;
    const gears = ADAFRUIT_3777_TT.gearRatio ?? 1;
    expect(gears).toBe(48);
    expect(dial?.share).toBeCloseTo(rpm / ADAFRUIT_3777_TT.maxRpm, 9);
    expect(dial?.full).toBe('of 275 rpm at its output, the fastest it’s made for');
    // On a 9 V battery it turns faster than it's made for (it's a 3 to 6 V motor): past the end of its dial, and the
    // circuit says it's over its rating too.
    expect(dial?.share).toBeGreaterThan(1);
    expect(calloutOf(geared.part('motor'), now)?.flag).toBe('Over its rating');
    expect(dial?.text).toBe(`${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(rpm / gears)} rpm`);
  });

  it('says nothing for a part the circuit has no reading for yet', () => {
    const added = place(board, 'resistor');
    const fresh = added.board.parts.find((one) => one.id === added.id);
    if (!fresh) throw new Error('nothing was added');
    expect(calloutOf(fresh, snapshot)).toBeUndefined();
  });
});

describe('what’s wrong with a part', () => {
  const reading = (over: Partial<PartReading>) => ({ written: true, burnt: false, over: false, ...over }) as PartReading;

  it('comes first: not written, then burnt out, then over its rating; nothing when nothing is', () => {
    expect(calloutFlag(reading({}))).toBeUndefined();
    expect(calloutFlag(reading({ over: true }))).toBe('Over its rating');
    expect(calloutFlag(reading({ over: true, burnt: true }))).toBe('Burnt out');
    expect(calloutFlag(reading({ written: false, burnt: true }))).toBe('Not written yet');
  });

  it('shows a part whose code isn’t written as the Inspector does: a dash for its current, never a nought', () => {
    const resistor = place(EMPTY_BOARD, 'resistor').board.parts[0];
    const unwritten = reading({ written: false, amps: undefined, volts: 0, watts: 0, celsius: undefined });
    const rows = calloutRows(VIEWS.resistor, resistor, unwritten, () => 0);
    expect(rows[0]).toEqual(['Current through it', '—']);
  });
});

describe('the panel', () => {
  it('is as wide as its longest row needs, between its narrowest and its widest, and as tall as its rows', () => {
    const short = panelSize('R1 Resistor', { rows: [['Across it', '9.02 V']], flag: undefined, dial: undefined });
    expect(short).toEqual({ width: PANEL.narrowest, height: 19 + 22 + 16 });
    const long = panelSize('U1 ESP32 board', { rows: [['5V pin', '9.21 V · 79.5 mA in at the pin'], ['3V3 to GND', '3.30 V']], flag: undefined, dial: undefined });
    expect(long.width).toBeGreaterThan(280);
    expect(long.width).toBeLessThanOrEqual(PANEL.widest);
    expect(long.height - short.height).toBe(19);
    const endless = panelSize('X', { rows: [['Something', 'a value so long that no panel should ever be asked to hold all of it on one line']], flag: undefined, dial: undefined });
    expect(endless.width).toBe(PANEL.widest);
  });

  it('makes room for a flag and for a dial', () => {
    const rows = [['Speed', '8,200 rpm']] as const;
    const plain = panelSize('M1 Motor', { rows, flag: undefined, dial: undefined });
    const flagged = panelSize('M1 Motor', { rows, flag: 'Burnt out', dial: undefined });
    const dialled = panelSize('M1 Motor', { rows, flag: undefined, dial: { text: '8,200 rpm', share: 0.6, full: 'of 12,900 rpm, free on 9 V' } });
    expect(flagged.height - plain.height).toBe(20);
    expect(dialled.height - plain.height).toBe(PANEL.dialHigh);
    expect(dialled.width).toBeGreaterThanOrEqual(PANEL.withDial);
  });
});

describe('where the panel stands', () => {
  const view = { width: 1200, height: 800 };
  const panel = { width: 220, height: 110 };
  const boxOf = (placed: ReturnType<typeof placeCallout>, size = panel) => ({
    left: placed.side === 'right' ? placed.corner.x : placed.corner.x - size.width,
    right: placed.side === 'right' ? placed.corner.x + size.width : placed.corner.x,
    top: placed.corner.y - size.height,
    bottom: placed.corner.y,
  });

  it('is up and to the right of the part, its leader running level into its bottom corner', () => {
    const placed = placeCallout({ x: 600, y: 400 }, panel, view);
    expect(placed.side).toBe('right');
    expect(placed.corner).toEqual({ x: 600 + STAND_OFF.across, y: 400 - STAND_OFF.up });
    expect(placed.elbow.y).toBe(placed.corner.y);
    expect(placed.elbow.x).toBeLessThan(placed.corner.x);
    expect(placed.elbow.x).toBeGreaterThan(600);
  });

  it('goes to the left where there’s no room on the right', () => {
    const placed = placeCallout({ x: 1150, y: 400 }, panel, view);
    expect(placed.side).toBe('left');
    expect(boxOf(placed).right).toBe(1150 - STAND_OFF.across);
    expect(placed.elbow.x).toBeGreaterThan(placed.corner.x);
  });

  it('has nothing to stand beside once the part has left the view', () => {
    expect(inView({ x: 600, y: 400 }, view)).toBe(true);
    // A model is bigger than the point it's about: just past the edge still counts.
    expect(inView({ x: -OFF_VIEW, y: 400 }, view)).toBe(true);
    expect(inView({ x: view.width + OFF_VIEW, y: view.height + OFF_VIEW }, view)).toBe(true);
    for (const gone of [
      { x: -OFF_VIEW - 1, y: 400 },
      { x: 600, y: -OFF_VIEW - 1 },
      { x: view.width + OFF_VIEW + 1, y: 400 },
      { x: 600, y: view.height + OFF_VIEW + 1 },
      { x: 3000, y: 3000 },
    ]) {
      expect(inView(gone, view), JSON.stringify(gone)).toBe(false);
    }
  });

  it('stays inside the view wherever the part is in it, right up to its edges', () => {
    for (const anchor of [
      { x: 5, y: 5 },
      { x: 1195, y: 5 },
      { x: 5, y: 795 },
      { x: 1195, y: 795 },
      { x: -400, y: 300 },
      { x: 600, y: -900 },
      { x: 3000, y: 3000 },
    ]) {
      const box = boxOf(placeCallout(anchor, panel, view));
      expect(box.left, JSON.stringify(anchor)).toBeGreaterThanOrEqual(0);
      expect(box.top, JSON.stringify(anchor)).toBeGreaterThanOrEqual(0);
      expect(box.right, JSON.stringify(anchor)).toBeLessThanOrEqual(view.width);
      expect(box.bottom, JSON.stringify(anchor)).toBeLessThanOrEqual(view.height);
    }
  });

  it('comes down to just under the row that says what’s in focus, sooner than be on it', () => {
    // A short board (588 high, 606 wide), the part in focus in the middle of it, the row just under the Look switch.
    const short = { width: 606, height: 588 };
    const row = { x: 128, y: 95, width: 448, height: 41 };
    const anchor = { x: 303, y: 250 };
    const free = boxOf(placeCallout(anchor, panel, short));
    // Left to itself it would be on the row.
    expect(free.top).toBeLessThan(row.y + row.height);
    const under = placeCallout(anchor, panel, short, [], [row]);
    const box = boxOf(under);
    expect(box.top).toBeGreaterThanOrEqual(row.y + row.height);
    expect(box.top - (row.y + row.height)).toBeLessThanOrEqual(12);
    // Still on the same side of the part and inside the view, its leader running level into its corner.
    expect(under.side).toBe('right');
    expect(box.bottom).toBeLessThanOrEqual(short.height);
    expect(under.elbow.y).toBe(under.corner.y);
    // A row it isn't on changes nothing: the part low in a tall view.
    expect(placeCallout({ x: 600, y: 600 }, panel, view, [], [{ x: 376, y: 12, width: 448, height: 41 }])).toEqual(placeCallout({ x: 600, y: 600 }, panel, view));
  });

  it('takes the other side to keep off the view’s own controls, and off the heat map’s key while that’s shown', () => {
    const corners = keepOff(view, false);
    expect(keepOff(view, true)).toHaveLength(corners.length + 1);
    // A part just right of the top-left controls, low enough that a panel to its left would be over them.
    const nearControls = placeCallout({ x: 250, y: 200 }, panel, view, corners);
    expect(nearControls.side).toBe('right');
    const overlaps = (placed: ReturnType<typeof placeCallout>, avoid: ReturnType<typeof keepOff>) => {
      const box = boxOf(placed);
      return avoid.some((other) => box.left < other.x + other.width && other.x < box.right && box.top < other.y + other.height && other.y < box.bottom);
    };
    expect(overlaps(nearControls, corners)).toBe(false);
    // A part left of the heat map's key: its panel would be over the key on the right, so it goes left.
    const key = keepOff(view, true);
    const nearKey = placeCallout({ x: 900, y: 600 }, panel, view, key);
    expect(nearKey.side).toBe('left');
    expect(overlaps(nearKey, key)).toBe(false);
    expect(placeCallout({ x: 900, y: 600 }, panel, view, corners).side).toBe('right');
  });
});
