/**
 * The five enemy families (Gus, 2026-12-18) in the mage test's sim: each
 * family's rule against fields, the sets the arena spawns, the Loom reversal
 * and Envy taking the dark sorcerers' fields, and determinism.
 */
import { describe, expect, it } from 'vitest';
import { ARENA_SPOTS, ENEMY_SPOTS, arenaTilemap, type FoeSpot } from '../src/mage/sim/arena.js';
import { EMO, ENEMY_SETS, MA, MAGE, OPPOSITE, TEAM, UNIT, type Emotion } from '../src/mage/sim/config.js';
import { addFoe, createMageWorld, spawnSet, stepMage, type MageCommand, type MageHud, type MageWorld, type Unit } from '../src/mage/sim/game.js';

class Rig {
  readonly world: MageWorld;
  private seq = 0;
  constructor(loadout: Emotion[] = [EMO.rage, EMO.fear, EMO.hope], seed = 1) {
    this.world = createMageWorld(seed, loadout);
    this.send('casterFields', { on: false });
    // These are about emotions; test/shapes.test.ts is about outlines.
    this.send('shapes', { on: false });
    this.world.state.casterBolt = 1e9;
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
  get ally(): Unit {
    return this.unit(this.world.state.ally);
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
  setHp(u: Unit, hp: number): void {
    this.world.store.hp[u.slot] = hp;
  }
  hud(): MageHud {
    return this.world.published as MageHud;
  }
  /** An arena with no enemies at all (and no waves coming back), the ally out of the way. */
  empty(): this {
    spawnSet(this.world, 'beasts');
    const st = this.world.state;
    for (const id of [...st.units]) if (this.unit(id).role === 'foe') this.world.despawn(id);
    st.units = st.units.filter((id) => this.world.store.slot(id) >= 0);
    st.set = 'training';
    this.place(this.ally, 2.5, 14.5);
    return this;
  }
  /** One foe that holds its attack, unless the test wants it. */
  foe(spot: FoeSpot, calm = true): Unit {
    const u = addFoe(this.world, spot);
    if (calm) u.attackT = 1e9;
    return u;
  }
  foes(): Unit[] {
    return this.world.state.units.map((id) => this.unit(id)).filter((u) => u.role === 'foe' && !u.gone);
  }
  drop(slot: number, x: number, z: number): void {
    this.send('drop', { slot, x, z });
    this.step(1);
    this.secs(MAGE.fieldDropCooldown + 0.05);
  }
  /** Fire a bolt at a point and let it fly. */
  bolt(x: number, z: number, wait = 0.8): void {
    this.send('cast', { shape: 'bolt', x, z });
    this.secs(wait);
  }
  /** The mage takes no regen or harm worth noting while a test runs. */
  hold(): void {
    this.mage.lastHurt = this.world.time;
  }
  fieldsOf(team: number): number {
    let n = 0;
    const s = this.world.store;
    for (let i = 0; i < s.count; i++) if (s.arch[i] === MA.field && s.team[i] === team && !(s.cold[i] as unknown as { permanent: boolean }).permanent) n++;
    return n;
  }
}

describe('enemy sets', () => {
  it('every set spawns its families on open floor, the stones and hearts too', () => {
    const map = arenaTilemap();
    for (const [set, spots] of Object.entries(ENEMY_SPOTS)) {
      for (const s of spots) {
        for (const p of [s, s.stone, s.heart]) {
          if (!p) continue;
          expect(map.solidAtWorld(p.x, p.z), `${set} ${s.family} at ${p.x},${p.z}`).toBe(false);
        }
      }
    }
  });

  it('spawning a set clears the training cast; training brings it back', () => {
    const r = new Rig();
    for (const set of ENEMY_SETS) {
      r.send('spawn', { set });
      r.secs(0.1);
      const foes = r.foes();
      if (set === 'training') {
        expect(foes).toHaveLength(0);
        expect(r.world.state.dummies).toHaveLength(3);
        expect(r.world.state.caster).toBeGreaterThanOrEqual(0);
      } else if (set === 'row') {
        expect(foes).toHaveLength(0);
        expect(r.world.state.dummies).toHaveLength(ARENA_SPOTS.row.length);
      } else {
        expect(r.world.state.dummies).toHaveLength(0);
        const want = ENEMY_SPOTS[set].length + ENEMY_SPOTS[set].filter((s) => s.heart).length;
        expect(foes).toHaveLength(want);
        expect(r.hud().set).toBe(set);
      }
    }
  });

  it('a wiped-out set comes back after a moment', () => {
    const r = new Rig();
    r.send('spawn', { set: 'beasts' });
    r.step(1);
    for (const u of r.foes()) {
      u.drainT = 1;
      u.drainDps = 1e4;
    }
    r.step(2);
    expect(r.foes()).toHaveLength(0);
    r.secs(MAGE.waveRespawn + 0.2);
    expect(r.foes()).toHaveLength(ENEMY_SPOTS.beasts.length);
  });

  it('witch hunters are a side of their own; the others are the enemy side', () => {
    const r = new Rig();
    r.send('spawn', { set: 'mix' });
    r.step(1);
    for (const u of r.foes()) expect(r.world.store.team[u.slot]).toBe(u.family === 'hunter' ? TEAM.hunters : TEAM.enemies);
  });
});

/** The lane the tests shoot down: the mage at x 8, the target at x 14, z 9.5; fields drop at x 10.5. */
const LANE = { mage: { x: 8, z: 9.5 }, field: { x: 10.5, z: 9.5 }, target: { x: 14, z: 9.5 } };

function lane(loadout: Emotion[]): Rig {
  const r = new Rig(loadout).empty();
  r.place(r.mage, LANE.mage.x, LANE.mage.z);
  r.hold();
  return r;
}

describe('beasts: fields at face value', () => {
  it('a Grief bolt slows and drains a beast like anyone', () => {
    const r = lane([EMO.rage, EMO.fear, EMO.grief]);
    const b = r.foe({ family: 'beast', ...LANE.target });
    r.drop(2, LANE.field.x, LANE.field.z);
    r.bolt(LANE.target.x, LANE.target.z, 0.5);
    expect(b.slowT).toBeGreaterThan(0);
    expect(b.drainT).toBeGreaterThan(0);
  });

  it('Fear scatters the pack, each beast its own way', () => {
    const r = lane([EMO.rage, EMO.fear, EMO.hope]);
    const pack = [
      r.foe({ family: 'beast', x: 14, z: 8.6 }),
      r.foe({ family: 'beast', ...LANE.target }),
      r.foe({ family: 'beast', x: 14, z: 10.4 })
    ];
    r.drop(1, LANE.field.x, LANE.field.z);
    r.send('cast', { shape: 'bolt', x: LANE.target.x, z: LANE.target.z });
    let n = 0;
    while (!pack.every((b) => b.fleeT > 0) && n++ < 60) r.step(1);
    for (const b of pack) expect(b.fleeT).toBeGreaterThan(0);
    // Their flee directions differ (each from its own point behind it).
    const dir = (b: Unit) => {
      const p = r.pos(b);
      return Math.atan2(p.z - b.fleeZ, p.x - b.fleeX);
    };
    const angles = pack.map(dir);
    expect(Math.abs(angles[0]! - angles[1]!) + Math.abs(angles[2]! - angles[1]!)).toBeGreaterThan(0.8);
  });

  it('Rage sends a beast into a frenzy that bites its own pack', () => {
    const r = lane([EMO.rage, EMO.fear, EMO.hope]);
    const mad = r.foe({ family: 'beast', ...LANE.target }, false);
    const mate = r.foe({ family: 'beast', x: 15, z: 9.5 }, false);
    mate.attackT = 1e9;
    r.drop(0, LANE.field.x, LANE.field.z);
    r.send('cast', { shape: 'bolt', x: LANE.target.x, z: LANE.target.z });
    let n = 0;
    while (mad.frenzyT <= 0 && n++ < 60) r.step(1);
    expect(mad.frenzyT).toBeGreaterThan(0);
    // The mage steps far off: the frenzied beast goes for what is nearest, its packmate.
    r.place(r.mage, 2.5, 2.5);
    mad.attackT = 0;
    r.step(1);
    expect(mad.target).toBe(mate.id);
    r.secs(1.5);
    expect(r.hp(mate)).toBeLessThan(MAGE.beast.hp);
    expect(r.world.store.state[mad.slot]! & UNIT.MARK).toBeTruthy();
  });
});

describe('the Unquiet: fed by their emotion, hurt by its opposite', () => {
  it('a spell of their own emotion feeds them', () => {
    const r = lane([EMO.rage, EMO.calm, EMO.hope]);
    const s = r.foe({ family: 'unquiet', ...LANE.target, emo: EMO.rage });
    r.setHp(s, 20);
    r.drop(0, LANE.field.x, LANE.field.z);
    r.bolt(LANE.target.x, LANE.target.z);
    expect(r.hp(s)).toBeGreaterThan(20);
  });

  it('the opposite emotion hurts them many times over', () => {
    expect(OPPOSITE[EMO.rage]).toBe(EMO.calm);
    const r = lane([EMO.rage, EMO.calm, EMO.hope]);
    const s = r.foe({ family: 'unquiet', ...LANE.target, emo: EMO.rage });
    r.drop(1, LANE.field.x, LANE.field.z);
    r.bolt(LANE.target.x, LANE.target.z);
    expect(MAGE.unquiet.hp - r.hp(s)).toBeCloseTo(MAGE.boltDamage * MAGE.unquiet.oppositeMul, 3);
  });

  it('other emotions and plain casts land at face value', () => {
    const r = lane([EMO.rage, EMO.calm, EMO.hope]);
    const s = r.foe({ family: 'unquiet', ...LANE.target, emo: EMO.rage });
    r.bolt(LANE.target.x, LANE.target.z);
    expect(MAGE.unquiet.hp - r.hp(s)).toBeCloseTo(MAGE.boltDamage, 3);
  });

  it('standing in its own field heals one; in the opposite field it drains', () => {
    const r = lane([EMO.rage, EMO.calm, EMO.hope]);
    const fed = r.foe({ family: 'unquiet', x: 11.5, z: 6.5, emo: EMO.rage });
    const hurt = r.foe({ family: 'unquiet', x: 11.5, z: 12.5, emo: EMO.rage });
    r.setHp(fed, 20);
    r.drop(0, 11.5, 6.5);
    r.drop(1, 11.5, 12.5);
    // Keep them in their fields for a second.
    for (let i = 0; i < 60; i++) {
      r.world.store.teleport(fed.slot, 11.5, 6.5);
      r.world.store.teleport(hurt.slot, 11.5, 12.5);
      r.step(1);
    }
    expect(r.hp(fed)).toBeGreaterThan(20 + MAGE.unquiet.feedPerSec * 0.5);
    expect(r.hp(hurt)).toBeLessThan(MAGE.unquiet.hp - MAGE.unquiet.oppositeDrain * 0.5);
  });

  it('when one falls it leaves its emotion behind: a neutral field anyone can cast through', () => {
    const r = lane([EMO.rage, EMO.calm, EMO.hope]);
    const s = r.foe({ family: 'unquiet', ...LANE.target, emo: EMO.grief });
    r.setHp(s, 1);
    r.bolt(LANE.target.x, LANE.target.z);
    expect(r.foes()).toHaveLength(0);
    const store = r.world.store;
    let found = -1;
    for (let i = 0; i < store.count; i++) if (store.arch[i] === MA.field && store.team[i] === TEAM.neutral && (store.state[i]! & 0x0f) === EMO.grief && Math.abs(store.x[i]! - LANE.target.x) < 1.5) found = i;
    expect(found).toBeGreaterThanOrEqual(0);
    // A plain bolt sent through it now carries Grief.
    r.foe({ family: 'beast', x: 18, z: 9.5 });
    r.bolt(18, 9.5);
    expect(r.hud().log.some((l) => l.startsWith('Bolt: Grief'))).toBe(true);
  });
});

describe('demons: only the counter field works', () => {
  const vharok: FoeSpot = { family: 'demon', ...LANE.target, emo: EMO.hope, name: 'Vharok', stone: { x: 2.5, z: 2.5 } };

  it('shrugs off plain casts and every other field', () => {
    const r = lane([EMO.rage, EMO.fear, EMO.hope]);
    const d = r.foe(vharok);
    r.bolt(LANE.target.x, LANE.target.z);
    r.drop(0, LANE.field.x, LANE.field.z);
    r.bolt(LANE.target.x, LANE.target.z);
    expect(r.hp(d)).toBe(MAGE.demon.hp);
    expect(d.slowT + d.fleeT + d.vulnT).toBe(0);
  });

  it('its counter hurts it, and more once its name is read at its stone', () => {
    const r = lane([EMO.rage, EMO.fear, EMO.hope]);
    const d = r.foe(vharok);
    r.drop(2, LANE.field.x, LANE.field.z);
    r.bolt(LANE.target.x, LANE.target.z);
    const first = MAGE.demon.hp - r.hp(d);
    expect(first).toBeCloseTo(MAGE.boltDamage, 3);
    expect(r.hud().foes[0]!.label).toContain('name unknown');
    // Walk to the name stone.
    r.place(r.mage, 2.5, 3.2);
    r.secs(0.1);
    expect(d.named).toBe(true);
    expect(r.hud().foes[0]!.label).toContain('Vharok, bound by Hope');
    r.place(r.mage, LANE.mage.x, LANE.mage.z);
    r.place(d, LANE.target.x, LANE.target.z);
    r.drop(2, LANE.field.x, LANE.field.z);
    const before = r.hp(d);
    r.bolt(LANE.target.x, LANE.target.z);
    expect(before - r.hp(d)).toBeCloseTo(MAGE.boltDamage * MAGE.demon.namedMul, 3);
  });

  it('a demon lord takes nothing while its hidden heart beats', () => {
    const r = lane([EMO.rage, EMO.fear, EMO.hope]);
    const boss = r.foe({ family: 'boss', ...LANE.target, emo: EMO.grief, name: 'Koshar', heart: { x: 21.5, z: 2.5 } });
    // The grave is Grief: cast through it.
    r.place(r.mage, 5.5, 11.5);
    r.place(boss, 14, 11.5);
    r.bolt(14, 11.5);
    expect(r.hp(boss)).toBe(MAGE.boss.hp);
    const heart = r.unit(boss.heart);
    // Hidden until the mage comes near.
    expect(r.world.store.state[heart.slot]! & UNIT.MARK).toBe(0);
    r.place(r.mage, 21.5, 5.5);
    r.step(2);
    expect(r.world.store.state[heart.slot]! & UNIT.MARK).toBeTruthy();
    // Break it (any hit does), then the counter works.
    r.setHp(heart, 1);
    r.bolt(21.5, 2.5);
    expect(boss.heart).toBe(0);
    r.place(r.mage, 5.5, 11.5);
    r.place(boss, 14, 11.5);
    r.step(1);
    r.bolt(14, 11.5);
    expect(r.hp(boss)).toBeLessThan(MAGE.boss.hp);
  });
});

describe('dark sorcerers: their own fields, taken with Envy, spells sent back', () => {
  it('lays its fields under its target and casts through them', () => {
    const r = lane([EMO.rage, EMO.envy, EMO.hope]);
    const s = r.foe({ family: 'sorcerer', x: 15, z: 9.5, fields: [EMO.rage, EMO.grief, EMO.fear] }, false);
    s.fieldT = 0;
    r.step(1);
    expect(s.fieldIds).toHaveLength(1);
    const f = r.world.store.get(s.fieldIds[0]!)!;
    expect(Math.hypot(r.world.store.x[f.slot]! - LANE.mage.x, r.world.store.z[f.slot]! - LANE.mage.z)).toBeLessThan(0.5);
    // Its next bolt crosses that Rage field on the way in.
    let carried = false;
    for (let i = 0; i < 60 * 4 && !carried; i++) {
      r.hold();
      r.step(1);
      const st = r.world.store;
      for (let k = 0; k < st.count; k++) if (st.arch[k] === MA.bolt && st.team[k] === TEAM.enemies && (st.cold[k] as unknown as { emo: number }).emo === EMO.rage) carried = true;
    }
    expect(carried).toBe(true);
  });

  it('an Envy field dropped on its field takes it', () => {
    const r = lane([EMO.rage, EMO.envy, EMO.hope]);
    const s = r.foe({ family: 'sorcerer', x: 15, z: 9.5, fields: [EMO.grief, EMO.rage, EMO.fear] });
    s.fieldT = 0;
    r.step(1);
    const id = s.fieldIds[0]!;
    r.place(r.mage, 5, 9.5);
    r.drop(1, LANE.mage.x, LANE.mage.z);
    expect(r.world.store.team[r.world.store.slot(id)]).toBe(TEAM.players);
    expect(s.fieldIds).toHaveLength(0);
  });

  it('a bolt carrying Envy takes the fields it passes through', () => {
    const r = lane([EMO.rage, EMO.envy, EMO.hope]);
    const s = r.foe({ family: 'sorcerer', x: 16, z: 9.5, fields: [EMO.grief, EMO.rage, EMO.fear] });
    s.fieldT = 0;
    r.place(r.mage, 12, 9.5);
    r.step(1);
    const id = s.fieldIds[0]!;
    r.place(r.mage, 4.5, 9.5);
    r.drop(1, 7, 9.5);
    expect(r.world.store.team[r.world.store.slot(id)]).toBe(TEAM.enemies);
    r.bolt(16, 9.5);
    expect(r.world.store.team[r.world.store.slot(id)]).toBe(TEAM.players);
  });

  it('a staff hit sends an enemy spell back as its opposite (the Loom reversal)', () => {
    const r = lane([EMO.rage, EMO.fear, EMO.hope]);
    // A Rage spirit's bolt carries Rage; sent back it is Calm, the spirit's opposite.
    const s = r.foe({ family: 'unquiet', x: 15, z: 9.5, emo: EMO.rage });
    s.attackT = 0;
    r.send('aim', { x: 15, z: 9.5 });
    r.step(1);
    const store = r.world.store;
    const enemyBolt = () => {
      for (let k = 0; k < store.count; k++) if (store.arch[k] === MA.bolt) return k;
      return -1;
    };
    let swung = false;
    for (let i = 0; i < 90 && !swung; i++) {
      const k = enemyBolt();
      if (k >= 0 && Math.hypot(store.x[k]! - store.x[r.mage.slot]!, store.z[k]! - store.z[r.mage.slot]!) < 1.4) {
        r.send('staff', {});
        swung = true;
      }
      r.step(1);
    }
    expect(swung).toBe(true);
    const k = enemyBolt();
    expect(k).toBeGreaterThanOrEqual(0);
    expect(store.team[k]).toBe(TEAM.players);
    expect((store.cold[k] as unknown as { emo: number }).emo).toBe(EMO.calm);
    s.attackT = 1e9;
    const before = r.hp(s);
    r.secs(1);
    expect(before - r.hp(s)).toBeCloseTo(MAGE.boltDamage * MAGE.unquiet.oppositeMul, 3);
  });
});

describe('witch hunters: erase fields, resist magic, fight everyone', () => {
  it('erase fields near them, but not a world object field', () => {
    const r = lane([EMO.rage, EMO.fear, EMO.hope]);
    r.drop(0, LANE.field.x, LANE.field.z);
    expect(r.fieldsOf(TEAM.players)).toBe(1);
    r.foe({ family: 'hunter', x: 12, z: 9.5 });
    r.step(2);
    expect(r.fieldsOf(TEAM.players)).toBe(0);
    // Standing on the grave leaves it be.
    const h = r.foes()[0]!;
    for (let i = 0; i < 30; i++) {
      r.world.store.teleport(h.slot, 9.5, 11.5);
      r.step(1);
    }
    let grave = 0;
    for (let i = 0; i < r.world.store.count; i++) if (r.world.store.arch[i] === MA.field && r.world.store.team[i] === TEAM.neutral) grave++;
    expect(grave).toBe(1);
  });

  it('take a share of anything with an emotion and none of its effects; plain casts land in full', () => {
    const r = lane([EMO.rage, EMO.grief, EMO.hope]);
    r.drop(1, LANE.field.x, LANE.field.z);
    const h = r.foe({ family: 'hunter', x: 16.5, z: 9.5 });
    r.bolt(16.5, 9.5, 0.4);
    let n = 0;
    while (r.hp(h) === MAGE.hunter.hp && n++ < 30) r.step(1);
    expect(MAGE.hunter.hp - r.hp(h)).toBeCloseTo(MAGE.boltDamage * MAGE.hunter.resist, 3);
    expect(h.slowT).toBe(0);
    expect(h.drainT).toBe(0);
    // Plain: the hunter has erased the Grief field by now, or the lane is clear of it.
    r.secs(MAGE.fieldLife);
    const before = r.hp(h);
    r.place(h, LANE.target.x, LANE.target.z);
    r.place(r.mage, LANE.mage.x, LANE.mage.z);
    r.bolt(LANE.target.x, LANE.target.z, 0.5);
    expect(before - r.hp(h)).toBeCloseTo(MAGE.boltDamage, 3);
  });

  it('fight the other families, and they fight back', () => {
    const r = lane([EMO.rage, EMO.fear, EMO.hope]);
    r.place(r.mage, 2.5, 2.5);
    const h = r.foe({ family: 'hunter', x: 14, z: 9.5 }, false);
    const b = r.foe({ family: 'beast', x: 15, z: 9.5 }, false);
    r.step(1);
    expect(h.target).toBe(b.id);
    expect(b.target).toBe(h.id);
    r.secs(2);
    expect(r.hp(b)).toBeLessThan(MAGE.beast.hp);
    expect(r.hp(h)).toBeLessThan(MAGE.hunter.hp);
  });
});

describe('families: a fight in each set runs clean', () => {
  it('every set fights for 30 s: positions stay finite and inside the arena', () => {
    const map = arenaTilemap();
    for (const set of ENEMY_SETS) {
      const r = new Rig([EMO.rage, EMO.envy, EMO.calm]);
      r.send('casterFields', { on: true });
      r.world.state.casterBolt = 1;
      r.send('spawn', { set });
      for (let t = 0; t < 60 * 30; t++) {
        if (t % 30 === 0) r.send('cast', { shape: t % 120 === 0 ? 'orb' : 'bolt', x: 18, z: 8.5 });
        if (t % 200 === 7) r.send('drop', { slot: (t / 200) % 3 | 0, x: 10, z: 8.5 });
        if (t % 50 === 3) r.send('staff', {});
        r.step(1);
      }
      const s = r.world.store;
      for (let i = 0; i < s.count; i++) {
        expect(Number.isFinite(s.x[i]!) && Number.isFinite(s.z[i]!), `${set}: entity ${i} at ${s.x[i]},${s.z[i]}`).toBe(true);
        if (s.arch[i] === MA.bolt || s.arch[i] === MA.orb || s.arch[i] === MA.weapon) continue;
        expect(s.x[i]! > 0 && s.x[i]! < map.width && s.z[i]! > 0 && s.z[i]! < map.height, `${set}: entity ${i} inside`).toBe(true);
      }
      expect(Number.isFinite(r.hp(r.mage))).toBe(true);
    }
  });
});

describe('families: determinism', () => {
  function play(seed: number): number[] {
    const r = new Rig([EMO.rage, EMO.envy, EMO.calm], seed);
    r.send('spawn', { set: 'mix' });
    const out: number[] = [];
    for (let t = 0; t < 600; t++) {
      if (t % 40 === 5) r.send('cast', { shape: t % 80 === 5 ? 'bolt' : 'orb', x: 18, z: 8 });
      if (t % 90 === 10) r.send('drop', { slot: (t / 90) % 3 | 0, x: 9, z: 8 });
      if (t === 200) r.send('move', { x: 0.6, z: 0.4 });
      if (t === 260) r.send('staff', {});
      r.step(1);
      if (t % 60 === 0) out.push(r.world.hash());
    }
    return out;
  }

  it('the same commands give the same world with every family in it', () => {
    expect(play(3)).toEqual(play(3));
  });
});
