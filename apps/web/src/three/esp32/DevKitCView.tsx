import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { formatSI } from '../../format';
import { PartStage, type StageHandle, type StageLabel } from '../stage/PartStage';
import { CommonTools, Shell } from '../stage/Shell';
import { usePart } from '../stage/usePart';
import { buildDevKitC } from './buildDevKitC';
import { activePins, pinsNow, type DevKitCLive } from './pinLabels';
import { DK_INFO, DK_PIECES } from './pieces';

export type { DevKitCLive } from './pinLabels';

export interface DevKitCViewProps {
  readonly label: string | undefined;
  readonly note?: string;
  readonly live: DevKitCLive | undefined;
  readonly chooser?: ReactNode;
}

/** The ESP32-DevKitC in 3D: its pins as on the real board, its module, and the chip under the can. */
export function DevKitCView({ label, note, live, chooser }: DevKitCViewProps) {
  const model = useMemo(() => buildDevKitC(), []);
  useEffect(() => () => {
    model.dispose();
  }, [model]);
  const stage = useRef<StageHandle>(null);
  const part = usePart(model, stage);

  const labels: StageLabel[] = [];
  if (!part.hidden.has('usb')) labels.push({ key: 'usb', anchor: model.anchors.usb, text: 'USB' });
  if (!part.hidden.has('frontHeader')) {
    labels.push({ key: 'v3', anchor: model.anchors.v3, text: '3V3' });
    labels.push({ key: 'gnd', anchor: model.anchors.gnd, text: 'GND' });
  }
  const pins = activePins(live, (id) => Object.hasOwn(model.anchors, id));
  for (const pin of pins) labels.push({ key: pin.id, anchor: model.anchors[pin.id], text: `GPIO${String(pin.gpio)} · ${pin.state}` });
  const active = pins.map((pin) => `GPIO${String(pin.gpio)} ${pin.state}`);

  return (
    <Shell
      title={label ?? 'An ESP32 to look at'}
      subtitle="ESP32-DevKitC V4 · ESP32-WROOM-32E"
      hint={note ?? (label ? 'The one selected on your board.' : 'Not on your board: select an ESP32 there to link them.')}
      chooser={chooser}
      label="An ESP32 board in 3D."
      tools={
        <CommonTools
          apart={part.apart}
          onApart={() => {
            part.setApartTo(!part.apart);
          }}
          hiddenCount={part.hidden.size}
          onShowAll={part.showAll}
          onReset={part.reset}
        />
      }
      pieces={DK_PIECES}
      info={DK_INFO}
      selected={part.selected}
      onSelect={part.setSelected}
      onHover={part.setHovered}
      hidden={part.hidden}
      onToggleHidden={part.toggleHidden}
      cursor={part.hovered ? 'point' : ''}
      cardExtra={
        live &&
        (part.selected === 'chip' || part.selected === 'can' || part.selected === 'module') && (
          <p className="viewer-live">{pinsNow(pins)}</p>
        )
      }
      readout={
        <>
          <span>38 pins, 2.54 mm apart · 3.3 V logic</span>
          {live && <span>{`${formatSI(live.supplyAmps, 'A', { digits: 3 })} from its 3.3 V${active.length > 0 ? ` · ${active.join(' · ')}` : ''}`}</span>}
        </>
      }
      help="Drag to look around · scroll or pinch to zoom · click a piece, or pick it below"
    >
      <PartStage
        model={model}
        hidden={part.hidden}
        hovered={part.hovered}
        selected={part.selected}
        onHover={part.setHovered}
        onSelect={part.setSelected}
        labels={labels}
        handle={stage}
        shapeKey={String(part.apart)}
      />
    </Shell>
  );
}
