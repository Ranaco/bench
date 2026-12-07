/**
 * The circuit boards on the board, drawn in millimetres (the caller scales them to the board's units): a breadboard
 * as BusBoard draws one, a perfboard's pads, a stripboard's strips, a PCB's green. Each one's group carries
 * `data-cboard` (its id), which is how a press on it is told from a press on the table.
 */
import { useId } from 'react';
import { columnX, PITCH, railColumns, railY, RAILS, ROWS, rowY } from './breadboard';
import { breadboardShape, stripsAlongRows, type Placed, type TableHole } from './boards';
import type { CircuitBoardDoc } from './doc';
import { danglingEnds } from './islands';
import type { Point } from '../geometry';

const pointsOf = (points: readonly Point[]) => points.map((p) => `${String(p.x)},${String(p.y)}`).join(' ');

interface CircuitBoardsProps {
  readonly boards: readonly CircuitBoardDoc[];
  readonly picked: readonly string[];
  /** The holes joined to the one pointed at, lit. */
  readonly lit: readonly TableHole[];
  /** The hole nearest the pointer, and its board: lines cross there, along its row and its column. */
  readonly near?: { readonly board: Placed; readonly hole: TableHole };
  /** The hole pointed at (close enough that a press starts a wire there): it's ringed. */
  readonly pointed?: { readonly board: Placed; readonly hole: TableHole };
  /** A board being drawn: as it would go down. */
  readonly draft: Placed | undefined;
  /** Each PCB's pads: where the legs of the parts on it are, and how wide each pad is, mm. */
  readonly pads?: ReadonlyMap<string, readonly PadShown[]>;
  /** A track being drawn: where it would run, and how wide. */
  readonly draftTrack?: { readonly points: readonly Point[]; readonly width: number };
  /** Each board's solder as it's seen (layout/solder.ts jointsShown): where each blob is, on how wide a pad, mm. */
  readonly joints?: ReadonlyMap<string, readonly SolderSpot[]>;
  /** The soldering iron held: the holes with something in them not yet soldered, mm (ringed), and a line it's drawing. */
  readonly loose?: readonly SolderSpot[];
  readonly solderDraft?: { readonly board: string; readonly holes: readonly string[] };
}

/**
 * A spot solder goes on, mm: where, and how wide its pad is (a hole's on a stripboard or perfboard: 2.54 apart). A
 * blob on it, or the ring round one not yet soldered, is drawn to fit it: no wider than the pads are apart.
 */
export interface SolderSpot {
  readonly at: Point;
  readonly pad: number;
}

/** The radius of solder on a spot, mm: a hole's blob, or less on a small pad, never over its edge by more than a little. */
const blobRadius = (spot: SolderSpot) => Math.min(0.95, spot.pad / 2 + 0.1);
/** The radius of the ring round a spot still to solder. */
const ringRadius = (spot: SolderSpot) => Math.min(1.1, spot.pad / 2 + 0.15);

/** A pad on a PCB as it's drawn: where, and how wide, mm. */
export interface PadShown {
  readonly at: Point;
  readonly size: number;
}

export function CircuitBoards({ boards, picked, lit, near, pointed, draft, pads, draftTrack, joints, loose = [], solderDraft }: CircuitBoardsProps) {
  return (
    <g className="circuit-boards">
      {boards.map((doc) => (
        <BoardView key={doc.id} board={doc} id={doc.id} label={doc.label} picked={picked.includes(doc.id)} />
      ))}
      {boards.map((doc) => (
        <Solder key={`solder-${doc.id}`} board={doc} joints={joints?.get(doc.id) ?? []} draft={solderDraft?.board === doc.id ? solderDraft : undefined} />
      ))}
      {loose.map((spot, i) => (
        <circle key={i} className="hole-loose" cx={spot.at.x} cy={spot.at.y} r={ringRadius(spot)} />
      ))}
      {boards.map(
        (doc) =>
          doc.kind === 'pcb' && (
            <g key={`copper-${doc.id}`} className="pcb-copper">
              {(pads?.get(doc.id) ?? []).map(({ at, size }, i) => (
                <circle key={i} className="pcb-pad" cx={at.x} cy={at.y} r={size / 2} />
              ))}
              {(doc.tracks ?? []).map((track) => (
                <g key={track.id} data-track={track.id} className={picked.includes(track.id) ? 'pcb-track picked' : 'pcb-track'}>
                  <polyline className="pcb-track-hit" points={pointsOf(track.points)} strokeWidth={Math.max(track.width, 1.6)} />
                  <polyline className="pcb-track-copper" points={pointsOf(track.points)} strokeWidth={track.width} />
                </g>
              ))}
              {/* A track's end that touches nothing (short of a pad, on no other track): ringed, as a loose leg is. */}
              {danglingEnds(doc.tracks ?? [], pads?.get(doc.id) ?? []).map(({ track, at }) => (
                <circle key={`${track}-${String(at.x)}-${String(at.y)}`} className="track-dangling" cx={at.x} cy={at.y} r={1.1} />
              ))}
            </g>
          ),
      )}
      {draftTrack && <polyline className="pcb-track-copper draft" points={pointsOf(draftTrack.points)} strokeWidth={draftTrack.width} />}
      {near && (
        <g className="hole-cross">
          <line x1={near.board.x} y1={near.hole.at.y} x2={near.board.x + near.board.width} y2={near.hole.at.y} />
          <line x1={near.hole.at.x} y1={near.board.y} x2={near.hole.at.x} y2={near.board.y + near.board.height} />
        </g>
      )}
      {lit.map((hole) => (
        <circle key={hole.id} className="hole-lit" cx={hole.at.x} cy={hole.at.y} r={0.75} />
      ))}
      {pointed && <circle className="hole-ring" cx={pointed.hole.at.x} cy={pointed.hole.at.y} r={1.15} />}
      {draft && (
        <>
          <BoardView board={draft} label="" picked={false} draft />
          <rect className="draw-rect" x={draft.x} y={draft.y} width={draft.width} height={draft.height} />
        </>
      )}
    </g>
  );
}

interface BoardViewProps {
  readonly board: Placed;
  readonly id?: string;
  readonly label: string;
  readonly picked: boolean;
  /** Being drawn: not yet down. */
  readonly draft?: boolean;
}

/** A circuit board, in millimetres. */
function BoardView({ board, id, label, picked, draft = false }: BoardViewProps) {
  const className = `circuit-board ${board.kind}${picked ? ' picked' : ''}${draft ? ' draft' : ''}`;
  return (
    <g className={className} data-cboard={id}>
      {board.kind === 'breadboard' ? (
        <BreadboardBody board={board} label={label} />
      ) : board.kind === 'chassis' ? (
        <ChassisBody board={board} label={label} />
      ) : (
        <HoleBoardBody board={board} label={label} />
      )}
      {picked && <rect className="board-picked" x={board.x - 1} y={board.y - 1} width={board.width + 2} height={board.height + 2} rx={2} />}
    </g>
  );
}

/** Where a stripboard's or perfboard's hole is, mm. */
function holeSpot(board: Placed, id: string): Point {
  const [row, column] = id.split(':').map(Number);
  return { x: board.x + (column - 0.5) * PITCH, y: board.y + (row - 0.5) * PITCH };
}

/** A blob of solder across two neighbouring holes' pads, from one hole's middle to the other's. */
function SolderBridge({ board, a, b, className }: { readonly board: Placed; readonly a: string; readonly b: string; readonly className: string }) {
  const [p, q] = [holeSpot(board, a), holeSpot(board, b)];
  const width = 1.7;
  return <rect className={className} x={Math.min(p.x, q.x) - width / 2} y={Math.min(p.y, q.y) - width / 2} width={Math.abs(p.x - q.x) + width} height={Math.abs(p.y - q.y) + width} rx={width / 2} />;
}

/**
 * A board's solder, seen through it as its copper is: a blob on each soldered hole, a bar for each bridge; and a line
 * of it the iron's drawing, faint.
 */
function Solder({ board, joints, draft }: { readonly board: Placed; readonly joints: readonly SolderSpot[]; readonly draft?: { readonly holes: readonly string[] } }) {
  if (joints.length === 0 && (board.bridges ?? []).length === 0 && !draft) return null;
  return (
    <g className="solder">
      {(board.bridges ?? []).map((bridge) => {
        const [a, b] = bridge.split('|');
        return <SolderBridge key={bridge} board={board} a={a} b={b} className="hb-solder" />;
      })}
      {joints.map((spot) => (
        <circle key={`${String(spot.at.x)},${String(spot.at.y)}`} className="hb-solder" cx={spot.at.x} cy={spot.at.y} r={blobRadius(spot)} />
      ))}
      {draft?.holes.map((id, i) =>
        i === 0 ? null : <SolderBridge key={`${draft.holes[i - 1]}|${id}`} board={board} a={draft.holes[i - 1]} b={id} className="hb-solder draft" />,
      )}
    </g>
  );
}

/** A rail's name, as it can go in an id. */
const railKey = (rail: string) => rail.replace('+', 'plus').replace('-', 'minus');

/** Where the numbers are printed along a breadboard: every fifth column, and the first. */
const numbered = (columns: number) => Array.from({ length: columns }, (_, i) => i + 1).filter((column) => column === 1 || column % 5 === 0);

/** A breadboard, as BusBoard draws one: lying long side across, or standing (turned a quarter turn clockwise). */
function BreadboardBody({ board, label }: { readonly board: Placed; readonly label: string }) {
  // Its patterns' ids: its own, on a page that may show several boards.
  const id = `bb${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const shape = breadboardShape(board);
  const across = board.width >= board.height;
  const long = across ? board.width : board.height;
  const short = across ? board.height : board.width;
  const rails = shape.rails ? railColumns(shape) : [];
  const railEnds = rails.length > 0 ? [columnX(shape, rails[rails.length - 1]) - 2, columnX(shape, rails[0]) + 2] : [0, 0];
  const hole = 1.0;
  const round = !shape.rails; // the narrow kind, as BB170, has round holes; the others square
  return (
    <g transform={across ? `translate(${String(board.x)} ${String(board.y)})` : `translate(${String(board.x + board.width)} ${String(board.y)}) rotate(90)`}>
      <rect className="bb-body" width={long} height={short} rx={1.6} />
      <rect className="bb-channel" x={0.8} y={short / 2 - 1.1} width={long - 1.6} height={2.2} rx={0.6} />
      {rails.length > 0 && (
        <>
          {/* The colour legend on the rails: red by each +, black by each −. */}
          <line className="bb-rail-plus" x1={railEnds[0]} x2={railEnds[1]} y1={railY(shape, 'top+') - 1.6} y2={railY(shape, 'top+') - 1.6} />
          <line className="bb-rail-minus" x1={railEnds[0]} x2={railEnds[1]} y1={railY(shape, 'top-') + 1.6} y2={railY(shape, 'top-') + 1.6} />
          <line className="bb-rail-plus" x1={railEnds[0]} x2={railEnds[1]} y1={railY(shape, 'bottom+') - 1.6} y2={railY(shape, 'bottom+') - 1.6} />
          <line className="bb-rail-minus" x1={railEnds[0]} x2={railEnds[1]} y1={railY(shape, 'bottom-') + 1.6} y2={railY(shape, 'bottom-') + 1.6} />
          {RAILS.map((rail) => (
            <text key={rail} className={rail.endsWith('+') ? 'bb-sign plus' : 'bb-sign minus'} x={railEnds[1] + 1.6} y={railY(shape, rail) + 0.7}>
              {rail.endsWith('+') ? '+' : '−'}
            </text>
          ))}
        </>
      )}
      {/*
        The holes, as patterns (hundreds of them, drawn as a handful of shapes: the tilted 3D table redraws them all
        whenever it turns): the two blocks of columns on one grid (E to F, across the channel, is three holes), and
        each rail its own, five holes and a gap.
      */}
      <defs>
        <pattern id={`${id}-holes`} x={columnX(shape, shape.columns) - PITCH / 2} y={rowY(shape, 'a') - PITCH / 2} width={PITCH} height={PITCH} patternUnits="userSpaceOnUse">
          {round ? <circle className="bb-hole" cx={PITCH / 2} cy={PITCH / 2} r={hole / 2} /> : <rect className="bb-hole" x={(PITCH - hole) / 2} y={(PITCH - hole) / 2} width={hole} height={hole} />}
        </pattern>
        {rails.length > 0 &&
          RAILS.map((rail) => (
            <pattern key={rail} id={`${id}-${railKey(rail)}`} x={railEnds[0] + 2 - PITCH / 2} y={railY(shape, rail) - PITCH / 2} width={6 * PITCH} height={PITCH} patternUnits="userSpaceOnUse">
              {[0, 1, 2, 3, 4].map((n) => (
                <rect key={n} className="bb-hole" x={n * PITCH + (PITCH - hole) / 2} y={(PITCH - hole) / 2} width={hole} height={hole} />
              ))}
            </pattern>
          ))}
      </defs>
      {(['a', 'f'] as const).map((first) => (
        <rect key={first} x={columnX(shape, shape.columns) - PITCH / 2} y={rowY(shape, first) - PITCH / 2} width={shape.columns * PITCH} height={5 * PITCH} fill={`url(#${id}-holes)`} />
      ))}
      {rails.length > 0 &&
        RAILS.map((rail) => (
          <rect key={rail} x={railEnds[0] + 2 - PITCH / 2} y={railY(shape, rail) - PITCH / 2} width={(rails.length / 5) * 6 * PITCH} height={PITCH} fill={`url(#${id}-${railKey(rail)})`} />
        ))}
      {numbered(shape.columns).map((column) => (
        <g key={column}>
          <text className="bb-legend" x={columnX(shape, column)} y={rowY(shape, 'a') - 1.6}>
            {column}
          </text>
          <text className="bb-legend" x={columnX(shape, column)} y={rowY(shape, 'j') + 2.6}>
            {column}
          </text>
        </g>
      ))}
      {ROWS.map((row) => (
        <g key={row}>
          <text className="bb-legend" x={columnX(shape, 1) + 2.4} y={rowY(shape, row) + 0.55}>
            {row.toUpperCase()}
          </text>
          <text className="bb-legend" x={columnX(shape, shape.columns) - 2.4} y={rowY(shape, row) + 0.55}>
            {row.toUpperCase()}
          </text>
        </g>
      ))}
      <text className="board-label" x={1.6} y={short / 2 + 0.6}>
        {label}
      </text>
    </g>
  );
}

/** How far apart a chassis plate's fixing holes are, mm, starting half that in from its corner (Bench's design). */
const CHASSIS_HOLE_PITCH = 10;

/** A car's chassis: a plate with rows of fixing holes, the way a kit's is cut, and nothing joined to anything. */
function ChassisBody({ board, label }: { readonly board: Placed; readonly label: string }) {
  const id = `chassis-${String(board.x)}-${String(board.y)}`;
  return (
    <g>
      <rect className="ch-body" x={board.x} y={board.y} width={board.width} height={board.height} rx={4} />
      <defs>
        <pattern id={id} x={board.x + CHASSIS_HOLE_PITCH / 2} y={board.y + CHASSIS_HOLE_PITCH / 2} width={CHASSIS_HOLE_PITCH} height={CHASSIS_HOLE_PITCH} patternUnits="userSpaceOnUse">
          <circle className="ch-hole" cx={0} cy={0} r={1.5} />
        </pattern>
      </defs>
      <rect x={board.x + 2} y={board.y + 2} width={Math.max(0, board.width - 4)} height={Math.max(0, board.height - 4)} fill={`url(#${id})`} />
      {label !== '' && (
        <text className="board-label on-dark" x={board.x + 1} y={board.y - 1.2}>
          {label}
        </text>
      )}
    </g>
  );
}

/**
 * A perfboard, a stripboard or a PCB. The holes are a pattern (a board can have thousands); a stripboard's copper
 * strips show through, as you'd see them holding it to the light.
 */
function HoleBoardBody({ board, label }: { readonly board: Placed; readonly label: string }) {
  const id = `holes-${board.kind}-${String(board.x)}-${String(board.y)}`;
  const strips = board.kind === 'stripboard';
  const alongRows = stripsAlongRows(board);
  const count = Math.round((alongRows ? board.height : board.width) / PITCH);
  const along = Math.round((alongRows ? board.width : board.height) / PITCH);
  // Each strip's cuts, as places along it (1 to `along`): its copper is drawn in pieces between them.
  const cutsOn = (line: number) =>
    (board.cuts ?? [])
      .map((id) => id.split(':').map(Number))
      .filter(([row, column]) => (alongRows ? row : column) === line + 1)
      .map(([row, column]) => (alongRows ? column : row))
      .sort((a, b) => a - b);
  const piecesOf = (line: number) => {
    const pieces: [number, number][] = [];
    let from = 1;
    for (const cut of cutsOn(line)) {
      if (cut > from) pieces.push([from, cut - 1]);
      from = cut + 1;
    }
    if (from <= along) pieces.push([from, along]);
    return pieces;
  };
  return (
    <g>
      <rect className="hb-body" x={board.x} y={board.y} width={board.width} height={board.height} rx={board.kind === 'pcb' ? 1 : 0.4} />
      {strips &&
        Array.from({ length: count }, (_, i) =>
          piecesOf(i).map(([first, last]) => {
            const start = (first - 1) * PITCH + 0.3;
            const length = (last - first + 1) * PITCH - 0.6;
            return alongRows ? (
              <rect key={`${String(i)}-${String(first)}`} className="hb-strip" x={board.x + start} y={board.y + i * PITCH + 0.3} width={length} height={PITCH - 0.6} />
            ) : (
              <rect key={`${String(i)}-${String(first)}`} className="hb-strip" x={board.x + i * PITCH + 0.3} y={board.y + start} width={PITCH - 0.6} height={length} />
            );
          }),
        )}
      {/* A cut: the copper drilled away round the hole. */}
      {strips &&
        (board.cuts ?? []).map((id) => {
          const [row, column] = id.split(':').map(Number);
          return <circle key={id} className="hb-cut" cx={board.x + (column - 0.5) * PITCH} cy={board.y + (row - 0.5) * PITCH} r={1.05} />;
        })}
      {board.kind !== 'pcb' && (
        <>
          <defs>
            <pattern id={id} x={board.x} y={board.y} width={PITCH} height={PITCH} patternUnits="userSpaceOnUse">
              {!strips && <circle className="hb-pad" cx={PITCH / 2} cy={PITCH / 2} r={0.9} />}
              <circle className="hb-hole" cx={PITCH / 2} cy={PITCH / 2} r={0.5} />
            </pattern>
          </defs>
          <rect x={board.x} y={board.y} width={board.width} height={board.height} fill={`url(#${id})`} />
        </>
      )}
      {label !== '' && (
        <text className="board-label on-dark" x={board.x + 1} y={board.y - 1.2}>
          {label}
        </text>
      )}
    </g>
  );
}
