import { useEffect, useRef, useState } from 'react';
import type { PlacedPart } from '../../builder/board';
import type { TableCamera } from '../../builder/tilt';
import type { BoardSim } from '../../sim';
import { BoardScene } from './BoardScene';

interface Board3dProps {
  readonly tilt: TableCamera;
  readonly sim: BoardSim;
  /** The parts as the board draws them: a part being dragged or turned is where it would land. */
  readonly parts: readonly PlacedPart[];
  readonly selected: readonly string[];
  /** The part whose model is under the pointer. */
  readonly hovered: string | undefined;
  /** Parts being dragged or turned: their models lift off the table. */
  readonly held: readonly string[];
  /** The part with the handle above its model that raises and lowers it. */
  readonly lifter: string | undefined;
}

/**
 * The 3D parts over the tilted board (docs/3d.md). Loaded on its own the first time the board goes 3D: three.js
 * comes with it. It draws only when the camera, the parts, the live circuit or the selection change, never in a loop.
 */
export default function Board3d({ tilt, sim, parts, selected, hovered, held, lifter }: Board3dProps) {
  const holder = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<BoardScene | undefined>(undefined);
  const draw = useRef<() => void>(() => undefined);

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
    const now = () => {
      made.setView(tilt.getPose(), tilt.getSize());
      made.render();
      canvas.dataset.frames = String(made.frames());
    };
    draw.current = later;
    const unsubscribe = tilt.subscribe(later);
    const unpick = tilt.offerPicker(made.pick);
    made.setView(tilt.getPose(), tilt.getSize());
    setScene(made);
    return () => {
      unsubscribe();
      unpick();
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
  useEffect(() => {
    if (!scene) return;
    scene.setParts(parts, { selected: new Set(selectedKey.split(' ')), hovered, held: new Set(heldKey.split(' ')), lifter });
    if (risen.current) {
      draw.current();
      return;
    }
    risen.current = true;
    scene.materialise(() => {
      draw.current();
    });
  }, [scene, parts, selectedKey, hovered, heldKey, lifter]);

  return <div ref={holder} className="board-3d-layer" />;
}
