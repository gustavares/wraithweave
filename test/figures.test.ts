/**
 * The enemies' code-made placeholder figures (src/mage/client/figures.ts):
 * each merges into one geometry (one draw call) that stands on y = 0.
 */
import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { beastGeometry, demonGeometry, heartGeometry, hunterGeometry, sorcererGeometry, spiritGeometry, stoneGeometry } from '../src/mage/client/figures.js';

describe('placeholder figures', () => {
  it('the Unquiet spirit is one geometry about 1.5 tall, its tail at the ground', () => {
    const g = spiritGeometry();
    const b = g.boundingBox!;
    expect(b.min.y).toBeCloseTo(0, 5);
    expect(b.max.y).toBeCloseTo(1.49, 2);
    expect(g.attributes.position!.count % 3).toBe(0);
  });

  it('the dark sorcerer is one geometry standing on the ground, its staff above its hood', () => {
    const g = sorcererGeometry();
    const b = g.boundingBox!;
    expect(b.min.y).toBeCloseTo(0, 5);
    expect(b.max.y).toBeGreaterThan(2.08);
    expect(b.max.y).toBeLessThan(2.6);
  });
});

describe('the other families\' placeholder figures', () => {
  const stand = (g: THREE.BufferGeometry, lo: number, hi: number) => {
    const b = g.boundingBox!;
    expect(b.min.y).toBeCloseTo(0, 2);
    expect(b.max.y).toBeGreaterThan(lo);
    expect(b.max.y).toBeLessThan(hi);
    expect(g.attributes.position!.count % 3).toBe(0);
  };
  it('a beast is low and long, head forward', () => {
    const g = beastGeometry();
    stand(g, 0.9, 1.3);
    expect(g.boundingBox!.max.z).toBeGreaterThan(0.8);
  });
  it('a demon is tall, its horns above its head', () => stand(demonGeometry(), 2.3, 2.7));
  it('a witch hunter is about a person tall, hat on', () => stand(hunterGeometry(), 1.9, 2.1));
  it('a name stone and a heart stand on the ground', () => {
    stand(stoneGeometry(), 1.2, 1.5);
    stand(heartGeometry(), 0.4, 0.6);
  });
});
