import { partTitle } from '../../builder/board';
import type { ControlProps } from '../view';
import { pluggedBy, pluggedInto, takesPlug } from './plug';

/**
 * Its cable's plug (a power bank's, or a plug lead's): into which USB-C socket (a bare one, or a breakout's), and which
 * way up (a USB-C plug goes in either way), or out. With no socket on the board, it says where to find one.
 */
export function PlugControls({ part, board, onPlug }: ControlProps) {
  const sockets = board.parts.filter((p) => takesPlug(p.kind));
  const plugged = pluggedInto(board, part.id);
  const socket = plugged && sockets.find((p) => p.id === plugged.socket);
  if (plugged && socket) {
    return (
      <div className="notice-row">
        <p>{`Plugged into ${partTitle(socket)}, ${plugged.flipped ? 'turned over: its CC on CC2' : 'its CC on CC1'}.`}</p>
        <button
          type="button"
          className="ghost"
          onClick={() => {
            onPlug(part.id, socket.id, !plugged.flipped);
          }}
        >
          Turn it over
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() => {
            onPlug(part.id, undefined, false);
          }}
        >
          Unplug
        </button>
      </div>
    );
  }
  if (sockets.length === 0) {
    return <p className="aside">Its cable plugs into a USB-C socket: add a USB-C breakout (for any board) or a USB-C socket (for a PCB) from Power in the Parts window.</p>;
  }
  return (
    <div className="notice-row">
      <p>Not plugged in.</p>
      {sockets.map((socket) => {
        // A socket takes one plug: one with another's in it says whose.
        const other = board.parts.find((p) => p.id === pluggedBy(board, socket.id, part.id));
        return (
          <button
            key={socket.id}
            type="button"
            className="ghost"
            disabled={other !== undefined}
            title={other ? `Unplug ${other.label} first: a socket takes one plug.` : undefined}
            onClick={() => {
              onPlug(part.id, socket.id, false);
            }}
          >
            {other ? `${partTitle(socket)} has ${other.label} in it` : `Plug into ${partTitle(socket)}`}
          </button>
        );
      })}
    </div>
  );
}
