/**
 * Claude's ears: the microphone, at 16 kHz (what Whisper takes), and how loud you are, for the brain. Two ways of
 * being heard:
 *   - held: while you hold the brain or the talk key, everything's kept, and handed over when you let go;
 *   - hands-free: it listens for speech by its loudness against the room's quiet, and hands over each thing said
 *     (voice.ts lets go of any that doesn't start with Claude's name).
 * While Claude itself is talking (`deaf`), nothing's heard hands-free: its own voice isn't taken for yours.
 * The audio stays in the tab: it goes to Whisper (hear.worker.ts) and nowhere else.
 */

export const RATE = 16_000;

export interface ListenerHooks {
  /** Something said: held (you held to talk), or heard hands-free. */
  utterance(samples: Float32Array, how: 'held' | 'heard'): void;
  /** You're talking over Claude (it's `deaf`, talking): it should stop and hear you. */
  bargeIn?(): void;
  /** How loud Claude's own voice is now, as played (RMS): its echo in the microphone is quieter than this. */
  own?(): number;
}

/** A frame: 30 ms. */
const FRAME = 480;
/** Kept from before speech begins, so its first sound isn't cut off: 300 ms. */
const BEFORE_FRAMES = 10;
/** Speech for this long begins something said (90 ms)… */
const START_FRAMES = 3;
/**
 * …and this much quiet ends it (0.7 s). Quick, as a person answers: a pause mid-thought ("…with a resistor and") is
 * kept and joined to what comes next (voice.ts, wake.ts `unfinished`), so it needn't wait long here.
 */
const END_FRAMES = 24;
/** Talking over Claude: this loud in the microphone (RMS), for this long (240 ms), and well above its own voice's echo. */
const BARGE_LEVEL = 0.06;
const BARGE_FRAMES = 8;
const OVER_ECHO = 1.5;
/** Too short to be words (450 ms of sound, held or heard). */
const SHORTEST_SAMPLES = RATE * 0.45;
/** The longest anything said is kept: 30 s. */
const LONGEST_FRAMES = Math.round((RATE * 30) / FRAME);
/** Speech is this many times louder than the room's quiet, and at least this loud. */
const OVER_QUIET = 3;
const LOUDEST_QUIET = 0.006;

/** The worklet: passes the microphone's samples, as they come, to the page. */
const TAP = `class BenchTap extends AudioWorkletProcessor {
  process(inputs) { const channel = inputs[0] && inputs[0][0]; if (channel) this.port.postMessage(channel.slice(0)); return true; }
}
registerProcessor('bench-tap', BenchTap);`;

const rms = (frame: Float32Array) => {
  let sum = 0;
  for (const sample of frame) sum += sample * sample;
  return Math.sqrt(sum / frame.length);
};

function joined(frames: readonly Float32Array[]): Float32Array {
  const all = new Float32Array(frames.reduce((n, frame) => n + frame.length, 0));
  let at = 0;
  for (const frame of frames) {
    all.set(frame, at);
    at += frame.length;
  }
  return all;
}

export class Listener {
  /** Hands-free: listening for things said, not only while held. */
  handsFree = false;
  /** Claude's talking: nothing's heard hands-free. */
  deaf = false;
  private context: AudioContext | undefined;
  private stream: MediaStream | undefined;
  private nodes: AudioNode[] = [];
  private pending = new Float32Array(0);
  private loudness = 0;
  private quiet = 0.003;
  private readonly before: Float32Array[] = [];
  private held: Float32Array[] | undefined;
  private speech: Float32Array[] | undefined;
  private loudFrames = 0;
  private quietFrames = 0;
  private bargeFrames = 0;

  constructor(private readonly hooks: ListenerHooks) {}

  /** Whether the microphone's on. */
  get on(): boolean {
    return this.stream !== undefined;
  }

  /** Whether it's hearing you now: held, or speech going on hands-free. */
  get hearing(): boolean {
    return this.held !== undefined || this.speech !== undefined;
  }

  /** How loud you are now, 0 to 1. */
  level(): number {
    return this.stream ? Math.min(1, this.loudness * 9) : 0;
  }

  /**
   * Turns the microphone on (asking for it, the first time). Throws if it's refused or there isn't one. `given`: a
   * sound to hear instead of the microphone's (Claude's checks of it, with no microphone).
   */
  async start(given?: MediaStream): Promise<void> {
    if (this.stream) return;
    const stream = given ?? (await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }));
    if (!this.context) {
      this.context = new AudioContext({ sampleRate: RATE });
      const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
      await this.context.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
    }
    // Not waited for: until the page has been pressed (or a key, not a modifier, typed), the browser keeps sound off
    // and this would wait for ever. It runs as soon as it may (voice.ts asks again at every press).
    this.resume();
    const source = this.context.createMediaStreamSource(stream);
    const tap = new AudioWorkletNode(this.context, 'bench-tap');
    // A node's only run if it leads to the speakers: through silence.
    const silent = this.context.createGain();
    silent.gain.value = 0;
    source.connect(tap).connect(silent).connect(this.context.destination);
    tap.port.onmessage = (event: MessageEvent<Float32Array>) => {
      this.feed(event.data);
    };
    this.nodes = [source, tap, silent];
    this.stream = stream;
  }

  /** Lets its sound run, if the browser now allows it (after a press). */
  resume(): void {
    if (this.context?.state === 'suspended') this.context.resume().catch(() => undefined);
  }

  /** Whether its sound's running: if not, nothing's heard. */
  get sound(): AudioContextState | undefined {
    return this.context?.state;
  }

  /** Turns the microphone off: nothing's heard, and the browser's mic light goes out. */
  stop(): void {
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    for (const node of this.nodes) node.disconnect();
    this.nodes = [];
    this.stream = undefined;
    this.held = undefined;
    this.speech = undefined;
    this.loudness = 0;
    void this.context?.suspend();
  }

  /** You hold to talk (`down`), or let go: what you said is handed over. */
  hold(down: boolean): void {
    if (down) {
      this.held ??= [...this.before];
      this.speech = undefined;
      return;
    }
    const kept = this.held;
    this.held = undefined;
    if (!kept) return;
    const samples = joined(kept);
    if (samples.length >= SHORTEST_SAMPLES) this.hooks.utterance(samples, 'held');
  }

  /** Lets go of what's held without handing it over (the key was half of a shortcut). */
  drop(): void {
    this.held = undefined;
  }

  private feed(chunk: Float32Array): void {
    const all = new Float32Array(this.pending.length + chunk.length);
    all.set(this.pending);
    all.set(chunk, this.pending.length);
    let at = 0;
    for (; at + FRAME <= all.length; at += FRAME) this.frame(all.slice(at, at + FRAME));
    this.pending = all.slice(at);
  }

  private frame(frame: Float32Array): void {
    const loud = rms(frame);
    this.loudness += (loud - this.loudness) * (loud > this.loudness ? 0.6 : 0.15);
    this.before.push(frame);
    if (this.before.length > BEFORE_FRAMES) this.before.shift();
    if (this.held) {
      if (this.held.length < LONGEST_FRAMES) this.held.push(frame);
      return;
    }
    const speaking = loud > Math.max(this.quiet * OVER_QUIET, LOUDEST_QUIET);
    // The room's quiet, learnt from what isn't speech.
    if (!speaking && this.speech === undefined) this.quiet += (loud - this.quiet) * 0.02;
    if (this.handsFree && this.deaf) {
      // Claude's talking: its own voice isn't taken for yours, but you talking over it (loud, and well over its echo)
      // is: it stops, and what you're saying is heard from its start.
      const over = loud > BARGE_LEVEL && loud > (this.hooks.own?.() ?? 0) * OVER_ECHO;
      this.bargeFrames = over ? this.bargeFrames + 1 : 0;
      if (this.bargeFrames >= BARGE_FRAMES) {
        this.bargeFrames = 0;
        this.deaf = false;
        this.hooks.bargeIn?.();
        this.speech = [...this.before];
        this.quietFrames = 0;
        return;
      }
    }
    if (!this.handsFree || this.deaf) {
      this.speech = undefined;
      this.loudFrames = 0;
      return;
    }
    if (this.speech === undefined) {
      this.loudFrames = speaking ? this.loudFrames + 1 : 0;
      if (this.loudFrames >= START_FRAMES) {
        this.speech = [...this.before];
        this.quietFrames = 0;
      }
      return;
    }
    this.speech.push(frame);
    this.quietFrames = speaking ? 0 : this.quietFrames + 1;
    if (this.quietFrames >= END_FRAMES || this.speech.length >= LONGEST_FRAMES) {
      const samples = joined(this.speech.slice(0, this.speech.length - this.quietFrames + 3));
      this.speech = undefined;
      this.loudFrames = 0;
      if (samples.length >= SHORTEST_SAMPLES) this.hooks.utterance(samples, 'heard');
    }
  }
}
