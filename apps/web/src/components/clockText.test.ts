import { describe, expect, it } from 'vitest';
import { clockText } from './clockText';

describe('The time bar clock', () => {
  it('shows seconds to a tenth, then minutes', () => {
    expect(clockText(0)).toBe('0.0 s');
    expect(clockText(12.48)).toBe('12.4 s');
    expect(clockText(59.99)).toBe('59.9 s');
    expect(clockText(60)).toBe('1:00.0');
    expect(clockText(62.4)).toBe('1:02.4');
    expect(clockText(-1)).toBe('0.0 s');
  });
});
