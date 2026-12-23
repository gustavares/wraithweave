import { describe, expect, it } from 'vitest';
import { EMO, FIELD, MA, MAGE, TEAM, type Emotion } from '../src/mage/sim/config.js';
import { addFoe, createMageWorld, inField, spawnSet, stepMage, type Field, type MageCommand, type MageHud, type MageWorld, type Unit } from '../src/mage/sim/game.js';
import { makeShape, placeField, shapeEdge, type FieldShape } from '../src/mage/sim/shapes.js';
import { arenaTilemap, type FoeSpot } from '../src/mage/sim/arena.js';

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
const rage = (o = {}): FieldShape => makeShape({ emo: EMO.rage, x: 8, z: 8, yaw: E, radius: 2, ...o }, open);
const grief = (o = {}): FieldShape => makeShape({ emo: EMO.grief, x: 8, z: 8, yaw: E, radius: 2, ...o }, open);
const circle = Math.PI * 4;

describe('the crack', () => {
  it('covers about the ground its circle would, long and narrow, any way it is aimed', () => {
    for (const yaw of [0, 0.7, E, 2.6, 4, 5.5]) {
      const s = rage({ yaw });
      const { area } = ground(s, 9);
      expect(area).toBeGreaterThan(circle * 0.8);
      expect(area).toBeLessThan(circle * 1.25);
      // The spot aimed at is in it, and more than a circle's reach along the aim both ways; a circle's reach to the side is not.
      const in_ = (along: number, off: number): boolean => shapeEdge(s, 8 + Math.sin(yaw) * along + Math.cos(yaw) * off, 8 + Math.cos(yaw) * along - Math.sin(yaw) * off, 9) <= 0;
      expect(in_(0, 0)).toBe(true);
      expect([-0.6, 0, 0.6].some((o) => in_(4, o))).toBe(true);
      expect(in_(0, 1.8)).toBe(false);
      expect(in_(0, -1.8)).toBe(false);
    }
  });
  it('opens in a moment, from the aim outward', () => {
    const s = rage();
    expect(ground(s, 0).area).toBeLessThan(ground(s, 0.15).area);
    expect(ground(s, 0.15).area).toBeLessThan(ground(s, 0.4).area);
    expect(ground(s, 0.4).area).toBeCloseTo(ground(s, 9).area, 3);
  });
  it('slides along a wall it meets and never comes out the other side', () => {
    const wall = (x: number): boolean => x > 11 && x < 12;
    const s = makeShape({ emo: EMO.rage, x: 9.5, z: 8, yaw: E, radius: 2 }, wall);
    const g = ground(s, 9, wall);
    expect(g.far).toBeLessThanOrEqual(11.01);
    expect(g.area).toBeGreaterThan(circle * 0.6);
  });
  it('goes through a doorway it is aimed at', () => {
    const s = makeShape({ emo: EMO.rage, x: 8, z: 8, yaw: E, radius: 2 }, door);
    expect(ground(s, 9, door).far).toBeGreaterThan(12.3);
  });
});

describe('the pool', () => {
  it('starts small and spreads to more than its circle, about that on average', () => {
    const s = grief();
    const at = [0, 1, 2, 3, 4, 5, 6, 7].map((t) => ground(s, t + 0.5).area);
    expect(ground(s, 0).area).toBeCloseTo(circle * 0.3, 0);
    for (let i = 1; i < 6; i++) expect(at[i]!).toBeGreaterThan(at[i - 1]!);
    expect(at[7]!).toBeCloseTo(circle * 1.5, -1);
    const mean = at.reduce((a, b) => a + b) / 8;
    expect(mean / circle).toBeGreaterThan(0.9);
    expect(mean / circle).toBeLessThan(1.15);
  });
  it('leans the way it was aimed', () => {
    const g = ground(grief(), 8);
    expect(g.far - 8).toBeGreaterThan(8 - g.near);
  });
  it('is stopped by a wall and runs through a doorway', () => {
    const shut = (x: number): boolean => x > 11 && x < 12;
    const spec = { emo: EMO.grief as Emotion, x: 10, z: 8, yaw: E, radius: 2 };
    expect(ground(makeShape(spec, shut), 8, shut).far).toBeLessThanOrEqual(11.01);
    const s = makeShape(spec, door);
    expect(ground(s, 8, door).far).toBeGreaterThan(12.5);
    // The same water: held back on one side, it covers as much ground.
    expect(ground(s, 8, door).area).toBeCloseTo(ground(makeShape(spec, open), 8).area, -1);
  });
});

it('a drop aimed into a wall lands on open floor in front of it', () => {
  const map = arenaTilemap();
  const solid = (x: number, z: number): boolean => map.solidAtWorld(x, z);
  const p = placeField(EMO.rage, true, 4, 8, -3, 8, 6, 0, solid);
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
  it('Rage helps an ally far down the crack and not one beside it where the circle was', () => {
    const r = new Rig();
    r.put(r.world.state.mage, 5, 8.5);
    const f = r.drop(0, 9, 8.5);
    const s = f.slot;
    expect(r.world.store.state[s]! & FIELD.SHAPED).toBeTruthy();
    expect(inField(r.world, f, 12, 8.5) || inField(r.world, f, 12, 9) || inField(r.world, f, 12, 8)).toBe(true);
    expect(inField(r.world, f, 9, 10.3)).toBe(false);
    const m = r.world.state.mage;
    const spot = f.shape!.path.at(-3)!;
    r.put(m, spot.x, spot.z);
    r.step(20);
    expect(r.hud().standing.join()).toContain('Rage');
    r.put(m, 9, 10.4);
    r.step(20);
    expect(r.hud().standing.join()).not.toContain('Rage');
  });

  it('a bolt carries Rage when it crosses the crack, not when it only crosses the old circle', () => {
    const shot = (z: number): string => {
      const r = new Rig();
      r.put(r.world.state.mage, 5, 8.5);
      r.drop(0, 9, 8.5);
      r.put(r.world.state.mage, 5, z);
      r.send('cast', { shape: 'bolt', x: 20, z });
      r.step(90);
      return r.hud().log[0]!;
    };
    expect(shot(8.5)).toContain('Rage');
    expect(shot(10.4)).not.toContain('Rage');
  });

  it('a pool reaches further as it ages', () => {
    const r = new Rig();
    r.put(r.world.state.mage, 5, 8.5);
    const f = r.drop(1, 9, 8.5);
    const wet = (): number => {
      let n = 0;
      for (let x = 4; x < 16; x += 0.2) for (let z = 4; z < 14; z += 0.2) if (inField(r.world, f, x, z)) n++;
      return n;
    };
    const a = wet();
    r.step(60 * 4);
    expect(wet()).toBeGreaterThan(a * 1.8);
  });

  it('a zone cast on the crack makes a bigger crack', () => {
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

  it('a hunter erases a crack from its far end', () => {
    const r = new Rig();
    r.put(r.world.state.mage, 4, 8.5);
    const f = r.drop(0, 9, 8.5);
    const end = f.shape!.path.at(-1)!;
    // Further from its middle than a circle could be erased from.
    expect(Math.hypot(end.x - 9, end.z - 8.5)).toBeGreaterThan(MAGE.hunter.eraseReach);
    spawnSet(r.world, 'training');
    addFoe(r.world, { family: 'hunter', x: end.x + 0.8, z: end.z } as FoeSpot);
    r.step(60 * 3);
    expect(r.world.store.get(f.id)).toBeUndefined();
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
