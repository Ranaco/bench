import type { Point } from '../../geometry';
import { UNITS_PER_MM } from '../../three/board/scale';
import { PLUG } from './cable';

interface UsbCableProps {
  /** The cable's path, drawing units (cable.ts cablePath). */
  readonly d: string;
  /** The plug's nose (in a socket's mouth), and which way is out of it, back along the cable. */
  readonly at: Point;
  readonly out: Point;
}

/** A USB-C cable on the board, seen from above: the cable, and its plug's overmold, its nose at the mouth. */
export function UsbCable({ d, at, out }: UsbCableProps) {
  const long = PLUG.long * UNITS_PER_MM;
  const wide = PLUG.wide * UNITS_PER_MM;
  const angle = (Math.atan2(out.y, out.x) * 180) / Math.PI;
  return (
    <g className="usb-cable">
      <path className="usb-cable-line" d={d} strokeWidth={PLUG.cable * UNITS_PER_MM} />
      <g transform={`translate(${String(at.x)} ${String(at.y)}) rotate(${String(angle)})`}>
        <rect className="usb-plug" x={0} y={-wide / 2} width={long} height={wide} rx={wide * 0.3} />
        <rect className="usb-plug-grip" x={long * 0.55} y={-wide / 2 + 1.5} width={long * 0.08} height={wide - 3} />
      </g>
    </g>
  );
}
