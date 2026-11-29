/** Every reused 3D model Bench ships is credited: what it is, where it's used, its library, licence and exact source. */
import { describe, expect, it } from 'vitest';
import manifest from '../three/shells/manifest.json';
import { CREDITS } from './credits';

describe('3D model credits', () => {
  it('credit every reused model in the shells’ manifest, in plain words, with its licence and the file it came from', () => {
    expect(CREDITS.map((c) => c.id)).toEqual(manifest.map((m) => m.id));
    for (const credit of CREDITS) {
      expect(credit.name, credit.id).not.toBe(credit.id);
      expect(credit.usedFor.length, credit.id).toBeGreaterThan(10);
      expect(credit.licenceUrl, credit.id).toMatch(/^https:\/\//);
      expect(credit.source, credit.id).toContain(credit.commit);
      expect(credit.copyright.length, credit.id).toBeGreaterThan(5);
    }
  });
});
