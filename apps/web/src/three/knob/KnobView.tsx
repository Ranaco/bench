import { KNOB_10K, type ModuleClasses } from '@bench/engine';
import { invalidate } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PartStage, type StageHandle, type StageLabel } from '../stage/PartStage';
import { CommonTools, Shell } from '../stage/Shell';
import { usePart } from '../stage/usePart';
import { TINT_TO_PIN1, TINT_TO_PIN3, buildKnob } from './buildKnob';
import { KnobCardExtra, KnobTurnControl } from './KnobParts';
import { legsAt, ohms, tinted, type KnobLive } from './legs';
import { PIECE_IDS, PIECES, TURNS_IT } from './pieces';
import { useKnobTurn } from './useKnobTurn';

export type { KnobLive } from './legs';

export interface KnobViewProps {
  readonly turn: number;
  readonly onTurn: (turn: number) => void;
  /** The knob's label when it's the one selected on the board; otherwise this one is only to look at. */
  readonly label: string | undefined;
  readonly note?: string;
  readonly live: KnobLive | undefined;
  readonly chooser?: ReactNode;
  /** The code the knob runs, for its legs: Bench's default unless given. */
  readonly potentiometer?: ModuleClasses['potentiometer'];
}

/** The knob in 3D: turn it by its shaft, take it apart, and look at every piece. */
export function KnobView({ turn, onTurn, label, note, live, chooser, potentiometer }: KnobViewProps) {
  const model = useMemo(() => buildKnob(), []);
  useEffect(() => () => {
    model.dispose();
  }, [model]);
  const stage = useRef<StageHandle>(null);
  const part = usePart(model, stage);
  const [colour, setColour] = useState(true);
  const turning = useKnobTurn(model, turn, onTurn);

  useEffect(() => {
    model.setTurn(turn);
    invalidate();
  }, [model, turn]);
  useEffect(() => {
    model.setTinted(colour);
    invalidate();
  }, [model, colour]);

  const legs = legsAt(turn, potentiometer);
  const labels: StageLabel[] = [];
  for (const [n, id] of (['pin1', 'pin2', 'pin3'] as const).entries()) {
    if (!part.hidden.has(id)) labels.push({ key: id, anchor: model.anchors[id], text: String(n + 1) });
  }
  if (colour && part.opened && !part.hidden.has('track')) {
    labels.push({ key: 'toPin1', anchor: model.anchors.toPin1, text: ohms(legs[0]), tint: TINT_TO_PIN1 });
    labels.push({ key: 'toPin3', anchor: model.anchors.toPin3, text: ohms(legs[1]), tint: TINT_TO_PIN3 });
  }

  const selected = part.selected;

  return (
    <Shell
      title={label ?? 'A knob to look at'}
      subtitle="Bourns PTV09A-4 · 10 kΩ · 15 mm flat shaft"
      hint={note ?? (label ? 'Turning it here turns it on your board.' : 'Not on your board: select a knob there to link them.')}
      chooser={chooser}
      label="The knob in 3D. Arrow keys turn it."
      tools={
        <CommonTools
          apart={part.apart}
          onApart={() => {
            part.setApartTo(!part.apart);
          }}
          hiddenCount={part.hidden.size}
          onShowAll={part.showAll}
          onReset={part.reset}
        >
          <button
            type="button"
            className={colour ? 'chip on' : 'chip'}
            aria-pressed={colour}
            onClick={() => {
              setColour(!colour);
            }}
          >
            Colour the two pieces
          </button>
        </CommonTools>
      }
      pieces={PIECE_IDS}
      info={PIECES}
      selected={selected}
      onSelect={part.setSelected}
      onHover={part.setHovered}
      hidden={part.hidden}
      onToggleHidden={part.toggleHidden}
      cursor={turning.dragging ? 'turning' : part.hovered && TURNS_IT.has(part.hovered) ? 'grab' : part.hovered ? 'point' : ''}
      onKeyDown={turning.onKeyDown}
      cardExtra={<KnobCardExtra selected={selected} turn={turn} legs={legs} live={live} />}
      readout={
        <>
          <span>
            Turned {Math.round(turn * KNOB_10K.turnDegrees)}° of {KNOB_10K.turnDegrees}°
          </span>
          <span style={tinted(TINT_TO_PIN1)}>pin 1 → wiper {ohms(legs[0])}</span>
          <span style={tinted(TINT_TO_PIN3)}>wiper → pin 3 {ohms(legs[1])}</span>
        </>
      }
      control={<KnobTurnControl turn={turn} onTurn={onTurn} />}
      help="Drag the shaft to turn it · drag elsewhere to look around · scroll or pinch to zoom"
    >
      <PartStage
        model={model}
        hidden={part.hidden}
        hovered={part.hovered}
        selected={selected}
        onHover={part.setHovered}
        onSelect={part.setSelected}
        labels={labels}
        drag={turning.drag}
        handle={stage}
        shapeKey={String(part.apart)}
      />
    </Shell>
  );
}
