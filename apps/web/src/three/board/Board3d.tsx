import { useEffect, useRef, useState } from 'react';
import type { PinRef, PlacedPart, WireDoc } from '../../builder/board';
import type { Point } from '../../geometry';
import type { Lens } from '../../builder/lens';
import type { Light } from '../../builder/light';
import type { TableCamera } from '../../builder/tilt';
import type { BoardSim } from '../../sim';
import { BoardScene } from './BoardScene';

interface Board3dProps {
  readonly tilt: TableCamera;
  readonly sim: BoardSim;
  /** The parts as the board draws them: a part being dragged or turned is where it would land. */
  readonly parts: readonly PlacedPart[];
  /** Its wires: each drawn as a jumper in 3D, from pin to pin. */
  readonly wires: readonly WireDoc[];
  readonly selected: readonly string[];
  readonly selectedWires: readonly string[];
  /** The part whose model is under the pointer. */
  readonly hovered: string | undefined;
  /** Parts being dragged or turned: their models lift off the table. */
  readonly held: readonly string[];
  /** The part with the handle above its model that raises and lowers it. */
  readonly lifter: string | undefined;
  /** With the 2D drawing traced under the models: stems from each model's pins to its pins on the table. */
  readonly trace: boolean;
  /** Where the sun is, and how bright. */
  readonly light: Light;
  /** How the board is looked at: as it is, or for heat. */
  readonly lens: Lens;
  /** The parts whose pins show as points to wire from: every part's, while a wire is being drawn. */
  readonly pads: readonly string[] | 'all';
  /** A wire being drawn in 3D. */
  readonly draft: { readonly from: PinRef; readonly to: PinRef | undefined; readonly at: Point } | undefined;
  /** Told which parts' models stand on the table, whenever that changes: their 2D symbols make way for them. */
  readonly onStanding: (ids: readonly string[]) => void;
}

/** The ids in a list joined by spaces: none, from an empty one (splitting that gives one id of nothing). */
const idsOf = (joined: string): Set<string> => new Set(joined === '' ? [] : joined.split(' '));

/**
 * The 3D parts over the tilted board (docs/3d.md). Loaded on its own the first time the board goes 3D: three.js
 * comes with it. It draws only when the camera, the parts, the live circuit or the selection change, never in a loop.
 */
export default function Board3d(props: Board3dProps) {
  const { tilt, sim, parts, wires, selected, selectedWires, hovered, held, lifter, trace, light, lens, pads, draft, onStanding } = props;
  const holder = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<BoardScene | undefined>(undefined);
  const draw = useRef<() => void>(() => undefined);
  const tell = useRef(onStanding);
  useEffect(() => {
    tell.current = onStanding;
  });

  // A canvas of its own each time, so nothing of an earlier one's WebGL state carries over.
  useEffect(() => {
    const element = holder.current;
    if (!element) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'board-3d';
    canvas.setAttribute('aria-hidden', 'true');
    element.append(canvas);
    let queued = false;
    // However many times things change before the page is next painted, draw once, before it is.
    const later = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        now();
      });
    };
    const made = new BoardScene(canvas, later);
    let told = '';
    const now = () => {
      made.setView(tilt.getPose(), tilt.getSize());
      made.render();
      canvas.dataset.frames = String(made.frames());
      canvas.dataset.wires = String(made.wireCount());
      const cost = made.cost();
      canvas.dataset.calls = String(cost.calls);
      canvas.dataset.triangles = String(cost.triangles);
      // Which models stand, once it's drawn them: a model loaded a moment later is told then.
      const standing = made.standing();
      const key = standing.join(' ');
      if (key !== told) {
        told = key;
        tell.current(standing);
      }
    };
    draw.current = later;
    const unsubscribe = tilt.subscribe(later);
    const unpick = tilt.offerPicker(made.pick);
    const unroute = tilt.offerRoutes(made.routeOf);
    made.setView(tilt.getPose(), tilt.getSize());
    setScene(made);
    return () => {
      unsubscribe();
      unpick();
      unroute();
      tell.current([]);
      draw.current = () => undefined;
      made.dispose();
      canvas.remove();
      setScene(undefined);
    };
  }, [tilt]);

  // The live circuit: models follow it directly (a motor's shaft turns), redrawn only when something visible changed.
  useEffect(() => {
    if (!scene) return;
    const follow = () => {
      if (scene.live(sim.getSnapshot())) draw.current();
    };
    follow();
    return sim.subscribe(follow);
  }, [scene, sim]);

  // The parts rise out of the table once, as the board first tilts.
  const risen = useRef(false);
  const heldKey = held.join(' ');
  const selectedKey = selected.join(' ');
  const selectedWiresKey = selectedWires.join(' ');
  const padsKey = pads === 'all' ? '*' : pads.join(' ');
  const draftKey = draft ? JSON.stringify(draft) : '';
  useEffect(() => {
    if (!scene) return;
    scene.setParts(parts, wires, {
      selected: idsOf(selectedKey),
      hovered,
      held: idsOf(heldKey),
      lifter,
      selectedWires: idsOf(selectedWiresKey),
      stems: trace,
      pads: padsKey === '*' ? 'all' : idsOf(padsKey),
      draft: draftKey === '' ? undefined : (JSON.parse(draftKey) as Board3dProps['draft']),
    });
    if (risen.current) {
      draw.current();
      return;
    }
    risen.current = true;
    scene.materialise(() => {
      draw.current();
    });
  }, [scene, parts, wires, selectedKey, selectedWiresKey, hovered, heldKey, lifter, trace, padsKey, draftKey]);

  // The sun, wherever the light dial puts it.
  useEffect(() => {
    if (!scene) return;
    scene.setLight(light);
    draw.current();
  }, [scene, light]);

  // The lens: for heat, the models and wires change finish, and change back.
  useEffect(() => {
    if (!scene) return;
    scene.setLens(lens);
    draw.current();
  }, [scene, lens]);

  return <div ref={holder} className="board-3d-layer" />;
}
