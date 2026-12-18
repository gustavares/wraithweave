/**
 * The mage test's simulation: one mage in a training arena with an ally
 * dummy, three enemy dummies, an enemy caster and a grave. Fields, the seven
 * finishers, plain casts, Arm weapons and the standing effects of every
 * field, as decided on the "Mage game so far" page (dates in config.ts).
 *
 * Pure (gravemind rules): no Three, no DOM, no Math.random, no module-level
 * mutable state; every number comes from MAGE. Input arrives only as
 * commands; the client sees the store, the fx events and the published HUD.
 */
import {
  Flags,
  World,
  resolveCircleVsTilemap,
  type Command,
  type EntityBase,
  type Tilemap,
  type Vec2,
  type WorldFactory
} from 'gravemind/core';
import { ARENA_SPOTS, arenaTilemap } from './arena.js';
import {
  DEFAULT_LOADOUT,
  EMO,
  EMOTION_COLOR,
  EMOTION_LABEL,
  FIELD_EMOTIONS,
  MAGE,
  MAGE_ARCHETYPES,
  MAGE_VERSION,
  MA,
  TEAM,
  UNIT,
  type Emotion,
  type Finisher
} from './config.js';

/* ================================================================= types */

export type CastShape = 'bolt' | 'orb' | 'wall' | 'zone' | 'arm';

export type MageCommand =
  | Command<'move', { x: number; z: number }>
  | Command<'aim', { x: number; z: number }>
  | Command<'cast', { shape: CastShape; x: number; z: number }>
  | Command<'drop', { slot: number; x: number; z: number }>
  | Command<'dodge', { x: number; z: number }>
  | Command<'staff', Record<string, never>>
  | Command<'throw', { x: number; z: number }>
  | Command<'loadout', { fields: Emotion[] }>
  | Command<'casterFields', { on: boolean }>;

type Role = 'mage' | 'ally' | 'dummy' | 'caster';

interface Weapon {
  emo: Emotion;
  hits: number;
  t: number;
}

/** A body that can be hit: the mage, the ally, the dummies, the caster. */
export interface Unit extends EntityBase {
  kind: 'unit';
  role: Role;
  homeX: number;
  homeZ: number;
  /* buffs (Envy steals these, in this order) */
  ward: number;
  shield: number;
  shieldT: number;
  empower: boolean;
  /* debuffs (Calm clears these) */
  slowT: number;
  slowAmt: number;
  drainT: number;
  drainDps: number;
  fleeT: number;
  fleeX: number;
  fleeZ: number;
  vulnT: number;
  /** The next staff or weapon hit slows (dodge through Grief). */
  griefPrimed: boolean;
  /* motion */
  knockVx: number;
  knockVz: number;
  knockT: number;
  dodgeT: number;
  dodgeVx: number;
  dodgeVz: number;
  /* standing effects, recomputed every tick */
  outMul: number;
  inMul: number;
  knockMul: number;
  slowImmune: boolean;
  noHeal: boolean;
  buffSafe: boolean;
  envyT: number;
  /* life */
  lastHurt: number;
  downedT: number;
  arm: Weapon | null;
  swingT: number;
  hitFlash: number;
  swingFlash: number;
  /** Damage dealt this second, for the dummies' floating total. */
  timer: number;
}

/** A field: a team's emotion on the ground (the grave's is neutral and permanent). */
export interface Field extends EntityBase {
  kind: 'field';
  emo: Emotion;
  owner: number;
  life: number;
  big: boolean;
  permanent: boolean;
}

interface Shot extends EntityBase {
  kind: 'shot';
  shape: 'bolt' | 'orb' | 'weapon';
  owner: number;
  vx: number;
  vz: number;
  left: number;
  /** The field it carries (first crossed) and how it lands (second). */
  emo: Emotion;
  land: Emotion;
  crossed: number[];
  mul: number;
  /** For a thrown weapon: which weapon. */
  weapon: Emotion;
}

interface WallE extends EntityBase {
  kind: 'wall';
  emo: Emotion;
  owner: number;
  life: number;
  pulse: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Unit normal pointing to the caster's side. */
  nx: number;
  nz: number;
  mul: number;
}

interface ZoneE extends EntityBase {
  kind: 'zone';
  /** Plain zone: ghost. A Grief landing's puddle: what it carried. */
  emo: Emotion;
  owner: number;
  life: number;
  pulse: number;
  radius: number;
  damage: number;
  share: number;
}

export interface MageHud {
  version: string;
  hp: number;
  maxHp: number;
  shield: number;
  downed: boolean;
  loadout: Emotion[];
  /** Seconds until the next cast (recovery) and dodge. */
  recover: number;
  recoverMax: number;
  dodge: number;
  /** Your live fields, oldest first: emotion and seconds left. */
  fields: { emo: Emotion; left: number }[];
  arm: { emo: Emotion; name: string; hits: number; t: number } | null;
  allyArm: { emo: Emotion; name: string; hits: number; t: number } | null;
  standing: string[];
  buffs: string[];
  /** The last few casts, newest first, e.g. "Bolt: Grief, lands Hope". */
  log: string[];
  casterFields: boolean;
  /** Times each combo was cast this session. */
  counts: Record<string, number>;
}

export interface MageState {
  map: Tilemap;
  scratch: Vec2;
  loadout: Emotion[];
  mage: number;
  ally: number;
  caster: number;
  dummies: number[];
  units: number[];
  /** Field ids per owner, oldest first (the cap of three). */
  ownFields: number[];
  casterOwnFields: number[];
  moveX: number;
  moveZ: number;
  aimX: number;
  aimZ: number;
  recover: number;
  recoverMax: number;
  dodgeCd: number;
  dropCd: number;
  casterBolt: number;
  casterField: number;
  casterCycle: number;
  casterFields: boolean;
  wardT: number;
  log: string[];
  counts: Record<string, number>;
  hudT: number;
}

export type MageWorld = World<MageState, MageCommand>;

const isUnit = (e: EntityBase | undefined): e is Unit => !!e && (e as Unit).kind === 'unit';

/* ================================================================ setup */

function newUnit(role: Role, x: number, z: number): Omit<Unit, keyof EntityBase> {
  return {
    kind: 'unit',
    role,
    homeX: x,
    homeZ: z,
    ward: 0,
    shield: 0,
    shieldT: 0,
    empower: false,
    slowT: 0,
    slowAmt: 0,
    drainT: 0,
    drainDps: 0,
    fleeT: 0,
    fleeX: 0,
    fleeZ: 0,
    vulnT: 0,
    griefPrimed: false,
    knockVx: 0,
    knockVz: 0,
    knockT: 0,
    dodgeT: 0,
    dodgeVx: 0,
    dodgeVz: 0,
    outMul: 1,
    inMul: 1,
    knockMul: 1,
    slowImmune: false,
    noHeal: false,
    buffSafe: false,
    envyT: 0,
    lastHurt: -99,
    downedT: 0,
    arm: null,
    swingT: 0,
    hitFlash: 0,
    swingFlash: 0,
    timer: 0
  };
}

export function createMageWorld(seed: number, loadout: readonly Emotion[] = DEFAULT_LOADOUT): MageWorld {
  const map = arenaTilemap();
  const state: MageState = {
    map,
    scratch: { x: 0, z: 0 },
    loadout: [...loadout],
    mage: 0,
    ally: 0,
    caster: 0,
    dummies: [],
    units: [],
    ownFields: [],
    casterOwnFields: [],
    moveX: 0,
    moveZ: 0,
    aimX: ARENA_SPOTS.mage.x + 3,
    aimZ: ARENA_SPOTS.mage.z,
    recover: 0,
    recoverMax: 1,
    dodgeCd: 0,
    dropCd: 0,
    casterBolt: MAGE.casterBoltEvery,
    casterField: MAGE.casterFieldEvery,
    casterCycle: 0,
    casterFields: true,
    wardT: 0,
    log: [],
    counts: {},
    hudT: 0
  };
  const world: MageWorld = new World<MageState, MageCommand>({ seed, archetypes: MAGE_ARCHETYPES, state, capacity: 256 });
  const add = (arch: 'mage' | 'ally' | 'dummy' | 'caster', role: Role, x: number, z: number, team: number, hp: number, r: number, startHp = hp) => {
    const u = world.spawn<Unit>(arch, x, z, { team, hp: startHp, maxHp: hp, radius: r, cold: newUnit(role, x, z) });
    state.units.push(u.id);
    return u.id;
  };
  const s = ARENA_SPOTS;
  state.mage = add('mage', 'mage', s.mage.x, s.mage.z, TEAM.players, MAGE.mageHp, MAGE.mageRadius);
  state.ally = add('ally', 'ally', s.ally.x, s.ally.z, TEAM.players, MAGE.allyHp, MAGE.allyRadius, MAGE.allyStartHp);
  for (const d of s.dummies) state.dummies.push(add('dummy', 'dummy', d.x, d.z, TEAM.enemies, MAGE.dummyHp, MAGE.dummyRadius));
  state.caster = add('caster', 'caster', s.caster.x, s.caster.z, TEAM.enemies, MAGE.dummyHp, MAGE.dummyRadius);
  // Everyone faces into the room.
  world.store.yaw[world.store.slot(state.mage)] = Math.PI / 2;
  for (const id of [...state.dummies, state.caster]) world.store.yaw[world.store.slot(id)] = -Math.PI / 2;
  // The grave: a world object with a permanent neutral field (anyone's casts cross it).
  world.spawn('grave', s.grave.x, s.grave.z, { team: TEAM.neutral, radius: 0.5, flags: Flags.IMMOVABLE });
  world.spawn<Field>('field', s.grave.x, s.grave.z, {
    team: TEAM.neutral,
    state: MAGE.graveEmotion,
    radius: MAGE.graveRadius,
    hp: 1,
    maxHp: 1,
    cold: { kind: 'field', emo: MAGE.graveEmotion, owner: 0, life: Infinity, big: false, permanent: true }
  });
  giveWards(world);
  publishHud(world);
  return world;
}

export const MageFactory: WorldFactory<MageWorld> = {
  create: (seed) => createMageWorld(seed),
  step: stepMage
};

/* ================================================================ helpers */

function unit(world: MageWorld, id: number): Unit | undefined {
  const e = world.store.get(id);
  return isUnit(e) ? e : undefined;
}

function ux(world: MageWorld, u: Unit): number {
  return world.store.x[u.slot]!;
}
function uz(world: MageWorld, u: Unit): number {
  return world.store.z[u.slot]!;
}
function teamOf(world: MageWorld, e: EntityBase): number {
  return world.store.team[e.slot]!;
}

/** Fields of this emotion's owner team or neutral, under a point (the topmost: the newest wins). */
function fieldAt(world: MageWorld, x: number, z: number, team: number): Field | undefined {
  const st = world.store;
  let best: Field | undefined;
  for (let i = 0; i < st.count; i++) {
    if (st.arch[i] !== MA.field) continue;
    const t = st.team[i]!;
    if (t !== team && t !== TEAM.neutral) continue;
    const dx = st.x[i]! - x;
    const dz = st.z[i]! - z;
    const r = st.radius[i]!;
    if (dx * dx + dz * dz > r * r) continue;
    const f = st.cold[i] as Field;
    if (!best || f.id > best.id) best = f;
  }
  return best;
}

/** Fields a segment crosses, in the order it reaches them (own team and neutral only). */
function fieldsOnPath(world: MageWorld, x0: number, z0: number, x1: number, z1: number, team: number): Field[] {
  const st = world.store;
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len2 = dx * dx + dz * dz || 1;
  const hits: { f: Field; t: number }[] = [];
  for (let i = 0; i < st.count; i++) {
    if (st.arch[i] !== MA.field) continue;
    const t = st.team[i]!;
    if (t !== team && t !== TEAM.neutral) continue;
    const cx = st.x[i]!;
    const cz = st.z[i]!;
    const r = st.radius[i]!;
    // Entry point of the segment into the circle (first t with distance <= r).
    const fx = x0 - cx;
    const fz = z0 - cz;
    const b = 2 * (fx * dx + fz * dz);
    const c = fx * fx + fz * fz - r * r;
    const disc = b * b - 4 * len2 * c;
    if (disc < 0) continue;
    const sq = Math.sqrt(disc);
    const tIn = (-b - sq) / (2 * len2);
    const tOut = (-b + sq) / (2 * len2);
    if (tOut < 0 || tIn > 1) continue;
    hits.push({ f: st.cold[i] as Field, t: Math.max(0, tIn) });
  }
  hits.sort((a, b) => a.t - b.t || a.f.id - b.f.id);
  return hits.map((h) => h.f);
}

function clampToRange(x0: number, z0: number, x: number, z: number, range: number, out: Vec2): Vec2 {
  const dx = x - x0;
  const dz = z - z0;
  const d = Math.hypot(dx, dz);
  if (d <= range) {
    out.x = x;
    out.z = z;
  } else {
    out.x = x0 + (dx / d) * range;
    out.z = z0 + (dz / d) * range;
  }
  return out;
}

function label(e: Emotion): string {
  return EMOTION_LABEL[e];
}

const SHAPE_LABEL: Record<Finisher, string> = {
  bolt: 'Bolt',
  orb: 'Orb',
  wall: 'Wall',
  zone: 'Zone',
  arm: 'Arm',
  dodge: 'Dodge',
  staff: 'Staff hit'
};

function logCast(world: MageWorld, team: number, shape: Finisher, emo: Emotion, land: Emotion = EMO.none, extra = ''): void {
  if (team !== TEAM.players) return;
  const st = world.state;
  let text = `${SHAPE_LABEL[shape]}: ${emo === EMO.none ? 'plain' : label(emo)}`;
  if (land !== EMO.none) text += `, lands ${label(land)}`;
  if (extra) text += ` (${extra})`;
  st.log.unshift(text);
  if (st.log.length > 6) st.log.length = 6;
  const key = `${shape}:${label(emo)}${land !== EMO.none ? '>' + label(land) : ''}`;
  st.counts[key] = (st.counts[key] ?? 0) + 1;
  world.emit({ kind: 'custom', type: 'cast', data: { shape, emo, land } });
}

function emoColor(e: Emotion): number {
  return EMOTION_COLOR[e] ?? 0xffffff;
}

/* ============================================================ combat core */

function hurt(world: MageWorld, target: Unit, amount: number, srcTeam: number, attacker?: Unit, quiet = false): number {
  const st = world.store;
  const ts = target.slot;
  if (st.team[ts] === srcTeam) return 0;
  if (target.dodgeT > 0 || target.downedT > 0) return 0;
  let dmg = amount * (attacker ? attacker.outMul : 1) * target.inMul;
  if (target.vulnT > 0) dmg *= MAGE.vulnerableIn;
  if (target.ward > 0) dmg *= 1 - MAGE.wardReduce;
  if (target.shield > 0) {
    const absorbed = Math.min(target.shield, dmg);
    target.shield -= absorbed;
    dmg -= absorbed;
  }
  if (dmg <= 0) {
    if (!quiet) world.emit({ kind: 'text', x: st.x[ts]!, z: st.z[ts]!, text: 'blocked', color: 0xffd86b });
    return 0;
  }
  st.hp[ts] = st.hp[ts]! - dmg;
  target.lastHurt = world.time;
  target.hitFlash = 0.12;
  if (!quiet) world.emit({ kind: 'text', x: st.x[ts]!, z: st.z[ts]!, text: String(Math.round(dmg)), color: 0xffe2c0 });
  if (st.hp[ts]! <= 0) down(world, target);
  return dmg;
}

function down(world: MageWorld, u: Unit): void {
  const st = world.store;
  const s = u.slot;
  if (u.role === 'mage') {
    st.hp[s] = 0;
    u.downedT = MAGE.downedTime;
    u.arm = null;
    world.emit({ kind: 'burst', x: st.x[s]!, z: st.z[s]!, color: 0x9aa4b8, count: 30, speed: 4 });
    return;
  }
  if (u.role === 'ally') {
    st.hp[s] = 1;
    return;
  }
  // Training dummies never die: they break and stand back up whole.
  world.emit({ kind: 'burst', x: st.x[s]!, z: st.z[s]!, color: 0xffffff, count: 24, speed: 5 });
  world.emit({ kind: 'text', x: st.x[s]!, z: st.z[s]!, text: 'broken', color: 0xffffff });
  st.hp[s] = st.maxHp[s]!;
}

function heal(world: MageWorld, u: Unit, amount: number, quiet = false): void {
  const st = world.store;
  const s = u.slot;
  if (u.downedT > 0) return;
  if (u.noHeal) {
    if (!quiet) world.emit({ kind: 'text', x: st.x[s]!, z: st.z[s]!, text: 'no healing', color: 0xffd86b });
    return;
  }
  const before = st.hp[s]!;
  st.hp[s] = Math.min(st.maxHp[s]!, before + amount);
  const got = st.hp[s]! - before;
  if (got >= 1 && !quiet) world.emit({ kind: 'text', x: st.x[s]!, z: st.z[s]!, text: `+${Math.round(got)}`, color: 0x8dff8a });
}

function addShield(u: Unit, amount: number, cap = Infinity): void {
  u.shield = Math.min(Math.max(cap, u.shield), u.shield + amount);
  u.shieldT = MAGE.shieldLife;
}

function knock(world: MageWorld, u: Unit, fromX: number, fromZ: number, distance: number): void {
  const st = world.store;
  if (u.role === 'caster') distance *= 0.5;
  let dx = st.x[u.slot]! - fromX;
  let dz = st.z[u.slot]! - fromZ;
  const d = Math.hypot(dx, dz);
  if (d < 1e-4) {
    dx = 1;
    dz = 0;
  } else {
    dx /= d;
    dz /= d;
  }
  const dist = distance * u.knockMul;
  u.knockVx = (dx * dist) / MAGE.knockTime;
  u.knockVz = (dz * dist) / MAGE.knockTime;
  u.knockT = MAGE.knockTime;
}

function slow(u: Unit, amt: number, t: number): void {
  if (u.slowImmune) return;
  u.slowAmt = Math.max(u.slowAmt, amt);
  u.slowT = Math.max(u.slowT, t);
}

function drain(u: Unit, dps: number, t: number): void {
  u.drainDps = Math.max(u.drainDps, dps);
  u.drainT = Math.max(u.drainT, t);
}

function clearDebuffs(u: Unit): boolean {
  const had = u.slowT > 0 || u.drainT > 0 || u.fleeT > 0 || u.vulnT > 0;
  u.slowT = u.drainT = u.fleeT = u.vulnT = 0;
  return had;
}

function clearBuffs(u: Unit): boolean {
  const had = u.ward > 0 || u.shield > 0 || u.empower;
  u.ward = 0;
  u.shield = 0;
  u.empower = false;
  return had;
}

/** Envy: take one buff from `from` and give it to `to` (ward, then shield, then empower). */
function stealBuff(world: MageWorld, from: Unit, to: Unit | undefined): boolean {
  if (from.buffSafe) return false;
  const st = world.store;
  let what = '';
  if (from.ward > 0) {
    const t = from.ward;
    from.ward = 0;
    if (to) to.ward = Math.max(to.ward, t);
    what = 'ward';
  } else if (from.shield > 0) {
    const a = from.shield;
    from.shield = 0;
    if (to) addShield(to, a);
    what = 'shield';
  } else if (from.empower) {
    from.empower = false;
    if (to) to.empower = true;
    what = 'empower';
  } else return false;
  world.emit({ kind: 'text', x: st.x[from.slot]!, z: st.z[from.slot]!, text: `stolen: ${what}`, color: emoColor(EMO.envy) });
  if (to) world.emit({ kind: 'custom', type: 'steal', data: { from: from.id, to: to.id } });
  return true;
}

function enemiesNear(world: MageWorld, x: number, z: number, r: number, team: number): Unit[] {
  const out: Unit[] = [];
  for (const id of world.state.units) {
    const u = unit(world, id);
    if (!u || teamOf(world, u) === team) continue;
    const s = u.slot;
    const dx = world.store.x[s]! - x;
    const dz = world.store.z[s]! - z;
    const rr = r + world.store.radius[s]!;
    if (dx * dx + dz * dz <= rr * rr) out.push(u);
  }
  return out;
}

function alliesNear(world: MageWorld, x: number, z: number, r: number, team: number): Unit[] {
  const out: Unit[] = [];
  for (const id of world.state.units) {
    const u = unit(world, id);
    if (!u || teamOf(world, u) !== team) continue;
    const s = u.slot;
    const dx = world.store.x[s]! - x;
    const dz = world.store.z[s]! - z;
    const rr = r + world.store.radius[s]!;
    if (dx * dx + dz * dz <= rr * rr) out.push(u);
  }
  return out;
}

/**
 * What a carried emotion does to one body it reaches (bolt, orb burst, thrown
 * weapon, a puddle's pulse). `power` scales damage, `dur` scales durations.
 * Returns damage dealt.
 */
function applyCarried(
  world: MageWorld,
  emo: Emotion,
  target: Unit,
  team: number,
  owner: Unit | undefined,
  base: number,
  fromX: number,
  fromZ: number,
  power: number,
  dur: number
): number {
  const ally = teamOf(world, target) === team;
  if (ally) {
    if (emo === EMO.hope) {
      heal(world, target, MAGE.hopeHealHit * power);
      addShield(target, MAGE.hopeShieldHit * power);
    } else if (emo === EMO.calm) {
      if (clearDebuffs(target)) world.emit({ kind: 'text', x: world.store.x[target.slot]!, z: world.store.z[target.slot]!, text: 'cleansed', color: emoColor(EMO.calm) });
    }
    return 0;
  }
  let dmg = base * power;
  if (emo === EMO.rage) {
    dmg *= MAGE.rageMul;
    target.vulnT = Math.max(target.vulnT, MAGE.vulnerableTime * dur);
  }
  const dealt = hurt(world, target, dmg, team, owner);
  switch (emo) {
    case EMO.fear:
      knock(world, target, fromX, fromZ, MAGE.fearKnock * power);
      target.fleeT = Math.max(target.fleeT, MAGE.fearFlee * dur);
      target.fleeX = fromX;
      target.fleeZ = fromZ;
      break;
    case EMO.grief:
      slow(target, MAGE.griefSlowHit, MAGE.griefSlowTime * dur);
      drain(target, MAGE.griefDrainHit * power, MAGE.griefDrainTime * dur);
      break;
    case EMO.envy:
      stealBuff(world, target, owner);
      break;
    case EMO.calm:
      if (clearBuffs(target)) world.emit({ kind: 'text', x: world.store.x[target.slot]!, z: world.store.z[target.slot]!, text: 'buffs cleared', color: emoColor(EMO.calm) });
      break;
  }
  return dealt;
}

/* ================================================================ casting */

function takeEmpower(u: Unit): number {
  if (!u.empower) return 1;
  u.empower = false;
  return MAGE.empowerMul;
}

function startRecovery(world: MageWorld, u: Unit, shape: keyof typeof MAGE.recovery, crossed: boolean, extra = 1): void {
  if (u.role !== 'mage') return;
  const st = world.state;
  st.recover = MAGE.recovery[shape] * (crossed ? MAGE.crossedRecovery : 1) * extra;
  st.recoverMax = st.recover;
}

function fireShot(world: MageWorld, caster: Unit, shape: 'bolt' | 'orb', tx: number, tz: number): void {
  const store = world.store;
  const team = teamOf(world, caster);
  const x = store.x[caster.slot]!;
  const z = store.z[caster.slot]!;
  let dx = tx - x;
  let dz = tz - z;
  const d = Math.hypot(dx, dz) || 1;
  dx /= d;
  dz /= d;
  const speed = shape === 'bolt' ? MAGE.boltSpeed : MAGE.orbSpeed;
  const range = shape === 'bolt' ? MAGE.boltRange : MAGE.orbRange;
  const r = shape === 'bolt' ? MAGE.boltRadius : MAGE.orbRadius;
  const sx = x + dx * (caster.role === 'caster' ? 0.6 : 0.5);
  const sz = z + dz * (caster.role === 'caster' ? 0.6 : 0.5);
  // Recovery is chosen at the cast: does the path ahead cross a field it can carry?
  const crossed = fieldsOnPath(world, x, z, x + dx * range, z + dz * range, team).length > 0;
  world.spawn<Shot>(shape, sx, sz, {
    team,
    radius: r,
    yaw: Math.atan2(dx, dz),
    flags: Flags.PROJECTILE | Flags.NO_SEPARATE,
    cold: { kind: 'shot', shape, owner: caster.id, vx: dx * speed, vz: dz * speed, left: range, emo: EMO.none, land: EMO.none, crossed: [], mul: takeEmpower(caster), weapon: EMO.none }
  });
  store.yaw[caster.slot] = Math.atan2(dx, dz);
  startRecovery(world, caster, shape, crossed);
}

function castWall(world: MageWorld, u: Unit, tx: number, tz: number): void {
  const store = world.store;
  const team = teamOf(world, u);
  const x = store.x[u.slot]!;
  const z = store.z[u.slot]!;
  const p = clampToRange(x, z, tx, tz, MAGE.wallRange, world.state.scratch);
  const cx = p.x;
  const cz = p.z;
  let dx = cx - x;
  let dz = cz - z;
  const d = Math.hypot(dx, dz);
  if (d < 0.3) {
    dx = Math.sin(store.yaw[u.slot]!);
    dz = Math.cos(store.yaw[u.slot]!);
  } else {
    dx /= d;
    dz /= d;
  }
  const f = fieldAt(world, cx, cz, team);
  const emo = f ? f.emo : EMO.none;
  // Across the aim: the wall's direction is the aim turned a quarter.
  const half = MAGE.wallLength / 2;
  const wx = -dz;
  const wz = dx;
  world.spawn<WallE>('wall', cx, cz, {
    team,
    state: emo,
    radius: half,
    yaw: Math.atan2(wx, wz),
    hp: MAGE.wallLife,
    maxHp: MAGE.wallLife,
    flags: Flags.IMMOVABLE | Flags.NO_SEPARATE,
    cold: {
      kind: 'wall',
      emo,
      owner: u.id,
      life: MAGE.wallLife,
      pulse: 0,
      ax: cx - wx * half,
      az: cz - wz * half,
      bx: cx + wx * half,
      bz: cz + wz * half,
      nx: -dx,
      nz: -dz,
      mul: takeEmpower(u)
    }
  });
  store.yaw[u.slot] = Math.atan2(dx, dz);
  logCast(world, team, 'wall', emo);
  startRecovery(world, u, 'wall', emo !== EMO.none);
}

function castZone(world: MageWorld, u: Unit, tx: number, tz: number): void {
  const store = world.store;
  const team = teamOf(world, u);
  const x = store.x[u.slot]!;
  const z = store.z[u.slot]!;
  const p = clampToRange(x, z, tx, tz, MAGE.zoneRange, world.state.scratch);
  const f = fieldAt(world, p.x, p.z, team);
  const mul = takeEmpower(u);
  if (f) {
    // A zone on a field: a bigger, longer field of the same emotion, in your colour.
    world.spawn<Field>('field', p.x, p.z, {
      team,
      state: f.emo | 0x10,
      radius: MAGE.bigFieldRadius,
      hp: MAGE.bigFieldLife,
      maxHp: MAGE.bigFieldLife,
      flags: Flags.IMMOVABLE | Flags.NO_SEPARATE,
      cold: { kind: 'field', emo: f.emo, owner: u.id, life: MAGE.bigFieldLife, big: true, permanent: false }
    });
    world.emit({ kind: 'burst', x: p.x, z: p.z, color: emoColor(f.emo), count: 30, speed: 3 });
  } else {
    world.spawn<ZoneE>('zone', p.x, p.z, {
      team,
      state: EMO.none,
      radius: MAGE.zoneRadius,
      hp: MAGE.zoneLife,
      maxHp: MAGE.zoneLife,
      flags: Flags.IMMOVABLE | Flags.NO_SEPARATE,
      cold: { kind: 'zone', emo: EMO.none, owner: u.id, life: MAGE.zoneLife, pulse: 0, radius: MAGE.zoneRadius, damage: MAGE.zoneDamage * mul, share: 1 }
    });
  }
  logCast(world, team, 'zone', f ? f.emo : EMO.none);
  startRecovery(world, u, 'zone', !!f);
}

function weaponInfo(emo: Emotion) {
  return MAGE.weapons[emo]!;
}

function castArm(world: MageWorld, u: Unit, tx: number, tz: number): void {
  const store = world.store;
  const team = teamOf(world, u);
  const p = clampToRange(store.x[u.slot]!, store.z[u.slot]!, tx, tz, MAGE.armRange, world.state.scratch);
  const f = fieldAt(world, p.x, p.z, team);
  const emo = f ? f.emo : EMO.none;
  u.arm = { emo, hits: MAGE.armHits, t: MAGE.armLife };
  world.emit({ kind: 'burst', x: p.x, z: p.z, color: emoColor(emo), count: 16, speed: 2 });
  logCast(world, team, 'arm', emo, EMO.none, weaponInfo(emo).name);
  startRecovery(world, u, 'arm', !!f);
}

/** Staff hit, or a swing of the Arm weapon in hand. */
function swing(world: MageWorld, u: Unit): void {
  const store = world.store;
  const team = teamOf(world, u);
  const x = store.x[u.slot]!;
  const z = store.z[u.slot]!;
  const yaw = store.yaw[u.slot]!;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const arm = u.arm;
  const stand = arm ? undefined : fieldAt(world, x, z, team);
  const emo = arm ? arm.emo : stand ? stand.emo : EMO.none;
  const info = arm ? weaponInfo(arm.emo) : null;
  let damage = info ? info.damage : MAGE.staffDamage;
  const reach = info ? info.reach : MAGE.staffReach;
  const last = !!arm && arm.hits <= 1;
  if (last) damage *= MAGE.armStrong;
  if (!arm && emo === EMO.rage) damage *= MAGE.rageMul;
  damage *= takeEmpower(u);
  const primed = u.griefPrimed;
  u.griefPrimed = false;
  let hitAny = false;
  for (const t of enemiesNear(world, x, z, reach, team)) {
    const dx = store.x[t.slot]! - x;
    const dz = store.z[t.slot]! - z;
    const d = Math.hypot(dx, dz);
    if (d > 0.3 && (dx * fx + dz * fz) / d < Math.cos(MAGE.staffArc)) continue;
    hitAny = true;
    hurt(world, t, damage, team, u);
    if (primed) slow(t, MAGE.griefSlowHit, MAGE.griefSlowTime);
    if (arm) weaponEffect(world, arm.emo, u, t, x, z, last ? MAGE.armStrong : 1);
    else {
      switch (emo) {
        case EMO.none:
        case EMO.rage:
          knock(world, t, x, z, MAGE.staffKnock);
          break;
        case EMO.fear:
          knock(world, t, x, z, MAGE.staffFearKnock);
          break;
        case EMO.grief:
          slow(t, MAGE.griefSlowHit, MAGE.griefSlowTime);
          break;
        case EMO.envy:
          stealBuff(world, t, u);
          break;
        case EMO.calm:
          clearBuffs(t);
          break;
      }
    }
  }
  if (!arm && emo === EMO.hope && hitAny) heal(world, u, MAGE.staffHopeHeal);
  u.swingFlash = 0.15;
  world.emit({ kind: 'custom', type: 'swing', data: { x, z, yaw, reach, emo, armed: !!arm } });
  if (arm) {
    if (hitAny) arm.hits--;
    if (last && hitAny) {
      world.emit({ kind: 'burst', x: x + fx * reach * 0.6, z: z + fz * reach * 0.6, color: emoColor(arm.emo), count: 26, speed: 5 });
      u.arm = null;
    }
    if (u.role === 'mage') {
      world.state.recover = info!.recovery;
      world.state.recoverMax = info!.recovery;
    }
    if (u.role === 'mage') logCast(world, team, 'staff', arm.emo, EMO.none, `${info!.name}${last && hitAny ? ', strong last hit' : ''}`);
  } else {
    if (u.role === 'mage') logCast(world, team, 'staff', emo);
    startRecovery(world, u, 'staff', emo !== EMO.none);
  }
}

/** What each Arm weapon adds to a hit (its first pass, from the page's grid). */
function weaponEffect(world: MageWorld, emo: Emotion, holder: Unit, t: Unit, x: number, z: number, power: number): void {
  switch (emo) {
    case EMO.none:
    case EMO.rage:
      knock(world, t, x, z, MAGE.staffKnock * power);
      break;
    case EMO.fear:
      knock(world, t, x, z, MAGE.scytheKnock * power);
      break;
    case EMO.grief:
      slow(t, MAGE.griefSlowHit, MAGE.griefSlowTime * power);
      break;
    case EMO.hope:
      knock(world, t, x, z, MAGE.staffKnock);
      break;
    case EMO.envy:
      stealBuff(world, t, holder);
      break;
    case EMO.calm:
      knock(world, t, x, z, MAGE.staffKnock);
      break;
  }
}

function throwWeapon(world: MageWorld, u: Unit, tx: number, tz: number): void {
  const arm = u.arm;
  if (!arm) return;
  const store = world.store;
  const team = teamOf(world, u);
  const st = world.state;
  // Aimed at a teammate: hand it over instead (co-op, Gus 2026-12-16).
  for (const id of st.units) {
    const a = unit(world, id);
    if (!a || a === u || teamOf(world, a) !== team || a.downedT > 0) continue;
    if (Math.hypot(store.x[a.slot]! - tx, store.z[a.slot]! - tz) <= MAGE.handReach) {
      a.arm = { ...arm };
      a.swingT = 0.3;
      u.arm = null;
      world.emit({ kind: 'custom', type: 'hand', data: { from: u.id, to: a.id, emo: arm.emo } });
      world.emit({ kind: 'text', x: store.x[a.slot]!, z: store.z[a.slot]!, text: weaponInfo(arm.emo).name, color: emoColor(arm.emo) });
      if (u.role === 'mage') logCast(world, team, 'arm', arm.emo, EMO.none, 'handed to ally');
      return;
    }
  }
  const x = store.x[u.slot]!;
  const z = store.z[u.slot]!;
  let dx = tx - x;
  let dz = tz - z;
  const d = Math.hypot(dx, dz) || 1;
  dx /= d;
  dz /= d;
  world.spawn<Shot>('weapon', x + dx * 0.5, z + dz * 0.5, {
    team,
    state: arm.emo,
    radius: 0.35,
    yaw: Math.atan2(dx, dz),
    flags: Flags.PROJECTILE | Flags.NO_SEPARATE,
    cold: {
      kind: 'shot',
      shape: 'weapon',
      owner: u.id,
      vx: dx * MAGE.throwSpeed,
      vz: dz * MAGE.throwSpeed,
      left: MAGE.throwRange,
      emo: EMO.none,
      land: EMO.none,
      crossed: [],
      mul: MAGE.armStrong,
      weapon: arm.emo
    }
  });
  u.arm = null;
  store.yaw[u.slot] = Math.atan2(dx, dz);
  if (u.role === 'mage') logCast(world, team, 'arm', arm.emo, EMO.none, 'thrown');
  startRecovery(world, u, 'staff', false);
}

function dropWeapon(world: MageWorld, u: Unit): void {
  const arm = u.arm;
  if (!arm) return;
  const store = world.store;
  const team = teamOf(world, u);
  const x = store.x[u.slot]!;
  const z = store.z[u.slot]!;
  const dmg = weaponInfo(arm.emo).damage * MAGE.armStrong;
  for (const t of enemiesNear(world, x, z, MAGE.dropBurst, team)) {
    hurt(world, t, dmg, team, u);
    weaponEffect(world, arm.emo, u, t, x, z, MAGE.armStrong);
  }
  world.emit({ kind: 'burst', x, z, color: emoColor(arm.emo), count: 30, speed: 4 });
  u.arm = null;
}

function dodge(world: MageWorld, u: Unit, dirX: number, dirZ: number): void {
  const store = world.store;
  const team = teamOf(world, u);
  const x = store.x[u.slot]!;
  const z = store.z[u.slot]!;
  let dx = dirX;
  let dz = dirZ;
  const d = Math.hypot(dx, dz);
  if (d < 1e-3) {
    dx = Math.sin(store.yaw[u.slot]!);
    dz = Math.cos(store.yaw[u.slot]!);
  } else {
    dx /= d;
    dz /= d;
  }
  u.dodgeT = MAGE.dodgeTime;
  const v = MAGE.dodgeDistance / MAGE.dodgeTime;
  u.dodgeVx = dx * v;
  u.dodgeVz = dz * v;
  world.state.dodgeCd = MAGE.dodgeCooldown;
  // A dodge carries the field you stand in when you start it.
  const f = fieldAt(world, x, z, team);
  const emo = f ? f.emo : EMO.none;
  switch (emo) {
    case EMO.rage:
      u.empower = true;
      world.emit({ kind: 'text', x, z, text: 'next cast stronger', color: emoColor(EMO.rage) });
      break;
    case EMO.fear:
      for (const t of enemiesNear(world, x, z, MAGE.dodgeFearReach, team)) {
        knock(world, t, x, z, MAGE.dodgeFearKnock);
        t.fleeT = Math.max(t.fleeT, MAGE.fearFlee);
        t.fleeX = x;
        t.fleeZ = z;
      }
      break;
    case EMO.grief:
      u.griefPrimed = true;
      world.emit({ kind: 'text', x, z, text: 'next hit slows', color: emoColor(EMO.grief) });
      break;
    case EMO.hope:
      heal(world, u, MAGE.dodgeHopeHeal);
      break;
    case EMO.envy: {
      let best: Unit | undefined;
      let bd = Infinity;
      for (const t of enemiesNear(world, x, z, MAGE.dodgeEnvyReach, team)) {
        const dd = Math.hypot(store.x[t.slot]! - x, store.z[t.slot]! - z);
        if (dd < bd) {
          bd = dd;
          best = t;
        }
      }
      if (!best || !stealBuff(world, best, u)) world.emit({ kind: 'text', x, z, text: 'nothing to steal', color: emoColor(EMO.envy) });
      break;
    }
    case EMO.calm:
      clearDebuffs(u);
      world.emit({ kind: 'text', x, z, text: 'cleansed', color: emoColor(EMO.calm) });
      break;
  }
  world.emit({ kind: 'burst', x, z, color: emoColor(emo), count: 12, speed: 2 });
  logCast(world, team, 'dodge', emo);
}

function dropField(world: MageWorld, u: Unit, emo: Emotion, tx: number, tz: number, list: number[], range: number = MAGE.fieldRange): void {
  const store = world.store;
  const team = teamOf(world, u);
  const p = clampToRange(store.x[u.slot]!, store.z[u.slot]!, tx, tz, range, world.state.scratch);
  const f = world.spawn<Field>('field', p.x, p.z, {
    team,
    state: emo,
    radius: MAGE.fieldRadius,
    hp: MAGE.fieldLife,
    maxHp: MAGE.fieldLife,
    flags: Flags.IMMOVABLE | Flags.NO_SEPARATE,
    cold: { kind: 'field', emo, owner: u.id, life: MAGE.fieldLife, big: false, permanent: false }
  });
  list.push(f.id);
  // Cap of three per player: the newest replaces the oldest (Gus, 2026-12-15).
  while (list.length > MAGE.fieldCap) {
    const old = list.shift()!;
    const s = store.slot(old);
    if (s >= 0) world.emit({ kind: 'burst', x: store.x[s]!, z: store.z[s]!, color: emoColor((store.cold[s] as Field).emo), count: 8, speed: 1 });
    world.despawn(old);
  }
}

/* ================================================================ wards */

function giveWards(world: MageWorld): void {
  for (const id of [...world.state.dummies, world.state.caster]) {
    const u = unit(world, id);
    if (u && u.ward <= 0) u.ward = MAGE.wardTime;
  }
}

/* ================================================================== step */

export function stepMage(world: MageWorld, dt: number): void {
  const st = world.state;
  const mage = unit(world, st.mage)!;
  readCommands(world, mage);
  standing(world, dt);
  timers(world, dt);
  enemyCaster(world, dt);
  allyAct(world, dt);
  moveUnits(world, dt);
  moveShots(world, dt);
  wallsAndZones(world, dt);
  fieldsAge(world, dt);
  st.hudT -= dt;
  if (st.hudT <= 0) {
    st.hudT = 0.05;
    publishHud(world);
  }
}

function readCommands(world: MageWorld, mage: Unit): void {
  const st = world.state;
  const store = world.store;
  for (const { cmd } of world.commands.drain()) {
    const d = cmd.data as Record<string, number>;
    switch (cmd.type) {
      case 'move': {
        const len = Math.hypot(d.x ?? 0, d.z ?? 0);
        const k = len > 1 ? 1 / len : 1;
        st.moveX = Number.isFinite(d.x) ? d.x! * k : 0;
        st.moveZ = Number.isFinite(d.z) ? d.z! * k : 0;
        break;
      }
      case 'aim':
        if (Number.isFinite(d.x) && Number.isFinite(d.z)) {
          st.aimX = d.x!;
          st.aimZ = d.z!;
        }
        break;
      case 'loadout': {
        const want = (cmd.data as { fields: Emotion[] }).fields;
        if (Array.isArray(want) && want.length === 3 && new Set(want).size === 3 && want.every((e) => FIELD_EMOTIONS.includes(e))) st.loadout = [...want];
        break;
      }
      case 'casterFields':
        st.casterFields = !!(cmd.data as { on: boolean }).on;
        break;
    }
    if (mage.downedT > 0) continue;
    switch (cmd.type) {
      case 'cast': {
        if (st.recover > 0 || mage.dodgeT > 0) break;
        const c = cmd.data as { shape: CastShape; x: number; z: number };
        if (!Number.isFinite(c.x) || !Number.isFinite(c.z)) break;
        if (c.shape === 'bolt' || c.shape === 'orb') fireShot(world, mage, c.shape, c.x, c.z);
        else if (c.shape === 'wall') castWall(world, mage, c.x, c.z);
        else if (c.shape === 'zone') castZone(world, mage, c.x, c.z);
        else if (c.shape === 'arm') castArm(world, mage, c.x, c.z);
        break;
      }
      case 'drop': {
        if (st.dropCd > 0) break;
        const slot = d.slot ?? -1;
        const emo = st.loadout[slot];
        if (emo === undefined || !Number.isFinite(d.x) || !Number.isFinite(d.z)) break;
        dropField(world, mage, emo, d.x!, d.z!, st.ownFields);
        st.dropCd = MAGE.fieldDropCooldown;
        break;
      }
      case 'dodge':
        if (st.dodgeCd > 0 || mage.dodgeT > 0) break;
        dodge(world, mage, Number.isFinite(d.x) ? d.x! : st.moveX, Number.isFinite(d.z) ? d.z! : st.moveZ);
        break;
      case 'staff':
        if (st.recover > 0 || mage.dodgeT > 0) break;
        swing(world, mage);
        break;
      case 'throw':
        if (st.recover > 0 || !mage.arm || !Number.isFinite(d.x) || !Number.isFinite(d.z)) break;
        throwWeapon(world, mage, d.x!, d.z!);
        break;
    }
  }
  // Face the aim while not dodging.
  if (mage.dodgeT <= 0 && mage.downedT <= 0) {
    const dx = st.aimX - store.x[mage.slot]!;
    const dz = st.aimZ - store.z[mage.slot]!;
    if (dx * dx + dz * dz > 0.01) store.yaw[mage.slot] = Math.atan2(dx, dz);
  }
}

/** Standing effects: every unit inside a team field gets that field's ally or enemy side. */
function standing(world: MageWorld, dt: number): void {
  const store = world.store;
  const st = world.state;
  for (const id of st.units) {
    const u = unit(world, id)!;
    u.outMul = u.inMul = u.knockMul = 1;
    u.slowImmune = u.noHeal = u.buffSafe = false;
  }
  for (let i = 0; i < store.count; i++) {
    if (store.arch[i] !== MA.field) continue;
    const fteam = store.team[i]!;
    if (fteam === TEAM.neutral) continue; // world-object fields are sources only
    const f = store.cold[i] as Field;
    const fx = store.x[i]!;
    const fz = store.z[i]!;
    const r = store.radius[i]!;
    for (const id of st.units) {
      const u = unit(world, id)!;
      if (u.downedT > 0) continue;
      const s = u.slot;
      const dx = store.x[s]! - fx;
      const dz = store.z[s]! - fz;
      if (dx * dx + dz * dz > r * r) continue;
      const ally = store.team[s] === fteam;
      switch (f.emo) {
        case EMO.rage:
          if (ally) u.outMul = MAGE.rageOut;
          else u.inMul = MAGE.rageIn;
          break;
        case EMO.fear:
          if (ally) u.knockMul = MAGE.fearKnockAlly;
          else {
            const d = Math.hypot(dx, dz) || 1;
            const push = MAGE.fearPush * dt * (u.role === 'caster' ? 0.5 : 1);
            store.x[s] = store.x[s]! + (dx / d) * push;
            store.z[s] = store.z[s]! + (dz / d) * push;
          }
          break;
        case EMO.grief:
          if (ally) u.slowImmune = true;
          else {
            slow(u, MAGE.griefSlow, 0.1);
            hurt(world, u, MAGE.griefDrain * dt, fteam, undefined, true);
          }
          break;
        case EMO.hope:
          if (ally) {
            heal(world, u, MAGE.hopeHeal * dt, true);
            if (u.shield < MAGE.hopeShieldCap) addShield(u, MAGE.hopeShield * dt, MAGE.hopeShieldCap);
          } else u.noHeal = true;
          break;
        case EMO.envy:
          if (ally) u.buffSafe = true;
          else {
            u.envyT += dt;
            if (u.envyT >= MAGE.envyEvery) {
              u.envyT = 0;
              stealBuff(world, u, unit(world, f.owner));
            }
          }
          break;
        case EMO.calm:
          if (ally) clearDebuffs(u);
          break;
      }
    }
  }
  // Grief's ally side came after a slow may have been applied this tick.
  for (const id of st.units) {
    const u = unit(world, id)!;
    if (u.slowImmune) u.slowT = 0;
  }
}

function timers(world: MageWorld, dt: number): void {
  const st = world.state;
  const store = world.store;
  st.recover = Math.max(0, st.recover - dt);
  st.dodgeCd = Math.max(0, st.dodgeCd - dt);
  st.dropCd = Math.max(0, st.dropCd - dt);
  st.wardT += dt;
  if (st.wardT >= MAGE.wardEvery) {
    st.wardT = 0;
    giveWards(world);
  }
  for (const id of st.units) {
    const u = unit(world, id)!;
    const s = u.slot;
    if (u.ward > 0) u.ward = Math.max(0, u.ward - dt);
    if (u.shieldT > 0) {
      u.shieldT -= dt;
      if (u.shieldT <= 0) u.shield = 0;
    }
    u.vulnT = Math.max(0, u.vulnT - dt);
    u.fleeT = Math.max(0, u.fleeT - dt);
    if (u.slowT > 0) {
      u.slowT -= dt;
      if (u.slowT <= 0) u.slowAmt = 0;
    }
    if (u.drainT > 0) {
      u.drainT -= dt;
      hurt(world, u, u.drainDps * dt, teamOf(world, u) === TEAM.players ? TEAM.enemies : TEAM.players, undefined, true);
      if (u.drainT <= 0) u.drainDps = 0;
    }
    if (u.dodgeT > 0) u.dodgeT -= dt;
    u.hitFlash = Math.max(0, u.hitFlash - dt);
    u.swingFlash = Math.max(0, u.swingFlash - dt);
    if (u.arm) {
      u.arm.t -= dt;
      if (u.arm.t <= 0 || u.arm.hits <= 0) dropWeapon(world, u);
    }
    if (u.downedT > 0) {
      u.downedT -= dt;
      if (u.downedT <= 0) {
        clearDebuffs(u);
        store.hp[s] = store.maxHp[s]!;
        store.teleport(s, u.homeX, u.homeZ);
      }
    } else if (u.role === 'mage' && world.time - u.lastHurt > MAGE.regenDelay) {
      store.hp[s] = Math.min(store.maxHp[s]!, store.hp[s]! + MAGE.mageRegen * dt);
    } else if ((u.role === 'dummy' || u.role === 'caster') && world.time - u.lastHurt > MAGE.dummyResetDelay) {
      store.hp[s] = store.maxHp[s]!;
    }
    let bits = 0;
    if (u.dodgeT > 0) bits |= UNIT.DODGING;
    if (u.arm) bits |= UNIT.ARMED;
    if (u.hitFlash > 0) bits |= UNIT.HIT;
    if (u.shield > 0 || u.ward > 0) bits |= UNIT.SHIELD;
    if (u.slowT > 0) bits |= UNIT.SLOWED;
    if (u.fleeT > 0) bits |= UNIT.FLEEING;
    if (u.swingFlash > 0) bits |= UNIT.SWING;
    store.state[s] = bits;
    if (u.downedT > 0) store.flags[s] = store.flags[s]! | Flags.DEAD;
    else store.flags[s] = store.flags[s]! & ~Flags.DEAD;
  }
}

/** The enemy caster: a plain bolt at the mage, and (when on) one of its fields under the mage. */
function enemyCaster(world: MageWorld, dt: number): void {
  const st = world.state;
  const c = unit(world, st.caster)!;
  const m = unit(world, st.mage)!;
  const store = world.store;
  if (m.downedT > 0) return;
  const mx = ux(world, m);
  const mz = uz(world, m);
  const d = Math.hypot(mx - ux(world, c), mz - uz(world, c));
  store.yaw[c.slot] = Math.atan2(mx - ux(world, c), mz - uz(world, c));
  st.casterBolt -= dt;
  if (st.casterBolt <= 0) {
    st.casterBolt = MAGE.casterBoltEvery;
    if (d <= MAGE.casterRange && c.fleeT <= 0) fireShot(world, c, 'bolt', mx, mz);
  }
  if (!st.casterFields) return;
  st.casterField -= dt;
  if (st.casterField <= 0) {
    st.casterField = MAGE.casterFieldEvery;
    const emo = FIELD_EMOTIONS[st.casterCycle % FIELD_EMOTIONS.length]!;
    st.casterCycle++;
    // A training aid: it lands under the mage wherever the mage is.
    dropField(world, c, emo, mx, mz, st.casterOwnFields, Infinity);
    world.emit({ kind: 'text', x: mx, z: mz, text: `enemy ${label(emo)}`, color: emoColor(emo) });
  }
}

/** The ally dummy: with a handed weapon it walks to the nearest enemy and swings it. */
function allyAct(world: MageWorld, dt: number): void {
  const st = world.state;
  const a = unit(world, st.ally)!;
  if (!a.arm) return;
  a.swingT -= dt;
  if (a.swingT > 0) return;
  const store = world.store;
  const reach = weaponInfo(a.arm.emo).reach;
  const near = enemiesNear(world, ux(world, a), uz(world, a), reach, TEAM.players);
  if (near.length) {
    const t = near[0]!;
    store.yaw[a.slot] = Math.atan2(ux(world, t) - ux(world, a), uz(world, t) - uz(world, a));
    swing(world, a);
    a.swingT = MAGE.allySwing;
  }
}

function moveUnits(world: MageWorld, dt: number): void {
  const st = world.state;
  const store = world.store;
  const out = st.scratch;
  for (const id of st.units) {
    const u = unit(world, id)!;
    const s = u.slot;
    if (u.downedT > 0) continue;
    let vx = 0;
    let vz = 0;
    const slowK = 1 - (u.slowT > 0 ? u.slowAmt : 0);
    if (u.dodgeT > 0) {
      vx = u.dodgeVx;
      vz = u.dodgeVz;
    } else if (u.knockT > 0) {
      u.knockT -= dt;
      vx = u.knockVx;
      vz = u.knockVz;
    } else if (u.fleeT > 0) {
      const dx = store.x[s]! - u.fleeX;
      const dz = store.z[s]! - u.fleeZ;
      const d = Math.hypot(dx, dz) || 1;
      vx = (dx / d) * MAGE.fleeSpeed * slowK;
      vz = (dz / d) * MAGE.fleeSpeed * slowK;
    } else if (u.role === 'mage') {
      vx = st.moveX * MAGE.mageSpeed * slowK;
      vz = st.moveZ * MAGE.mageSpeed * slowK;
    } else if (u.role === 'ally' && u.arm) {
      // Walk to the nearest enemy dummy.
      let best: Unit | undefined;
      let bd = Infinity;
      for (const did of st.dummies) {
        const t = unit(world, did)!;
        const dd = Math.hypot(ux(world, t) - store.x[s]!, uz(world, t) - store.z[s]!);
        if (dd < bd) {
          bd = dd;
          best = t;
        }
      }
      if (best && bd > weaponInfo(u.arm.emo).reach * 0.8) {
        const dx = ux(world, best) - store.x[s]!;
        const dz = uz(world, best) - store.z[s]!;
        vx = (dx / bd) * MAGE.allySpeed * slowK;
        vz = (dz / bd) * MAGE.allySpeed * slowK;
        store.yaw[s] = Math.atan2(dx, dz);
      }
    } else {
      // Everyone else walks back to their post.
      const dx = u.homeX - store.x[s]!;
      const dz = u.homeZ - store.z[s]!;
      const d = Math.hypot(dx, dz);
      if (d > 0.05) {
        const sp = Math.min(d / dt, (u.role === 'ally' ? MAGE.allySpeed : MAGE.dummyReturnSpeed) * slowK);
        vx = (dx / d) * sp;
        vz = (dz / d) * sp;
      }
    }
    let nx = store.x[s]! + vx * dt;
    let nz = store.z[s]! + vz * dt;
    // Walls of the other team stand in the way.
    const r = store.radius[s]!;
    for (let i = 0; i < store.count; i++) {
      if (store.arch[i] !== MA.wall || store.team[i] === store.team[s]) continue;
      const w = store.cold[i] as WallE;
      const p = closestOnSegment(w.ax, w.az, w.bx, w.bz, nx, nz);
      const dx = nx - p.x;
      const dz = nz - p.z;
      const d = Math.hypot(dx, dz);
      const min = r + MAGE.wallThick / 2;
      if (d < min) {
        const kx = d > 1e-4 ? dx / d : w.nx;
        const kz = d > 1e-4 ? dz / d : w.nz;
        nx = p.x + kx * min;
        nz = p.z + kz * min;
      }
    }
    if (resolveCircleVsTilemap(st.map, nx, nz, r, out)) {
      nx = out.x;
      nz = out.z;
    }
    store.x[s] = nx;
    store.z[s] = nz;
    store.vx[s] = vx;
    store.vz[s] = vz;
  }
  // Bodies do not overlap: a light pairwise push (the room holds six).
  for (let a = 0; a < st.units.length; a++) {
    for (let b = a + 1; b < st.units.length; b++) {
      const ua = unit(world, st.units[a]!)!;
      const ub = unit(world, st.units[b]!)!;
      if (ua.downedT > 0 || ub.downedT > 0) continue;
      const sa = ua.slot;
      const sb = ub.slot;
      const dx = store.x[sb]! - store.x[sa]!;
      const dz = store.z[sb]! - store.z[sa]!;
      const min = store.radius[sa]! + store.radius[sb]!;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min || d2 < 1e-8) continue;
      const d = Math.sqrt(d2);
      const push = (min - d) / 2;
      store.x[sa] = store.x[sa]! - (dx / d) * push;
      store.z[sa] = store.z[sa]! - (dz / d) * push;
      store.x[sb] = store.x[sb]! + (dx / d) * push;
      store.z[sb] = store.z[sb]! + (dz / d) * push;
    }
  }
}

function closestOnSegment(ax: number, az: number, bx: number, bz: number, px: number, pz: number): Vec2 {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  let t = ((px - ax) * dx + (pz - az) * dz) / l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return { x: ax + dx * t, z: az + dz * t };
}

/** How much an enemy Calm slows a spell of `team` at this point (Calm field, Calm wall, quarterstaff). */
function calmFactor(world: MageWorld, x: number, z: number, team: number): number {
  const store = world.store;
  for (let i = 0; i < store.count; i++) {
    const a = store.arch[i]!;
    const t = store.team[i]!;
    if (t === team || t === TEAM.neutral) continue;
    if (a === MA.field) {
      if ((store.cold[i] as Field).emo !== EMO.calm) continue;
      const r = store.radius[i]!;
      const dx = x - store.x[i]!;
      const dz = z - store.z[i]!;
      if (dx * dx + dz * dz <= r * r) return MAGE.calmSpell;
    } else if (a === MA.wall) {
      const w = store.cold[i] as WallE;
      if (w.emo !== EMO.calm) continue;
      const p = closestOnSegment(w.ax, w.az, w.bx, w.bz, x, z);
      if (Math.hypot(x - p.x, z - p.z) <= MAGE.wallCalmReach) return MAGE.calmSpell;
    } else if (a === MA.mage || a === MA.ally) {
      const u = store.cold[i] as Unit;
      if (u.arm?.emo !== EMO.calm) continue;
      if (Math.hypot(x - store.x[i]!, z - store.z[i]!) <= MAGE.staffCalmReach) return MAGE.calmSpell;
    }
  }
  return 1;
}

function moveShots(world: MageWorld, dt: number): void {
  const store = world.store;
  const st = world.state;
  const n = store.count;
  for (let i = 0; i < n; i++) {
    const a = store.arch[i]!;
    if (a !== MA.bolt && a !== MA.orb && a !== MA.weapon) continue;
    const sh = store.cold[i] as Shot;
    const team = store.team[i]!;
    const x0 = store.x[i]!;
    const z0 = store.z[i]!;
    const k = calmFactor(world, x0, z0, team);
    let x1 = x0 + sh.vx * dt * k;
    let z1 = z0 + sh.vz * dt * k;
    sh.left -= Math.hypot(x1 - x0, z1 - z0);
    // Fields it passes through: the first is what it carries, the second how it lands.
    if (sh.shape !== 'weapon' && sh.crossed.length < 2) {
      for (const f of fieldsOnPath(world, x0, z0, x1, z1, team)) {
        if (sh.crossed.includes(f.id) || sh.crossed.length >= 2) continue;
        sh.crossed.push(f.id);
        if (sh.crossed.length === 1) sh.emo = f.emo;
        else sh.land = f.emo;
        store.state[i] = sh.emo | (sh.land << 4);
        world.emit({ kind: 'burst', x: x1, z: z1, color: emoColor(f.emo), count: 6, speed: 1.5, life: 0.4 });
      }
    }
    const r = store.radius[i]!;
    let hit: { x: number; z: number; u?: Unit } | undefined;
    // Walls of the other side stop it; the shield weapon blocks from the front.
    for (let j = 0; j < store.count && !hit; j++) {
      const aj = store.arch[j]!;
      if (aj === MA.wall && store.team[j] !== team) {
        const w = store.cold[j] as WallE;
        const p = closestOnSegment(w.ax, w.az, w.bx, w.bz, x1, z1);
        if (Math.hypot(x1 - p.x, z1 - p.z) <= r + MAGE.wallThick / 2) hit = { x: x1, z: z1 };
      }
    }
    if (!hit) {
      for (const id of st.units) {
        const u = unit(world, id)!;
        if (u.id === sh.owner || u.downedT > 0 || u.dodgeT > 0) continue;
        const s = u.slot;
        const ally = store.team[s] === team;
        // Hope and Calm reach allies too (heal, cleanse); everything else passes through them.
        if (ally && !(sh.emo === EMO.hope || sh.emo === EMO.calm)) continue;
        const rr = r + store.radius[s]!;
        const dx = store.x[s]! - x1;
        const dz = store.z[s]! - z1;
        if (dx * dx + dz * dz > rr * rr) continue;
        if (!ally && u.arm?.emo === EMO.hope && shieldBlocks(world, u, x0, z0)) {
          hit = { x: x1, z: z1 };
          for (const h of alliesNear(world, store.x[s]!, store.z[s]!, MAGE.shieldHealReach, store.team[s]!)) heal(world, h, MAGE.shieldHeal);
          world.emit({ kind: 'text', x: store.x[s]!, z: store.z[s]!, text: 'blocked', color: emoColor(EMO.hope) });
          break;
        }
        hit = { x: x1, z: z1, u };
        break;
      }
    }
    if (!hit) {
      if (resolveCircleVsTilemap(st.map, x1, z1, r * 0.5, st.scratch)) hit = { x: x0, z: z0 };
      else if (sh.left <= 0) hit = { x: x1, z: z1 };
    }
    if (hit) {
      land(world, sh, team, hit.x, hit.z, hit.u);
      world.despawnLater(sh.id);
      x1 = hit.x;
      z1 = hit.z;
    }
    store.x[i] = x1;
    store.z[i] = z1;
  }
}

function shieldBlocks(world: MageWorld, holder: Unit, fromX: number, fromZ: number): boolean {
  const s = holder.slot;
  const yaw = world.store.yaw[s]!;
  const dx = fromX - world.store.x[s]!;
  const dz = fromZ - world.store.z[s]!;
  const d = Math.hypot(dx, dz) || 1;
  return (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / d >= Math.cos(MAGE.shieldArc);
}

/** A bolt, orb or thrown weapon arrives: what it carries hits, then how it lands. */
function land(world: MageWorld, sh: Shot, team: number, x: number, z: number, direct: Unit | undefined): void {
  const owner = unit(world, sh.owner);
  let power = sh.mul;
  let dur = 1;
  if (sh.land === EMO.rage) power *= MAGE.landRage;
  if (sh.land === EMO.calm) dur *= MAGE.landCalm;
  let dealt = 0;
  const targets: Unit[] = [];
  if (sh.shape === 'bolt') {
    if (direct) targets.push(direct);
    for (const t of targets) dealt += applyCarried(world, sh.emo, t, team, owner, MAGE.boltDamage, owner ? ux(world, owner) : x, owner ? uz(world, owner) : z, power, dur);
  } else if (sh.shape === 'orb') {
    for (const t of enemiesNear(world, x, z, MAGE.orbBurst, team)) targets.push(t);
    if (sh.emo === EMO.hope || sh.emo === EMO.calm) for (const t of alliesNear(world, x, z, MAGE.orbBurst, team)) if (t.id !== sh.owner || sh.emo === EMO.hope) targets.push(t);
    for (const t of targets) dealt += applyCarried(world, sh.emo, t, team, owner, MAGE.orbDamage, x, z, power, dur);
    world.emit({ kind: 'custom', type: 'ring', data: { x, z, r: MAGE.orbBurst, emo: sh.emo } });
  } else {
    // A thrown weapon: one strong hit on what it reaches, with its weapon's effect.
    const info = weaponInfo(sh.weapon);
    for (const t of direct ? [direct] : enemiesNear(world, x, z, 0.8, team)) {
      if (teamOf(world, t) === team) continue;
      targets.push(t);
      dealt += hurt(world, t, info.damage * power, team, owner);
      if (owner) weaponEffect(world, sh.weapon, owner, t, x, z, MAGE.armStrong);
    }
  }
  world.emit({ kind: 'burst', x, z, color: emoColor(sh.shape === 'weapon' ? sh.weapon : sh.emo), count: sh.shape === 'orb' ? 28 : 12, speed: sh.shape === 'orb' ? 4 : 2.5 });
  // How it lands (the second field).
  switch (sh.land) {
    case EMO.fear:
      for (const t of enemiesNear(world, x, z, MAGE.landFearReach, team)) knock(world, t, x, z, MAGE.landFearKnock);
      world.emit({ kind: 'custom', type: 'ring', data: { x, z, r: MAGE.landFearReach, emo: EMO.fear } });
      break;
    case EMO.grief:
      world.spawn<ZoneE>('zone', x, z, {
        team,
        state: sh.emo | 0x80,
        radius: MAGE.landGriefRadius,
        hp: MAGE.landGriefLife,
        maxHp: MAGE.landGriefLife,
        flags: Flags.IMMOVABLE | Flags.NO_SEPARATE,
        cold: { kind: 'zone', emo: sh.emo, owner: sh.owner, life: MAGE.landGriefLife, pulse: MAGE.zonePulse, radius: MAGE.landGriefRadius, damage: sh.shape === 'orb' ? MAGE.orbDamage : MAGE.boltDamage, share: MAGE.landGriefShare }
      });
      break;
    case EMO.hope:
      if (owner && targets.some((t) => teamOf(world, t) !== team)) heal(world, owner, Math.max(MAGE.landHopeMin, dealt * MAGE.landHopeShare));
      break;
    case EMO.envy: {
      // It jumps to the nearest other enemy.
      let best: Unit | undefined;
      let bd = Infinity;
      for (const t of enemiesNear(world, x, z, MAGE.landEnvyReach, team)) {
        if (targets.includes(t)) continue;
        const d = Math.hypot(ux(world, t) - x, uz(world, t) - z);
        if (d < bd) {
          bd = d;
          best = t;
        }
      }
      if (best && targets.length) {
        applyCarried(world, sh.emo, best, team, owner, sh.shape === 'orb' ? MAGE.orbDamage : MAGE.boltDamage, x, z, power, dur);
        world.emit({ kind: 'custom', type: 'chain', data: { x, z, tx: ux(world, best), tz: uz(world, best), emo: sh.emo } });
      }
      break;
    }
  }
  if (sh.shape !== 'weapon') logCast(world, team, sh.shape, sh.emo, sh.land);
}

function wallsAndZones(world: MageWorld, dt: number): void {
  const store = world.store;
  const st = world.state;
  for (let i = 0; i < store.count; i++) {
    const a = store.arch[i]!;
    if (a === MA.wall) {
      const w = store.cold[i] as WallE;
      const team = store.team[i]!;
      w.life -= dt;
      store.hp[i] = Math.max(0, w.life);
      if (w.life <= 0) {
        world.despawnLater(w.id);
        continue;
      }
      w.pulse -= dt;
      if (w.pulse > 0 || w.emo === EMO.none || w.emo === EMO.calm) continue;
      w.pulse = MAGE.wallPulse;
      const owner = unit(world, w.owner);
      for (const id of st.units) {
        const u = unit(world, id)!;
        const s = u.slot;
        const p = closestOnSegment(w.ax, w.az, w.bx, w.bz, store.x[s]!, store.z[s]!);
        const d = Math.hypot(store.x[s]! - p.x, store.z[s]! - p.z);
        const ally = store.team[s] === team;
        if (w.emo === EMO.hope) {
          // Allies behind it (on the caster's side) get a shield.
          const side = (store.x[s]! - p.x) * w.nx + (store.z[s]! - p.z) * w.nz;
          if (ally && side >= 0 && d <= MAGE.wallHopeBehind && u.shield < MAGE.hopeShieldCap) addShield(u, MAGE.wallHopeShield * w.mul, MAGE.hopeShieldCap);
          continue;
        }
        if (ally || d > MAGE.wallReach + store.radius[s]!) continue;
        switch (w.emo) {
          case EMO.rage:
            u.vulnT = Math.max(u.vulnT, MAGE.wallPulse * 2);
            break;
          case EMO.fear:
            knock(world, u, p.x, p.z, MAGE.fearKnock * w.mul);
            break;
          case EMO.grief:
            slow(u, MAGE.griefSlowHit, MAGE.wallPulse * 2);
            hurt(world, u, MAGE.griefDrainHit * MAGE.wallPulse * w.mul, team, owner, true);
            break;
          case EMO.envy:
            stealBuff(world, u, owner);
            break;
        }
      }
    } else if (a === MA.zone) {
      const zn = store.cold[i] as ZoneE;
      const team = store.team[i]!;
      zn.life -= dt;
      store.hp[i] = Math.max(0, zn.life);
      if (zn.life <= 0) {
        world.despawnLater(zn.id);
        continue;
      }
      zn.pulse -= dt;
      if (zn.pulse > 0) continue;
      zn.pulse = MAGE.zonePulse;
      const owner = unit(world, zn.owner);
      const x = store.x[i]!;
      const z = store.z[i]!;
      for (const t of enemiesNear(world, x, z, zn.radius, team)) applyCarried(world, zn.emo, t, team, owner, zn.damage, x, z, zn.share, zn.share);
      if (zn.emo === EMO.hope || zn.emo === EMO.calm) for (const t of alliesNear(world, x, z, zn.radius, team)) applyCarried(world, zn.emo, t, team, owner, 0, x, z, zn.share, zn.share);
      world.emit({ kind: 'custom', type: 'ring', data: { x, z, r: zn.radius, emo: zn.emo } });
    }
  }
}

function fieldsAge(world: MageWorld, dt: number): void {
  const store = world.store;
  const st = world.state;
  for (let i = 0; i < store.count; i++) {
    if (store.arch[i] !== MA.field) continue;
    const f = store.cold[i] as Field;
    if (f.permanent) continue;
    f.life -= dt;
    store.hp[i] = Math.max(0, f.life);
    if (f.life <= 0) world.despawnLater(f.id);
  }
  for (const list of [st.ownFields, st.casterOwnFields]) {
    for (let k = list.length - 1; k >= 0; k--) {
      const s = store.slot(list[k]!);
      if (s < 0 || (store.cold[s] as Field).life <= 0) list.splice(k, 1);
    }
  }
}

/* =================================================================== HUD */

function armHud(u: Unit | undefined): MageHud['arm'] {
  if (!u?.arm) return null;
  const a = u.arm;
  return { emo: a.emo, name: weaponInfo(a.emo).name, hits: a.hits, t: a.t };
}

export function publishHud(world: MageWorld): void {
  const st = world.state;
  const store = world.store;
  const m = unit(world, st.mage)!;
  const s = m.slot;
  const standingNow: string[] = [];
  for (let i = 0; i < store.count; i++) {
    if (store.arch[i] !== MA.field) continue;
    const r = store.radius[i]!;
    const dx = store.x[s]! - store.x[i]!;
    const dz = store.z[s]! - store.z[i]!;
    if (dx * dx + dz * dz > r * r) continue;
    const f = store.cold[i] as Field;
    const t = store.team[i]!;
    const side = t === TEAM.neutral ? 'world' : t === store.team[s] ? 'yours' : 'enemy';
    standingNow.push(`${label(f.emo)} (${side})`);
  }
  const buffs: string[] = [];
  if (m.shield > 0) buffs.push(`shield ${Math.round(m.shield)}`);
  if (m.ward > 0) buffs.push('ward');
  if (m.empower) buffs.push('next cast stronger');
  if (m.griefPrimed) buffs.push('next hit slows');
  if (m.slowT > 0) buffs.push('slowed');
  if (m.drainT > 0) buffs.push('drained');
  if (m.vulnT > 0) buffs.push('vulnerable');
  if (m.fleeT > 0) buffs.push('scared');
  const hud: MageHud = {
    version: MAGE_VERSION,
    hp: store.hp[s]!,
    maxHp: store.maxHp[s]!,
    shield: m.shield,
    downed: m.downedT > 0,
    loadout: [...st.loadout],
    recover: st.recover,
    recoverMax: st.recoverMax,
    dodge: st.dodgeCd,
    fields: st.ownFields.map((id) => {
      const f = store.get<Field>(id)!;
      return { emo: f.emo, left: f.life };
    }),
    arm: armHud(m),
    allyArm: armHud(unit(world, st.ally)),
    standing: standingNow,
    buffs,
    log: [...st.log],
    casterFields: st.casterFields,
    counts: { ...st.counts }
  };
  world.publish(hud);
}
