import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { DEFAULT_LIGHT, MAX_INTENSITY, MIN_ELEVATION, type Light } from '../builder/light';

/** The dial's size, and the sky's radius in it: its edge is the horizon, its middle straight overhead. */
const SIZE = 132;
const MIDDLE = SIZE / 2;
const SKY = 56;
/** How far the arrow keys move the sun, degrees. */
const STEP = 5;

/** Where on the dial the sun is drawn, for a light: the board seen from above, its top edge at the top. */
function sunAt(light: Light) {
  const r = SKY * (1 - light.elevation / 90);
  const az = (light.azimuth * Math.PI) / 180;
  return { x: MIDDLE + r * Math.sin(az), y: MIDDLE + r * Math.cos(az) };
}

/**
 * The 3D view's light, set by hand: drag the sun round the board and up or down its sky, and set its brightness.
 * Shadows on the table follow it, which shows how parts stand and how high: a help when laying a board out in 3D.
 */
export function LightDial({ light, onChange }: { readonly light: Light; readonly onChange: (light: Light) => void }) {
  const sky = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  const sun = sunAt(light);

  /** The light for a pointer at a point on the page: round by its angle, up by how near the middle it is. */
  const lightAt = (clientX: number, clientY: number): Light => {
    const rect = sky.current?.getBoundingClientRect();
    if (!rect) return light;
    const dx = ((clientX - rect.left) / rect.width) * SIZE - MIDDLE;
    const dy = ((clientY - rect.top) / rect.height) * SIZE - MIDDLE;
    const r = Math.min(Math.hypot(dx, dy), SKY);
    return { ...light, azimuth: (Math.atan2(dx, dy) * 180) / Math.PI, elevation: Math.max(MIN_ELEVATION, 90 * (1 - r / SKY)) };
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging.current = true;
    onChange(lightAt(event.clientX, event.clientY));
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (dragging.current) onChange(lightAt(event.clientX, event.clientY));
  };
  const onPointerUp = () => {
    dragging.current = false;
  };

  // The arrow keys: left and right take it round, up and down raise and lower it.
  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const moves: Readonly<Partial<Record<string, Partial<Light>>>> = {
      ArrowLeft: { azimuth: light.azimuth - STEP },
      ArrowRight: { azimuth: light.azimuth + STEP },
      ArrowUp: { elevation: light.elevation + STEP },
      ArrowDown: { elevation: light.elevation - STEP },
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    event.stopPropagation();
    onChange({ ...light, ...move });
  };

  return (
    <div className="light-panel" role="group" aria-label="Light">
      <svg
        ref={sky}
        className="light-sky"
        viewBox={`0 0 ${String(SIZE)} ${String(SIZE)}`}
        role="slider"
        tabIndex={0}
        aria-label="Where the light comes from"
        aria-valuetext={`${String(Math.round(light.azimuth))}° round, ${String(Math.round(light.elevation))}° up`}
        aria-valuenow={Math.round(light.elevation)}
        aria-valuemin={MIN_ELEVATION}
        aria-valuemax={90}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
      >
        <circle className="light-horizon" cx={MIDDLE} cy={MIDDLE} r={SKY} />
        <circle className="light-ring" cx={MIDDLE} cy={MIDDLE} r={SKY * (2 / 3)} />
        <circle className="light-ring" cx={MIDDLE} cy={MIDDLE} r={SKY / 3} />
        {/* The board, from above: its top edge marked, so the dial reads the way the board does. */}
        <rect className="light-board" x={MIDDLE - 14} y={MIDDLE - 10} width="28" height="20" rx="2" />
        <text className="light-top" x={MIDDLE} y={MIDDLE - SKY - 4} textAnchor="middle">
          top
        </text>
        <line className="light-ray" x1={MIDDLE} y1={MIDDLE} x2={sun.x} y2={sun.y} />
        <circle className="light-sun" cx={sun.x} cy={sun.y} r="7" />
      </svg>
      <label className="light-row">
        <span>Brightness</span>
        <input
          type="range"
          min={0}
          max={MAX_INTENSITY}
          step={0.05}
          value={light.intensity}
          onChange={(event) => {
            onChange({ ...light, intensity: Number(event.currentTarget.value) });
          }}
        />
      </label>
      <div className="light-row">
        <span className="light-reading">{`${String(Math.round(light.elevation))}° up`}</span>
        <button
          type="button"
          className="ghost"
          onClick={() => {
            onChange(DEFAULT_LIGHT);
          }}
        >
          Reset
        </button>
      </div>
    </div>
  );
}
