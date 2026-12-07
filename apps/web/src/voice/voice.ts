/**
 * Claude's voice in Bench, the dev server only (control/host.ts starts it): the brain in the corner (brain.ts), and no
 * words on screen. You talk to it; it talks back, saying what it's doing as its hand does it on the board.
 *
 * Talking to it, as to a person in the room:
 *   - just say it: while Bench's window is the one you're in and the microphone's allowed, what you say (two words or
 *     more, real words) is for Claude. "Hey Claude" is welcome, not needed;
 *   - or tap the brain (or the right Ctrl key): "Yes?", and it listens; or hold either while you talk;
 *   - "stop" (or Esc, or Stop at the top) while it's working stops it. Nothing else does: talk to it, tap it, use
 *     Bench, and it works on (a tap while it's talking stops its talking, and it listens);
 *   - "stop listening" and it only hears you when tapped or held; "new conversation" starts afresh.
 *
 * What it hears goes to an AI that can do anything on this machine. So it only listens while Bench's window is the one
 * you're in; what's heard while it's talking is let go (it would be its own voice); noise and one-word mutters are
 * dropped; and each request is answered at once, out loud ("Sure."), with a chime, so one taken by mistake is noticed
 * (and stopped with "stop").
 */
import type { Entry } from '../../server/assistant/conversation';
import type { AssistantState } from '../../server/assistant/index';
import { Brain, type Mood } from './brain';
import { chime, type Chime } from './chime';
import type { HearAsk, HearTold } from './hear.worker';
import { Listener, RATE } from './listener';
import { SentenceFeed, spokenStep } from './sentences';
import { Speaker } from './speaker';
import { asksAction, asksFresh, asksHalt, asksSleep, calledFor, FILLER_WORDS, unfinished, wordCount, words, worthSending } from './wake';
import { senderOf, type Sender } from '../control/socket';
import './voice.css';

type Hot = NonNullable<ImportMeta['hot']>;

/** Hold it to talk. A modifier on its own: no shortcut of Bench's or the code editor's is the right Ctrl alone. */
const TALK_KEY = 'ControlRight';
/** Holding the brain longer than this is holding to talk; shorter, a tap. */
const HOLD_MS = 220;
/** After its name on its own, how long it waits for the rest. */
const WAITING_MS = 8000;
/** After it stops talking, how long before it hears hands-free again (its voice's echo in the room). */
const ECHO_MS = 500;
const BRAIN_PX = 112;
/** Whether it listens for its name. (A new key: the first one was turned off by a tap, which no longer does that.) */
const LISTENING_KEY = 'bench.voice.hands-free';
/** What Whisper took longer than this to hear is let go: it's no longer what you want now. */
const STALE_MS = 12_000;
/** Whisper not done in this long: it's stuck, and what was said is let go (it says it didn't catch it). */
const HEARING_MS = 20_000;
/** How long part of a thought ("So, um…", "…and the") waits for the rest. */
const PENDING_MS = 3500;
/** After it's said its piece, how long you may answer it without its name, as you would a person. */
const FOLLOW_MS = 7000;
/** Loading longer than this and it says so (it's fetching its ears the first time, about a minute). */
const SAY_LOADING_MS = 4000;
/** Between two things it says about what its hand is doing, at least this long: it narrates, it doesn't commentate. */
const NARRATE_GAP_MS = 4000;
/** What it says the moment it's sent your request, before Claude's first word: you know it heard you. */
const ACKS: readonly string[] = ['Sure.', 'On it.', 'Okay, one moment.', 'Got it.'];
const FRESH_START = 'Okay, fresh start.';
const GOING_QUIET = 'Okay, I’ll stop listening. Tap me when you need me.';
/** Keys that don't let a page's sound run (the browser doesn't count them as you acting on the page). */
const MODIFIER_KEYS: ReadonlySet<string> = new Set(['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'CapsLock', 'Escape']);

export interface VoiceHooks {
  /** Stops the script Claude's hand is running on the board, if any. */
  stopScript(): void;
}

const stored = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const store = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Not kept past this page.
  }
};

export class Voice {
  private readonly root: HTMLButtonElement;
  /** The dev server's socket, keeping what's sent till it's connected. */
  private readonly socket: Sender;
  private readonly brain: Brain;
  private readonly speaker: Speaker;
  private readonly listener: Listener;
  private ears: Worker | undefined;
  private context: AudioContext | undefined;
  private awake = false;
  private busy = false;
  /** You want it listening for its name (a tap turns that off and on). */
  private listening = stored(LISTENING_KEY) !== 'false';
  private readonly feeds = new Map<string, SentenceFeed>();
  /** What's with Whisper now: held or heard, and when it was said. */
  private readonly asked = new Map<number, { how: 'held' | 'heard'; at: number }>();
  private earsReady = false;
  private greeted = false;
  /** The last thing heard and what became of it: for `benchVoice.state()` in the console, when something's wrong. */
  private last: { seconds: number; how: 'held' | 'heard'; transcript: string | undefined; outcome: string } | undefined;
  private mic: PermissionState | 'unknown' = 'unknown';
  /** Until when you can answer it without its name (it's just said its piece). */
  private followUntil = 0;
  /** It said it's still loading its ears: it says when they're ready. */
  private saidLoading = false;
  private loadingTimer: ReturnType<typeof setTimeout> | undefined;
  private lastNarrated = 0;
  private acks = 0;
  private sentAt = 0;
  private keyDownAt = 0;
  private wasHearing = false;
  private warmedAt = -Infinity;
  /** Part of a thought, kept for what you say next to join (see `took`). */
  private pending = '';
  private pendingUntil = 0;
  private pendingTimer: ReturnType<typeof setTimeout> | undefined;
  /** You tapped it while its ears were loading: it listens for you as soon as they're ready. */
  private attendWhenReady = false;
  private made = 0;
  private understanding = 0;
  private waitingUntil = 0;
  private quietSince = 0;
  private readonly fetching: { speak?: number; hear?: number } = {};
  private frame = 0;
  private holdTimer: ReturnType<typeof setTimeout> | undefined;
  /** What's being held to talk: the brain (with the pointer) or the talk key. */
  private holding: 'pointer' | 'key' | undefined;

  constructor(
    private readonly hot: Hot,
    private readonly hooks: VoiceHooks,
  ) {
    this.socket = senderOf(hot);
    this.root = document.createElement('button');
    this.root.type = 'button';
    this.root.className = 'claude-ui claude-brain';
    this.root.setAttribute('aria-label', 'Claude: hold to talk, or say “Hey Claude”');
    this.root.title = 'Hold to talk (or hold right Ctrl, or say “Hey Claude”). Tap to stop it, or to stop listening.';
    this.brain = new Brain(this.root, BRAIN_PX);
    document.body.append(this.root);

    this.speaker = new Speaker({
      progress: (fraction) => {
        this.fetching.speak = fraction;
      },
      ready: (ok, error) => {
        this.log('voice', ok ? { ready: 'kokoro' } : { failed: error });
      },
      spoke: (what, how) => {
        if (how !== 'done') this.log('say', { how, what: what.slice(0, 80) });
        else {
          if (what !== '') this.log('error', { where: 'speaking', what });
          this.lastNarrated = performance.now();
          // It's said its piece: you can answer it straight back, without its name, for a few seconds.
          if (!this.busy) this.followUntil = performance.now() + FOLLOW_MS;
        }
      },
    });
    // In the order they're likely first wanted: made one after another, about a second each.
    this.speaker.remember(['Hi. What can I do?', 'Yes?', ...ACKS, FRESH_START, GOING_QUIET]);
    this.listener = new Listener({
      utterance: (samples, how) => {
        this.understand(samples, how);
      },
      // You talked over it: it stops talking, at once, and hears you (from your first word).
      bargeIn: () => {
        this.log('barge-in', {});
        this.speaker.stop();
        this.quietSince = -Infinity;
      },
      own: () => this.speaker.loudness(),
    });

    this.root.addEventListener('pointerdown', this.onPress);
    this.root.addEventListener('pointerup', this.onRelease);
    this.root.addEventListener('pointercancel', this.onCancel);
    this.root.addEventListener('contextmenu', (event) => {
      event.preventDefault();
    });
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    window.addEventListener('pointerdown', this.onTouch, true);
    window.addEventListener('focus', this.onFocus);
    window.addEventListener('blur', this.onBlur);
    hot.on('bench:assistant-state', this.onState);
    hot.on('bench:assistant-entry', this.onEntry);
    hot.send('bench:assistant-hello', {});

    // Sound may already be allowed (the browser trusts this page): then it's awake now, not at the first touch.
    const probe = new AudioContext();
    this.log('loaded', { sound: probe.state, focused: document.hasFocus(), listening: this.listening });
    if (probe.state === 'running') this.wake(probe);
    else void probe.close();

    this.frame = requestAnimationFrame(this.tick);
    if (import.meta.env.DEV) (window as Window & { benchVoice?: unknown }).benchVoice = this.forTests();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.pendingTimer);
    clearTimeout(this.loadingTimer);
    this.speaker.stop();
    this.listener.stop();
    this.ears?.terminate();
    void this.context?.close();
    this.brain.dispose();
    this.root.remove();
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    window.removeEventListener('pointerdown', this.onTouch, true);
    window.removeEventListener('focus', this.onFocus);
    window.removeEventListener('blur', this.onBlur);
    this.socket.dispose();
    this.hot.off('bench:assistant-state', this.onState);
    this.hot.off('bench:assistant-entry', this.onEntry);
  }

  /**
   * Stops it talking, and the answer it's giving (with the script its hand is running). The answer's stopped whatever
   * this page thinks: the dev server knows whether one's being given.
   */
  stop(): void {
    const was = this.speaker.speaking || this.busy;
    this.speaker.stop();
    this.waitingUntil = 0;
    this.socket.send('bench:assistant-cancel', {});
    this.hooks.stopScript();
    if (was) this.sound('stopped');
  }

  /** Stops it talking only (the script's been stopped another way, and the answer with it). */
  hush(): void {
    this.speaker.stop();
  }

  // Waking. The browser keeps a page's sound off (its own, and the microphone's) until the page is pressed, or a key
  // typed in it: a modifier on its own, as the right Ctrl, doesn't count. So every press and key asks again.

  private wake(given?: AudioContext): void {
    if (this.awake) return;
    this.awake = true;
    this.context = given ?? new AudioContext();
    this.log('woke', { sound: this.context.state, touched: navigator.userActivation.hasBeenActive });
    void this.listenIfAllowed();
  }

  /** A press or a key of yours: sound may run now, if it couldn't before. */
  private touched(event: Event): void {
    this.wake();
    if (event instanceof KeyboardEvent && MODIFIER_KEYS.has(event.key)) return;
    if (this.context?.state === 'suspended') {
      this.context.resume().then(
        () => {
          this.log('sound', { now: this.context?.state });
        },
        () => undefined,
      );
    }
    this.listener.resume();
  }

  private readonly onTouch = (event: PointerEvent) => {
    this.touched(event);
  };

  /**
   * You've called it (a tap of the brain, or of the talk key): it answers ("Yes?") and listens for what you want, no
   * name needed, as a person turns to you when you tap their shoulder. It listens for its name from then on, too.
   */
  private attend(): void {
    this.setListening(true);
    void this.ensureListening().then((on) => {
      if (!on) return;
      this.socket.send('bench:assistant-warm', {});
      if (!this.earsReady) {
        // Its ears still loading: it says so (once), and listens for you when it can hear you.
        this.attendWhenReady = true;
        if (!this.saidLoading) {
          this.saidLoading = true;
          this.speaker.say('Give me a minute: I’m getting my ears ready. I’ll tell you when I can hear you.', true);
        }
        return;
      }
      this.waitingUntil = performance.now() + WAITING_MS;
      this.speaker.sayNow(this.greeted ? 'Yes?' : 'Hi. What can I do?');
      this.greeted = true;
    });
  }

  /** The microphone on and hands-free (asked for, the first time). */
  private ensureListening(): Promise<boolean> {
    if (this.listener.on) {
      this.listener.handsFree = this.listening;
      return Promise.resolve(true);
    }
    return this.listen();
  }

  /** Whether it listens for its name (you can say "stop listening"; a tap turns it back on). Kept for next time. */
  private setListening(on: boolean): void {
    this.listening = on;
    this.listener.handsFree = on;
    store(LISTENING_KEY, String(on));
  }

  /**
   * Its ears and voice: Whisper and Kokoro start loading (fetched the first time, a ring round the brain filling).
   * Only once you talk to it, or it listens for its name: never just because Bench was clicked.
   */
  private prepare(): void {
    if (this.ears || !this.context) return;
    this.log('preparing', { sound: this.context.state });
    this.speaker.wake(this.context);
    this.ears = new Worker(new URL('./hear.worker.ts', import.meta.url), { type: 'module' });
    this.ears.onmessage = (event: MessageEvent<HearTold>) => {
      this.heard(event.data);
    };
    // The worker itself failed: said, and started again at the next thing heard.
    this.ears.onerror = (event) => {
      this.log('error', { where: 'ears', what: event.message });
      this.earsGone(`My ears stopped working. ${event.message || ''} I'll start them again.`);
    };
    this.ask({ type: 'load' });
    // Still loading after a few seconds (the first time, it's fetching them): it says so, rather than seeming deaf.
    clearTimeout(this.loadingTimer);
    this.loadingTimer = setTimeout(() => {
      if (this.earsReady) return;
      this.saidLoading = true;
      this.speaker.say('Give me a minute: I’m getting my ears and voice ready. I’ll tell you when I can hear you.', true);
    }, SAY_LOADING_MS);
  }

  /** Its ears are gone (the worker failed): what was with them is let go, and they're made again when next wanted. */
  private earsGone(said: string): void {
    this.ears?.terminate();
    this.ears = undefined;
    this.earsReady = false;
    this.fetching.hear = undefined;
    this.understanding = 0;
    this.asked.clear();
    this.speaker.say(said, true);
  }

  /** A line in the voice's log (`.vite/voice-<port>.log`, on the dev server): what it heard, did and said. */
  private log(event: string, detail: Readonly<Record<string, unknown>> = {}): void {
    this.socket.send('bench:voice-log', { event, ...detail });
  }

  /** Listens for its name, if you want it to and the microphone's already allowed (it's never asked for unprompted). */
  private async listenIfAllowed(): Promise<void> {
    if (!this.awake || !this.listening || !document.hasFocus()) return;
    this.mic = await navigator.permissions
      .query({ name: 'microphone' })
      .then((status) => status.state)
      .catch(() => 'unknown' as const);
    if (this.mic === 'granted') await this.listen();
  }

  /** Turns the microphone on (or hears `given`), hands-free as you want it. False if it couldn't (and it says why). */
  private async listen(given?: MediaStream): Promise<boolean> {
    try {
      await this.listener.start(given);
      if (!given) this.mic = 'granted';
      this.listener.handsFree = this.listening;
      this.log('listening', { handsFree: this.listening, micSound: this.listener.sound });
      this.prepare();
      return true;
    } catch (error) {
      const blocked = error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError');
      this.log('error', { where: 'microphone', what: error instanceof Error ? `${error.name}: ${error.message}` : String(error) });
      if (blocked) this.mic = 'denied';
      this.speaker.say(blocked ? "I can't hear you: the microphone is blocked for Bench. Allow it from the address bar, then tap me again." : "I can't hear you: there's no microphone I can use.", true);
      return false;
    }
  }

  // Being held, or tapped.

  private readonly onPress = (event: PointerEvent) => {
    if (event.button !== 0) return;
    this.root.setPointerCapture(event.pointerId);
    clearTimeout(this.holdTimer);
    this.holdTimer = setTimeout(() => {
      void this.beginHold('pointer');
    }, HOLD_MS);
  };

  private readonly onRelease = () => {
    clearTimeout(this.holdTimer);
    if (this.holding === 'pointer') this.endHold();
    else if (this.holding === undefined) this.tap();
  };

  private readonly onCancel = () => {
    clearTimeout(this.holdTimer);
    if (this.holding === 'pointer') {
      this.holding = undefined;
      this.listener.drop();
    }
  };

  private readonly onKeyDown = (event: KeyboardEvent) => {
    this.touched(event);
    if (event.code === TALK_KEY) {
      if (!event.repeat && this.holding === undefined) {
        this.keyDownAt = performance.now();
        void this.beginHold('key');
      }
      return;
    }
    if (this.holding === 'key') {
      // The right Ctrl was half of a shortcut (Ctrl+C): not talking.
      this.holding = undefined;
      this.listener.drop();
    }
    if (event.key === 'Escape' && (this.speaker.speaking || this.busy)) this.stop();
  };

  private readonly onKeyUp = (event: KeyboardEvent) => {
    if (event.code !== TALK_KEY || this.holding !== 'key') return;
    if (performance.now() - this.keyDownAt >= HOLD_MS) {
      this.endHold();
      return;
    }
    // A tap of the key, not a hold: as a tap of the brain.
    this.holding = undefined;
    this.listener.drop();
    this.tap();
  };

  private async beginHold(how: 'pointer' | 'key'): Promise<void> {
    this.wake();
    this.holding = how;
    this.socket.send('bench:assistant-warm', {});
    if (!this.listener.on && !(await this.listen())) {
      this.holding = undefined;
      return;
    }
    // Let go while the microphone was being asked for (its question takes the window's focus): nothing to hold.
    if (this.holding !== how) return;
    this.speaker.stop(); // you're talking: it stops
    this.listener.hold(true);
  }

  private endHold(): void {
    this.holding = undefined;
    this.listener.hold(false);
  }

  /** A tap: it turns to you ("Yes?") and listens; if it was talking it stops talking, but what it's doing goes on. */
  private tap(): void {
    // Talking: it stops talking (not the work it's doing) and turns to you. Working: it turns to you, and works on.
    this.speaker.stop();
    this.attend();
  }

  // Your window: only the Bench you're in listens (two open would both hear you), and its answers come to it.

  private readonly onFocus = () => {
    this.socket.send('bench:assistant-hello', {});
    void this.listenIfAllowed();
  };

  private readonly onBlur = () => {
    if (this.holding) {
      this.holding = undefined;
      this.listener.drop();
    }
    if (this.listener.on) this.listener.stop();
  };

  // Hearing: what's said, into words (hear.worker.ts), and whether it's for Claude.

  private ask(ask: HearAsk): void {
    if (ask.type === 'hear') this.ears?.postMessage(ask, [ask.samples.buffer]);
    else this.ears?.postMessage(ask);
  }

  private understand(samples: Float32Array, how: 'held' | 'heard'): void {
    const seconds = Math.round((samples.length / RATE) * 10) / 10;
    this.last = { seconds, how, transcript: undefined, outcome: 'hearing' };
    this.log('caught', { how, seconds, earsReady: this.earsReady });
    // Its ears still loading: nothing's kept to be sent later (a request sent a minute after you said it, with you
    // gone, is the last thing wanted). It says so, held or not (once, if it's said it's loading already).
    if (!this.earsReady) {
      this.last.outcome = 'ears not ready';
      if (!this.ears) this.prepare();
      if (how === 'held' || !this.saidLoading) {
        this.saidLoading = true;
        this.speaker.say('One moment: I’m still getting my ears ready. I’ll tell you when I can hear you.', true);
      }
      return;
    }
    const id = ++this.made;
    this.asked.set(id, { how, at: performance.now() });
    if (how === 'held') this.understanding += 1;
    this.ask({ type: 'hear', id, samples });
    // Whisper stuck: what was said is let go, and it says so (it never just keeps "thinking").
    setTimeout(() => {
      const asked = this.asked.get(id);
      if (!asked) return;
      this.asked.delete(id);
      if (asked.how === 'held') this.understanding -= 1;
      this.log('error', { where: 'ears', what: `no words after ${String(HEARING_MS / 1000)} s` });
      if (asked.how === 'held') this.speaker.say('Sorry, I didn’t catch that. Say it again?', true);
    }, HEARING_MS);
  }

  private heard(told: HearTold): void {
    switch (told.type) {
      case 'progress': {
        const quarter = Math.floor(told.fraction * 4);
        if (quarter > Math.floor((this.fetching.hear ?? -1) * 4)) this.log('ears', { fetched: `${String(quarter * 25)}%` });
        this.fetching.hear = told.fraction;
        return;
      }
      case 'ready':
        this.fetching.hear = undefined;
        this.earsReady = true;
        clearTimeout(this.loadingTimer);
        this.log('ears', { ready: told.device, ms: told.ms });
        if (this.saidLoading) {
          this.saidLoading = false;
          this.speaker.say(this.attendWhenReady ? 'Ready. What can I do?' : 'Ready. I can hear you now.', true);
        }
        if (this.attendWhenReady) {
          // You tapped it while it couldn't hear: it listens for you now, no name needed.
          this.attendWhenReady = false;
          this.greeted = true;
          this.waitingUntil = performance.now() + WAITING_MS + 3000;
        }
        return;
      case 'heard':
      case 'failed': {
        if (told.id === undefined) {
          this.log('error', { where: 'ears', what: told.type === 'failed' ? told.error : 'no id' });
          this.earsGone("I can't understand speech here: Whisper wouldn't start.");
          return;
        }
        const asked = this.asked.get(told.id);
        this.asked.delete(told.id);
        if (!asked) return;
        if (asked.how === 'held') this.understanding -= 1;
        if (this.last) this.last.transcript = told.type === 'heard' ? told.text : `(failed: ${told.error})`;
        this.log('heard', told.type === 'heard' ? { how: asked.how, text: told.text, ms: told.ms } : { how: asked.how, failed: told.error });
        if (told.type === 'failed') {
          if (this.last) this.last.outcome = 'not understood';
          if (asked.how === 'held') this.sound('missed');
          return;
        }
        // Too long ago to still be what you want: let go.
        if (performance.now() - asked.at > STALE_MS) {
          if (this.last) this.last.outcome = 'too late, dropped';
          return;
        }
        this.took(told.text, asked.how);
      }
    }
  }

  /** What was said, in words: sent to Claude if it's for it. */
  private took(text: string, how: 'held' | 'heard'): void {
    const outcome = (said: string) => {
      if (this.last) this.last.outcome = said;
      this.log('outcome', { how, said });
    };
    if (how === 'held') {
      const said = words(text);
      if (worthSending(said)) {
        outcome('sent');
        this.send(said);
      } else {
        outcome('no words in it');
        this.sound('missed');
      }
      return;
    }
    const now = performance.now();
    if (asksHalt(words(text))) {
      outcome('told to stop');
      this.dropPending();
      this.stop();
      return;
    }
    // Part of a thought said a moment ago ("Do this with a type C connector and…"): this goes on from it.
    const joined = this.pending !== '' && now < this.pendingUntil ? `${this.pending} ${text}` : text;
    this.dropPending();
    const called = calledFor(joined);
    // What you say to Bench, while its window's the one you're in, is said to Claude, as to a person in the room: its
    // name's welcome, not needed. Without it, it takes two words or more (a lone "okay" or a cough isn't a request),
    // unless it's straight after its name, or a tap, or its own words (you're answering it).
    const request = called ?? words(joined);
    const answering = now < this.waitingUntil || now < this.followUntil;
    if (unfinished(request) && wordCount(request) < 60) {
      // Only part of a thought ("So, um…", "…with the"): kept, and what you say next joins it. Said nothing more,
      // it's sent as it is (if it has something in it).
      outcome('part of a thought: waiting for the rest');
      this.pending = joined;
      this.pendingUntil = now + PENDING_MS;
      this.pendingTimer = setTimeout(() => {
        this.flushPending();
      }, PENDING_MS);
      return;
    }
    if (!worthSending(request) || (called === undefined && !answering && wordCount(request) < 2)) {
      if (called === undefined) {
        outcome('not words');
        return;
      }
      // Its name and nothing yet ("Hey Claude… um"): it waits for the rest.
      outcome('its name: waiting for the rest');
      this.waitingUntil = now + WAITING_MS;
      this.sound('ready');
      this.socket.send('bench:assistant-warm', {});
      return;
    }
    outcome(called === undefined ? (answering ? 'sent (answering it)' : 'sent') : 'sent (named)');
    this.send(request);
  }

  /** Forgets part of a thought being kept. */
  private dropPending(): void {
    clearTimeout(this.pendingTimer);
    this.pending = '';
    this.pendingUntil = 0;
  }

  /** You stopped there: part of a thought kept is sent as it is, if there's something in it ("So, um…" isn't). */
  private flushPending(): void {
    const kept = this.pending;
    this.dropPending();
    const request = calledFor(kept) ?? words(kept);
    const fillerOnly = request
      .toLowerCase()
      .replace(/[^a-z' ]/g, ' ')
      .split(/\s+/)
      .every((word) => word === '' || FILLER_WORDS.has(word));
    if (fillerOnly || wordCount(request) < 3 || !worthSending(request)) {
      this.log('outcome', { how: 'heard', said: 'part of a thought, nothing more came: let go' });
      return;
    }
    this.log('outcome', { how: 'heard', said: 'part of a thought, nothing more came: sent' });
    this.send(request);
  }

  private send(text: string): void {
    this.waitingUntil = 0;
    this.followUntil = 0;
    this.speaker.stop();
    if (asksFresh(text)) {
      // A new conversation: done here, not asked of Claude.
      if (this.busy) this.stop();
      this.socket.send('bench:assistant-new', {});
      this.speaker.sayNow(FRESH_START);
      this.log('sent', { fresh: true });
      return;
    }
    if (asksSleep(text)) {
      // It stops listening for its name (a tap, or holding to talk, still reach it).
      this.setListening(false);
      this.speaker.sayNow(GOING_QUIET);
      this.log('sent', { sleep: true });
      return;
    }
    this.sound('heard');
    // Asked to do something: "Sure.", at once, as a person would, while Claude takes its second or two to begin. (A
    // question's answered straight away instead.)
    if (asksAction(text)) this.speaker.sayNow(ACKS[this.acks++ % ACKS.length] ?? 'Sure.');
    // Said while it's still working: that work carries on, and this is added to it (Claude has it at its next step, or
    // straight after). Only being told to stop ("stop", Esc, Stop) stops it.
    if (this.busy) this.log('added while working', {});
    // Busy from now, not from its first word: it can be stopped straight away.
    this.busy = true;
    this.lastNarrated = performance.now();
    this.sentAt = performance.now();
    this.log('sent', { text });
    this.socket.send('bench:assistant-ask', { text });
  }

  /**
   * What the hand's doing on the board (its caption), said now and then while Claude's working, as a person narrates
   * what they're doing: only while it's answering you, when it's not saying anything else, and not every step.
   */
  narrate(caption: string): void {
    if (!this.busy || this.speaker.speaking) return;
    const now = performance.now();
    if (now - this.lastNarrated < NARRATE_GAP_MS) return;
    const said = spokenStep(caption);
    if (said === undefined) return;
    this.lastNarrated = now;
    this.speaker.say(`${said}.`);
  }

  // Its answers, said as they come.

  private readonly onState = (state: AssistantState) => {
    this.busy = state.busy;
    this.feeds.clear();
    // An answer that was being given before this page was here: only what's still to come is said.
    const last = state.entries.at(-1);
    if (last?.who === 'claude' && last.state === 'going') {
      const feed = new SentenceFeed();
      feed.skip(last.text);
      this.feeds.set(last.id, feed);
    }
  };

  private readonly onEntry = ({ entry, busy }: { entry: Entry; busy: boolean }) => {
    this.busy = busy;
    if (entry.who !== 'claude') return;
    let feed = this.feeds.get(entry.id);
    if (!feed) {
      feed = new SentenceFeed();
      this.feeds.set(entry.id, feed);
      this.log('answering', { afterMs: Math.round(performance.now() - this.sentAt) });
    }
    for (const sentence of feed.take(entry.text)) this.speaker.say(sentence);
    if (entry.state === 'going') return;
    if (this.feeds.has(entry.id)) this.log('answer', { state: entry.state, chars: entry.text.length, steps: entry.doing.length, error: entry.error });
    this.feeds.delete(entry.id);
    if (entry.state === 'answered' || entry.state === 'failed') for (const sentence of feed.rest(entry.text)) this.speaker.say(sentence);
    if (entry.state === 'failed') this.speaker.say(`That didn't work. ${entry.error ?? ''}`);
  };

  // The brain, every frame.

  private readonly tick = (now: number) => {
    const speaking = this.speaker.speaking;
    if (speaking) this.quietSince = now;
    this.listener.deaf = speaking || now - this.quietSince < ECHO_MS;
    const state = this.brain.state;
    const hearingYou = this.listener.hearing && !this.listener.deaf;
    // You've begun talking: Claude Code gets ready meanwhile (started, if it isn't), so the answer comes sooner.
    if (hearingYou && !this.wasHearing && now - this.warmedAt > 10_000) {
      this.warmedAt = now;
      this.socket.send('bench:assistant-warm', {});
    }
    this.wasHearing = hearingYou;
    state.you = this.listener.deaf ? 0 : this.listener.level() * (hearingYou ? 1 : 0.35);
    state.me = this.speaker.level();
    state.mood = this.mood(now, hearingYou);
    const fetching = [this.fetching.speak, this.fetching.hear].filter((one) => one !== undefined);
    state.progress = fetching.length === 0 ? undefined : fetching.reduce((a, b) => a + b, 0) / fetching.length;
    // Its sound (or the microphone's) kept off by the browser till the page is pressed: it knocks, to be tapped.
    state.knock = this.awake && (this.context?.state === 'suspended' || (this.listener.on && this.listener.sound === 'suspended'));
    this.root.classList.toggle('held', this.holding !== undefined);
    this.frame = requestAnimationFrame(this.tick);
  };

  private mood(now: number, hearingYou: boolean): Mood {
    if (!this.awake) return 'asleep';
    if (hearingYou || this.holding !== undefined || now < this.waitingUntil || now < this.followUntil) return 'hearing';
    if (this.speaker.speaking) return 'speaking';
    if (this.busy || this.understanding > 0) return 'thinking';
    return this.listener.on && this.listener.handsFree ? 'idle' : 'asleep';
  }

  private sound(which: Chime): void {
    if (!this.speaker.muted) chime(this.context, which);
  }

  /** For Claude's own checks of it (the dev server only): what happens after the microphone, and without sound. */
  private forTests() {
    return {
      /** As if `text` was heard (held, or hands-free). */
      took: (text: string, how: 'held' | 'heard' = 'held') => {
        this.wake();
        this.prepare();
        this.took(text, how);
      },
      /** As if this sound (16 kHz) was said, straight to Whisper. */
      hear: (samples: Float32Array, how: 'held' | 'heard' = 'held') => {
        this.wake();
        this.prepare();
        this.understand(samples, how);
      },
      /** This sound (any rate) played to its ears in place of the microphone, hands-free, then silence. */
      hearStream: async (samples: Float32Array, rate: number, tapFirst = false) => {
        this.wake();
        const player = new AudioContext();
        await player.resume();
        const out = player.createMediaStreamDestination();
        const buffer = player.createBuffer(1, samples.length, rate);
        buffer.copyToChannel(new Float32Array(samples), 0);
        const source = player.createBufferSource();
        source.buffer = buffer;
        source.connect(out);
        this.listener.stop();
        this.listening = true;
        if (!(await this.listen(out.stream))) return 'not listening';
        // Played once its ears are ready: before that, nothing's heard (as when you talk to it too soon).
        await new Promise<void>((ready) => {
          const check = () => {
            if (!this.earsReady) {
              clock.postMessage(250);
              return;
            }
            clock.terminate();
            ready();
          };
          const clock = new Worker(URL.createObjectURL(new Blob(['onmessage = (e) => setTimeout(() => postMessage(0), e.data)'], { type: 'text/javascript' })));
          clock.onmessage = check;
          check();
        });
        // Tapped first: it answers ("Yes?"), and what follows is taken without its name.
        if (tapFirst) this.tap();
        source.start(player.currentTime + (tapFirst ? 2 : 0.5));
        return player.state;
      },
      /** Says `text` (muted or not, as set). */
      say: (text: string) => {
        this.wake();
        this.prepare();
        this.speaker.say(text);
      },
      /** No sound out: its voice is still made and measured, only not played. */
      mute: (muted = true) => {
        this.wake();
        this.speaker.muted = muted;
      },
      /** Stops listening (after hearStream). */
      deafen: () => {
        this.listener.stop();
      },
      /** How it is now (worked out afresh: the brain's own state only changes with the screen's frames). */
      state: () => ({
        mood: this.mood(performance.now(), this.listener.hearing && !this.listener.deaf),
        you: this.listener.level(),
        me: this.speaker.level(),
        awake: this.awake,
        busy: this.busy,
        listening: this.listener.on,
        handsFree: this.listener.handsFree,
        speaking: this.speaker.speaking,
        hearing: this.listener.hearing,
        // Where it could be stuck: sound off, the microphone not allowed, the models not loaded.
        sound: this.context?.state ?? 'not made',
        micSound: this.listener.sound ?? 'not made',
        pageTouched: navigator.userActivation.hasBeenActive,
        mic: this.mic,
        ears: this.earsReady ? 'whisper' : this.ears ? `whisper loading ${this.fetching.hear === undefined ? '' : `${String(Math.round(this.fetching.hear * 100))}%`}` : 'not loaded',
        voice: this.speaker.status,
        last: this.last,
      }),
    };
  }
}
