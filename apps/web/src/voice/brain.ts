/**
 * Claude's brain, in the corner of Bench: a slowly turning sphere of neurons, the only thing the assistant shows. No
 * words: it's talked to, and talks. White while it listens (your voice ripples it, rings closing in on it); Bench's
 * holo blue while it acts: thinking, working on the board (sparks run along its links) and speaking (its voice pulses
 * it, rings going out). Asleep, it's dim and slow; fetching its voice for the first time, a ring round it fills.
 *
 * Drawn on a canvas, every frame, from a state voice.ts sets (mood, and the two voices' loudness, 0 to 1). Plain 2D
 * drawing: a few hundred dots and lines a frame.
 */

export type Mood =
  /** It can't hear yet: the page hasn't been touched since it loaded (the browser keeps sound off until then). */
  | 'asleep'
  /** Waiting to be talked to. */
  | 'idle'
  /** Hearing you: you're holding it (or the talk key), or you said its name. */
  | 'hearing'
  /** Working out what to say, or working on the board. */
  | 'thinking'
  /** Saying something. */
  | 'speaking';

export interface BrainState {
  mood: Mood;
  /** How loud you are now, 0 to 1. */
  you: number;
  /** How loud it is now, 0 to 1. */
  me: number;
  /** A download under way (its voice, its ears): how far, 0 to 1; undefined when there's none. */
  progress: number | undefined;
  /** It needs a tap: the browser keeps sound (and the microphone's sound) off until the page is pressed. */
  knock: boolean;
}

interface Neuron {
  /** On the unit sphere. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Its own rhythm, so the surface moves as a whole but no two alike. */
  readonly phase: number;
  readonly rate: number;
}

interface Spark {
  readonly link: number;
  /** How far along its link, 0 to 1. */
  at: number;
  readonly speed: number;
}

/** A ring of sound: yours closing in on it, or its own spreading out. */
interface Ring {
  readonly inward: boolean;
  /** How far it's gone, 0 to 1. */
  at: number;
  readonly strength: number;
}

const COUNT = 360;
/** Each neuron's links: to its nearest few. */
const LINKS_EACH = 3;
const HOLO = [100, 210, 255] as const;
const WHITE = [245, 245, 247] as const;

/** Neurons spread evenly over a sphere (a Fibonacci lattice), each with its own rhythm. */
function neurons(count: number): Neuron[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count;
    const ring = Math.sqrt(1 - y * y);
    const turn = golden * i;
    return { x: Math.cos(turn) * ring, y, z: Math.sin(turn) * ring, phase: (i * 2.399) % (Math.PI * 2), rate: 0.7 + ((i * 7919) % 100) / 160 };
  });
}

/** Each neuron to its nearest few, every link once. */
function linksOf(all: readonly Neuron[]): [number, number][] {
  const seen = new Set<string>();
  const links: [number, number][] = [];
  all.forEach((a, i) => {
    const nearest = all
      .map((b, j) => ({ j, d: (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 }))
      .filter(({ j }) => j !== i)
      .sort((p, q) => p.d - q.d)
      .slice(0, LINKS_EACH);
    for (const { j } of nearest) {
      const key = i < j ? `${String(i)}-${String(j)}` : `${String(j)}-${String(i)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push([i, j]);
    }
  });
  return links;
}

const mix = (a: readonly number[], b: readonly number[], t: number) => a.map((v, i) => Math.round(v + ((b[i] ?? v) - v) * t));
const rgba = (c: readonly number[], alpha: number) => `rgba(${c.join(',')},${alpha.toFixed(3)})`;
/** Lets go of what's run its course (gone 1 of the way). */
function prune(list: { at: number }[]): void {
  for (let i = list.length - 1; i >= 0; i--) if ((list[i]?.at ?? 1) >= 1) list.splice(i, 1);
}

/** Follows a target smoothly: quick to rise, slower to fall, as a level meter does. */
const follow = (now: number, target: number, dt: number) => now + (target - now) * Math.min(1, dt * (target > now ? 18 : 6));

export class Brain {
  readonly state: BrainState = { mood: 'asleep', you: 0, me: 0, progress: undefined, knock: false };
  readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly all = neurons(COUNT);
  private readonly links = linksOf(this.all);
  private readonly sparks: Spark[] = [];
  private readonly rings: Ring[] = [];
  /** Sound built up towards the next ring, yours and its own. */
  private owedIn = 0;
  private owedOut = 0;
  private owedKnock = 0;
  private frame = 0;
  private last = 0;
  private angle = 0;
  private time = 0;
  // What's drawn: following the state, smoothly.
  private you = 0;
  private me = 0;
  private wake = 0;
  private busy = 0;
  /** How much it's acting (thinking, working, speaking: blue) rather than listening (white), 0 to 1. */
  private acting = 0;

  /** A brain `size` CSS pixels across, drawn into `parent`. */
  constructor(
    parent: HTMLElement,
    private readonly size: number,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'brain-canvas';
    const context = this.canvas.getContext('2d');
    if (!context) throw new Error('No 2D canvas here.');
    this.context = context;
    parent.append(this.canvas);
    this.fitPixels();
    this.frame = requestAnimationFrame(this.tick);
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.canvas.remove();
  }

  private fitPixels(): void {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.size * ratio);
    this.canvas.height = Math.round(this.size * ratio);
    this.canvas.style.width = `${String(this.size)}px`;
    this.canvas.style.height = `${String(this.size)}px`;
    this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  private readonly tick = (now: number) => {
    const dt = this.last === 0 ? 1 / 60 : Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.step(dt);
    this.draw();
    this.frame = requestAnimationFrame(this.tick);
  };

  private step(dt: number): void {
    const { mood } = this.state;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.you = follow(this.you, this.state.you, dt);
    this.me = follow(this.me, this.state.me, dt);
    this.wake += ((mood === 'asleep' ? 0 : 1) - this.wake) * Math.min(1, dt * 3);
    this.busy += ((mood === 'thinking' ? 1 : 0) - this.busy) * Math.min(1, dt * 4);
    this.acting += ((mood === 'thinking' || mood === 'speaking' ? 1 : 0) - this.acting) * Math.min(1, dt * 5);
    const pace = still ? 0 : 0.12 + this.wake * 0.1 + this.busy * 0.5 + this.me * 0.25;
    this.angle += dt * pace;
    this.time += dt * (still ? 0 : 1);
    if (still) return;
    // Sparks: thoughts running along its links while it works.
    const wanted = Math.round(this.busy * 28 + this.me * 8);
    for (let i = 0; i < 3 && this.sparks.length < wanted; i++) {
      if (Math.random() < dt * 40) this.sparks.push({ link: Math.floor(Math.random() * this.links.length), at: 0, speed: 1.4 + Math.random() * 1.6 });
    }
    for (const spark of this.sparks) spark.at += dt * spark.speed;
    // Rings: the louder a voice, the more often one goes (yours in, its own out).
    this.owedIn += dt * Math.max(0, this.you - 0.08) * 7;
    this.owedOut += dt * Math.max(0, this.me - 0.08) * 7;
    if (this.owedIn >= 1) {
      this.owedIn = 0;
      this.rings.push({ inward: true, at: 0, strength: Math.min(1, this.you * 1.3) });
    }
    if (this.owedOut >= 1) {
      this.owedOut = 0;
      this.rings.push({ inward: false, at: 0, strength: Math.min(1, this.me * 1.3) });
    }
    // Needing a tap: a slow knock, a ring closing in every second and a bit.
    this.owedKnock = this.state.knock ? this.owedKnock + dt / 1.3 : 0;
    if (this.owedKnock >= 1) {
      this.owedKnock = 0;
      this.rings.push({ inward: true, at: 0, strength: 0.8 });
    }
    for (const ring of this.rings) ring.at += dt * 1.1;
    prune(this.sparks);
    prune(this.rings);
  }

  private draw(): void {
    const { context: g, size } = this;
    const centre = size / 2;
    const breathe = 1 + Math.sin(this.time * 1.3) * 0.02 * (1 - this.busy);
    const radius = size * (0.27 + this.wake * 0.03) * breathe;
    g.clearRect(0, 0, size, size);

    // Its colour: white while it listens, blue while it acts; its glow brighter with either voice.
    const voice = Math.max(this.me, this.you);
    const tint = mix(WHITE, HOLO, this.acting);
    const glow = g.createRadialGradient(centre, centre, radius * 0.2, centre, centre, size / 2);
    glow.addColorStop(0, rgba(tint, 0.1 + this.wake * 0.08 + voice * 0.25 + this.acting * 0.1));
    glow.addColorStop(1, rgba(tint, 0));
    g.fillStyle = glow;
    g.fillRect(0, 0, size, size);

    // The neurons, turned, pushed out by the voices, and seen in perspective.
    const cos = Math.cos(this.angle);
    const sin = Math.sin(this.angle);
    const tilt = 0.35;
    const cosT = Math.cos(tilt);
    const sinT = Math.sin(tilt);
    // The voices shape it as a whole: slow waves over its surface, with each neuron's own flutter on top.
    const swell = this.you * 0.32 + this.me * 0.3 + this.busy * 0.05;
    const t = this.time;
    const shown = this.all.map((n) => {
      const wave = Math.sin(n.x * 3.2 + t * 4.1) * Math.cos(n.y * 2.7 - t * 3.3) + 0.5 * Math.sin(n.z * 4.3 + t * 5.2);
      const flutter = Math.sin(t * 3.1 * n.rate + n.phase) * 0.35;
      const r = radius * (1 + swell * (wave * 0.75 + flutter));
      const x = n.x * cos - n.z * sin;
      const z0 = n.x * sin + n.z * cos;
      const y = n.y * cosT - z0 * sinT;
      const z = n.y * sinT + z0 * cosT;
      const depth = (z + 1) / 2; // 0 at the back, 1 at the front
      const scale = 0.82 + depth * 0.3;
      return { x: centre + x * r * scale, y: centre + y * r * scale, depth };
    });
    const colour = tint;
    const bright = 0.3 + this.wake * 0.7;

    // Links, in a few bands of brightness (one path each, so it's quick).
    const bands = 4;
    for (let band = 0; band < bands; band++) {
      g.beginPath();
      for (const [a, b] of this.links) {
        const p = shown[a];
        const q = shown[b];
        const depth = (p.depth + q.depth) / 2;
        if (Math.min(bands - 1, Math.floor(depth * bands)) !== band) continue;
        g.moveTo(p.x, p.y);
        g.lineTo(q.x, q.y);
      }
      g.strokeStyle = rgba(colour, (0.06 + ((band + 0.5) / bands) * 0.3) * bright * (1 + voice * 0.8));
      g.lineWidth = 0.7;
      g.stroke();
    }

    // The neurons themselves: nearer ones bigger and brighter.
    for (const p of shown) {
      g.fillStyle = rgba(colour, Math.min(1, (0.22 + p.depth * 0.78) * bright * (1 + voice * 0.4)));
      const dot = 0.8 + p.depth * 1.2 + voice * 0.5;
      g.fillRect(p.x - dot / 2, p.y - dot / 2, dot, dot);
    }

    // Sparks: a bright point running along a link, with a tail.
    g.lineCap = 'round';
    for (const spark of this.sparks) {
      const [a, b] = this.links[spark.link];
      const p = shown[a];
      const q = shown[b];
      const at ={ x: p.x + (q.x - p.x) * spark.at, y: p.y + (q.y - p.y) * spark.at };
      const tail = Math.max(0, spark.at - 0.5);
      const fade = Math.sin(spark.at * Math.PI) * (0.5 + Math.max(p.depth, q.depth) * 0.5);
      g.strokeStyle = rgba(HOLO, 0.95 * fade);
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(p.x + (q.x - p.x) * tail, p.y + (q.y - p.y) * tail);
      g.lineTo(at.x, at.y);
      g.stroke();
      g.fillStyle = rgba([235, 250, 255], fade);
      g.fillRect(at.x - 1.25, at.y - 1.25, 2.5, 2.5);
    }

    // Rings of sound: yours closing in from the edge, its own going out from it.
    const edge = size / 2 - 2;
    for (const ring of this.rings) {
      const eased = 1 - (1 - ring.at) ** 2;
      const r = ring.inward ? edge - (edge - radius * 1.05) * eased : radius * 1.08 + (edge - radius * 1.08) * eased;
      const alpha = ring.strength * (ring.inward ? Math.sin(ring.at * Math.PI) : 1 - ring.at) * 0.55;
      g.strokeStyle = rgba(ring.inward ? WHITE : HOLO, alpha);
      g.lineWidth = ring.inward ? 1 : 1.4;
      g.beginPath();
      g.arc(centre, centre, r, 0, Math.PI * 2);
      g.stroke();
    }

    // Fetching its voice or its ears: a ring that fills.
    const { progress } = this.state;
    if (progress !== undefined) {
      const ring = size / 2 - 3;
      g.lineWidth = 2;
      g.strokeStyle = rgba(WHITE, 0.12);
      g.beginPath();
      g.arc(centre, centre, ring, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = rgba(HOLO, 0.9);
      g.beginPath();
      g.arc(centre, centre, ring, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, Math.min(1, progress)));
      g.stroke();
    }
  }
}
