import { describe, expect, it } from 'vitest';
import { EMO, FIELD, MA, MAGE, TEAM, type Emotion } from '../src/mage/sim/config.js';
import { createMageWorld, inField, stepMage, type Field, type MageCommand, type MageHud, type MageWorld, type Unit } from '../src/mage/sim/game.js';
import { makeShape, outlineYaw, placeField, readYaw, shapeEdge, type FieldShape } from '../src/mage/sim/shapes.js';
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
const strip = (long: number, o = {}): FieldShape => makeShape({ long, x: 8, z: 8, yaw: E, seed: 3, radius: 2, ...o }, open);
const splash = (seed: number, o = {}): FieldShape => makeShape({ x: 8, z: 8, yaw: E, seed, radius: 2, ...o }, open);
const circle = Math.PI * 4;

describe('the strip', () => {
  it('runs from where it was pressed to where it was let go, over the same ground, thinner the longer it is', () => {
    for (const yaw of [0, 0.7, E, 2.6, 4, 5.5])
      for (const seed of [1, 9, 40]) {
        const widths: number[] = [];
        for (const long of [2, 4, 6, 8]) {
          const s = strip(long, { yaw, seed });
          const at = (along: number, off: number): number => shapeEdge(s, 8 + Math.sin(yaw) * along + Math.cos(yaw) * off, 8 + Math.cos(yaw) * along - Math.sin(yaw) * off, 9);
          expect(at(0, 0)).toBeLessThanOrEqual(0);
          expect(at(long, 0)).toBeLessThanOrEqual(0);
          expect(at(-3, 0)).toBeGreaterThan(0);
          expect(at(long + 3, 0)).toBeGreaterThan(0);
          const { area } = ground(s, 9);
          expect(area / circle).toBeGreaterThan(0.9);
          expect(area / circle).toBeLessThan(1.1);
          // Mean width half way along, and never too thin to stand in.
          let wide = 0;
          for (let a = long * 0.25; a <= long * 0.75; a += long * 0.05) {
            let w = 0;
            for (let o = -4; o < 4; o += 0.05) if (at(a, o) <= 0) w += 0.05;
            expect(w).toBeGreaterThan(0.6);
            wide += w / 11;
          }
          widths.push(wide);
        }
        // They swell and narrow at random, so only the ends of the range are sure to be in order.
        expect(widths[3]!).toBeLessThan(widths[0]! * 0.75);
      }
  });
  it('runs out from where it was pressed, in a moment', () => {
    const s = strip(8);
    expect(shapeEdge(s, 8, 8, 0)).toBeLessThanOrEqual(0);
    expect(shapeEdge(s, 15.5, 8, 0.1)).toBeGreaterThan(0);
    expect(ground(s, 0.1).area).toBeLessThan(ground(s, 0.2).area);
    expect(ground(s, 0.35).area).toBeCloseTo(ground(s, 9).area, 3);
  });
  it('slides along a wall it meets and never comes out the other side', () => {
    const wall = (x: number): boolean => x > 11 && x < 12;
    const s = makeShape({ long: 7, x: 9.5, z: 8, yaw: E + 0.4, seed: 3, radius: 2 }, wall);
    expect(ground(s, 9, wall).far).toBeLessThanOrEqual(11.01);
  });
  it('goes through a doorway it is pulled through', () => {
    const s = makeShape({ long: 7, x: 8, z: 8, yaw: E, seed: 3, radius: 2 }, door);
    expect(ground(s, 9, door).far).toBeGreaterThan(14);
  });
});

describe('the splash', () => {
  /** How far it runs each way, in 48 directions. */
  const arms = (s: FieldShape): number[] =>
    Array.from({ length: 48 }, (_, k) => {
      const a = (k * Math.PI) / 24;
      let r = 0;
      for (let d = 0; d < 6; d += 0.05) if (shapeEdge(s, 8 + Math.sin(a) * d, 8 + Math.cos(a) * d, 9) <= 0) r = d;
      return r;
    });
  const seeds = Array.from({ length: 40 }, (_, i) => i);

  it('is never round, always covers its circle\'s ground and leaves a wide enough body to shoot through', () => {
    for (const seed of seeds) {
      const s = splash(seed);
      const a = arms(s);
      expect(Math.max(...a) / Math.min(...a)).toBeGreaterThan(1.6);
      expect(Math.min(...a)).toBeGreaterThan(0.35);
      expect(ground(s, 9).area).toBeCloseTo(circle, 0);
    }
  });
  it('has another outline every time', () => {
    const all = seeds.map((k) => arms(splash(k)));
    for (let i = 1; i < all.length; i++) {
      const off = all[i]!.reduce((n, r, k) => n + Math.abs(r - all[i - 1]![k]!), 0) / 48;
      expect(off).toBeGreaterThan(0.2);
    }
  });
  it('turns with the aim', () => {
    const a = arms(splash(7, { yaw: 0 }));
    const b = arms(splash(7, { yaw: E }));
    const turned = a.reduce((n, r, k) => n + Math.abs(r - b[(k + 12) % 48]!), 0);
    const still = a.reduce((n, r, k) => n + Math.abs(r - b[k]!), 0);
    expect(turned).toBeLessThan(still);
  });
  it('is stopped by a wall and runs through a doorway', () => {
    const shut = (x: number): boolean => x > 11 && x < 12;
    let through = 0;
    for (const seed of seeds.slice(0, 12)) {
      const spec = { x: 10.2, z: 8, yaw: E, seed, radius: 2 };
      expect(ground(makeShape(spec, shut), 8, shut).far).toBeLessThanOrEqual(11.01);
      if (ground(makeShape(spec, door), 8, door).far > 12.1) through++;
    }
    expect(through).toBeGreaterThan(5);
  });
  it('comes whole out of the yaw a snapshot carries', () => {
    for (const yaw of [-3.14159, -1, 0, 2, 3.14159, 40]) for (const k of [0, 1, 33, 63]) for (const long of [0, 1, 4.25, 8, 10.5]) {
      const y = Math.fround(outlineYaw(yaw, k, long));
      expect(readYaw(y)).toEqual({ outline: k, long });
      expect(Math.cos(y - yaw)).toBeGreaterThan(0.999);
    }
  });
});

it('a drop aimed into a wall lands on open floor in front of it', () => {
  const map = arenaTilemap();
  const solid = (x: number, z: number): boolean => map.solidAtWorld(x, z);
  const p = placeField(true, 4, 8, -3, 8, 6, 0, solid);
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
  it('standing in an arm counts, standing beside it where the circle was does not', () => {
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

  it('a drop has the outline the preview was given, and the next one another', () => {
    const r = new Rig();
    r.put(r.world.state.mage, 5, 8.5);
    const shown = r.hud().outline;
    const f = r.drop(0, 9, 8.5);
    expect(readYaw(r.world.store.yaw[f.slot]!)).toEqual({ outline: shown, long: 0 });
    expect(r.hud().outline).not.toBe(shown);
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

  /** Drop slot 0 at (9, 8.5) pulled by (px, pz). */
  const pulled = (r: Rig, px: number, pz: number): Field => {
    r.put(r.world.state.mage, 5, 8.5);
    r.send('drop', { slot: 0, x: 9, z: 8.5, px, pz });
    r.step(40);
    return r.world.store.get<Field>(r.world.state.ownFields.at(-1)!)!;
  };
  it('a drop pulled across the lane is a strip there, and a bolt down the lane crosses it', () => {
    const r = new Rig([EMO.hope, EMO.rage, EMO.fear]);
    const f = pulled(r, 0, -6);
    expect(f.shape!.kind).toBe('strip');
    expect(inField(r.world, f, 9, 2.7)).toBe(true);
    expect(inField(r.world, f, 11, 8.5)).toBe(false);
    r.put(r.world.state.mage, 5, 4);
    r.send('cast', { shape: 'bolt', x: 20, z: 4 });
    r.step(90);
    expect(r.hud().log[0]).toContain('Hope');
  });
  it('a small slip of the hand is still a splash, and a wild pull no longer than the longest strip', () => {
    expect(pulled(new Rig(), 0.6, 0.3).shape!.kind).toBe('splash');
    const f = pulled(new Rig(), 500, 0);
    expect(f.shape!.path.at(-1)!.x).toBeLessThan(9 + MAGE.shapes.strip.max + 0.1);
    expect(pulled(new Rig(), NaN, Infinity).shape!.kind).toBe('splash');
  });
  it('Fear pushes out of the side of a strip, not along it', () => {
    const r = new Rig([EMO.fear, EMO.rage, EMO.hope]);
    const f = pulled(r, 7, 0);
    const id = r.world.state.dummies[0]!;
    const mid = f.shape!.path[Math.floor(f.shape!.path.length / 2)]!;
    const u = r.put(id, mid.x, mid.z + 0.3);
    const st = r.world.store;
    const x = st.x[u.slot]!;
    const z = st.z[u.slot]!;
    r.step(12);
    expect(Math.abs(st.z[u.slot]! - z)).toBeGreaterThan(Math.abs(st.x[u.slot]! - x));
  });
  it('a zone cast on a strip makes it longer and wider where it lies', () => {
    const r = new Rig();
    const f = pulled(r, 6, 0);
    const x = r.world.store.x[f.slot]!;
    r.send('cast', { shape: 'zone', x: 11, z: 8.5 });
    r.step(40);
    const st = r.world.store;
    const i = Array.from({ length: st.count }, (_, k) => k).find((k) => st.arch[k] === MA.field && st.state[k]! & FIELD.BIG)!;
    const s = (st.cold[i] as Field).shape!;
    expect(s.kind).toBe('strip');
    expect(st.x[i]).toBeCloseTo(x);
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
    // An arm reaches past the old circle.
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
