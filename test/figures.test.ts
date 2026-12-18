/**
 * The enemies' code-made placeholder figures (src/mage/client/figures.ts):
 * each merges into one geometry (one draw call) that stands on y = 0.
 */
import { describe, expect, it } from 'vitest';
import { sorcererGeometry, spiritGeometry } from '../src/mage/client/figures.js';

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
