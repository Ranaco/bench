import { RESIZE_HANDLES } from './resize';
import type { Placed } from './boards';

/**
 * The handles round the circuit board picked, to resize it by: one at each corner (two edges) and each side's middle
 * (one), as a picked shape has in a drawing program. Drawn in the board's millimetres, `size` mm a side.
 */
export function ResizeHandles({ doc, size }: { readonly doc: Placed & { readonly id: string }; readonly size: number }) {
  return (
    <g className="resize-handles">
      {RESIZE_HANDLES.map(({ edges, fx, fy }) => (
        <rect
          key={edges.join(' ')}
          className={`resize-handle resize-${edges.join('-')}`}
          data-resize={edges.join(' ')}
          data-board={doc.id}
          x={doc.x + doc.width * fx - size / 2}
          y={doc.y + doc.height * fy - size / 2}
          width={size}
          height={size}
        >
          <title>Drag to resize it</title>
        </rect>
      ))}
    </g>
  );
}
