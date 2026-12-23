/**
 * The mage test's pure sim (src/mage/sim): fields and their cap, the
 * two-field order, plain casts and their faster recovery, standing effects,
 * finishers, Arm weapons and handing them over, and determinism.
 */
import { describe, expect, it } from 'vitest';
import { EMO, MAGE, MA, TEAM, type Emotion } from '../src/mage/sim/config.js';
import { createMageWorld, stepMage, type MageCommand, type MageHud, type MageWorld, type Unit } from '../src/mage/sim/game.js';

class Rig {
  readonly world: MageWorld;
  private seq = 0;
  constructor(seed = 1, loadout: Emotion[] = [EMO.rage, EMO.fear, EMO.hope]) {
    this.world = createMageWorld(seed, loadout);
    // The enemy caster stays quiet unless a test wants it.
    this.send('casterFields', { on: false });
    // These are about emotions; test/shapes.test.ts is about outlines.
    this.send('shapes', { on: false });
    this.mute();
    this.step(1);
  }
  send(type: MageCommand['type'], data: unknown): void {
    this.world.commands.push(1, { seq: ++this.seq, clientTick: this.world.tick, type, data } as MageCommand, this.world.tick);
  }
  /** Keep the caster from bolting by pushing its timer out. */
  mute(): void {
    this.world.state.casterBolt = 1e9;
  }
  step(n = 1): void {
    for (let i = 0; i < n; i++) this.world.step(stepMage);
  }
  secs(s: number): void {
    this.step(Math.round(s * 60));
  }
  unit(id: number): Unit {
    return this.world.store.get<Unit>(id)!;
  }
  get mage(): Unit {
    return this.unit(this.world.state.mage);
  }
  get ally(): Unit {
    return this.unit(this.world.state.ally);
  }
  dummy(i: number): Unit {
    return this.unit(this.world.state.dummies[i]!);
  }
  place(u: Unit, x: number, z: number): void {
    this.world.store.teleport(u.slot, x, z);
    u.homeX = x;
    u.homeZ = z;
  }
  pos(u: Unit): { x: number; z: number } {
    return { x: this.world.store.x[u.slot]!, z: this.world.store.z[u.slot]! };
  }
  hp(u: Unit): number {
    return this.world.store.hp[u.slot]!;
  }
  hud(): MageHud {
    return this.world.published as MageHud;
  }
  count(arch: number): number {
    let n = 0;
    for (let i = 0; i < this.world.store.count; i++) if (this.world.store.arch[i] === arch) n++;
    return n;
  }
  /** Drop loadout slot at a point and let the drop cooldown pass. */
  drop(slot: number, x: number, z: number): void {
    this.send('drop', { slot, x, z });
    this.step(1);
    this.secs(MAGE.fieldDropCooldown + 0.05);
  }
}

describe('mage sim: fields', () => {
  it('keeps three fields per player; a fourth replaces the oldest', () => {
    const r = new Rig();
    const m = r.pos(r.mage);
    r.drop(0, m.x + 3, m.z);
    r.drop(1, m.x + 3, m.z + 2);
    r.drop(2, m.x + 3, m.z - 2);
    expect(r.world.state.ownFields).toHaveLength(3);
    const first = r.world.state.ownFields[0];
    r.drop(0, m.x + 5, m.z);
    expect(r.world.state.ownFields).toHaveLength(3);
    expect(r.world.state.ownFields).not.toContain(first);
    // Fields: three of ours plus the grave's.
    expect(r.count(MA.field)).toBe(4);
  });

  it('drops where you aim, capped at the field range', () => {
    const r = new Rig();
    const m = r.pos(r.mage);
    r.drop(0, m.x + 20, m.z);
    const f = r.world.store.slot(r.world.state.ownFields[0]!);
    expect(r.world.store.x[f]! - m.x).toBeCloseTo(MAGE.fieldRange, 5);
  });

  it('fades after its life', () => {
    const r = new Rig();
    const m = r.pos(r.mage);
    r.drop(0, m.x + 3, m.z);
    r.secs(MAGE.fieldLife + 0.2);
    expect(r.world.state.ownFields).toHaveLength(0);
    expect(r.count(MA.field)).toBe(1); // the grave's stays
  });
});

describe('mage sim: casts', () => {
  /** Mage at (8, 9.3), dummy 1 at (16.5, 9.5): a straight lane along x. */
  function lane(loadout: Emotion[]): Rig {
    const r = new Rig(1, loadout);
    r.place(r.mage, 8, 9.5);
    r.place(r.dummy(1), 16.5, 9.5);
    // Clear the other dummies out of the lane.
    r.place(r.dummy(0), 15.5, 3.5);
    r.place(r.dummy(2), 14.5, 13.5);
    r.step(1);
    return r;
  }

  it('a plain bolt is ghost energy and recovers faster than a field-crossed one', () => {
    const r = lane([EMO.rage, EMO.grief, EMO.hope]);
    r.send('cast', { shape: 'bolt', x: 16.5, z: 9.5 });
    r.step(1);
    const plain = r.world.state.recover;
    expect(plain).toBeCloseTo(MAGE.recovery.bolt - 1 / 60, 3);
    r.secs(1.5);
    expect(r.hud().log[0]).toBe('Bolt: plain');
    expect(r.hp(r.dummy(1))).toBeLessThan(MAGE.dummyHp);

    r.drop(1, 11, 9.5);
    r.send('cast', { shape: 'bolt', x: 16.5, z: 9.5 });
    r.step(1);
    expect(r.world.state.recover).toBeGreaterThan(plain);
  });

  it('first field crossed is what the bolt carries, the second how it lands', () => {
    const r = lane([EMO.rage, EMO.grief, EMO.hope]);
    r.drop(1, 10.4, 9.5); // Grief first
    r.drop(2, 13.6, 9.5); // Hope second
    r.place(r.mage, 8, 9.5);
    const mageHp = 60;
    r.world.store.hp[r.mage.slot] = mageHp;
    r.mage.lastHurt = r.world.time; // no regen during the test
    r.send('cast', { shape: 'bolt', x: 16.5, z: 9.5 });
    r.secs(1.2);
    expect(r.hud().log[0]).toBe('Bolt: Grief, lands Hope');
    expect(r.dummy(1).slowT).toBeGreaterThan(0);
    expect(r.dummy(1).drainT).toBeGreaterThan(0);
    // Hope second: the caster healed a share of the damage.
    expect(r.hp(r.mage)).toBeGreaterThan(mageHp);
  });

  it('the order matters: Hope then Grief is a different spell', () => {
    const r = lane([EMO.rage, EMO.grief, EMO.hope]);
    r.drop(2, 10.4, 9.5); // Hope first
    r.drop(1, 13.6, 9.5); // Grief second
    r.place(r.mage, 8, 9.5);
    r.send('cast', { shape: 'bolt', x: 16.5, z: 9.5 });
    r.secs(1.2);
    expect(r.hud().log[0]).toBe('Bolt: Hope, lands Grief');
    // Grief second leaves a puddle where it landed.
    expect(r.count(MA.zone)).toBe(1);
  });

  it('a Hope bolt heals and shields an ally it reaches', () => {
    const r = lane([EMO.rage, EMO.grief, EMO.hope]);
    r.place(r.ally, 14, 9.5);
    r.drop(2, 10.4, 9.5);
    r.place(r.mage, 8, 9.5);
    const before = r.hp(r.ally);
    r.send('cast', { shape: 'bolt', x: 16.5, z: 9.5 });
    r.secs(1);
    expect(r.hp(r.ally)).toBeGreaterThan(before);
    expect(r.ally.shield).toBeGreaterThan(0);
  });

  it('casts cross neutral world fields (the grave) like your own', () => {
    const r = new Rig();
    const g = { x: 9.5, z: 11.5 };
    r.place(r.mage, g.x - 4, g.z);
    r.place(r.dummy(0), g.x + 5, g.z);
    r.step(1);
    r.send('cast', { shape: 'bolt', x: g.x + 5, z: g.z });
    r.secs(1);
    expect(r.hud().log[0]).toBe(`Bolt: Grief`);
  });

  it('a zone on a field makes a bigger, longer field of it; a plain zone is ghost damage', () => {
    const r = lane([EMO.rage, EMO.grief, EMO.hope]);
    r.drop(2, 12, 9.5);
    r.send('cast', { shape: 'zone', x: 12, z: 9.5 });
    r.step(1);
    let big = 0;
    for (let i = 0; i < r.world.store.count; i++) if (r.world.store.arch[i] === MA.field && Math.abs(r.world.store.radius[i]! - MAGE.bigFieldRadius) < 1e-5) big++;
    expect(big).toBe(1);
    // Not counted in the cap.
    expect(r.world.state.ownFields).toHaveLength(1);
    r.secs(2);
    r.send('cast', { shape: 'zone', x: 16.5, z: 9.5 });
    r.step(1);
    expect(r.count(MA.zone)).toBe(1);
    r.secs(1.2);
    expect(r.hp(r.dummy(1))).toBeLessThan(MAGE.dummyHp);
  });

  it('a wall blocks the enemy caster bolt', () => {
    const r = new Rig();
    r.place(r.mage, 12, 8.5);
    r.step(1);
    r.send('cast', { shape: 'wall', x: 15, z: 8.5 });
    r.step(1);
    expect(r.count(MA.wall)).toBe(1);
    r.world.state.casterBolt = 0;
    r.step(1);
    r.mute();
    expect(r.count(MA.bolt)).toBe(1);
    r.secs(1);
    expect(r.count(MA.bolt)).toBe(0);
    expect(r.hp(r.mage)).toBe(MAGE.mageHp);
  });
});

describe('mage sim: standing effects', () => {
  it('your Hope heals and shields you; your Rage makes enemies in it take more', () => {
    const r = new Rig();
    r.world.store.hp[r.mage.slot] = 50;
    r.mage.lastHurt = r.world.time;
    const m = r.pos(r.mage);
    r.send('drop', { slot: 2, x: m.x, z: m.z });
    r.secs(1);
    expect(r.hp(r.mage)).toBeGreaterThan(50);
    expect(r.mage.shield).toBeGreaterThan(0);

    const d = r.pos(r.dummy(0));
    r.place(r.mage, d.x - 2, d.z);
    r.secs(0.4);
    r.send('drop', { slot: 0, x: d.x, z: d.z });
    r.step(2);
    expect(r.dummy(0).inMul).toBe(MAGE.rageIn);
  });

  it('an enemy Grief field slows and drains you; the enemy Envy field steals your shield', () => {
    const r = new Rig();
    const m = r.pos(r.mage);
    r.mage.shield = 10;
    r.mage.shieldT = 99;
    const caster = r.unit(r.world.state.caster);
    // The caster's fields go under the mage: force Envy, then Grief.
    r.world.state.casterFields = true;
    r.world.state.casterCycle = 4; // envy
    r.world.state.casterField = 0;
    r.step(1);
    r.world.state.casterFields = false;
    r.secs(MAGE.envyEvery + 0.1);
    expect(r.mage.shield).toBe(0);
    expect(caster.shield).toBeGreaterThan(0);
    r.world.state.casterFields = true;
    r.world.state.casterCycle = 2; // grief
    r.world.state.casterField = 0;
    r.step(1);
    r.world.state.casterFields = false;
    r.secs(0.5);
    expect(r.mage.slowT).toBeGreaterThan(0);
    expect(r.hp(r.mage)).toBeLessThan(MAGE.mageHp);
    void m;
  });
});

describe('mage sim: dodge, staff and Arm', () => {
  it('a dodge through Rage makes the next cast stronger', () => {
    const r = new Rig();
    const m = r.pos(r.mage);
    r.send('drop', { slot: 0, x: m.x, z: m.z });
    r.step(1);
    r.send('dodge', { x: 1, z: 0 });
    r.step(1);
    expect(r.mage.empower).toBe(true);
    expect(r.world.state.log[0]).toBe('Dodge: Rage');
  });

  it('Arm on empty ground is the ghost blade; five hits and it is gone, the last one strong', () => {
    const r = new Rig();
    const d = r.pos(r.dummy(0));
    r.place(r.mage, d.x - 1.2, d.z);
    r.place(r.dummy(0), d.x, d.z);
    r.step(1);
    r.send('cast', { shape: 'arm', x: d.x - 3, z: d.z - 3 });
    r.step(1);
    expect(r.mage.arm?.emo).toBe(EMO.none);
    r.send('aim', { x: d.x, z: d.z });
    for (let i = 0; i < MAGE.armHits; i++) {
      r.secs(1);
      r.place(r.dummy(0), d.x, d.z);
      r.send('staff', {});
      r.step(1);
    }
    expect(r.mage.arm).toBeNull();
    expect(r.world.state.log[0]).toContain('strong last hit');
  });

  it('Arm on a field takes that field: Hope gives the shield', () => {
    const r = new Rig();
    const m = r.pos(r.mage);
    r.send('drop', { slot: 2, x: m.x + 3, z: m.z });
    r.step(1);
    r.send('cast', { shape: 'arm', x: m.x + 3, z: m.z });
    r.step(1);
    expect(r.mage.arm?.emo).toBe(EMO.hope);
  });

  it('throwing the weapon at the ally hands it over; the ally walks to an enemy and swings', () => {
    const r = new Rig();
    const a = r.pos(r.ally);
    r.place(r.mage, a.x - 2, a.z);
    r.step(1);
    r.send('cast', { shape: 'arm', x: a.x - 4, z: a.z + 2 });
    r.step(1);
    r.secs(1);
    r.send('throw', { x: a.x, z: a.z });
    r.step(1);
    expect(r.mage.arm).toBeNull();
    expect(r.ally.arm?.emo).toBe(EMO.none);
    r.secs(6);
    const hurt = r.world.state.dummies.some((id) => r.hp(r.unit(id)) < MAGE.dummyHp) || r.ally.arm === null;
    expect(hurt).toBe(true);
  });

  it('a thrown weapon is a strong hit', () => {
    const r = new Rig();
    const d = r.pos(r.dummy(0));
    r.place(r.mage, d.x - 4, d.z);
    r.step(1);
    r.send('cast', { shape: 'arm', x: d.x - 6, z: d.z + 2 });
    r.secs(1);
    r.send('throw', { x: d.x, z: d.z });
    r.secs(1);
    const dmg = MAGE.dummyHp - r.hp(r.dummy(0));
    expect(dmg).toBeCloseTo(MAGE.weapons[0]!.damage * MAGE.armStrong * (1 - MAGE.wardReduce), 3);
  });
});

describe('mage sim: replay', () => {
  function play(seed: number): number[] {
    const r = new Rig(seed, [EMO.grief, EMO.envy, EMO.calm]);
    r.send('casterFields', { on: true });
    r.world.state.casterBolt = MAGE.casterBoltEvery;
    const out: number[] = [];
    const m = r.pos(r.mage);
    const script: [number, MageCommand['type'], unknown][] = [
      [0, 'move', { x: 1, z: 0.2 }],
      [30, 'drop', { slot: 0, x: m.x + 6, z: m.z }],
      [60, 'drop', { slot: 1, x: m.x + 8, z: m.z + 1 }],
      [90, 'cast', { shape: 'orb', x: 16, z: 9 }],
      [150, 'cast', { shape: 'wall', x: 14, z: 8 }],
      [220, 'dodge', { x: 0, z: 1 }],
      [260, 'cast', { shape: 'arm', x: 12, z: 9 }],
      [300, 'move', { x: 1, z: -0.3 }],
      [400, 'staff', {}],
      [460, 'throw', { x: 15.5, z: 6.5 }],
      [520, 'cast', { shape: 'zone', x: 14, z: 9 }],
      [600, 'move', { x: 0, z: 0 }]
    ];
    let k = 0;
    for (let t = 0; t < 900; t++) {
      while (k < script.length && script[k]![0] === t) {
        r.send(script[k]![1], script[k]![2]);
        k++;
      }
      r.step(1);
      if (t % 60 === 0) out.push(r.world.hash());
    }
    return out;
  }

  it('the same commands give the same world', () => {
    expect(play(7)).toEqual(play(7));
  });

  it('the training cast is on the right sides', () => {
    const r = new Rig();
    expect(r.world.store.team[r.mage.slot]).toBe(TEAM.players);
    expect(r.world.store.team[r.ally.slot]).toBe(TEAM.players);
    expect(r.world.store.team[r.dummy(0).slot]).toBe(TEAM.enemies);
  });
});
