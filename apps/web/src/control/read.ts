/**
 * The board as Claude reads it: every part (where it is, its settings, what its Inspector says right now), the wires,
 * the circuit boards and their tracks, the USB-C cables, and the checks. In plain lines, names as the board shows them.
 */
import type { Board, PlacedPart } from '../builder/board';
import { CATALOG, pinAt } from '../builder/catalog';
import { formatSI } from '../format';
import { VIEWS } from '../kinds/views';
import { cablesOf, cableWires } from '../kinds/usb/cable';
import { pluggedInto } from '../kinds/usb/plug';
import { boardChecks } from '../layout/checks';
import { layoutOf, type CircuitBoardDoc } from '../layout/doc';
import { holeUnderPoint } from '../layout/holes';
import type { BoardSnapshot } from '../sim/readings';
import type { VehicleReading } from '../sim/car';
import { MM_PER_UNIT } from '../three/board/scale';
import { namedParts, trackName } from './address';

const mm = (n: number) => n.toFixed(1);

/** Where a part is: in which holes of which circuit board (each of its legs), or where on the table. */
export function whereIs(board: Board, part: PlacedPart): string {
  const doc = part.onBoard === undefined ? undefined : layoutOf(board).boards.find((one) => one.id === part.onBoard);
  if (!doc) return `on the table at (${mm(part.x * MM_PER_UNIT)}, ${mm(part.y * MM_PER_UNIT)}) mm${part.rotation === 0 ? '' : `, turned ${String(part.rotation)}°`}`;
  const legs = CATALOG[part.kind].pins.map((pin) => {
    if (doc.kind === 'pcb') return pin.id;
    const hole = holeUnderPoint(doc, pinAt(part, pin.id));
    return `${pin.id} ${hole?.id ?? '(no hole)'}`;
  });
  return doc.kind === 'pcb' ? `on ${doc.label} at (${mm(part.x * MM_PER_UNIT)}, ${mm(part.y * MM_PER_UNIT)}) mm, turned ${String(part.rotation)}°` : `on ${doc.label}: ${legs.join(', ')}`;
}

/** A part's settings, as words: `ohms 330`. */
const settingsOf = (part: PlacedPart) =>
  Object.entries(part.props)
    .map(([key, value]) => `${key} ${String(value)}`)
    .join(', ');

/** What a part's Inspector says now: its state line and its rows. Nothing until the circuit has run a step with it. */
export function inspectorOf(part: PlacedPart, snapshot: BoardSnapshot | undefined): string[] {
  const reading = snapshot?.parts[part.id];
  if (!snapshot || !reading) return [];
  const view = VIEWS[part.kind];
  const pin = (id: string) => snapshot.pins[`${part.id}.${id}`] ?? 0;
  const lines: string[] = [];
  const state = view.state?.(reading, part, pin);
  if (state) lines.push(state);
  if (reading.over && view.overWarning) lines.push(`Warning: ${view.overWarning(part, reading) ?? ''}`);
  if (reading.burnt) lines.push('Burnt out.');
  const rows = view.rows?.(part, reading, pin) ?? [['Current', reading.amps === undefined ? '—' : formatSI(reading.amps, 'A', { floor: 1e-9 })]];
  for (const [name, value] of rows) lines.push(`${name}: ${value}`);
  return lines;
}

/** One part, as a line and its Inspector under it. */
export function readPart(board: Board, part: PlacedPart, snapshot: BoardSnapshot | undefined): string {
  const kind = CATALOG[part.kind].name;
  const named = part.name ? ` “${part.name}”` : '';
  const settings = settingsOf(part);
  const plugged = pluggedInto(board, part.id);
  const plug = plugged ? `; plugged into ${board.parts.find((one) => one.id === plugged.socket)?.label ?? '?'}${plugged.flipped ? ', turned over' : ''}` : '';
  const head = `${part.label}${named}: ${kind}${settings ? ` (${settings})` : ''}, ${whereIs(board, part)}${plug}`;
  const inspector = inspectorOf(part, snapshot).map((line) => `    ${line}`);
  return [head, ...inspector].join('\n');
}

function readCircuitBoard(doc: CircuitBoardDoc): string {
  const tracks = (doc.tracks ?? []).map((track) => `${trackName(doc, track)} ${String(track.width)} mm: ${track.points.map((p) => `(${mm(p.x)}, ${mm(p.y)})`).join(' → ')}`);
  const cuts = doc.cuts?.length ? `, ${String(doc.cuts.length)} cuts` : '';
  const joints = doc.joints ? `, ${String(doc.joints.length)} joints soldered` : '';
  return [`${doc.label}: ${doc.kind} ${mm(doc.width)} × ${mm(doc.height)} mm, corner at (${mm(doc.x)}, ${mm(doc.y)})${cuts}${joints}`, ...tracks.map((line) => `    ${line}`)].join('\n');
}

/** A wire's two ends, named: `R1.a` or `BB1 e15`. */
function endName(board: Board, ref: { readonly part: string; readonly pin: string }): string {
  const part = board.parts.find((one) => one.id === ref.part);
  if (!part) return '?';
  if (part.kind === 'hole') {
    const doc = layoutOf(board).boards.find((one) => one.id === part.onBoard);
    return `${doc?.label ?? '?'} ${String(part.props.hole)}`;
  }
  if (part.kind === 'junction') return `a tap (${part.label})`;
  return `${part.label}.${ref.pin}`;
}

/** The whole board, or one thing on it (a part, a circuit board), as lines of text. */
/** The car, in a line: whether it can drive, where it is in its room and how it's going. */
function readCar(car: VehicleReading): string {
  const degrees = (radians: number) => `${String(Math.round((radians * 180) / Math.PI))}°`;
  const where = `at (${car.pose.x.toFixed(2)}, ${car.pose.y.toFixed(2)}) m in its room, facing ${degrees(car.pose.heading)}, going ${car.speed.toFixed(2)} m/s`;
  const done = `driven ${car.distance.toFixed(2)} m since it was put down, ${String(car.hits)} bumps, ${degrees(car.course.round)} round the cone`;
  const spinning = car.wheels.filter((wheel) => wheel.slipping).map((wheel) => wheel.name);
  const slip = spinning.length > 0 ? `; slipping: ${spinning.join(', ')}` : '';
  const weight = `${String(Math.round(car.mass * 1000))} g`;
  return car.drives
    ? `${weight}, ${where}; ${done}${slip}.${car.problems.length > 0 ? ` ${car.problems.join(' ')}` : ''}`
    : `${weight}; it can't drive yet. ${car.problems.join(' ')}`;
}

export function readBoard(board: Board, snapshot: BoardSnapshot | undefined, what?: string): string {
  if (what !== undefined) {
    const part = namedParts(board).find((one) => one.label.toLowerCase() === what.toLowerCase());
    if (part) return readPart(board, part, snapshot);
    const doc = layoutOf(board).boards.find((one) => one.label.toLowerCase() === what.toLowerCase());
    if (doc) return readCircuitBoard(doc);
    return `There's no ${what}. Parts here: ${namedParts(board).map((one) => one.label).join(', ') || 'none'}.`;
  }
  const docs = layoutOf(board).boards;
  const parts = namedParts(board);
  const cables = cablesOf(board).filter((cable) => cable.socket !== undefined);
  // A USB-C cable's three wires are the cable: said as a cable, not as wires.
  const cabled = cableWires(board);
  const wires = board.wires.filter((wire) => !cabled.has(wire.id));
  const labelOf = (id: string | undefined) => board.parts.find((one) => one.id === id)?.label ?? '?';
  const lines: string[] = [];
  lines.push(docs.length === 0 ? 'Circuit boards: none.' : 'Circuit boards:', ...docs.map((doc) => `  ${readCircuitBoard(doc).replace(/\n/g, '\n  ')}`));
  lines.push(parts.length === 0 ? 'Parts: none.' : 'Parts:', ...parts.map((part) => `  ${readPart(board, part, snapshot).replace(/\n/g, '\n  ')}`));
  lines.push(wires.length === 0 ? 'Wires: none.' : `Wires: ${wires.map((wire) => `${wire.label} ${endName(board, wire.a)} – ${endName(board, wire.b)}`).join('; ')}.`);
  if (cables.length > 0) lines.push(`USB-C cables: ${cables.map((cable) => `${labelOf(cable.owner)} plugged into ${labelOf(cable.socket)}`).join('; ')}.`);
  const car = snapshot?.vehicle;
  if (car) lines.push(`Car: ${readCar(car)}`);
  const air = snapshot?.air;
  const radios = Object.values(snapshot?.programs ?? {}).some((program) => program.radio.wifi);
  if (air && (radios || air.failed !== undefined)) {
    const link = air.failed ?? (air.unwritten ? 'your radio link isn’t written yet: nothing gets through' : 'messages go by your radio link');
    lines.push(`Air: ${car ? `you're ${String(air.you.metres)} m from where the car starts, ${String(air.you.walls)} walls between; ` : ''}${link}.`);
  }
  const checks = boardChecks(board);
  lines.push(checks.length === 0 ? 'Checks: nothing to fix.' : `Checks: ${checks.map((check) => `${check.title}. ${check.detail}`).join(' | ')}`);
  if (snapshot?.error) lines.push(`Circuit: ${snapshot.error}`);
  return lines.join('\n');
}
