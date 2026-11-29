import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { PlacedPart } from '../../builder/board';
import type { Lens } from '../../builder/lens';
import { reducedMotion, type TableCamera } from '../../builder/tilt';
import { useSampled } from '../../builder/useSampled';
import type { BoardSim } from '../../sim';
import type { Model3d, PieceInfo } from '../core/model';
import type { BoardScene } from './BoardScene';
import { useNoExtras, type PlaceContext, type PlaceExtras, type UsePlaceExtras } from './focusExtras';
import { PLACE_EXTRAS } from './focusKinds';
import { FocusLabels } from './FocusLabels';
import { KIND3D } from './registry';

/** What Focus needs to know about the part in focus, from the board's window. */
export interface FocusOn {
  readonly part: PlacedPart;
  /** Whether it's taken apart. */
  readonly apart: boolean;
  /** The piece of it that's picked, for its card. */
  readonly piece: string | undefined;
  readonly onPiece: (piece: string | undefined) => void;
  /** Where its kind's own buttons go: in the row at the top of the board. */
  readonly tools: HTMLElement | null;
  /** Changes one of its own settings, as working it on the board does. */
  readonly onProp: (key: string, value: string | number) => void;
  /**
   * Told its shape has changed and settled (taken apart or put together, or its kind has brought something out or put
   * it away), and whether it now reaches past its outside: the view is fitted to it again.
   */
  readonly onShape: (extended: boolean) => void;
}

interface FocusPiecesProps extends FocusOn {
  readonly scene: BoardScene;
  readonly tilt: TableCamera;
  readonly sim: BoardSim;
  /** How the board is looked at. */
  readonly lens: Lens;
  /** Asks the board's 3D layer for a frame. */
  readonly redraw: () => void;
  /** The piece of it the pointer is on, on the model itself. */
  readonly pointed: string | undefined;
}

/** How long taking it apart (or putting it back) takes, ms. */
const APART_MS = 700;
/** How far apart it has to be before what's inside it can be seen, and labelled. */
const OPENED = 0.6;

/** A number for each model that's been in focus: a model built again (its part's settings changed) is another one. */
const serials = new WeakMap<Model3d, number>();
let made = 0;
function serialOf(model: Model3d): number {
  let serial = serials.get(model);
  if (serial === undefined) {
    serial = ++made;
    serials.set(model, serial);
  }
  return serial;
}

/** What the part's kind adds of its own (focusExtras.ts), for as long as this model is the one in focus. */
function Worked({ useExtras, context, children }: { readonly useExtras: UsePlaceExtras; readonly context: PlaceContext; readonly children: (extras: PlaceExtras) => ReactNode }) {
  return <>{children(useExtras(context))}</>;
}

/**
 * The part in focus, worked on where it stands on the board (docs/3d.md §12): it comes apart there, and its pieces
 * are listed along the bottom of the board, each with its card. Nothing is lifted out into a view of its own: the
 * model that's taken apart is the one on the table.
 */
export function FocusPieces({ scene, tilt, sim, lens, redraw, part, apart, piece, onPiece, tools, onProp, onShape, pointed }: FocusPiecesProps) {
  const id = part.id;
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [overChip, setOverChip] = useState<string | undefined>(undefined);

  // A part with more pieces than fit across the board has a list that scrolls sideways. The wheel over it moves it
  // along, and doesn't reach the board, where it would move the view in and out; a list that all fits leaves the
  // wheel to the board.
  const [list, setList] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!list) return;
    const wheel = (event: WheelEvent) => {
      if (list.scrollWidth <= list.clientWidth) return;
      const turned = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
      list.scrollLeft += turned * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1);
      event.preventDefault();
      event.stopPropagation();
    };
    list.addEventListener('wheel', wheel, { passive: false });
    return () => {
      list.removeEventListener('wheel', wheel);
    };
  }, [list]);
  const [opened, setOpened] = useState(false);
  // Its kind may have something out that has to go back before it's put together (focusExtras.ts, `hold`).
  const [held, setHeld] = useState(false);
  const open = apart || held;
  /** Whether its kind has it reaching past its own outside, as last said. */
  const extended = useRef(false);
  // Its model may still be on its way (a shape that has to be fetched), or be built again as its settings change:
  // its pieces are listed once it stands.
  useSyncExternalStore(tilt.subscribeTops, tilt.getTopsSeen);
  const model = scene.modelOf(id);
  const info: Readonly<Partial<Record<string, PieceInfo>>> = KIND3D[part.kind]?.info ?? {};
  const reading = useSampled(sim).parts[id];

  // It's the part in focus for as long as this is drawn.
  useEffect(() => {
    scene.setFocus(id);
    redraw();
    return () => {
      scene.setFocus(undefined);
      redraw();
    };
  }, [scene, id, redraw]);

  // It comes apart, and goes back together, over a moment: at once with "reduce motion". Once it's there, the
  // board's window is told: the view is fitted to it as it stands then.
  const amount = useRef(0);
  useEffect(() => {
    const from = amount.current;
    const to = open ? 1 : 0;
    if (from === to) return;
    const set = (value: number) => {
      amount.current = value;
      scene.setApart(value);
      setOpened(value > OPENED);
      redraw();
      if (value === to) onShape(extended.current);
    };
    if (reducedMotion()) {
      set(to);
      return;
    }
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / APART_MS);
      set(t === 1 ? to : from + (to - from) * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [scene, open, redraw, onShape]);

  // Which pieces are hidden, pointed at (on the model, or by its name below) and picked.
  const lit = overChip ?? pointed;
  useEffect(() => {
    scene.markPieces(hidden, lit, piece);
    redraw();
  }, [scene, hidden, lit, piece, redraw]);

  const reshape = useCallback(
    (reaches: boolean, settled: boolean) => {
      extended.current = reaches;
      scene.reshape(reaches);
      if (settled) onShape(reaches);
    },
    [scene, onShape],
  );

  const across = useCallback(() => scene.turnAcross(id), [scene, id]);

  if (!model) return null;
  const card = piece === undefined ? undefined : info[piece];
  return (
    <Worked key={serialOf(model)} useExtras={PLACE_EXTRAS[part.kind] ?? useNoExtras} context={{ model, part, reading, apart, opened, piece, onPiece, hidden, lens, redraw, reshape, setProp: onProp, hold: setHeld, across }}>
      {(extras) => (
        <>
          {tools && extras.tools && createPortal(extras.tools, tools)}
          {extras.labels && extras.labels.length > 0 && <FocusLabels scene={scene} tilt={tilt} part={id} labels={extras.labels} />}
          <div className="focus-pieces" data-part={id}>
            {card && piece !== undefined && (
              <section className="viewer-card" aria-live="polite">
                <header>
                  <h3>{card.name}</h3>
                  <button
                    type="button"
                    className="icon"
                    aria-label="Close"
                    onClick={() => {
                      onPiece(undefined);
                    }}
                  >
                    ×
                  </button>
                </header>
                <p>{card.does}</p>
                {extras.cardExtra}
                <p className="viewer-source">{card.source}</p>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    const next = new Set(hidden);
                    if (!next.delete(piece)) next.add(piece);
                    setHidden(next);
                  }}
                >
                  {hidden.has(piece) ? 'Show it' : 'Hide it'}
                </button>
              </section>
            )}
            <nav ref={setList} className="viewer-pieces" aria-label={`${part.label}'s pieces`}>
              {(extras.pieces ?? model.pieces).map((one) => (
                <button
                  key={one}
                  type="button"
                  className={`chip${piece === one ? ' on' : ''}${hidden.has(one) ? ' off' : ''}`}
                  aria-pressed={piece === one}
                  onClick={() => {
                    onPiece(piece === one ? undefined : one);
                  }}
                  onPointerEnter={() => {
                    setOverChip(one);
                  }}
                  onPointerLeave={() => {
                    setOverChip(undefined);
                  }}
                >
                  {info[one]?.name ?? one}
                </button>
              ))}
            </nav>
          </div>
        </>
      )}
    </Worked>
  );
}
