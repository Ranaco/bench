/**
 * Claude's answer comes a few words at a time; it's spoken a sentence at a time, each as soon as it's whole, so the
 * first is heard while the rest is still being written. And only what reads aloud well is spoken: no markdown marks,
 * no links read out letter by letter.
 */

/** A sentence ends at . ! or ? (and any closing quote or bracket) before a space, or at a paragraph's end. */
const END = /[.!?…]+["'”’)\]]*(?=\s)|\n\s*\n/g;
/** A sentence shorter than this waits to go with the next ("Right." on its own sounds clipped). */
const SHORTEST = 14;

export class SentenceFeed {
  private taken = 0;

  /** The answer so far (it only grows): the sentences in it that are newly whole. */
  take(text: string): string[] {
    const found: string[] = [];
    END.lastIndex = this.taken;
    let start = this.taken;
    for (let end = END.exec(text); end; end = END.exec(text)) {
      const stop = end.index + end[0].length;
      const sentence = text.slice(start, stop).trim();
      if (sentence.length < SHORTEST) continue; // goes with the next one
      found.push(sentence);
      start = stop;
    }
    this.taken = start;
    return found.map(speakable).filter((one) => one !== '');
  }

  /** The answer's finished: whatever's left of it. */
  rest(text: string): string[] {
    const left = speakable(text.slice(this.taken));
    this.taken = text.length;
    return left === '' ? [] : [left];
  }

  /** Counts the answer so far as said (it was given before the page was here to say it). */
  skip(text: string): void {
    this.taken = text.length;
  }
}

/**
 * What the hand's doing (its caption, control/hand/choreo.ts: "Wiring D1 anode to BB1 c12"), as a person would say
 * it while doing it ("Wiring it up"): no labels or hole names read out. Undefined for a caption it doesn't know.
 */
export function spokenStep(caption: string): string | undefined {
  const adding = /^Adding (?<what>.+?) [A-Z]+\d+$/.exec(caption)?.groups?.what;
  if (adding !== undefined) return `Adding the ${adding.replace(/\bled\b/, 'LED').replace(/\busb-c\b/i, 'USB-C')}`;
  const board = /^Drawing an? (?<kind>breadboard|perfboard|stripboard|pcb)\b/i.exec(caption)?.groups?.kind;
  if (board !== undefined) return `Drawing a ${board.toLowerCase() === 'pcb' ? 'PCB' : board.toLowerCase()}`;
  const said: readonly (readonly [RegExp, string])[] = [
    [/^Moving /, 'Moving it'],
    [/^Turning /, 'Turning it'],
    [/^Setting /, 'Setting its value'],
    [/^Naming /, 'Naming it'],
    [/^Sliding /, 'Flipping the switch'],
    [/^Unplugging /, 'Unplugging it'],
    [/^Taking away /, 'Taking that away'],
    [/^Wiring /, 'Wiring it up'],
    [/^Soldering /, 'Soldering'],
    [/^Cutting /, 'Cutting the strip'],
    [/^Drawing a track/, 'Drawing a track'],
    [/^Plugging /, 'Plugging it in'],
  ];
  return said.find(([pattern]) => pattern.test(caption))?.[1];
}

/** Text as it should be said: markdown's marks gone, links and paths not spelt out, arrows as words. */
export function speakable(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/(?:[A-Za-z]:)?(?:[\\/][\w.-]+){2,}/g, (path) => path.split(/[\\/]/).pop() ?? path)
    .replace(/\s*(?:->|→)\s*/g, ' to ')
    .replace(/^\s*(?:[-*•]|#{1,6}|>)\s+/gm, '')
    .replace(/[*_#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
