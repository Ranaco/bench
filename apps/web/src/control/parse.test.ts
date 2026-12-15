import { describe, expect, it } from 'vitest';
import { parse } from './parse';

describe('Reading the time commands', () => {
  it('reads pause, play, play at a rate, and stepping frames', () => {
    expect(parse('pause')).toEqual({ command: { op: 'pause' } });
    expect(parse('play')).toEqual({ command: { op: 'play' } });
    expect(parse('play at 0.5x')).toEqual({ command: { op: 'play', rate: 0.5 } });
    expect(parse('play at 4X')).toEqual({ command: { op: 'play', rate: 4 } });
    expect(parse('step')).toEqual({ command: { op: 'step', frames: 1 } });
    expect(parse('step 5')).toEqual({ command: { op: 'step', frames: 5 } });
    expect(parse('step back')).toEqual({ command: { op: 'step', frames: -1 } });
    expect(parse('step back 3')).toEqual({ command: { op: 'step', frames: -3 } });
    expect(parse('rewind 5s')).toEqual({ command: { op: 'rewind', seconds: 5 } });
    expect(parse('forward 500ms')).toEqual({ command: { op: 'rewind', seconds: -0.5 } });
  });

  it('says what it wanted when it can’t read them', () => {
    expect(parse('play fast')).toHaveProperty('error');
    expect(parse('play at half')).toHaveProperty('error');
    expect(parse('step 0')).toHaveProperty('error');
    expect(parse('rewind far')).toHaveProperty('error');
  });
});
