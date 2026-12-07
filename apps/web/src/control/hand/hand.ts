/**
 * Claude's hand on the page: a glowing pointer named Claude that moves as a hand does (path.ts), carries parts in,
 * draws wires and tracks, pushes plugs in and dabs solder (choreo.ts), with a line saying what it's doing, a "Claude is
 * driving" badge with Stop, and a scan of light over whatever a change made. It never touches the board itself: the
 * runner lands each change once the hand has shown it (runner.ts). Drawn over everything, taking no presses but Stop's.
 */
import type { Board } from '../../builder/board';
import type { Seat } from '../../builder/seat';
import type { Point } from '../../geometry';
import type { BoardCommand } from '../commands';
import { Stopped, type Hand } from '../runner';
import { choreograph, type Beat } from './choreo';
import { along, moveMs, PACE } from './path';
import './hand.css';

const POINTER_SVG =
  '<svg width="26" height="30" viewBox="0 0 26 30" aria-hidden="true"><path d="M3 3 L3 24 L9 18.5 L13.5 27 L17 25.3 L12.6 17 L20.5 16.6 Z" fill="#0a84ff" stroke="#e8f6ff" stroke-width="1.6" stroke-linejoin="round"/></svg>';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.className = className;
  parent.append(made);
  return made;
}

const frame = () =>
  new Promise<number>((resolve) => {
    requestAnimationFrame(resolve);
  });

export class HandLayer implements Hand {
  private readonly root: HTMLDivElement;
  private readonly pointer: HTMLDivElement;
  private readonly carry: HTMLDivElement;
  private readonly caption: HTMLDivElement;
  private readonly badge: HTMLDivElement;
  private readonly line: SVGSVGElement;
  private readonly trail: SVGPathElement;
  private at: Point | undefined;
  /** Where it last pressed: a box drawn is drawn from there. */
  private pressedAt: Point | undefined;
  private pace = 1;
  private hideTimer: ReturnType<typeof setTimeout> | undefined;

  /** `onCaption`: each line of what it's doing, as it shows it (the voice says some of them). */
  constructor(
    onStop: () => void,
    private readonly onCaption?: (caption: string) => void,
  ) {
    this.root = element('div', 'claude-hand', document.body);
    this.line = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.line.setAttribute('class', 'claude-line');
    this.trail = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    this.line.append(this.trail);
    this.root.append(this.line);
    this.pointer = element('div', 'claude-pointer', this.root);
    this.pointer.innerHTML = POINTER_SVG;
    element('span', 'claude-name', this.pointer).textContent = 'Claude';
    this.carry = element('div', 'claude-carry', this.pointer);
    this.caption = element('div', 'claude-caption', this.root);
    this.badge = element('div', 'claude-badge', this.root);
    element('span', 'claude-dot', this.badge);
    element('span', '', this.badge).textContent = 'Claude is driving';
    const stop = element('button', '', this.badge);
    stop.type = 'button';
    stop.textContent = 'Stop (Esc)';
    stop.addEventListener('click', onStop);
  }

  /** A script begins: the badge shows, at this pace. */
  begin(speed: string): void {
    this.pace = PACE[speed] ?? 1;
    clearTimeout(this.hideTimer);
    this.badge.classList.add('shown');
  }

  /** A script ends: the badge goes, and the hand a little after. */
  end(): void {
    this.badge.classList.remove('shown');
    this.say(undefined);
    this.hideTimer = setTimeout(() => {
      this.pointer.classList.remove('shown');
      this.at = undefined;
    }, 1600);
  }

  dispose(): void {
    clearTimeout(this.hideTimer);
    this.root.remove();
  }

  say(text: string | undefined): void {
    if (text === undefined || text === '') {
      this.caption.classList.remove('shown');
      return;
    }
    this.caption.textContent = text;
    this.caption.classList.add('shown');
    this.onCaption?.(text);
  }

  async perform(command: BoardCommand, seat: Seat, before: Board, planned: Board, signal: AbortSignal): Promise<void> {
    const canvas = seat.session.canvas.current;
    if (!canvas) return;
    const choreo = choreograph(command, before, planned);
    this.say(choreo.caption);
    // What it'll work on is brought into view first, if any of it is out of sight.
    const spots = choreo.beats.flatMap((beat) => ('to' in beat ? [beat.to] : []));
    const box = document.querySelector('.canvas')?.getBoundingClientRect();
    const onPage = spots.map((spot) => canvas.toScreen(spot));
    const outside = box && onPage.some((p) => !p || p.x < box.left || p.x > box.right || p.y < box.top || p.y > box.bottom);
    if (outside) {
      canvas.fit();
      await this.sleep(500, signal);
    }
    for (const beat of choreo.beats) await this.beat(beat, (p) => canvas.toScreen(p), signal);
    this.trail.setAttribute('d', '');
  }

  landed(ids: readonly string[]): void {
    for (const id of ids) {
      const target =
        document.querySelector(`.part[data-part="${CSS.escape(id)}"] .footprint, .part[data-part="${CSS.escape(id)}"] .symbol`) ??
        document.querySelector(`.part[data-part="${CSS.escape(id)}"]`) ??
        document.querySelector(`[data-cboard="${CSS.escape(id)}"]`) ??
        document.querySelector(`[data-track="${CSS.escape(id)}"]`) ??
        document.querySelector(`[data-wire="${CSS.escape(id)}"]`);
      if (!target) continue;
      const rect = target.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      const scan = element('div', 'claude-scan', this.root);
      const pad = 6;
      Object.assign(scan.style, { left: `${String(rect.left - pad)}px`, top: `${String(rect.top - pad)}px`, width: `${String(rect.width + 2 * pad)}px`, height: `${String(rect.height + 2 * pad)}px` });
      scan.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: 1300, easing: 'ease-out' }).onfinish = () => {
        scan.remove();
      };
    }
  }

  private async beat(beat: Beat, toPage: (p: Point) => Point | undefined, signal: AbortSignal): Promise<void> {
    if (signal.aborted) throw new Stopped();
    switch (beat.kind) {
      case 'go': {
        const to = toPage(beat.to);
        if (!to) return;
        this.carrying(beat.carry);
        await this.glide(to, signal, 'none');
        return;
      }
      case 'reach': {
        // The tile, scrolled into sight in the Parts window as a person would; gone for only if it's really there to
        // be seen (not folded away, nor under another window).
        const tile = document.querySelector(beat.selector);
        if (!(tile instanceof HTMLElement)) return;
        tile.scrollIntoView({ block: 'nearest' });
        const box = tile.getBoundingClientRect();
        const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const seen = box.width > 0 && tile.contains(document.elementFromPoint(middle.x, middle.y));
        if (seen) await this.glide(middle, signal, 'none');
        return;
      }
      case 'draw': {
        const to = toPage(beat.to);
        if (!to) return;
        await this.glide(to, signal, beat.box ? 'box' : 'line');
        return;
      }
      case 'press':
        this.pressedAt = this.at;
        this.pointer.classList.add('pressed');
        await this.sleep(130, signal);
        return;
      case 'release':
        this.pointer.classList.remove('pressed');
        this.carrying(undefined);
        await this.sleep(110, signal);
        return;
      case 'tap': {
        this.pointer.classList.add('pressed');
        if (this.at) {
          const ripple = element('div', 'claude-ripple', this.root);
          Object.assign(ripple.style, { left: `${String(this.at.x)}px`, top: `${String(this.at.y)}px` });
          setTimeout(() => {
            ripple.remove();
          }, 600);
        }
        await this.sleep(160, signal);
        this.pointer.classList.remove('pressed');
        await this.sleep(90, signal);
      }
    }
  }

  private carrying(what: string | undefined): void {
    if (what === undefined) {
      this.carry.classList.remove('shown');
      return;
    }
    this.carry.textContent = what;
    this.carry.classList.add('shown');
  }

  /**
   * Moves the hand to a point on the page: drawing a line behind it from where it started (a wire, a track), or a box
   * from where it was pressed (a board being drawn).
   */
  private async glide(to: Point, signal: AbortSignal, drawing: 'none' | 'line' | 'box'): Promise<void> {
    const from = this.at ?? { x: to.x + 120, y: to.y + 60 };
    if (!this.at) {
      this.place(from);
      this.pointer.classList.add('shown');
      await frame();
    }
    const ms = moveMs(Math.hypot(to.x - from.x, to.y - from.y), this.pace);
    const begun = performance.now();
    const drawn = drawing === 'line' ? (this.trail.getAttribute('d') ?? '') || `M${String(from.x)},${String(from.y)}` : '';
    const corner = this.pressedAt ?? from;
    for (;;) {
      if (signal.aborted) throw new Stopped();
      const t = Math.min(1, (performance.now() - begun) / ms);
      const p = along(from, to, t);
      this.place(p);
      if (drawing === 'line') this.trail.setAttribute('d', `${drawn} L${String(p.x)},${String(p.y)}`);
      if (drawing === 'box') this.trail.setAttribute('d', `M${String(corner.x)},${String(corner.y)} H${String(p.x)} V${String(p.y)} H${String(corner.x)} Z`);
      if (t >= 1) break;
      await frame();
    }
    this.at = to;
  }

  private place(p: Point): void {
    this.pointer.style.transform = `translate(${String(p.x - 3)}px, ${String(p.y - 3)}px)`;
  }

  private sleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, ms * this.pace);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new Stopped());
      });
    });
  }
}
