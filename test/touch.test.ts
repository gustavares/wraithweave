/**
 * MageInput's touch half (what client/touch.ts calls): drags turned into a
 * world aim through the camera's axes, a tap's aim at the nearest enemy, the
 * field drops' reach, held casts repeating, and the stick steering. The DOM
 * buttons themselves need a browser; this checks the commands they produce.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAGE } from '../src/mage/sim/config.js';

type Sent = { type: string; data: Record<string, number | string> };

const listeners = { add: () => {}, remove: () => {} };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { addEventListener: listeners.add, removeEventListener: listeners.remove });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function make(opts: { enemies?: { x: number; z: number }[]; recover?: () => number } = {}) {
  const { MageInput } = await import('../src/mage/client/input.js');
  const sent: Sent[] = [];
  const input = new MageInput({
    surface: { addEventListener: () => {} } as unknown as HTMLElement,
    toWorld: (_x, _y, out) => out,
    // Camera right = +x, forward (screen up) = -z.
    basis: () => ({ rx: 1, rz: 0, fx: 0, fz: -1 }),
    mage: () => ({ x: 10, z: 10 }),
    allies: () => [],
    enemies: () => opts.enemies ?? [],
    send: (type, data) => sent.push({ type, data: data as Sent['data'] }),
    rotate: () => {},
    zoom: () => {},
    restart: () => {},
    toggleHelp: () => {},
    recover: opts.recover ?? (() => 0)
  });
  return { input, sent };
}

describe('touch input', () => {
  it('a drag aims through the camera axes, its length picks the reach', async () => {
    const { input, sent } = await make();
    // Drag straight up on screen, all the way: forward (-z), the far end.
    input.touchAim(0, -100, 1, 2, 9);
    input.touchCast('wall');
    const c = sent.find((s) => s.type === 'cast')!;
    expect(c.data.shape).toBe('wall');
    expect(c.data.x).toBeCloseTo(10);
    expect(c.data.z).toBeCloseTo(1);
    // Drag right, half way.
    input.touchAim(50, 0, 0.5, 2, 9);
    expect(input.aim.x).toBeCloseTo(15.5);
    expect(input.aim.z).toBeCloseTo(10);
    expect(input.device).toBe('touch');
  });

  it('a tap aims at the nearest enemy in reach', async () => {
    const { input } = await make({ enemies: [{ x: 10, z: 18 }, { x: 13, z: 10 }, { x: 40, z: 40 }] });
    input.touchAutoAim();
    expect(input.aim.x).toBeCloseTo(13);
    expect(input.aim.z).toBeCloseTo(10);
  });

  it('a tap with no enemy near keeps the last direction', async () => {
    const { input } = await make({ enemies: [{ x: 60, z: 10 }] });
    input.touchAim(0, 100, 0, 3, 9); // screen down: +z, 3 m
    input.touchAutoAim();
    expect(input.aim.x).toBeCloseTo(10);
    expect(input.aim.z).toBeCloseTo(13);
  });

  it('a field tap drops padTapRange along the aim, a drag at most fieldRange out', async () => {
    const { input, sent } = await make({ enemies: [{ x: 10, z: 20 }] });
    input.touchAutoAim(); // toward +z, 10 m away
    input.touchDrop(1, true);
    let d = sent.filter((s) => s.type === 'drop').at(-1)!;
    expect(d.data.slot).toBe(1);
    expect(d.data.z).toBeCloseTo(10 + MAGE.padTapRange);
    input.touchAim(-100, 0, 1, 1.5, MAGE.fieldRange + 5);
    input.touchDrop(2, false);
    d = sent.filter((s) => s.type === 'drop').at(-1)!;
    expect(d.data.x).toBeCloseTo(10 - MAGE.fieldRange);
    expect(input.dropping).toBe(-1);
  });

  it('a held Bolt repeats once recovery allows, and stops when let go', async () => {
    let rec = 0.5;
    const { input, sent } = await make({ recover: () => rec });
    input.touchAim(100, 0, 1, 2, 9);
    input.touchCast('bolt');
    input.touchHold('bolt', true);
    input.update(0.1);
    expect(sent.filter((s) => s.type === 'cast').length).toBe(1);
    rec = 0;
    input.update(0.1);
    expect(sent.filter((s) => s.type === 'cast').length).toBe(2);
    input.touchHold('bolt', false);
    input.update(0.1);
    input.update(0.1);
    expect(sent.filter((s) => s.type === 'cast').length).toBe(2);
  });

  it('the stick steers in the camera frame and dodge follows it', async () => {
    const { input, sent } = await make();
    input.touchSteer(0, 1); // screen up = forward = -z
    input.update(1 / 60);
    const m = sent.filter((s) => s.type === 'move').at(-1)!;
    expect(m.data.x).toBeCloseTo(0);
    expect(m.data.z).toBeCloseTo(-1);
    input.touchDodge();
    const dg = sent.filter((s) => s.type === 'dodge').at(-1)!;
    expect(dg.data.z).toBeCloseTo(-1);
    input.touchSteer(0, 0);
    input.update(1 / 60);
    expect(sent.filter((s) => s.type === 'move').at(-1)!.data.z).toBeCloseTo(0);
  });
});
