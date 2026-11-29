import { invalidate } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { PlacedPart } from '../../builder/board';
import { calloutOf } from '../../builder/calloutPlan';
import { CATALOG } from '../../builder/catalog';
import { useSampled } from '../../builder/useSampled';
import type { BoardSim } from '../../sim';
import type { Kind3d } from '../board/kind3d';
import { isOverlay } from '../board/kindBatch';
import { KIND3D } from '../board/registry';
import { putOn, takeOff, type Worn } from '../board/wear';
import { XrayLook } from '../board/xrayLook';
import type { Model3d } from '../core/model';
import { PartStage, type StageHandle, type StageLabel } from '../stage/PartStage';
import { CommonTools, Shell } from '../stage/Shell';
import { usePart } from '../stage/usePart';

export interface PartFocusProps {
  /** The part on the board that's being looked at. */
  readonly part: PlacedPart;
  readonly sim: BoardSim;
  /** A line under its name: where it is, in a word. */
  readonly hint: string;
}

/** A model with more pins than this gets no pin labels: they'd cover it. */
const MOST_LABELS = 8;

/**
 * One part of the board on its own, in the Part in 3D window: for a kind that has no view of its own there (a
 * resistor, a motor). The same model that stands on the board, built again here to be turned round, taken apart and
 * looked through, with a card for each of its pieces. It follows the live circuit as the one on the board does.
 *
 * On the board itself a part is looked at where it stands (Focus, docs/3d.md §12): this is the window beside it.
 */
export default function PartFocus({ part, sim, hint }: PartFocusProps) {
  const kind = KIND3D[part.kind];
  const key = kind?.key(part.props) ?? '';
  const built = useBuilt(kind, part, key);
  if (!kind || built === 'none') return <p className="pane-note viewer-loading">{`${part.label} has nothing to show in 3D.`}</p>;
  if (!built) return <p className="pane-note viewer-loading">Loading 3D…</p>;
  // A part whose settings change its shape (a motor swapped for another) is a new model: start again with it.
  return <Focused key={key} kind={kind} model={built} part={part} sim={sim} hint={hint} />;
}

/**
 * The part's model, built once whatever it's made from has loaded, and thrown away when it's no longer shown.
 * Undefined while it loads; 'none' if there's nothing to build, or what it's built from couldn't be fetched.
 */
function useBuilt(kind: Kind3d | undefined, part: PlacedPart, key: string): Model3d | 'none' | undefined {
  const [built, setBuilt] = useState<{ readonly key: string; readonly model: Model3d | 'none' } | undefined>(undefined);
  const props = useRef(part.props);
  useEffect(() => {
    props.current = part.props;
  });
  useEffect(() => {
    if (!kind) return;
    let wanted = true;
    let made: Model3d | undefined;
    const none = () => {
      if (wanted) setBuilt({ key, model: 'none' });
    };
    const build = () => {
      if (!wanted) return;
      made = kind.build(props.current);
      setBuilt({ key, model: made ?? 'none' });
    };
    (kind.preload?.(props.current) ?? Promise.resolve()).then(build, none);
    return () => {
      wanted = false;
      made?.dispose();
    };
  }, [kind, key]);
  return built?.key === key ? built.model : undefined;
}

interface FocusedProps extends PartFocusProps {
  readonly kind: Kind3d;
  readonly model: Model3d;
}

function Focused({ kind, model, part, sim, hint }: FocusedProps) {
  const stage = useRef<StageHandle>(null);
  const state = usePart(model, stage);
  const { selected, hovered } = state;
  const [through, setThrough] = useState(false);
  // It turns slowly until it's taken hold of: a press, the wheel or a key, anywhere in the view.
  const [held, setHeld] = useState(false);
  const hold = () => {
    if (!held) setHeld(true);
  };

  // It follows the live circuit, as the model on the board does: an LED lights, a shaft turns, an arm points.
  useEffect(() => {
    const follow = () => {
      if (kind.update?.(model, part, sim.getSnapshot().parts[part.id])) invalidate();
    };
    follow();
    return sim.subscribe(follow);
  }, [kind, model, part, sim]);

  // Looked through: every piece wears the x-ray's finish in place of its own, as on the board (xrayLook.ts), and
  // goes on wearing it whatever is pointed at or picked: nothing is drawn solid again, or in colour.
  const meshes = useMemo(() => {
    const all: THREE.Mesh[] = [];
    model.root.traverse((object) => {
      if (object instanceof THREE.Mesh) all.push(object as THREE.Mesh);
    });
    return all;
  }, [model]);
  const xray = useMemo(() => new XrayLook(), []);
  const worn = useRef<Worn | undefined>(undefined);
  useEffect(() => {
    if (through) {
      worn.current ??= putOn(meshes, undefined, 'xray', (_mesh, own) => xray.for(own, isOverlay(own)));
    } else if (worn.current) {
      takeOff(worn.current);
      worn.current = undefined;
    }
    invalidate();
  }, [meshes, through, xray]);
  useEffect(
    () => () => {
      if (worn.current) takeOff(worn.current);
      worn.current = undefined;
      xray.dispose();
    },
    [xray],
  );

  // What it's doing right now, in a line: what its callout says beside it on the board, four times a second.
  const doing = calloutOf(part, useSampled(sim));

  // Its pins by name, where the model has somewhere to hang each one, unless there are too many to read.
  const labels: StageLabel[] = [];
  if (model.pins.length <= MOST_LABELS) {
    for (const pin of model.pins) {
      const anchor = model.anchors[pin.id] as Model3d['anchors'][string] | undefined;
      const piece = anchor?.parent?.name;
      if (anchor && !(piece !== undefined && state.hidden.has(piece))) labels.push({ key: pin.id, anchor, text: pin.name });
    }
  }

  return (
    <div className="focus-view" data-look={through ? 'xray' : 'normal'} onPointerDownCapture={hold} onWheelCapture={hold} onKeyDownCapture={hold}>
      <Shell
        title={part.label}
        subtitle={CATALOG[part.kind].name}
        hint={hint}
        label={`${part.label} in 3D, close up.`}
        tools={
          <CommonTools
            apart={state.apart}
            onApart={() => {
              state.setApartTo(!state.apart);
            }}
            hiddenCount={state.hidden.size}
            onShowAll={state.showAll}
            onReset={state.reset}
          >
            <button
              type="button"
              className={through ? 'chip on' : 'chip'}
              aria-pressed={through}
              onClick={() => {
                setThrough(!through);
              }}
            >
              X-ray
            </button>
          </CommonTools>
        }
        pieces={model.pieces}
        info={kind.info}
        selected={selected}
        onSelect={state.setSelected}
        onHover={state.setHovered}
        hidden={state.hidden}
        onToggleHidden={state.toggleHidden}
        cursor={hovered ? 'point' : ''}
        readout={
          doing && (
            <>
              {doing.flag && <span>{doing.flag}</span>}
              {doing.rows.map(([name, value]) => (
                <span key={name}>{`${name}: ${value}`}</span>
              ))}
            </>
          )
        }
        help="Drag to look around · scroll or pinch to zoom · click a piece, or pick it below"
      >
        <PartStage
          model={model}
          hidden={state.hidden}
          hovered={hovered}
          selected={selected}
          onHover={state.setHovered}
          onSelect={state.setSelected}
          labels={labels}
          handle={stage}
          shapeKey={String(state.apart)}
          through={through}
          spin={!held}
        />
      </Shell>
    </div>
  );
}
