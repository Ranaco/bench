import { useEffect, useRef, useState } from 'react';
import { Segmented } from '../components/Segmented';
import { boardMayTake } from '../builder/keys';
import { preload3d, type BoardView, type Space } from './boardView';
import { LightDial } from './LightDial';

/**
 * The Board window's 2D/3D switch, top left over the board, with the note when 3D can't be had. Under it, the heat
 * map's toggle (H); and in 3D, the 2D trace toggle (T), and the light (L), which opens a dial to move the sun.
 */
export function ViewControl({ view }: { readonly view: BoardView }) {
  const [lighting, setLighting] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const in3d = view.space === '3d';

  // L opens and closes the light dial; Esc, or a press anywhere else, closes it.
  useEffect(() => {
    if (!in3d) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !boardMayTake(event)) return;
      if (event.key === 'l' || event.key === 'L') setLighting((open) => !open);
      else if (event.key === 'Escape') setLighting(false);
    };
    const onPress = (event: PointerEvent) => {
      if (event.target instanceof Node && !holder.current?.contains(event.target)) setLighting(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPress);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPress);
    };
  }, [in3d]);

  if (!view.offered) return null;
  return (
    <div
      ref={holder}
      className="view-switch"
      onPointerEnter={() => {
        void preload3d();
      }}
    >
      <Segmented<Space>
        label="View"
        value={view.space}
        onChange={view.choose}
        options={[
          { value: '2d', label: '2D', shortcut: '2' },
          { value: '3d', label: '3D', shortcut: '3', disabled: view.blocked },
        ]}
      />
      <div className="view-tools">
        <button
          type="button"
          className="view-trace view-heat"
          aria-pressed={view.lens === 'heat'}
          aria-keyshortcuts="H"
          title="See the board as a thermal camera would: every part and wire in the colour for the power it’s turning into heat (H)"
          onClick={() => {
            view.setLens(view.lens === 'heat' ? 'normal' : 'heat');
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 1.8c.4 2.6 3.4 4 3.4 7.2a3.4 3.4 0 0 1-6.8 0c0-1.3.6-2.2 1.4-3 .2 1 .8 1.6 1.4 1.8C7.6 6 7 4 8 1.8Z" />
          </svg>
          Heat
        </button>
      </div>
      {in3d && (
        <div className="view-tools">
          <button
            type="button"
            className="view-trace"
            aria-pressed={view.trace}
            aria-keyshortcuts="T"
            title="Show the 2D drawing faintly under the parts (T)"
            onClick={() => {
              view.setTrace(!view.trace);
            }}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h7" />
            </svg>
            2D trace
          </button>
          <button
            type="button"
            className="view-trace"
            aria-expanded={lighting}
            aria-keyshortcuts="L"
            title="Move the light (L)"
            onClick={() => {
              setLighting(!lighting);
            }}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="8" cy="8" r="2.6" />
              <path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1" />
            </svg>
            Light
          </button>
        </div>
      )}
      {in3d && lighting && <LightDial light={view.light} onChange={view.setLight} />}
      {view.note && (
        <p className="view-note" role="status">
          {view.note}
        </p>
      )}
    </div>
  );
}
