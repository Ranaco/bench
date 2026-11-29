/**
 * Gears: the size a tooth count and a module give, teeth round the rim where they should be, and two meshed gears
 * turning opposite ways by the ratio of their teeth with a tooth of one in a gap of the other.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { centresApart, meshedWith, onShaftOf, pitchRadius, spurGear, tipRadius, turnOf, type Turning } from './gears';

/** An angle brought to within half a turn of 0. */
const wrapped = (angle: number, turn = Math.PI * 2) => angle - turn * Math.round(angle / turn);

describe('a drawn gear', () => {
  it('is as big as its teeth and module say, and as thick as it’s told', () => {
    const gear = spurGear(40, 0.45, 1.5);
    gear.computeBoundingBox();
    const size = (gear.boundingBox ?? new THREE.Box3()).getSize(new THREE.Vector3());
    expect(pitchRadius(40, 0.45)).toBeCloseTo(9, 9);
    expect(size.x / 2).toBeCloseTo(tipRadius(40, 0.45), 2);
    expect(size.z).toBeCloseTo(1.5, 6);
    expect(gear.boundingBox?.min.z).toBeCloseTo(0, 6);
    gear.dispose();
  });

  it('has a tooth centred on +x, and one every tooth’s angle round from it', () => {
    const teeth = 10;
    const gear = spurGear(teeth, 0.5, 1);
    const at = gear.getAttribute('position');
    const tip = tipRadius(teeth, 0.5);
    const tips: number[] = [];
    for (let c = 0; c < at.count; c++) if (Math.abs(Math.hypot(at.getX(c), at.getY(c)) - tip) < 1e-4) tips.push(Math.atan2(at.getY(c), at.getX(c)));
    expect(tips.length).toBeGreaterThan(0);
    // Every corner on a tip is within a tooth's top of one of the teeth's middles.
    const pitch = (Math.PI * 2) / teeth;
    for (const angle of tips) expect(Math.abs(wrapped(angle, pitch))).toBeLessThan(pitch * 0.15);
    // And there's a tip corner just either side of +x itself.
    expect(tips.some((angle) => angle > 0 && angle < pitch * 0.15)).toBe(true);
    expect(tips.some((angle) => angle < 0 && angle > -pitch * 0.15)).toBe(true);
    gear.dispose();
  });

  it('leaves a hole through its middle when it’s given one', () => {
    const gear = spurGear(12, 0.5, 1, 2);
    const at = gear.getAttribute('position');
    let nearest = Infinity;
    for (let c = 0; c < at.count; c++) nearest = Math.min(nearest, Math.hypot(at.getX(c), at.getY(c)));
    expect(nearest).toBeCloseTo(1, 3);
    gear.dispose();
  });
});

describe('two gears that mesh', () => {
  const driver: Turning = { teeth: 40, rest: 0.3, rate: 1 };
  const towards = -Math.PI / 2;
  const driven = meshedWith(driver, 10, towards);

  it('sit half the sum of their pitch circles apart', () => {
    expect(centresApart(40, 10, 0.45)).toBeCloseTo(11.25, 9);
  });

  it('turn opposite ways, the smaller one faster by the ratio of their teeth', () => {
    expect(driven.rate).toBeCloseTo(-4, 9);
    expect(meshedWith(driven, 40, towards).rate).toBeCloseTo(1, 9);
  });

  it('keep a tooth of one in a gap of the other, wherever the drive is', () => {
    for (const drive of [0, 0.1, 1, 2.5, -7, 100]) {
      // How far round the driver's nearest tooth is from the line between the two middles, as a length along its
      // pitch circle; and the same for the driven gear's nearest gap, seen from its own middle.
      const tooth = wrapped(turnOf(driver, drive) - towards, (Math.PI * 2) / driver.teeth) * pitchRadius(driver.teeth, 1);
      const gap = wrapped(turnOf(driven, drive) + Math.PI / driven.teeth - (towards + Math.PI), (Math.PI * 2) / driven.teeth) * pitchRadius(driven.teeth, 1);
      // The two pitch circles roll on each other: the tooth has gone one way round as far as the gap has gone the other.
      const pitch = Math.PI; // one tooth and one gap, along a pitch circle of module 1
      expect(Math.abs(wrapped(tooth + gap, pitch))).toBeLessThan(1e-9);
    }
  });

  it('turn together when they’re fixed on one shaft', () => {
    const fixed = onShaftOf(driven, 40);
    expect(fixed.teeth).toBe(40);
    expect(turnOf(fixed, 1.7)).toBe(turnOf(driven, 1.7));
  });
});
