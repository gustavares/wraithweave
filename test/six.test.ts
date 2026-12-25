/**
 * The six test spells (src/mage/sim/six.ts): each comes out of its areas in
 * their order, does what its card says, and without the switch everything
 * casts as before.
 */
import { describe, expect, it } from 'vitest';
import { EMO, MAGE, MA, TEAM, type Emotion, type EnemySet } from '../src/mage/sim/config.js';
import { addFoe, createMageWorld, stepMage, type Field, type MageCommand, type MageHud, type MageWorld, type Unit } from '../src/mage/sim/game.js';
import { SIX, SIX_LOADOUT, sixOf, type CarriedWeapon } from '../src/mage/sim/six.js';

class Rig {
  readonly world: MageWorld;
  private seq = 0;
  constructor(weapon: CarriedWeapon, set: EnemySet = 'row', seed = 3, on = true) {
    this.world = createMageWorld(seed, [...SIX_LOADOUT[weapon]], set);
    this.send('casterFields', { on: false });
    this.send('shapes', { on: false });
    this.send('six', { on });
    this.send('weapon', { weapon });
    this.step(1);
  }
  send(type: MageCommand['type'], data: unknown): void {
    this.world.commands.push(1, { seq: ++this.seq, clientTick: this.world.tick, type, data } as MageCommand, this.world.tick);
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
  dummy(i: number): Unit {
    return this.unit(this.world.state.dummies[i]!);
  }
  place(u: Unit, x: number, z: number): void {
    this.world.store.teleport(u.slot, x, z);
    u.homeX = x;
    u.homeZ = z;
  }
  at(u: Unit): { x: number; z: number } {
    return { x: this.world.store.x[u.slot]!, z: this.world.store.z[u.slot]! };
  }
  hp(u: Unit): number {
    return this.world.store.hp[u.slot]!;
  }
  hud(): MageHud {
    return this.world.published as MageHud;
  }
  field(emo: Emotion, x: number, z = 8.5, r = 0.8): Field {
    const f = this.world.spawn<Field>('field', x, z, { team: TEAM.players, state: emo, radius: r, hp: 60, maxHp: 60, cold: { kind: 'field', emo, owner: this.world.state.mage, life: 60, big: false, permanent: false, stolen: false } });
    return f;
  }
  /** Mage at (4.5, 8.5), the dummies out of the way but the first few on the line in front of it. */
  line(...xs: number[]): Unit[] {
    this.place(this.mage, 4.5, 8.5);
    this.place(this.unit(this.world.state.ally), 2, 2);
    return this.world.state.dummies.map((id, i) => {
      const u = this.unit(id);
      if (i < xs.length) this.place(u, xs[i]!, 8.5);
      else this.place(u, 21, 1.6 + i * 1.5);
      return u;
    });
  }
  bolt(x = 20, z = 8.5): void {
    this.send('aim', { x, z });
    this.send('cast', { shape: 'bolt', x, z });
  }
  count(arch: number): number {
    let n = 0;
    for (let i = 0; i < this.world.store.count; i++) if (this.world.store.arch[i] === arch) n++;
    return n;
  }
}

describe('which cast is which spell', () => {
  it('needs the right weapon, cast, areas and order', () => {
    for (const s of SIX) expect(sixOf(s.weapon, s.cast, s.areas[0]!, s.areas[1])).toBe(s.id);
    expect(sixOf('staff', 'bolt', EMO.rage, EMO.envy)).toBeNull();
    expect(sixOf('sword', 'bolt', EMO.envy, EMO.rage)).toBeNull();
    expect(sixOf('staff', 'bolt', EMO.envy)).toBeNull();
    expect(sixOf('sword', 'bolt', EMO.envy, EMO.grief)).toBeNull();
  });
  it('every spell fits in what its weapon brings', () => {
    for (const s of SIX) for (const e of s.areas) expect(SIX_LOADOUT[s.weapon]).toContain(e);
  });
  it('off, a bolt through Envy then Rage is the bolt it was', () => {
    const r = new Rig('staff', 'row', 3, false);
    const [a] = r.line(12);
    r.field(EMO.envy, 6.5);
    r.field(EMO.rage, 9);
    r.bolt();
    r.secs(1);
    expect(a!.goose).toBe(0);
    expect(r.hp(a!)).toBeLessThan(MAGE.dummyHp);
  });
  it('off, the sword still casts bolts', () => {
    const r = new Rig('sword', 'row', 3, false);
    r.bolt();
    r.step(3);
    expect(r.count(MA.bolt)).toBe(1);
    expect(r.count(MA.slash)).toBe(0);
  });
});

describe('Goose', () => {
  it('turns the enemy into a goose that goes for whoever is nearest, then back', () => {
    const r = new Rig('staff');
    const [a, b] = r.line(12, 14.5);
    r.field(EMO.envy, 6.5);
    r.field(EMO.rage, 9);
    r.bolt();
    r.secs(0.8);
    expect(a!.goose).toBeGreaterThan(0);
    expect(r.hud().odd.find((o) => o.id === a!.id)?.goose).toBe(true);
    expect(r.hud().six.done.goose).toBe(1);
    r.secs(2);
    expect(r.hp(b!)).toBeLessThan(MAGE.dummyHp); // its own side
    r.secs(MAGE.six.goose.time);
    expect(a!.goose).toBe(0);
  });
  it('a sorcerer casts nothing while it is a goose', () => {
    const r = new Rig('staff', 'sorcerers');
    const s = r.unit(r.world.state.units.find((id) => r.unit(id).family === 'sorcerer')!);
    s.goose = 3;
    s.attackT = s.fieldT = 0;
    const others = r.world.state.units.filter((id) => id !== s.id && r.unit(id).role === 'foe');
    for (const id of others) r.unit(id).gone = true;
    r.secs(1.5);
    expect(r.count(MA.bolt)).toBe(0);
    expect(s.fieldIds).toHaveLength(0);
  });
  it('witch hunters stay as they are', () => {
    const r = new Rig('staff', 'row');
    r.line();
    const h = addFoe(r.world, { family: 'hunter', x: 13, z: 8.5 });
    // Out of reach of the areas it would erase.
    r.field(EMO.envy, 5.6, 8.5, 0.4);
    r.field(EMO.rage, 6.6, 8.5, 0.4);
    r.bolt();
    r.secs(0.7);
    expect(h.goose).toBe(0);
  });
});

describe('Echo chamber', () => {
  it('every cast inside comes out twice, the second as the same spell', () => {
    const r = new Rig('staff');
    r.line(13);
    r.field(EMO.envy, 5.5);
    r.send('cast', { shape: 'zone', x: 5.5, z: 8.5 });
    r.secs(1.5);
    expect(r.hud().buffs).toContain('spells come out twice');
    r.field(EMO.rage, 10);
    r.bolt();
    r.step(2);
    expect(r.count(MA.bolt)).toBe(2);
    const states: number[] = [];
    for (let i = 0; i < r.world.store.count; i++) if (r.world.store.arch[i] === MA.bolt) states.push(r.world.store.state[i]!);
    expect(states).toContain(EMO.envy | (EMO.rage << 4)); // the echo is a goose already
  });
  it('outside it, once', () => {
    const r = new Rig('staff');
    r.line();
    r.field(EMO.envy, 11);
    r.send('cast', { shape: 'zone', x: 11, z: 8.5 });
    r.secs(1.5);
    r.bolt(4.5, 2);
    r.step(2);
    expect(r.count(MA.bolt)).toBe(1);
  });
});

describe('Behind you', () => {
  it('steps out behind the nearest enemy, unseen until you attack', () => {
    const r = new Rig('staff', 'row');
    const [a] = r.line(11);
    r.world.store.yaw[a!.slot] = -Math.PI / 2; // facing the mage
    r.field(EMO.fear, 4.5);
    r.send('dodge', { x: 0, z: 1 });
    r.step(2);
    expect(r.at(r.mage).x).toBeGreaterThan(11.5);
    expect(r.mage.unseen).toBeGreaterThan(2);
    const b = addFoe(r.world, { family: 'beast', x: 15, z: 8.5 });
    r.unit(r.world.state.ally).downedT = 99;
    r.step(3);
    expect(b.target).not.toBe(r.world.state.mage);
    r.secs(0.2);
    r.send('staff', {});
    r.step(3);
    expect(r.mage.unseen).toBe(0);
    expect(b.target).toBe(r.world.state.mage);
  });
  it('is an ordinary dodge with nobody near', () => {
    const r = new Rig('staff');
    r.line();
    r.field(EMO.fear, 4.5);
    r.send('dodge', { x: 0, z: 1 });
    r.secs(0.3);
    expect(r.at(r.mage).x).toBeCloseTo(4.5, 1);
    expect(r.at(r.mage).z).toBeCloseTo(8.5 + MAGE.dodgeDistance, 0);
  });
});

describe('the sword', () => {
  it('cuts everyone in its path from afar', () => {
    const r = new Rig('sword');
    const [a, b, c, d] = r.line(8, 10, 12);
    r.bolt();
    r.secs(1);
    for (const u of [a, b, c]) expect(r.hp(u!)).toBeLessThan(MAGE.dummyHp);
    expect(r.hp(d!)).toBe(MAGE.dummyHp);
  });

  it('Row of statues: all stone, and pushing the first takes the others with it', () => {
    const r = new Rig('sword');
    const [a, b, c] = r.line(9, 11, 13);
    r.field(EMO.grief, 6);
    r.bolt();
    r.secs(0.8);
    for (const u of [a, b, c]) expect(u!.stone).toBeGreaterThan(0);
    const before = [b, c].map((u) => r.hp(u!));
    r.place(r.mage, 7.8, 8.5);
    r.send('aim', { x: 12, z: 8.5 });
    r.step(2);
    r.send('staff', {});
    r.secs(1.6);
    expect(r.hp(b!)).toBeLessThan(before[0]!);
    expect(r.hp(c!)).toBeLessThan(before[1]!);
    for (const u of [a, b, c]) expect(u!.stone).toBe(0);
  });
  it('a cut that carries an emotion pushes a statue over too', () => {
    const r = new Rig('sword');
    const [a, b] = r.line(9, 11);
    for (const u of [a!, b!]) u.stone = 5;
    r.place(r.mage, 7.8, 8.5);
    r.field(EMO.grief, 7.8);
    r.send('aim', { x: 12, z: 8.5 });
    r.step(2);
    r.send('staff', {});
    r.secs(1.4);
    expect(a!.stone + b!.stone).toBe(0);
  });
  it('a statue does not move or act, and wears off', () => {
    const r = new Rig('sword', 'row');
    r.line();
    const b = addFoe(r.world, { family: 'beast', x: 10, z: 8.5 });
    b.stone = MAGE.six.stone.time;
    const p = r.at(b);
    r.secs(2);
    expect(r.at(b).x).toBeCloseTo(p.x, 3);
    r.secs(MAGE.six.stone.time);
    expect(b.stone).toBe(0);
    expect(r.at(b).x).not.toBeCloseTo(p.x, 1);
  });

  it('Misery loves company: what happens to one happens to all', () => {
    const r = new Rig('sword');
    const [a, b, c, d] = r.line(9, 11, 13);
    r.field(EMO.grief, 5.8, 8.5, 0.5);
    r.field(EMO.envy, 7.2, 8.5, 0.5);
    r.bolt();
    r.secs(1);
    expect(r.hud().links[0]).toHaveLength(3);
    const hp = [a, b, c, d].map((u) => r.hp(u!));
    for (const u of r.world.state.units) r.unit(u).ward = 0;
    // One plain staff-like hit on the first, by a plain cut in reach of it alone.
    r.place(r.mage, 7.8, 8.5);
    r.send('staff', {});
    r.secs(0.2);
    expect(r.hp(a!)).toBeLessThan(hp[0]!);
    expect(r.hp(b!)).toBeLessThan(hp[1]!);
    expect(r.hp(c!)).toBeLessThan(hp[2]!);
    expect(r.hp(d!)).toBe(hp[3]!);
  });
  it('a goose made of one of them makes geese of them all', () => {
    const r = new Rig('sword');
    const [a, b] = r.line(12, 15);
    for (const u of [a!, b!]) {
      u.linkId = 1;
      u.linkT = 9;
    }
    r.send('weapon', { weapon: 'staff' });
    r.field(EMO.envy, 6.5);
    r.field(EMO.rage, 9);
    r.bolt();
    r.secs(0.7);
    expect(a!.goose).toBeGreaterThan(0);
    expect(b!.goose).toBeGreaterThan(0);
  });
  it('a slash that meets one enemy links the nearest other', () => {
    const r = new Rig('sword');
    const [a, b] = r.line(9);
    r.place(b!, 11, 12.5);
    r.field(EMO.grief, 5.8, 8.5, 0.5);
    r.field(EMO.envy, 7.2, 8.5, 0.5);
    r.bolt();
    r.secs(1);
    expect(a!.linkT).toBeGreaterThan(0);
    expect(b!.linkId).toBe(a!.linkId);
  });

  it('Pocket size: three tiny ones share its health and join up again', () => {
    const r = new Rig('sword');
    const [a] = r.line(11);
    r.field(EMO.envy, 6, 8.5, 0.5);
    r.field(EMO.fear, 7.5, 8.5, 0.5);
    r.bolt();
    r.secs(1);
    expect(a!.small).toBeGreaterThan(0);
    const all = r.world.state.units.map((id) => r.unit(id)).filter((u) => u.id === a!.id || u.copyOf === a!.id);
    expect(all).toHaveLength(3);
    const sum = all.reduce((n, u) => n + r.hp(u), 0);
    expect(sum).toBeLessThanOrEqual(MAGE.dummyHp);
    expect(sum).toBeGreaterThan(MAGE.dummyHp * 0.9);
    r.secs(MAGE.six.chop.time);
    expect(a!.small).toBe(0);
    expect(r.world.store.maxHp[a!.slot]).toBeCloseTo(MAGE.dummyHp, 3);
    expect(r.world.store.radius[a!.slot]).toBeCloseTo(MAGE.dummyRadius, 4);
    expect(r.world.state.units.filter((id) => r.unit(id).copyOf)).toHaveLength(0);
  });
  it('a chopped foe falls only with its last piece, and its set comes back after it', () => {
    const r = new Rig('sword', 'row');
    r.line();
    const b = addFoe(r.world, { family: 'beast', x: 11, z: 8.5 });
    r.field(EMO.envy, 5.6, 8.5, 0.3);
    r.field(EMO.fear, 6.4, 8.5, 0.3);
    r.bolt();
    r.step(40);
    expect(b.small).toBeGreaterThan(0);
    const alive = () => r.world.state.units.filter((id) => id === b.id || r.unit(id)?.copyOf === b.id).length;
    let n = alive();
    expect(n).toBe(3);
    // Beat the one that stands for the body first, again and again: it lives on in the others.
    while (n > 0) {
      r.world.store.hp[b.slot] = 0.001;
      b.drainT = 1;
      b.drainDps = 60;
      r.step(3);
      n--;
      expect(alive()).toBe(n);
    }
  });
});

describe('hud and determinism', () => {
  it('says which spells are ready where you aim', () => {
    const r = new Rig('staff');
    r.line();
    r.field(EMO.envy, 6.5);
    r.field(EMO.rage, 9);
    r.send('aim', { x: 18, z: 8.5 });
    r.secs(0.2);
    expect(r.hud().six.ready).toContain('goose');
    // Somebody in the way before the second area: the bolt will never reach it.
    const b = addFoe(r.world, { family: 'beast', x: 7.6, z: 8.5 });
    b.stone = 5;
    r.secs(0.2);
    expect(r.hud().six.ready).not.toContain('goose');
    r.send('aim', { x: 6.5, z: 8.5 });
    r.secs(0.2);
    expect(r.hud().six.ready).toContain('echo');
    r.send('weapon', { weapon: 'sword' });
    r.secs(0.2);
    expect(r.hud().six.weapon).toBe('sword');
    expect(r.hud().loadout).toEqual([...SIX_LOADOUT.sword]);
    expect(r.hud().six.ready).toEqual([]);
  });
  it('the same seed and commands give the same fight', () => {
    const run = () => {
      const r = new Rig('staff', 'pack', 11);
      r.send('shapes', { on: true });
      for (let k = 0; k < 40; k++) {
        r.send('aim', { x: 16, z: 6 + (k % 5) });
        if (k % 10 === 5) r.send('weapon', { weapon: k % 20 === 5 ? 'sword' : 'staff' });
        r.send('drop', { slot: k % 3, x: 7 + (k % 3) * 2, z: 7 + (k % 3), px: 0, pz: 0 });
        r.send('cast', { shape: k % 7 === 3 ? 'zone' : 'bolt', x: 16, z: 6 + (k % 5) });
        if (k % 9 === 4) r.send('dodge', { x: 1, z: 0 });
        r.secs(0.4);
      }
      return r.world.store.hash();
    };
    expect(run()).toBe(run());
  });
});
