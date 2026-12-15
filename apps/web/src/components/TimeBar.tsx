import { useRef, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react';
import { FRAME, RATES, type BoardSim, type Timeline } from '../sim/sim';
import { clockText } from './clockText';
import { Segmented } from './Segmented';

/** Each rate as the bar shows it. */
const RATE_LABELS: Readonly<Record<(typeof RATES)[number], string>> = { 0.25: '¼×', 0.5: '½×', 1: '1×', 2: '2×', 4: '4×' };

/** How far back the bar's "back" button goes, s. */
const BACK_SECONDS = 5;

/** How far behind the furthest it's been time is, as the bar shows it: "−3.2 s"; nothing when it's there. */
function behindText(timeline: Timeline): string | undefined {
  const behind = timeline.end - timeline.now;
  return behind >= 0.05 ? `−${clockText(behind)}` : undefined;
}

/**
 * The board's clock, in the header, as a video player's: back 5 s, a frame back, play and pause (K), a frame on (.),
 * the tape of the last minute to drag along, and how fast time passes. Everything on the board runs on this one clock
 * (the circuit, the car, the air, every program), so going back is really going back: play from there and it all
 * carries on from then, the same again unless your hand does something different.
 */
export function TimeBar({ sim }: { readonly sim: BoardSim }) {
  const timeline = useSyncExternalStore(sim.subscribe, sim.getTimeline);
  const behind = behindText(timeline);
  const back = (seconds: number) => {
    sim.setPlaying(false);
    void sim.seek(timeline.now - seconds);
  };
  return (
    <div className={timeline.seeking ? 'time-bar seeking' : 'time-bar'} role="group" aria-label="Time">
      <button type="button" className="ghost time-button" aria-label={`Back ${String(BACK_SECONDS)} seconds`} title={`Back ${String(BACK_SECONDS)} s`}
        onClick={() => {
          back(BACK_SECONDS);
        }}
      >
        <BackIcon />
      </button>
      <button type="button" className="ghost time-button" aria-label="A frame back" aria-keyshortcuts="," title="A frame back, 20 ms (,)"
        onClick={() => {
          back(FRAME);
        }}
      >
        <StepIcon back />
      </button>
      <button
        type="button"
        className="ghost time-button"
        aria-label={timeline.playing ? 'Pause' : 'Play'}
        aria-keyshortcuts="K"
        title={timeline.playing ? 'Pause time (K)' : 'Play (K)'}
        onClick={() => {
          sim.setPlaying(!timeline.playing);
        }}
      >
        {timeline.playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <button
        type="button"
        className="ghost time-button"
        aria-label="A frame on"
        aria-keyshortcuts="."
        title="A frame on, 20 ms (.)"
        onClick={() => {
          sim.setPlaying(false);
          void sim.stepFrame();
        }}
      >
        <StepIcon />
      </button>
      <Scrubber sim={sim} timeline={timeline} />
      <span className={behind ? 'time-now behind' : 'time-now'} aria-label={behind ? 'Behind the furthest time has been' : 'Time on the board'} title={timeline.note}>
        {behind ?? clockText(timeline.now)}
        {timeline.note && <span className="time-note" aria-label={timeline.note} />}
      </span>
      <Segmented
        label="How fast time passes"
        options={RATES.map((one) => ({ value: String(one), label: RATE_LABELS[one] }))}
        value={String(timeline.rate)}
        onChange={(value) => {
          sim.setRate(Number(value));
        }}
      />
    </div>
  );
}

/**
 * The tape of the board's time: from as far back as it goes (a minute, or the last change to the board) to the
 * furthest it's been. Dragged, it shows each moment as it was without moving anything; let go, time goes there.
 */
function Scrubber({ sim, timeline }: { readonly sim: BoardSim; readonly timeline: Timeline }) {
  const track = useRef<HTMLDivElement>(null);
  /** While dragging: the pointer, whether time was playing before, and the moment shown. */
  const drag = useRef<{ pointer: number; playing: boolean; at: number } | undefined>(undefined);
  const span = Math.max(timeline.end - timeline.start, 1e-6);
  const share = (time: number) => Math.min(1, Math.max(0, (time - timeline.start) / span));
  const timeAt = (clientX: number) => {
    const box = track.current?.getBoundingClientRect();
    if (!box || box.width === 0) return timeline.now;
    return timeline.start + Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * span;
  };
  const show = (time: number) => {
    if (drag.current) drag.current.at = time;
    sim.preview(time);
  };
  const letGo = (go: boolean) => {
    const held = drag.current;
    drag.current = undefined;
    if (!held) return;
    if (!go) {
      sim.preview(undefined);
      sim.setPlaying(held.playing);
      return;
    }
    void sim.seek(held.at).then(() => {
      sim.setPlaying(held.playing);
    });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 1 : FRAME;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      event.stopPropagation();
      sim.setPlaying(false);
      void sim.seek(timeline.now + (event.key === 'ArrowLeft' ? -step : step));
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      sim.setPlaying(false);
      void sim.seek(event.key === 'Home' ? timeline.start : timeline.end);
    } else if (event.key === 'Escape' && drag.current) {
      letGo(false);
    }
  };
  const seconds = [];
  for (let s = Math.ceil(timeline.start); s <= timeline.end && span > 0; s += span > 30 ? 10 : span > 8 ? 5 : 1) seconds.push(s);
  return (
    <div
      ref={track}
      className="time-scrubber"
      role="slider"
      tabIndex={0}
      aria-label="The board’s time: drag to go back"
      aria-valuemin={Math.round(timeline.start * 10) / 10}
      aria-valuemax={Math.round(timeline.end * 10) / 10}
      aria-valuenow={Math.round(timeline.now * 10) / 10}
      aria-valuetext={clockText(timeline.now)}
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointer: event.pointerId, playing: timeline.playing, at: timeline.now };
        sim.setPlaying(false);
        show(timeAt(event.clientX));
      }}
      onPointerMove={(event: PointerEvent<HTMLDivElement>) => {
        if (drag.current?.pointer === event.pointerId) show(timeAt(event.clientX));
      }}
      onPointerUp={(event: PointerEvent<HTMLDivElement>) => {
        if (drag.current?.pointer !== event.pointerId) return;
        letGo(true);
        // Dragged with the mouse, it doesn't keep the keyboard: the arrows go back to whatever has them (a thumbstick).
        event.currentTarget.blur();
      }}
      onPointerCancel={() => {
        letGo(false);
      }}
      onLostPointerCapture={() => {
        if (drag.current) letGo(true);
      }}
      onBlur={() => {
        if (drag.current) letGo(false);
      }}
      onKeyDown={onKeyDown}
    >
      <span className="time-track" />
      {seconds.map((s) => (
        <span key={s} className="time-tick" style={{ left: `${String(share(s) * 100)}%` }} />
      ))}
      <span className="time-fill" style={{ width: `${String(share(timeline.now) * 100)}%` }} />
      <span className="time-head" style={{ left: `${String(share(timeline.now) * 100)}%` }} />
    </div>
  );
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M4.5 2.8v10.4L13 8z" fill="currentColor" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <rect x="3.5" y="2.8" width="3" height="10.4" rx="0.8" fill="currentColor" />
      <rect x="9.5" y="2.8" width="3" height="10.4" rx="0.8" fill="currentColor" />
    </svg>
  );
}

function StepIcon({ back = false }: { readonly back?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style={back ? { transform: 'scaleX(-1)' } : undefined}>
      <path d="M3 2.8v10.4L10 8z" fill="currentColor" />
      <rect x="11" y="2.8" width="2.4" height="10.4" rx="0.8" fill="currentColor" />
    </svg>
  );
}

function BackIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M8 2.8v10.4L1.5 8z M14.5 2.8v10.4L8 8z" fill="currentColor" />
    </svg>
  );
}
