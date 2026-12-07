/**
 * Claude saying things aloud, a sentence at a time, in order, never over itself: each sentence made into sound by
 * Kokoro (speak.worker.ts) while the one before plays, and played through an analyser, so the brain moves with how
 * loud its voice really is. Until Kokoro's ready (the first time, while it's fetched), or if it can't run, the
 * browser's own voice says it instead: that gives no loudness, so the brain moves with its words instead.
 */
import type { SpeakAsk, SpeakTold } from './speak.worker';

export interface SpeakerHooks {
  /** Kokoro being fetched: how far (0 to 1), or undefined once it's ready (or gave up). */
  progress(fraction: number | undefined): void;
  /** Kokoro's ready, or can't be (and why). */
  ready?(ok: boolean, error?: string): void;
  /** It began or ended saying something, and in which voice. */
  spoke?(what: string, how: 'kokoro' | 'browser' | 'done'): void;
}

interface Line {
  readonly id: number;
  readonly text: string;
  readonly queuedAt: number;
  audio?: AudioBuffer;
  /** Said by the browser's own voice instead. */
  fallback?: boolean;
}

/** How long a sentence waits for Kokoro to be ready before the browser's voice says it (Kokoro starts quickly once fetched). */
const WAIT_FOR_KOKORO_MS = 4000;

export class Speaker {
  /** Kokoro's voice and pace. */
  voice = 'af_heart';
  speed = 1;
  private worker: Worker | undefined;
  private ready = false;
  private broken = false;
  private context: AudioContext | undefined;
  private analyser: AnalyserNode | undefined;
  private output: GainNode | undefined;
  private silent = false;
  private readonly samples = new Float32Array(1024);
  private queue: Line[] = [];
  private playing: AudioBufferSourceNode | SpeechSynthesisUtterance | undefined;
  private made = 0;
  private wordAt = 0;
  private waiting: ReturnType<typeof setTimeout> | undefined;
  /** Short things it says often ("Sure."), made once Kokoro's ready, so they're said the moment they're wanted. */
  private readonly clips = new Map<string, AudioBuffer>();
  private readonly clipAsks = new Map<number, string>();
  private toRemember: readonly string[] = [];
  /** Clips' ids are counted apart from sentences', above them: a stop (which cuts sentences not yet made) never cuts a clip. */
  private clipsMade = 1_000_000_000;

  constructor(private readonly hooks: SpeakerHooks) {}

  /** Gets these ready to say at once (made as soon as Kokoro's ready). */
  remember(texts: readonly string[]): void {
    this.toRemember = texts;
    if (this.ready) this.makeClips();
  }

  private makeClips(): void {
    for (const text of this.toRemember) {
      if (this.clips.has(text)) continue;
      const id = ++this.clipsMade;
      this.clipAsks.set(id, text);
      this.post({ type: 'say', id, text, voice: this.voice, speed: this.speed });
    }
  }

  /** Says `text` straight away: from its clip if it's made, else in the browser's voice (no waiting for Kokoro). */
  sayNow(text: string): void {
    const clip = this.clips.get(text);
    if (!clip) {
      this.say(text, true);
      return;
    }
    this.queue.push({ id: ++this.made, text, queuedAt: performance.now(), audio: clip });
    this.next();
  }

  /** Sound may play now (the page's been touched): its voice starts loading. */
  wake(context: AudioContext): void {
    if (this.context) return;
    this.context = context;
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = this.samples.length;
    // Measured before it's turned down: muted, the brain still moves with its voice.
    this.output = context.createGain();
    this.output.gain.value = this.silent ? 0 : 1;
    this.analyser.connect(this.output).connect(context.destination);
    this.worker = new Worker(new URL('./speak.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event: MessageEvent<SpeakTold>) => {
      this.told(event.data);
    };
    // The worker itself failed (it couldn't load, or the graphics card gave out): the browser's voice from now on.
    this.worker.onerror = (event) => {
      this.told({ type: 'failed', error: event.message || 'Kokoro’s worker stopped' });
    };
    this.post({ type: 'load' });
  }

  /** No sound out (its voice is still made, and measured). */
  get muted(): boolean {
    return this.silent;
  }

  set muted(muted: boolean) {
    this.silent = muted;
    if (this.output) this.output.gain.value = muted ? 0 : 1;
  }

  get speaking(): boolean {
    return this.playing !== undefined || this.queue.length > 0;
  }

  /** How loud its voice is now as played (RMS, before muting): 0 when it's quiet, or speaking in the browser's voice. */
  loudness(): number {
    if (!this.analyser || !(this.playing instanceof AudioBufferSourceNode)) return 0;
    this.analyser.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const sample of this.samples) sum += sample * sample;
    return Math.sqrt(sum / this.samples.length);
  }

  /** How loud it is now, 0 to 1. */
  level(): number {
    if (this.playing instanceof SpeechSynthesisUtterance) {
      // No sound to measure: a pulse with each word.
      const since = (performance.now() - this.wordAt) / 1000;
      return Math.max(0.15, 0.7 * Math.exp(-since * 5));
    }
    if (!this.analyser || !this.playing) return 0;
    this.analyser.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const sample of this.samples) sum += sample * sample;
    return Math.min(1, Math.sqrt(sum / this.samples.length) * 5);
  }

  /**
   * Says `text` after whatever it's saying now. `now`: if Kokoro isn't ready, the browser's voice says it straight
   * away rather than waiting a moment for Kokoro (something to hear at once, while Kokoro's still being fetched).
   */
  say(text: string, now = false): void {
    const line: Line = { id: ++this.made, text, queuedAt: performance.now() };
    this.queue.push(line);
    if (this.ready && !this.broken) this.post({ type: 'say', id: line.id, text, voice: this.voice, speed: this.speed });
    else if (this.broken || !this.context || now) line.fallback = true;
    this.next();
  }

  /** How its voice is: Kokoro ready, being fetched (how far), or not there (the browser's voice instead). */
  get status(): string {
    if (this.broken) return 'browser voice (Kokoro failed)';
    if (this.ready) return 'kokoro';
    return this.worker ? 'kokoro loading' : 'not loaded';
  }

  /** Stops now: what it's saying, and all it was going to. */
  stop(): void {
    this.queue = [];
    this.post({ type: 'cut', upTo: this.made });
    clearTimeout(this.waiting);
    const was = this.playing;
    this.playing = undefined;
    if (was instanceof AudioBufferSourceNode) {
      was.onended = null;
      was.stop();
    } else if (was) window.speechSynthesis.cancel();
  }

  private post(ask: SpeakAsk): void {
    this.worker?.postMessage(ask);
  }

  private told(told: SpeakTold): void {
    switch (told.type) {
      case 'progress':
        this.hooks.progress(told.fraction);
        return;
      case 'ready':
        this.ready = true;
        this.hooks.progress(undefined);
        this.hooks.ready?.(true);
        // What's waiting is made now, in Kokoro's voice; then the clips.
        for (const line of this.queue) if (!line.fallback) this.post({ type: 'say', id: line.id, text: line.text, voice: this.voice, speed: this.speed });
        this.makeClips();
        return;
      case 'audio': {
        const clip = this.clipAsks.get(told.id);
        if (clip !== undefined && this.context) {
          this.clipAsks.delete(told.id);
          const buffer = this.context.createBuffer(1, told.samples.length, told.rate);
          buffer.copyToChannel(new Float32Array(told.samples), 0);
          this.clips.set(clip, buffer);
          return;
        }
        const line = this.queue.find((one) => one.id === told.id);
        if (!line || !this.context) return; // stopped meanwhile
        const buffer = this.context.createBuffer(1, told.samples.length, told.rate);
        buffer.copyToChannel(new Float32Array(told.samples), 0);
        line.audio = buffer;
        this.next();
        return;
      }
      case 'failed': {
        if (told.id === undefined) {
          // Kokoro can't run here: the browser's voice from now on.
          this.broken = true;
          this.hooks.progress(undefined);
          this.hooks.ready?.(false, told.error);
          for (const line of this.queue) line.fallback = true;
        } else {
          const line = this.queue.find((one) => one.id === told.id);
          if (line) line.fallback = true;
        }
        this.next();
      }
    }
  }

  /** Plays the next sentence, if it's ready and nothing's playing. */
  private next(): void {
    clearTimeout(this.waiting);
    if (this.playing || this.queue.length === 0) return;
    const line = this.queue[0];
    if (!line.audio && !line.fallback) {
      // Kokoro's still loading: the browser's voice says it if it's not ready soon.
      const waited = performance.now() - line.queuedAt;
      if (!this.ready && waited >= WAIT_FOR_KOKORO_MS) line.fallback = true;
      else {
        if (!this.ready) {
          this.waiting = setTimeout(() => {
            this.next();
          }, WAIT_FOR_KOKORO_MS - waited);
        }
        return;
      }
    }
    this.queue.shift();
    if (line.audio && this.context && this.analyser) {
      // Sound kept off (the page not pressed since it loaded): it plays once it's allowed.
      if (this.context.state === 'suspended') this.context.resume().catch(() => undefined);
      const source = this.context.createBufferSource();
      source.buffer = line.audio;
      source.connect(this.analyser);
      source.onended = () => {
        if (this.playing !== source) return;
        this.playing = undefined;
        if (this.queue.length === 0) this.hooks.spoke?.('', 'done');
        this.next();
      };
      this.playing = source;
      this.hooks.spoke?.(line.text, 'kokoro');
      source.start();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(line.text);
    const voice = browserVoice();
    if (voice) utterance.voice = voice;
    utterance.volume = this.silent ? 0 : 1;
    utterance.onboundary = () => {
      this.wordAt = performance.now();
    };
    const done = (event: SpeechSynthesisEvent) => {
      if (this.playing !== utterance) return;
      this.playing = undefined;
      if (event instanceof SpeechSynthesisErrorEvent) this.hooks.spoke?.(`browser voice failed: ${event.error}`, 'done');
      else if (this.queue.length === 0) this.hooks.spoke?.('', 'done');
      this.next();
    };
    utterance.onend = done;
    utterance.onerror = done;
    this.playing = utterance;
    this.wordAt = performance.now();
    this.hooks.spoke?.(line.text, 'browser');
    window.speechSynthesis.speak(utterance);
  }
}

/** The browser's voice nearest Kokoro's: an English man's, British if there is one, on this machine if it can be. */
function browserVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices().filter((voice) => voice.lang.startsWith('en'));
  const score = (voice: SpeechSynthesisVoice) =>
    (voice.lang === 'en-GB' ? 4 : 0) + (/george|ryan|daniel|david|guy|male/i.test(voice.name) ? 2 : 0) + (voice.localService ? 1 : 0);
  return voices.sort((a, b) => score(b) - score(a))[0];
}
