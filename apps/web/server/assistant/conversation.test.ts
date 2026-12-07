import { describe, expect, it } from 'vitest';
import { Conversation } from './conversation';

describe('the conversation', () => {
  it('grows an answer as it comes, and ends it', () => {
    const talk = new Conversation();
    talk.you('Build me a lamp');
    talk.hear({ kind: 'break' });
    talk.hear({ kind: 'text', text: 'I’ll put an LED ' });
    talk.hear({ kind: 'text', text: 'on a breadboard.' });
    expect(talk.busy).toBe(true);
    talk.hear({ kind: 'doing', text: 'Working on the board' });
    talk.hear({ kind: 'break' });
    talk.hear({ kind: 'text', text: 'It’s lit. ' });
    const answer = talk.hear({ kind: 'done', outcome: 'answered' });
    expect(talk.busy).toBe(false);
    expect(answer).toMatchObject({ who: 'claude', text: 'I’ll put an LED on a breadboard.\n\nIt’s lit.', doing: ['Working on the board'], state: 'answered' });
    expect(talk.entries.map((entry) => entry.who)).toEqual(['you', 'claude']);
  });

  it('ends what it said as soon as it starts doing something, so it’s said straight away', () => {
    const talk = new Conversation();
    talk.you('Build it');
    talk.hear({ kind: 'text', text: 'I’ll take a look first.' });
    expect(talk.hear({ kind: 'doing', text: 'Working on the board' })?.text).toBe('I’ll take a look first.\n\n');
  });

  it('keeps an answer’s words with it when you talk over it, and ends it stopped', () => {
    const talk = new Conversation();
    talk.you('Build a lamp');
    talk.hear({ kind: 'text', text: 'Building it' });
    talk.you('Actually use a PCB');
    talk.hear({ kind: 'text', text: ' now.' });
    talk.hear({ kind: 'done', outcome: 'stopped' });
    talk.hear({ kind: 'text', text: 'A PCB it is.' });
    talk.hear({ kind: 'done', outcome: 'answered' });
    expect(talk.entries.map((entry) => `${entry.who}:${entry.state}:${entry.text}`)).toEqual([
      'you:answered:Build a lamp',
      'claude:stopped:Building it now.',
      'you:answered:Actually use a PCB',
      'claude:answered:A PCB it is.',
    ]);
  });

  it('gives a turn that failed at once an answer that says why', () => {
    const talk = new Conversation();
    talk.you('Hello');
    talk.hear({ kind: 'done', outcome: 'failed', error: 'Claude Code isn’t on this machine’s PATH.' });
    expect(talk.entries.at(-1)).toMatchObject({ who: 'claude', text: '', state: 'failed', error: 'Claude Code isn’t on this machine’s PATH.' });
  });

  it('starts a new answer for each turn, and calls one cut off by a restart stopped', () => {
    const talk = new Conversation();
    talk.you('One');
    talk.hear({ kind: 'text', text: 'One.' });
    talk.hear({ kind: 'done', outcome: 'answered' });
    talk.you('Two');
    talk.hear({ kind: 'text', text: 'Tw' });
    expect(talk.entries).toHaveLength(4);
    const again = new Conversation(talk.entries);
    expect(again.entries.at(-1)).toMatchObject({ text: 'Tw', state: 'stopped' });
    expect(again.busy).toBe(false);
  });
});
