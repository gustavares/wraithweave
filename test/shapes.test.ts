import { describe, expect, it } from 'vitest';
import { EMO, FIELD, MA, MAGE, TEAM, type Emotion } from '../src/mage/sim/config.js';
import { createMageWorld, inField, stepMage, type Field, type MageCommand, type MageHud, type MageWorld, type Unit } from '../src/mage/sim/game.js';
import { CHANCES, fieldYaw, makeShape, placeField, readYaw, shapeCut, shapeEdge, type FieldShape } from '../src/mage/sim/shapes.js';
import { arenaTilemap } from '../src/mage/sim/arena.js';

const open = (): boolean => false;
/** Two rooms joined by a doorway two metres wide, in a wall a metre thick at x 11..12. */
const door = (x: number, z: number): boolean => x > 11 && x < 12 && !(z > 7 && z < 9);
const E = Math.PI / 2;

function ground(s: FieldShape, age: number, solid: (x: number, z: number) => boolean = open): { area: number; far: number; near: number } {
  let area = 0;
  let near = Infinity;
  let far = -Infinity;
  for (let z = -4; z < 20; z += 0.1)
    for (let x = -4; x < 28; x += 0.1)
      if (!solid(x, z) && shapeEdge(s, x, z, age) <= 0) {
        area += 0.01;
        near = Math.min(near, x);
        far = Math.max(far, x);
      }
  return { area, near, far };
}
const make = (seed: number, push: number, o = {}): FieldShape => makeShape({ x: 8, z: 8, yaw: E, seed, push, radius: 2, ...o }, open);
const circle = Math.PI * 4;
const seeds = Array.from({ length: 40 }, (_, i) => i);
/** The middle of its ground, from where it started. */
function middle(s: FieldShape): { x: number; z: number; far: number; way: number } {
  let x = 0;
  let z = 0;
  let n = 0;
  for (let i = 0; i < s.n * s.n; i++)
    if (s.edge[i]! <= s.levels[100]!) {
      x += s.x0 + ((i % s.n) + 0.5) * s.cell - s.x;
      z += s.z0 + (((i / s.n) | 0) + 0.5) * s.cell - s.z;
      n++;
    }
  return { x: x / n, z: z / n, far: Math.hypot(x, z) / n, way: Math.atan2(x, z) };
}
/** How far its ground runs from where it started, in 48 directions. */
const reach = (s: FieldShape): number[] =>
  Array.from({ length: 48 }, (_, k) => {
    const a = (k * Math.PI) / 24;
    let r = 0;
    for (let d = 0; d < 9; d += 0.05) if (shapeEdge(s, 8 + Math.sin(a) * d, 8 + Math.cos(a) * d, 9) <= 0) r = d;
    return r;
  });
const mean = (a: number[]): number => a.reduce((n, v) => n + v, 0) / a.length;

describe('the ground a field spreads over', () => {
  it('goes the way it is pushed, further the harder, but never quite where you meant', () => {
    const far = [0.2, 0.6, 1].map((push) => {
      const m = seeds.map((k) => middle(make(k, push)));
      const off = m.map((q) => q.way - E);
      // On the whole the way it was sent, no drop the other way, and rarely dead on.
      expect(Math.abs(mean(off))).toBeLessThan(0.15);
      for (const o of off) expect(Math.abs(o)).toBeLessThan(1.3);
      expect(mean(off.map(Math.abs))).toBeGreaterThan(0.12);
      const d = m.map((q) => q.far);
      expect(Math.max(...d) - Math.min(...d)).toBeGreaterThan(0.6);
      return mean(d);
    });
    expect(far[1]!).toBeGreaterThan(far[0]!);
    expect(far[2]!).toBeGreaterThan(far[1]! + 0.3);
  });
  it('covers about its circle\'s ground whichever way it goes, and always the spot it was dropped on', () => {
    for (const push of [0, 0.5, 1]) {
      const areas = seeds.map((k) => {
        const s = make(k, push);
        expect(shapeEdge(s, 8, 8, 0)).toBeLessThanOrEqual(0);
        return ground(s, 9).area / circle;
      });
      expect(mean(areas)).toBeGreaterThan(0.9);
      expect(mean(areas)).toBeLessThan(1.1);
      for (const a of areas) expect(Math.abs(a - 1)).toBeLessThan(0.25);
    }
  });
  it('is never the same twice, and never a circle', () => {
    for (const push of [0, 1]) {
      const all = seeds.map((k) => reach(make(k, push)));
      for (const [i, a] of all.entries()) {
        expect(Math.max(...a) / Math.min(...a)).toBeGreaterThan(1.3);
        if (i) expect(mean(a.map((r, k) => Math.abs(r - all[i - 1]![k]!)))).toBeGreaterThan(0.15);
      }
    }
  });
  it('spreads: a burst where it lands, then further, ever slower, and never back', () => {
    const s = make(5, 1);
    const at = [0, 0.3, 0.6, 0.9, 1.2, 1.5, 9].map((t) => ground(s, t).area / circle);
    expect(at[0]!).toBeLessThan(0.35);
    for (let i = 1; i < at.length; i++) expect(at[i]!).toBeGreaterThanOrEqual(at[i - 1]!);
    expect(at[1]! - at[0]!).toBeGreaterThan(at[3]! - at[2]!);
    expect(at[5]!).toBeCloseTo(at[6]!, 3);
  });
  it('is one piece: nothing of it stands apart', () => {
    for (const k of seeds) {
      const s = make(k, k % 3 / 2);
      const cut = shapeCut(s, 9);
      const seen = new Uint8Array(s.n * s.n);
      const todo = [Math.floor((s.z - s.z0) / s.cell) * s.n + Math.floor((s.x - s.x0) / s.cell)];
      while (todo.length) {
        const i = todo.pop()!;
        if (seen[i] || s.edge[i]! > cut) continue;
        seen[i] = 1;
        for (const d of [1, -1, s.n, -s.n, s.n + 1, s.n - 1, 1 - s.n, -1 - s.n]) todo.push(i + d);
      }
      expect(s.edge.reduce((n, e) => n + (e <= cut ? 1 : 0), 0)).toBe(seen.reduce((n, v) => n + v, 0));
    }
  });
  it('fits on its grid even at its biggest', () => {
    for (const k of seeds) for (const radius of [2, MAGE.bigFieldRadius]) {
      const s = make(k, 1, { radius });
      for (let i = 0; i < s.n; i++) for (const j of [i, (s.n - 1) * s.n + i, i * s.n, i * s.n + s.n - 1]) expect(s.edge[j]!).toBeGreaterThan(s.levels[100]!);
    }
  });
  it('is stopped by a wall and runs through a doorway', () => {
    const shut = (x: number): boolean => x > 11 && x < 12;
    let through = 0;
    for (const seed of seeds.slice(0, 12)) {
      const spec = { x: 9.5, z: 8, yaw: E, seed, push: 1, radius: 2 };
      expect(ground(makeShape(spec, shut), 9, shut).far).toBeLessThanOrEqual(11.01);
      if (ground(makeShape(spec, door), 9, door).far > 12.1) through++;
    }
    expect(through).toBeGreaterThan(5);
  });
  it('comes whole out of the yaw a snapshot carries', () => {
    for (const yaw of [-3.14159, -1, 0, 2, 3.14159, 40]) for (const k of [0, 1, 33, CHANCES - 1]) for (const push of [0, 0.0625, 0.5, 1]) {
      const y = Math.fround(fieldYaw(yaw, k, push));
      expect(readYaw(y)).toEqual({ chance: k, push });
      expect(Math.cos(y - yaw)).toBeGreaterThan(0.99);
    }
  });
});

it('a drop aimed into a wall lands on open floor in front of it', () => {
  const map = arenaTilemap();
  const solid = (x: number, z: number): boolean => map.solidAtWorld(x, z);
  const p = placeField(true, 4, 8, -3, 8, 6, solid);
  expect(solid(p.x, p.z)).toBe(false);
  expect(p.yaw).toBeCloseTo(-E);
});

/* ------------------------------------------------------------ in the fight */

class Rig {
  readonly world: MageWorld;
  private seq = 0;
  constructor(loadout: Emotion[] = [EMO.rage, EMO.grief, EMO.hope]) {
    this.world = createMageWorld(1, loadout);
    this.world.state.casterBolt = this.world.state.casterField = 1e9;
    this.step(1);
  }
  send(type: MageCommand['type'], data: unknown): void {
    this.world.commands.push(1, { seq: ++this.seq, clientTick: this.world.tick, type, data } as MageCommand, this.world.tick);
  }
  step(n: number): void {
    for (let i = 0; i < n; i++) this.world.step(stepMage);
  }
  put(id: number, x: number, z: number): Unit {
    const u = this.world.store.get<Unit>(id)!;
    this.world.store.teleport(u.slot, x, z);
    u.homeX = x;
    u.homeZ = z;
    return u;
  }
  drop(slot: number, x: number, z: number): Field {
    this.send('drop', { slot, x, z });
    this.step(1);
    const id = this.world.state.ownFields.at(-1)!;
    this.step(40);
    return this.world.store.get<Field>(id)!;
  }
  hud(): MageHud {
    return this.world.published as MageHud;
  }
}

describe('the rules follow the shape', () => {
  /** A point well inside the field and one well outside it, both `d` metres from its middle. */
  const spots = (r: Rig, f: Field, d: number): { in_: [number, number]; out: [number, number] } | null => {
    let in_: [number, number] | null = null;
    let out: [number, number] | null = null;
    for (let k = 0; k < 72; k++) {
      const x = 9 + Math.sin(k / 11.46) * d;
      const z = 8.5 + Math.cos(k / 11.46) * d;
      if (inField(r.world, f, x, z)) in_ ??= [x, z];
      else if (!inField(r.world, f, x, z, 0.3)) out ??= [x, z];
    }
    return in_ && out ? { in_, out } : null;
  };
  it('standing on its ground counts, standing beside it where the circle was does not', () => {
    const r = new Rig();
    r.put(r.world.state.mage, 5, 8.5);
    const f = r.drop(0, 9, 8.5);
    expect(r.world.store.state[f.slot]! & FIELD.SHAPED).toBeTruthy();
    const s = spots(r, f, 1.8)!;
    const m = r.world.state.mage;
    r.put(m, ...s.in_);
    r.step(20);
    expect(r.hud().standing.join()).toContain('Rage (yours)');
    r.put(m, ...s.out);
    r.step(20);
    expect(r.hud().standing.join()).not.toContain('Rage (yours)');
  });

  it('the same drop twice does not land the same', () => {
    const r = new Rig();
    r.put(r.world.state.mage, 5, 8.5);
    const [a, b] = [0, 1].map((slot) => reach(r.drop(slot, 9, 8.5).shape!));
    expect(a).not.toEqual(b);
  });

  it('a zone cast on a field makes a bigger one, uneven too', () => {
    const r = new Rig();
    r.put(r.world.state.mage, 5, 8.5);
    r.drop(0, 9, 8.5);
    r.send('cast', { shape: 'zone', x: 9, z: 8.5 });
    r.step(2);
    const st = r.world.store;
    const big = Array.from({ length: st.count }, (_, i) => i).find((i) => st.arch[i] === MA.field && st.state[i]! & FIELD.BIG)!;
    const s = (st.cold[big] as Field).shape!;
    expect(ground(s, 9).area).toBeGreaterThan(circle * 1.8);
  });

  /** Drop slot 0 at (9, 8.5) pushed by (px, pz). */
  const pulled = (r: Rig, px: number, pz: number): Field => {
    r.put(r.world.state.mage, 5, 8.5);
    r.send('drop', { slot: 0, x: 9, z: 8.5, px, pz });
    r.step(40);
    return r.world.store.get<Field>(r.world.state.ownFields.at(-1)!)!;
  };
  it('a small slip of the hand is still a tap, and a wild pull pushes no harder than the hardest', () => {
    const push = (px: number, pz: number): number => {
      const r = new Rig();
      return readYaw(r.world.store.yaw[pulled(r, px, pz).slot]!).push;
    };
    expect(push(0.6, 0.3)).toBe(0);
    expect(push(3, 0)).toBeCloseTo(0.6, 1);
    expect(push(500, 0)).toBe(1);
    expect(push(NaN, Infinity)).toBe(0);
  });
  it('Fear pushes out across its edge, not back over it', () => {
    const r = new Rig([EMO.fear, EMO.rage, EMO.hope]);
    const f = pulled(r, 7, 0);
    r.step(60);
    const m = middle(f.shape!);
    const u = r.put(r.world.state.dummies[0]!, 9 + m.x, 8.5 + m.z);
    const st = r.world.store;
    const before = shapeEdge(f.shape!, st.x[u.slot]!, st.z[u.slot]!, 9);
    r.step(12);
    expect(shapeEdge(f.shape!, st.x[u.slot]!, st.z[u.slot]!, 9)).toBeGreaterThan(before);
  });
  it('a zone cast on a pushed field spreads the way that one was going', () => {
    const r = new Rig();
    const f = pulled(r, 6, 0);
    expect(readYaw(r.world.store.yaw[f.slot]!).push).toBe(1);
    r.send('cast', { shape: 'zone', x: 9, z: 8.5 });
    r.step(40);
    const st = r.world.store;
    const i = Array.from({ length: st.count }, (_, k) => k).find((k) => st.arch[k] === MA.field && st.state[k]! & FIELD.BIG)!;
    const s = (st.cold[i] as Field).shape!;
    expect(readYaw(st.yaw[i]!).push).toBe(1);
    expect(middle(s).x).toBeGreaterThan(0);
    expect(ground(s, 9).area).toBeGreaterThan(circle * 1.8);
  });

  it('a plain zone hits only what its ground touches', () => {
    const r = new Rig();
    const [dummy] = r.world.state.dummies;
    for (const id of r.world.state.dummies) r.put(id, 21, 13);
    r.put(r.world.state.mage, 5, 5);
    r.send('cast', { shape: 'zone', x: 9, z: 5 });
    r.step(1);
    const st = r.world.store;
    const i = Array.from({ length: st.count }, (_, k) => k).find((k) => st.arch[k] === MA.zone)!;
    const shape = (st.cold[i] as unknown as { shape: FieldShape }).shape;
    expect(shape).toBeDefined();
    let far: [number, number] = [9, 5];
    for (let k = 0; k < 72; k++) for (let d = 0; d < 6; d += 0.1) {
      const p: [number, number] = [9 + Math.sin(k / 11.46) * d, 5 + Math.cos(k / 11.46) * d];
      if (shapeEdge(shape, ...p, 9) <= 0) { if (d > Math.hypot(far[0] - 9, far[1] - 5)) far = p; }
    }
    // It reaches past the old circle.
    expect(Math.hypot(far[0] - 9, far[1] - 5)).toBeGreaterThan(MAGE.zoneRadius);
    r.put(dummy!, ...far);
    const hp = r.world.store.hp[r.world.store.slot(dummy!)]!;
    r.step(70);
    expect(r.world.store.hp[r.world.store.slot(dummy!)]!).toBeLessThan(hp);
  });

  it('with the shapes off, every field is a circle again', () => {
    const r = new Rig();
    r.send('shapes', { on: false });
    r.put(r.world.state.mage, 5, 8.5);
    const f = r.drop(0, 9, 8.5);
    expect(f.shape).toBeUndefined();
    expect(inField(r.world, f, 9, 10.4)).toBe(true);
    expect(r.world.store.team[f.slot]).toBe(TEAM.players);
  });
});
