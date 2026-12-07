/**
 * The conversation with the assistant: what you said, and each answer as it comes (its words,
 * what it did on the way, how it ended). Plain code with no server in it (conversation.test.ts); index.ts keeps it on
 * disk, so a reload or a restart of the dev server picks up where it was.
 */
import type { Heard } from './stream.ts';

export type EntryState = 'going' | 'answered' | 'stopped' | 'failed';

/** One thing said: by you, or Claude's answer (growing while it's `going`). */
export interface Entry {
  readonly id: string;
  readonly who: 'you' | 'claude';
  text: string;
  /** What it did on the way, in order ("Working on the board", "Editing App.tsx"). */
  doing: string[];
  state: EntryState;
  error?: string;
}

/** The most entries kept: older ones are let go. */
const KEPT = 200;

export class Conversation {
  private list: Entry[];
  private made = 0;
  /** Whether an answer is being given. */
  busy = false;

  constructor(entries: readonly Entry[] = []) {
    // An answer cut off by a restart is not still going.
    this.list = entries.map((entry) => (entry.state === 'going' ? { ...entry, state: 'stopped' } : entry));
  }

  get entries(): readonly Entry[] {
    return this.list;
  }

  /** Something you said: it's busy from now (so it can be stopped before it's said a word). */
  you(text: string): Entry {
    this.busy = true;
    return this.push({ id: this.id(), who: 'you', text, doing: [], state: 'answered' });
  }

  /** Something heard from the provider: the answer it's on changes, and that answer is returned (if any changed). */
  hear(heard: Heard): Entry | undefined {
    switch (heard.kind) {
      case 'session':
        return undefined;
      case 'text': {
        const answer = this.answer();
        answer.text += heard.text;
        return answer;
      }
      case 'break': {
        const answer = this.answer();
        if (answer.text !== '' && !answer.text.endsWith('\n')) answer.text += '\n\n';
        return answer;
      }
      case 'doing': {
        const answer = this.answer();
        answer.doing.push(heard.text);
        // What it said before it began this is finished: ended as a paragraph, so it's said now, not held back till
        // its next words (which come only once this is done, maybe many seconds later).
        if (answer.text !== '' && !answer.text.endsWith('\n')) answer.text += '\n\n';
        return answer;
      }
      case 'done': {
        // The answer still going (there may be something you said since, waiting its turn, after it); a turn that
        // ends with nothing said (it failed at once) still gets an answer, to say so.
        const answer = this.going() ?? this.push(this.fresh());
        answer.state = heard.outcome;
        if (heard.error !== undefined) answer.error = heard.error;
        answer.text = answer.text.trimEnd();
        this.busy = false;
        return answer;
      }
    }
  }

  /** A new conversation: nothing said yet. */
  clear(): void {
    this.list = [];
    this.busy = false;
  }

  /** The answer being given now: the one still going (if you've said something since, it's before that), else a new one. */
  private answer(): Entry {
    this.busy = true;
    return this.going() ?? this.push(this.fresh());
  }

  private going(): Entry | undefined {
    return this.list.findLast((entry) => entry.who === 'claude' && entry.state === 'going');
  }

  private fresh(): Entry {
    return { id: this.id(), who: 'claude', text: '', doing: [], state: 'going' };
  }

  private push(entry: Entry): Entry {
    this.list.push(entry);
    if (this.list.length > KEPT) this.list = this.list.slice(-KEPT);
    return entry;
  }

  private id(): string {
    this.made += 1;
    return `${Date.now().toString(36)}-${String(this.made)}`;
  }
}
