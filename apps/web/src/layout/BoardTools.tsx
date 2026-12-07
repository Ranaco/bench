import { useSession } from '../builder/session';
import { BOARD_KINDS, kindInfo } from './boards';
import { BoardIcon } from './BoardIcon';

/**
 * Over the board, top middle: the kinds of circuit board, to draw one (pick it, then drag a rectangle on the board,
 * and the board fills it), and while one's being drawn (or its strips cut, or its tracks drawn), what to do. A circuit
 * board drawn is then a part like any other: picked, moved and turned on the board, and seen in the Inspector.
 */
export function BoardTools() {
  const session = useSession();
  const { drawing } = session;
  return (
    <>
      <div className="board-tools" role="group" aria-label="Draw a circuit board">
        {BOARD_KINDS.map((info) => (
          <button
            key={info.kind}
            type="button"
            className={drawing === info.kind ? 'board-tool on' : 'board-tool'}
            aria-pressed={drawing === info.kind}
            title={`${info.name}: ${info.blurb}. Pick it, then drag on the board to draw one.`}
            onClick={() => {
              session.drawBoard(drawing === info.kind ? undefined : info.kind);
            }}
          >
            <BoardIcon kind={info.kind} />
            <span className="board-tool-name">{info.name}</span>
          </button>
        ))}
      </div>
      {drawing && (
        <p className="board-hint" role="status">
          Drag on the board to draw a {drawing === 'pcb' ? 'PCB' : kindInfo(drawing).name.toLowerCase()}, as big as you like. Esc to stop.
        </p>
      )}
      {session.tracing && !drawing && (
        <p className="board-hint" role="status">
          Drag anywhere on the PCB to draw a track: from a pad, a track’s end or bare board, to another. Copper that touches
          is joined, now or when a part’s put on it. Esc when you’re done.
        </p>
      )}
      {session.soldering && !drawing && (
        <p className="board-hint" role="status">
          Soldering iron in hand: touch a hole on a stripboard or perfboard, or a pad on a PCB, to solder what’s there
          (again to take the solder off); draw across holes to run a line of solder. Its stand, J or Esc puts it back.
        </p>
      )}
      {session.cutting && !drawing && (
        <p className="board-hint" role="status">
          Click a hole to cut its strip there, as a track cutter does; click it again to join it. Esc when you’re done.
        </p>
      )}
    </>
  );
}
