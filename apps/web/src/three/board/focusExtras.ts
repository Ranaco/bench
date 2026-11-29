import type { ReactNode } from 'react';
import type { PlacedPart } from '../../builder/board';
import type { Lens } from '../../builder/lens';
import type { PartReading } from '../../sim';
import type { Model3d } from '../core/model';

/** A label on the part in focus: words at one of its model's label points, wherever that is in the board's view. */
export interface PlaceLabel {
  readonly key: string;
  /** Which of the model's label points (`Model3d.anchors`) it hangs on. */
  readonly anchor: string;
  readonly text: string;
  /** A colour of its own, for a label that names something drawn in that colour. */
  readonly tint?: string;
  /**
   * For a label whose point is beside what it names (a pin), not on it: the label point of the thing itself. The
   * label then starts at its own point and runs on away from the thing, whichever way that is as they're seen, so
   * it never covers what it names or lies along its neighbours.
   */
  readonly beside?: string;
}

/** What a kind's own part of Focus is given to work with: the board's own model of the part, as it stands. */
export interface PlaceContext {
  readonly model: Model3d;
  readonly part: PlacedPart;
  /** What the circuit says of the part, read a few times a second; undefined before the first reading. */
  readonly reading: PartReading | undefined;
  /** Whether it's taken apart (or on its way to being), and whether it's far enough apart to see into. */
  readonly apart: boolean;
  readonly opened: boolean;
  /** The piece that's picked (and picking another, or none), and the pieces that are hidden. */
  readonly piece: string | undefined;
  readonly onPiece: (piece: string | undefined) => void;
  readonly hidden: ReadonlySet<string>;
  /** How the board is looked at: whatever a kind adds stays inside that look (no colour for heat or through x-ray). */
  readonly lens: Lens;
  /** Asks the board's 3D layer for a frame, after the model has been changed. */
  readonly redraw: () => void;
  /**
   * Says the model has changed shape (a foil unrolled, a sketch put beside it): `extended` is whether it now reaches
   * past its own outside. What's measured from its shape follows; with `settled`, the view is fitted to it again.
   */
  readonly reshape: (extended: boolean, settled: boolean) => void;
  /**
   * Changes one of the part's own settings (a knob's turn), as working it on the board does: saved, and one step to
   * undo for a run of changes to the same setting. For what a part is worked by, not for anything else about it:
   * with a part in focus nothing else on the board is changed.
   */
  readonly setProp: (key: string, value: string | number) => void;
  /**
   * Keeps the part taken apart for now, though it's been asked to be put together: for what has to go back in
   * first (a foil that's out of its roll, which the can would otherwise close through). Let go of, the part goes
   * together.
   */
  readonly hold: (on: boolean) => void;
  /**
   * How far round its own upright the model has to turn something that points along its own x for it to point
   * across the view, to the right as the board is seen now. What a kind stands beside the part (a foil unrolled, a
   * sketch) is turned by this as it's brought out, so it's seen from the front and not end on, whichever way the
   * part is turned on the board; and then it stays put, as the part does, while the view moves round it.
   */
  readonly across: () => number;
}

/**
 * What a kind adds to a part in focus (docs/3d.md §12), on the board's own model where it stands: a knob's two
 * pieces of track, tinted, each with its ohms. Whatever it does to the model, it undoes when the part is let go of:
 * the model goes back to being drawn with the others of its kind.
 */
export interface PlaceExtras {
  /** Buttons of its own, in the row at the top of the board with Take it apart. */
  readonly tools?: ReactNode;
  readonly labels?: readonly PlaceLabel[];
  /** The pieces to list, when that isn't all of them (a transistor's layers are listed only while they're shown). */
  readonly pieces?: readonly string[];
  /** Under what the picked piece does, on its card: what it's doing right now. */
  readonly cardExtra?: ReactNode;
}

/** A kind's own part of Focus: a hook, called each time the focused part's pieces are drawn. */
export type UsePlaceExtras = (context: PlaceContext) => PlaceExtras;

const NOTHING: PlaceExtras = {};

/** For a kind that adds nothing. */
export const useNoExtras: UsePlaceExtras = () => NOTHING;
