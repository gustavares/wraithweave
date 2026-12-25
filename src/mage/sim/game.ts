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
import { ARENA_SPOTS, ENEMY_SPOTS, arenaTilemap, type FoeSpot } from './arena.js';
import {
  DEFAULT_LOADOUT,
  EMO,
  EMOTION_COLOR,
  EMOTION_LABEL,
  ENEMY_SETS,
  FIELD_EMOTIONS,
  MAGE,
  MAGE_ARCHETYPES,
  MAGE_VERSION,
  MA,
  OPPOSITE,
  TEAM,
  UNIT,
  type Emotion,
  type EnemySet,
  type Family,
  type Finisher,
  type MageArchetype,
  FIELD
} from './config.js';
import { SIX_LOADOUT, sixOf, sixSpell, type CarriedWeapon, type SixId } from './six.js';
import { CHANCES, fieldYaw, placeField, shapeEdge, shapeOfField, wayOut, readYaw, type FieldShape } from './shapes.js';

/* ================================================================= types */

export type CastShape = 'bolt' | 'orb' | 'wall' | 'zone' | 'arm';

export type MageCommand =
  | Command<'move', { x: number; z: number }>
  | Command<'aim', { x: number; z: number }>
  | Command<'cast', { shape: CastShape; x: number; z: number }>
  | Command<'drop', { slot: number; x: number; z: number; px?: number; pz?: number }>
  | Command<'dodge', { x: number; z: number }>
  | Command<'staff', Record<string, never>>
  | Command<'throw', { x: number; z: number }>
  | Command<'loadout', { fields: Emotion[] }>
  | Command<'casterFields', { on: boolean }>
  /** Rage and Grief in their own shapes (the default), or every field a circle: to compare the two while playing. */
  | Command<'shapes', { on: boolean }>
  | Command<'spawn', { set: EnemySet }>
  /** The weapon you carry (six.ts): it brings the three areas its spells need. */
  | Command<'weapon', { weapon: CarriedWeapon }>
  /** Areas turn six casts into spells of their own, or everything casts as before. */
  | Command<'six', { on: boolean }>;

/** 'foe' is an enemy of a family set: it moves, attacks and falls for good. */
type Role = 'mage' | 'ally' | 'dummy' | 'caster' | 'foe';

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
  /* enemy families (role 'foe'; null for everyone else) */
  family: Family | null;
  /** The Unquiet's emotion, or a demon's counter field. */
  emo: Emotion;
  /** A demon's name, and whether the mage has read it at its stone. */
  name: string;
  named: boolean;
  /** A boss's hidden heart while it beats (its id), else 0. */
  heart: number;
  /** Who it goes for, and where it wants to move (speed included). */
  target: number;
  wantX: number;
  wantZ: number;
  attackT: number;
  /** A beast's frenzy (Rage). */
  frenzyT: number;
  /** A dark sorcerer's three fields, the next to lay, its timer and the ones on the ground. */
  fields: Emotion[];
  cycle: number;
  fieldT: number;
  fieldIds: number[];
  /** The family's mark for the client (frenzy, named, heart revealed). */
  mark: boolean;
  /** Fell for good (a foe): left out of everything until it is removed at the end of the tick. */
  gone: boolean;
  /* the six test spells (six.ts), seconds left each */
  goose: number;
  stone: number;
  /** A statue going over: time left, the way, and who it has hit. */
  tipT: number;
  tipX: number;
  tipZ: number;
  tipHit: number[];
  linkT: number;
  linkId: number;
  /** Chopped in three: this one, or (copyOf) one of its two others. */
  small: number;
  copyOf: number;
  /** Nobody sees it. */
  unseen: number;
}

/** A demon's name stone: walk up to it to learn the name. */
interface Stone extends EntityBase {
  kind: 'stone';
  demon: number;
  read: boolean;
}

/** A field: a team's emotion on the ground (the grave's is neutral and permanent). */
export interface Field extends EntityBase {
  kind: 'field';
  emo: Emotion;
  owner: number;
  life: number;
  big: boolean;
  permanent: boolean;
  /** Taken once with Envy: it cannot be taken back. */
  stolen: boolean;
  /** An Echo chamber (six.ts). */
  echo?: boolean;
  /** The ground it covers, when that is not a circle. */
  shape?: FieldShape;
}

interface Shot extends EntityBase {
  kind: 'shot';
  shape: 'bolt' | 'orb' | 'weapon' | 'slash';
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
  /** A slash: who it has cut, the link it ties, and whether its spell has been named. */
  cut?: number[];
  link?: number;
  told?: boolean;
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
  /** The ground it covers, when that is not a circle. */
  shape?: FieldShape;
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
  shapes: boolean;
  /** Times each combo was cast this session. */
  counts: Record<string, number>;
  /** Which enemies stand in the arena, who is left, and when a wiped-out set comes back. */
  set: EnemySet;
  foes: FoeHud[];
  waveIn: number;
  /** The six test spells: on or not, the weapon carried, which are ready where you aim and stand, and how often each worked. */
  six: { on: boolean; weapon: CarriedWeapon; ready: SixId[]; done: Partial<Record<SixId, number>> };
  /** Bodies one of the six has changed: a goose, a statue (and how far it has gone over), tiny, or unseen. */
  odd: { id: number; goose: boolean; stone: number; tip: number; tipYaw: number; small: boolean; unseen: boolean }[];
  /** Who is linked to whom. */
  links: number[][];
}

export interface FoeHud {
  id: number;
  family: Family;
  label: string;
  hp: number;
  maxHp: number;
  emo: Emotion;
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
  stones: number[];
  set: EnemySet;
  waveT: number;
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
  /** Fields dropped from now on take their emotion's own shape. */
  shapes: boolean;
  wardT: number;
  log: string[];
  counts: Record<string, number>;
  hudT: number;
  six: boolean;
  weapon: CarriedWeapon;
  done: Partial<Record<SixId, number>>;
  linkSeq: number;
  /** Passing something on along a link: it goes no further. */
  sharing: boolean;
}

export type MageWorld = World<MageState, MageCommand>;

const isUnit = (e: EntityBase | undefined): e is Unit => !!e && (e as Unit).kind === 'unit';
/** No unit: the caster's id once the training cast is cleared. */
const NONE = -1;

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
    timer: 0,
    family: null,
    emo: EMO.none,
    name: '',
    named: false,
    heart: 0,
    target: NONE,
    wantX: 0,
    wantZ: 0,
    attackT: 0,
    frenzyT: 0,
    fields: [],
    cycle: 0,
    fieldT: 0,
    fieldIds: [],
    mark: false,
    gone: false,
    goose: 0,
    stone: 0,
    tipT: 0,
    tipX: 0,
    tipZ: 0,
    tipHit: [],
    linkT: 0,
    linkId: 0,
    small: 0,
    copyOf: 0,
    unseen: 0
  };
}

function addUnit(world: MageWorld, arch: MageArchetype, role: Role, x: number, z: number, team: number, hp: number, r: number, startHp = hp): Unit {
  const u = world.spawn<Unit>(arch, x, z, { team, hp: startHp, maxHp: hp, radius: r, cold: newUnit(role, x, z) });
  world.state.units.push(u.id);
  return u;
}

export function createMageWorld(seed: number, loadout: readonly Emotion[] = DEFAULT_LOADOUT, set: EnemySet = 'training'): MageWorld {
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
    stones: [],
    set: 'training',
    waveT: 0,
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
    shapes: true,
    wardT: 0,
    log: [],
    counts: {},
    hudT: 0,
    six: false,
    weapon: 'staff',
    done: {},
    linkSeq: 0,
    sharing: false
  };
  const world: MageWorld = new World<MageState, MageCommand>({ seed, archetypes: MAGE_ARCHETYPES, state, capacity: 256 });
  const s = ARENA_SPOTS;
  state.mage = addUnit(world, 'mage', 'mage', s.mage.x, s.mage.z, TEAM.players, MAGE.mageHp, MAGE.mageRadius).id;
  state.ally = addUnit(world, 'ally', 'ally', s.ally.x, s.ally.z, TEAM.players, MAGE.allyHp, MAGE.allyRadius, MAGE.allyStartHp).id;
  world.store.yaw[world.store.slot(state.mage)] = Math.PI / 2;
  // The grave: a world object with a permanent neutral field (anyone's casts cross it).
  world.spawn('grave', s.grave.x, s.grave.z, { team: TEAM.neutral, radius: 0.5, flags: Flags.IMMOVABLE });
  shapeField(world, world.spawn<Field>('field', s.grave.x, s.grave.z, {
    team: TEAM.neutral,
    state: MAGE.graveEmotion,
    radius: MAGE.graveRadius,
    hp: 1,
    maxHp: 1,
    cold: { kind: 'field', emo: MAGE.graveEmotion, owner: 0, life: Infinity, big: false, permanent: true, stolen: false }
  }));
  spawnSet(world, set);
  publishHud(world);
  return world;
}

/* ========================================================== enemy sets */

/** Clear every enemy, hunter, stone, enemy field and enemy spell, then stand up the set asked for. */
export function spawnSet(world: MageWorld, set: EnemySet): void {
  const st = world.state;
  const store = world.store;
  const gone: number[] = [];
  for (let i = 0; i < store.count; i++) {
    const a = store.arch[i]!;
    const t = store.team[i]!;
    const permanent = a === MA.field && (store.cold[i] as Field).permanent;
    if (a === MA.stone || (t !== TEAM.players && t !== TEAM.neutral && !permanent)) gone.push(store.id[i]!);
    // The Unquiet's dropped fields are neutral but not the grave's: they go too.
    else if (a === MA.field && t === TEAM.neutral && !permanent) gone.push(store.id[i]!);
  }
  for (const id of gone) world.despawn(id);
  st.units = st.units.filter((id) => store.slot(id) >= 0);
  st.dummies = [];
  st.caster = NONE;
  st.casterOwnFields = [];
  st.stones = [];
  st.set = set;
  st.waveT = 0;
  if (set === 'training') {
    const s = ARENA_SPOTS;
    for (const d of s.dummies) st.dummies.push(addUnit(world, 'dummy', 'dummy', d.x, d.z, TEAM.enemies, MAGE.dummyHp, MAGE.dummyRadius).id);
    st.caster = addUnit(world, 'caster', 'caster', s.caster.x, s.caster.z, TEAM.enemies, MAGE.dummyHp, MAGE.dummyRadius).id;
    for (const id of [...st.dummies, st.caster]) store.yaw[store.slot(id)] = -Math.PI / 2;
    st.casterBolt = MAGE.casterBoltEvery;
    st.casterField = MAGE.casterFieldEvery;
    giveWards(world);
    return;
  }
  if (set === 'row') {
    for (const d of ARENA_SPOTS.row) {
      const u = addUnit(world, 'dummy', 'dummy', d.x, d.z, TEAM.enemies, MAGE.dummyHp, MAGE.dummyRadius);
      store.yaw[u.slot] = -Math.PI / 2;
      st.dummies.push(u.id);
    }
    return;
  }
  for (const spot of ENEMY_SPOTS[set]) addFoe(world, spot);
}

const FAMILY_ARCH: Record<FoeSpot['family'], MageArchetype> = {
  beast: 'beast',
  unquiet: 'spirit',
  demon: 'demon',
  boss: 'boss',
  sorcerer: 'caster',
  hunter: 'hunter'
};

/** One foe of a family (and its name stone or hidden heart), as a set spawns it; the tests use it alone. */
export function addFoe(world: MageWorld, spot: FoeSpot): Unit {
  const st = world.state;
  const store = world.store;
  const f = spot.family;
  const stats = f === 'unquiet' ? MAGE.unquiet : MAGE[f];
  const team = f === 'hunter' ? TEAM.hunters : TEAM.enemies;
  const u = addUnit(world, FAMILY_ARCH[f], 'foe', spot.x, spot.z, team, stats.hp, stats.radius);
  u.family = f;
  u.emo = spot.emo ?? EMO.none;
  u.name = spot.name ?? '';
  u.fields = spot.fields ? [...spot.fields] : [];
  u.fieldT = MAGE.sorcerer.fieldEvery / 2;
  u.attackT = 1;
  store.yaw[u.slot] = -Math.PI / 2;
  if (spot.stone) {
    const s = world.spawn<Stone>('stone', spot.stone.x, spot.stone.z, { team: TEAM.neutral, radius: 0.4, flags: Flags.IMMOVABLE, cold: { kind: 'stone', demon: u.id, read: false } });
    st.stones.push(s.id);
  }
  if (spot.heart) {
    const h = addUnit(world, 'heart', 'foe', spot.heart.x, spot.heart.z, TEAM.enemies, MAGE.boss.heartHp, 0.35);
    h.family = 'heart';
    store.flags[h.slot] = store.flags[h.slot]! | Flags.IMMOVABLE;
    u.heart = h.id;
  }
  return u;
}

const isFoe = (u: Unit) => u.role === 'foe' && !u.gone;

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

/** Give a new field or zone its uneven ground, from what a snapshot of it says (so the client makes the same). */
function shapeField(world: MageWorld, f: Field | ZoneE, push = 0): void {
  const st = world.store;
  const s = f.slot;
  if (!world.state.shapes) return;
  st.state[s] = st.state[s]! | FIELD.SHAPED | (f.kind === 'field' && f.permanent ? FIELD.LASTING : 0);
  st.yaw[s] = fieldYaw(st.yaw[s]!, world.rng.int(CHANCES), push);
  f.shape = shapeOfField(st.state[s]!, st.radius[s]!, st.x[s]!, st.z[s]!, st.yaw[s]!, (x, z) => world.state.map.solidAtWorld(x, z));
}

/** Where a unit's field lands and which way it points. */
function fieldSpot(world: MageWorld, u: Unit, tx: number, tz: number, range: number, px = 0, pz = 0): { x: number; z: number; yaw: number; push: number } {
  const st = world.store;
  return placeField(world.state.shapes, st.x[u.slot]!, st.z[u.slot]!, tx, tz, range, (x, z) => world.state.map.solidAtWorld(x, z), px, pz);
}

/** Seconds since a field dropped (a permanent one has always been there). */
const fieldAge = (f: Field): number => (f.permanent ? Infinity : (f.big ? MAGE.bigFieldLife : MAGE.fieldLife) - f.life);

/** Whether a disc of `reach` round a point meets a shape. */
function touches(shape: FieldShape, age: number, x: number, z: number, reach: number): boolean {
  if (shapeEdge(shape, x, z, age) <= 0) return true;
  if (reach > 0) for (let k = 0; k < 12; k++) if (shapeEdge(shape, x + Math.cos(k * 0.5236) * reach, z + Math.sin(k * 0.5236) * reach, age) <= 0) return true;
  return false;
}

/** Whether a point is within a field, or within `reach` of its edge. Every rule about being in a field asks this. */
export function inField(world: MageWorld, f: Field, x: number, z: number, reach = 0): boolean {
  const st = world.store;
  if (f.shape) return touches(f.shape, fieldAge(f), x, z, reach);
  const dx = st.x[f.slot]! - x;
  const dz = st.z[f.slot]! - z;
  const r = st.radius[f.slot]! + reach;
  return dx * dx + dz * dz <= r * r;
}

/** Fields of this emotion's owner team or neutral, under a point (the topmost: the newest wins). */
function fieldAt(world: MageWorld, x: number, z: number, team: number): Field | undefined {
  const st = world.store;
  let best: Field | undefined;
  for (let i = 0; i < st.count; i++) {
    if (st.arch[i] !== MA.field) continue;
    const t = st.team[i]!;
    if (t !== team && t !== TEAM.neutral) continue;
    const f = st.cold[i] as Field;
    if (!inField(world, f, x, z)) continue;
    if (!best || f.id > best.id) best = f;
  }
  return best;
}

/**
 * Fields a segment crosses, in the order it reaches them: own team and
 * neutral ones, or (`foreign`) only other teams' (for Envy to take).
 */
function fieldsOnPath(world: MageWorld, x0: number, z0: number, x1: number, z1: number, team: number, foreign = false): Field[] {
  const st = world.store;
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len2 = dx * dx + dz * dz || 1;
  const hits: { f: Field; t: number }[] = [];
  for (let i = 0; i < st.count; i++) {
    if (st.arch[i] !== MA.field) continue;
    const t = st.team[i]!;
    const own = t === team || t === TEAM.neutral;
    if (own === foreign) continue;
    const shape = (st.cold[i] as Field).shape;
    if (shape) {
      // Walk the segment in steps finer than any part of a shape.
      const n = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dz * dz) / 0.12));
      const age = fieldAge(st.cold[i] as Field);
      for (let k = 0; k <= n; k++)
        if (shapeEdge(shape, x0 + (dx * k) / n, z0 + (dz * k) / n, age) <= 0) {
          hits.push({ f: st.cold[i] as Field, t: k / n });
          break;
        }
      continue;
    }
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

/**
 * Damage from `srcTeam` (NONE: from no side, so a frenzied beast can bite its
 * own pack). `emo` is the emotion the hit carries (ghost when plain): the
 * families' rules read it.
 */
function hurt(world: MageWorld, target: Unit, amount: number, srcTeam: number, attacker?: Unit, quiet = false, emo: Emotion = EMO.none): number {
  const st = world.store;
  const ts = target.slot;
  if (st.team[ts] === srcTeam) return 0;
  if (target.gone || target.dodgeT > 0 || target.downedT > 0) return 0;
  const fam = familyMul(target, emo);
  if (fam.feed) {
    heal(world, target, amount * MAGE.unquiet.feedShare, quiet);
    if (!quiet) world.emit({ kind: 'text', x: st.x[ts]!, z: st.z[ts]!, text: `fed by ${label(emo)}`, color: emoColor(emo) });
    return 0;
  }
  if (fam.mul <= 0) {
    if (!quiet) world.emit({ kind: 'text', x: st.x[ts]!, z: st.z[ts]!, text: fam.note, color: 0xb8b0a0 });
    return 0;
  }
  let dmg = amount * fam.mul * (attacker ? attacker.outMul : 1) * target.inMul;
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
  passOn(world, target, (v) => hurt(world, v, dmg, srcTeam, undefined, quiet));
  if (st.hp[ts]! <= 0) down(world, target);
  return dmg;
}

function down(world: MageWorld, u: Unit): void {
  const st = world.store;
  const s = u.slot;
  if (u.copyOf || (u.small > 0 && pieces(world, u).length)) {
    losePiece(world, u);
    return;
  }
  if (u.small > 0) joinUp(world, u);
  if (u.role === 'foe') {
    fall(world, u);
    return;
  }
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
  if (u.downedT > 0 || u.gone) return;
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
  const byX = st.x[u.slot]! - fromX;
  const byZ = st.z[u.slot]! - fromZ;
  passOn(world, u, (v) => knock(world, v, st.x[v.slot]! - byX, st.z[v.slot]! - byZ, distance));
  if (u.stone > 0) {
    topple(world, u, byX, byZ);
    return;
  }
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

/** Slow, passed on along a link. */
function slowAll(world: MageWorld, u: Unit, amt: number, t: number): void {
  passOn(world, u, (v) => slow(v, amt, t));
  slow(u, amt, t);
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
  if (from.buffSafe || !touched(from, EMO.envy)) return false;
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
    if (!u || u.gone || teamOf(world, u) === team) continue;
    const s = u.slot;
    const dx = world.store.x[s]! - x;
    const dz = world.store.z[s]! - z;
    const rr = r + world.store.radius[s]!;
    if (dx * dx + dz * dz <= rr * rr) out.push(u);
  }
  return out;
}

/** Those of them a zone's ground touches. */
function onZone(world: MageWorld, zn: ZoneE, units: Unit[]): Unit[] {
  const st = world.store;
  return zn.shape ? units.filter((u) => touches(zn.shape!, MAGE.zoneLife, st.x[u.slot]!, st.z[u.slot]!, st.radius[u.slot]!)) : units;
}
function alliesNear(world: MageWorld, x: number, z: number, r: number, team: number): Unit[] {
  const out: Unit[] = [];
  for (const id of world.state.units) {
    const u = unit(world, id);
    if (!u || u.gone || teamOf(world, u) !== team) continue;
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
  if (emo === EMO.rage) dmg *= MAGE.rageMul;
  const dealt = hurt(world, target, dmg, team, owner, false, emo);
  // The families' rules: some shrug off what a hit carries, or feed on it.
  if (!touched(target, emo)) return dealt;
  switch (emo) {
    case EMO.rage:
      target.vulnT = Math.max(target.vulnT, MAGE.vulnerableTime * dur);
      enrage(world, target);
      break;
    case EMO.fear:
      knock(world, target, fromX, fromZ, MAGE.fearKnock * power);
      scare(world, target, fromX, fromZ, MAGE.fearFlee * dur);
      break;
    case EMO.grief:
      slowAll(world, target, MAGE.griefSlowHit, MAGE.griefSlowTime * dur);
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

/* ===================================================== the six test spells */

/** Whatever happens to one of a link happens to the rest, once. */
function passOn(world: MageWorld, u: Unit, act: (v: Unit) => void): void {
  const st = world.state;
  if (u.linkT <= 0 || st.sharing) return;
  st.sharing = true;
  for (const id of [...st.units]) {
    const v = unit(world, id);
    if (v && v !== u && !v.gone && v.linkT > 0 && v.linkId === u.linkId) act(v);
  }
  st.sharing = false;
}

/** The families' rules hold for a spell made of areas: it works if any of its emotions reaches this body. */
function spellReaches(u: Unit, id: SixId): boolean {
  return u.family !== 'heart' && sixSpell(id).areas.some((e) => touched(u, e));
}

/** One of the six worked: its name over the place, once a cast. */
function tell(world: MageWorld, id: SixId, x: number, z: number): void {
  const st = world.state;
  const s = sixSpell(id);
  st.done[id] = (st.done[id] ?? 0) + 1;
  st.log.unshift(`${s.name}!`);
  if (st.log.length > 6) st.log.length = 6;
  world.emit({ kind: 'text', x, z, text: s.name, color: emoColor(s.areas[s.areas.length - 1]!) });
  world.emit({ kind: 'custom', type: 'spell', data: { id, x, z } });
}

function poof(world: MageWorld, u: Unit, emo: Emotion, count = 24): void {
  world.emit({ kind: 'burst', x: ux(world, u), z: uz(world, u), color: emoColor(emo), count, speed: 4 });
}

/** Goose: for a while it is a goose. gooseAct moves it. */
function makeGoose(world: MageWorld, u: Unit): void {
  passOn(world, u, (v) => makeGoose(world, v));
  if (!spellReaches(u, 'goose')) return;
  u.goose = MAGE.six.goose.time;
  u.stone = u.tipT = u.fleeT = u.frenzyT = 0;
  u.attackT = 0.5;
  poof(world, u, EMO.envy);
}

/** Every goose, whatever it was: at the nearest body, whoever's side it is on. */
function gooseAct(world: MageWorld, dt: number): void {
  const store = world.store;
  const g = MAGE.six.goose;
  for (const id of world.state.units) {
    const u = unit(world, id)!;
    if (u.goose <= 0 || u.gone) continue;
    u.wantX = u.wantZ = 0;
    u.attackT -= dt;
    const t = nearestTarget(world, u, true);
    if (!t) continue;
    const dx = store.x[t.slot]! - store.x[u.slot]!;
    const dz = store.z[t.slot]! - store.z[u.slot]!;
    const d = Math.hypot(dx, dz) || 1;
    store.yaw[u.slot] = Math.atan2(dx, dz);
    const gap = d - store.radius[u.slot]! - store.radius[t.slot]!;
    if (gap > g.reach * 0.6) {
      u.wantX = (dx / d) * g.speed;
      u.wantZ = (dz / d) * g.speed;
    }
    if (gap > g.reach || u.attackT > 0 || u.knockT > 0) continue;
    u.attackT = g.every;
    u.swingFlash = 0.15;
    world.emit({ kind: 'text', x: store.x[u.slot]!, z: store.z[u.slot]!, text: 'honk', color: 0xffffff });
    hurt(world, t, g.bite * (u.small > 0 ? MAGE.six.chop.hits : 1), NONE);
    if (t.stone <= 0) knock(world, t, store.x[u.slot]!, store.z[u.slot]!, g.nudge);
  }
}

/** Row of statues: stone, until its time is up or it is pushed over. */
function makeStone(world: MageWorld, u: Unit): void {
  passOn(world, u, (v) => makeStone(world, v));
  if (!spellReaches(u, 'statues') || u.tipT > 0) return;
  u.stone = MAGE.six.stone.time;
  u.knockT = u.fleeT = 0;
  poof(world, u, EMO.grief, 12);
}

/** Over it goes, leaning toward the next statue if one stands about that way. */
function topple(world: MageWorld, u: Unit, dx: number, dz: number): void {
  if (u.tipT > 0) return;
  const store = world.store;
  const k = MAGE.six.stone;
  const x = store.x[u.slot]!;
  const z = store.z[u.slot]!;
  const l = Math.hypot(dx, dz) || 1;
  u.tipX = dx / l;
  u.tipZ = dz / l;
  let bd: number = k.lean;
  const wayX = u.tipX;
  const wayZ = u.tipZ;
  for (const id of world.state.units) {
    const v = unit(world, id)!;
    if (v === u || v.gone || v.stone <= 0 || v.tipT > 0) continue;
    const ax = store.x[v.slot]! - x;
    const az = store.z[v.slot]! - z;
    const d = Math.hypot(ax, az) || 1;
    if (d >= bd || (ax * wayX + az * wayZ) / d < Math.cos(k.cone)) continue;
    bd = d;
    u.tipX = ax / d;
    u.tipZ = az / d;
  }
  u.tipT = k.fallTime;
  u.tipHit = [];
}

/** Statues going over: whoever they reach is hit, and another statue goes over too. */
function statuesFall(world: MageWorld, dt: number): void {
  const store = world.store;
  const k = MAGE.six.stone;
  for (const id of [...world.state.units]) {
    const u = unit(world, id);
    if (!u || u.gone || u.tipT <= 0) continue;
    const x = store.x[u.slot]!;
    const z = store.z[u.slot]!;
    for (const vid of [...world.state.units]) {
      const v = unit(world, vid);
      if (!v || v === u || v.gone || v.downedT > 0 || v.dodgeT > 0 || u.tipHit.includes(vid) || store.team[v.slot] === TEAM.players) continue;
      if (Math.hypot(store.x[v.slot]! - x, store.z[v.slot]! - z) > store.radius[u.slot]! + store.radius[v.slot]! + k.hit) continue;
      u.tipHit.push(vid);
      if (v.tipT > 0) continue;
      if (v.stone > 0) topple(world, v, u.tipX, u.tipZ);
      else {
        hurt(world, v, k.damage, TEAM.players);
        if (!v.gone) knock(world, v, x, z, k.knock);
      }
    }
    u.tipT -= dt;
    if (u.tipT > 0) continue;
    u.tipT = u.stone = 0;
    world.emit({ kind: 'custom', type: 'crash', data: { x: store.x[u.slot]!, z: store.z[u.slot]! } });
    hurt(world, u, k.damage, TEAM.players);
  }
}

/** Misery loves company: this body joins the slash's link. */
function tie(world: MageWorld, sh: Shot, u: Unit): void {
  sh.link ||= ++world.state.linkSeq;
  u.linkId = sh.link;
  u.linkT = MAGE.six.link.time;
}

/** A link of one is no company: it takes the nearest other enemy too. */
function tieSecond(world: MageWorld, sh: Shot, team: number): void {
  const mine: Unit[] = [];
  for (const id of world.state.units) {
    const u = unit(world, id)!;
    if (!u.gone && u.linkT > 0 && u.linkId === sh.link) mine.push(u);
  }
  if (mine.length !== 1) return;
  const a = mine[0]!;
  let best: Unit | undefined;
  let bd = Infinity;
  for (const v of enemiesNear(world, ux(world, a), uz(world, a), MAGE.six.link.reach, team)) {
    const d = Math.hypot(ux(world, v) - ux(world, a), uz(world, v) - uz(world, a));
    if (v !== a && d < bd && spellReaches(v, 'linked')) {
      bd = d;
      best = v;
    }
  }
  if (best) tie(world, sh, best);
}

/** The other pieces of a chopped body, still standing. */
function pieces(world: MageWorld, u: Unit): Unit[] {
  const out: Unit[] = [];
  for (const id of world.state.units) {
    const v = unit(world, id);
    if (v && !v.gone && v.copyOf === u.id) out.push(v);
  }
  return out;
}

/** Pocket size: one body becomes three tiny ones, its health shared out between them. */
function chop(world: MageWorld, u: Unit, dx: number, dz: number): void {
  if (u.small > 0 || !spellReaches(u, 'chop')) return;
  const store = world.store;
  const c = MAGE.six.chop;
  const s = u.slot;
  const arch = MAGE_ARCHETYPES[store.arch[s]!]!;
  const hp = store.hp[s]! / 3;
  const max = store.maxHp[s]! / 3;
  const r = store.radius[s]! * c.size;
  const x = store.x[s]!;
  const z = store.z[s]!;
  u.small = c.time;
  u.stone = u.tipT = 0;
  store.hp[s] = hp;
  store.maxHp[s] = max;
  store.radius[s] = r;
  poof(world, u, EMO.fear);
  for (const side of [-1, 1]) {
    // Beside it, across the cut.
    const p = addUnit(world, arch, u.role === 'foe' ? 'foe' : 'dummy', x - dz * side * c.apart, z + dx * side * c.apart, store.team[s]!, max, r, hp);
    p.copyOf = u.id;
    p.small = c.time;
    p.goose = u.goose;
    p.family = u.family;
    p.emo = u.emo;
    p.named = u.named;
    p.attackT = 0.6 + 0.3 * side;
    p.homeX = u.homeX - dz * side * c.apart;
    p.homeZ = u.homeZ + dx * side * c.apart;
    store.yaw[p.slot] = store.yaw[s]!;
    knock(world, p, x - dx * 0.5, z - dz * 0.5, 0.5);
  }
}

/** One of the pieces is beaten. The body lives on in the ones that are left. */
function losePiece(world: MageWorld, u: Unit): void {
  const store = world.store;
  poof(world, u, EMO.fear, 12);
  let gone = u;
  if (!u.copyOf) {
    gone = pieces(world, u)[0]!;
    store.teleport(u.slot, ux(world, gone), uz(world, gone));
    store.hp[u.slot] = store.hp[gone.slot]!;
  }
  gone.gone = true;
  gone.downedT = Infinity;
  store.hp[gone.slot] = 0;
  store.flags[gone.slot] = store.flags[gone.slot]! | Flags.DEAD;
}

/** Its time is up: whoever is left joins up again, with the health they have between them. */
function joinUp(world: MageWorld, u: Unit): void {
  const store = world.store;
  const s = u.slot;
  let hp = store.hp[s]!;
  for (const p of pieces(world, u)) {
    hp += store.hp[p.slot]!;
    p.gone = true;
    p.downedT = Infinity;
    store.hp[p.slot] = 0;
    store.flags[p.slot] = store.flags[p.slot]! | Flags.DEAD;
  }
  u.small = 0;
  store.maxHp[s] = store.maxHp[s]! * 3;
  store.hp[s] = hp;
  store.radius[s] = store.radius[s]! / MAGE.six.chop.size;
  poof(world, u, EMO.none, 14);
}

/** Behind you: gone, and out behind the nearest enemy. False when there is nobody to step behind. */
function stepBehind(world: MageWorld, u: Unit): boolean {
  const store = world.store;
  const map = world.state.map;
  const b = MAGE.six.behind;
  const x = ux(world, u);
  const z = uz(world, u);
  let best: Unit | undefined;
  let bd = Infinity;
  for (const v of enemiesNear(world, x, z, b.reach, teamOf(world, u))) {
    const d = Math.hypot(ux(world, v) - x, uz(world, v) - z);
    if (v.family !== 'heart' && v.downedT <= 0 && d < bd) {
      bd = d;
      best = v;
    }
  }
  if (!best) return false;
  const yaw = store.yaw[best.slot]! + Math.PI;
  // Behind it, or as near to behind it as the room allows.
  for (const a of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, 2.5, -2.5]) {
    const px = ux(world, best) + Math.sin(yaw + a) * b.back;
    const pz = uz(world, best) + Math.cos(yaw + a) * b.back;
    if (resolveCircleVsTilemap(map, px, pz, store.radius[u.slot]!, world.state.scratch)) continue;
    world.emit({ kind: 'burst', x, z, color: emoColor(EMO.fear), count: 26, speed: 3 });
    store.teleport(u.slot, px, pz);
    store.yaw[u.slot] = Math.atan2(ux(world, best) - px, uz(world, best) - pz);
    world.emit({ kind: 'burst', x: px, z: pz, color: emoColor(EMO.fear), count: 26, speed: 3 });
    u.unseen = b.unseen;
    u.dodgeT = MAGE.dodgeTime;
    u.dodgeVx = u.dodgeVz = 0;
    tell(world, 'behind', px, pz);
    return true;
  }
  return false;
}

/** Whether a point is in an Echo chamber. */
function inEcho(world: MageWorld, x: number, z: number): boolean {
  const store = world.store;
  for (let i = 0; i < store.count; i++) {
    if (store.arch[i] !== MA.field) continue;
    const f = store.cold[i] as Field;
    if (f.echo && f.life > 0 && inField(world, f, x, z)) return true;
  }
  return false;
}

/** The sword's cut, flying: through everyone in its path, picking up areas like a bolt. */
function moveSlashes(world: MageWorld, dt: number): void {
  const store = world.store;
  const st = world.state;
  const k = MAGE.six.slash;
  const n = store.count;
  for (let i = 0; i < n; i++) {
    if (store.arch[i] !== MA.slash) continue;
    const sh = store.cold[i] as Shot;
    if (sh.left <= 0) continue;
    const team = store.team[i]!;
    const x0 = store.x[i]!;
    const z0 = store.z[i]!;
    const f = calmFactor(world, x0, z0, team);
    let x1 = x0 + sh.vx * dt * f;
    let z1 = z0 + sh.vz * dt * f;
    const step = Math.hypot(x1 - x0, z1 - z0);
    sh.left -= step;
    crossAreas(world, i, sh, x0, z0, x1, z1, team);
    let stop = sh.left <= 0;
    for (let j = 0; j < store.count && !stop; j++) {
      if (store.arch[j] !== MA.wall || store.team[j] === team) continue;
      const w = store.cold[j] as WallE;
      const p = closestOnSegment(w.ax, w.az, w.bx, w.bz, x1, z1);
      if (Math.hypot(x1 - p.x, z1 - p.z) <= MAGE.wallThick) stop = true;
    }
    if (!stop && resolveCircleVsTilemap(st.map, x1, z1, 0.15, st.scratch)) {
      stop = true;
      x1 = x0;
      z1 = z0;
    }
    const v = Math.hypot(sh.vx, sh.vz) || 1;
    const dx = sh.vx / v;
    const dz = sh.vz / v;
    // Across its whole width, just before and just behind its edge.
    for (const id of [...st.units]) {
      const u = unit(world, id);
      if (!u || u.gone || u.downedT > 0 || u.dodgeT > 0 || store.team[u.slot] === team || sh.cut!.includes(id)) continue;
      const ax = store.x[u.slot]! - x1;
      const az = store.z[u.slot]! - z1;
      const r = store.radius[u.slot]!;
      const along = ax * dx + az * dz;
      if (Math.abs(ax * dz - az * dx) > k.half + r || along > r + 0.15 || along < -(step + r + 0.6)) continue;
      sh.cut!.push(id);
      slashHits(world, sh, u, team, dx, dz);
    }
    store.x[i] = x1;
    store.z[i] = z1;
    if (!stop) continue;
    sh.left = 0;
    if (sh.link) tieSecond(world, sh, team);
    world.despawnLater(sh.id);
    if (!sh.told) logCast(world, team, 'bolt', sh.emo, sh.land, 'slash');
  }
}

/** What a slash does to one body in its path. */
function slashHits(world: MageWorld, sh: Shot, u: Unit, team: number, dx: number, dz: number): void {
  const k = MAGE.six.slash;
  const owner = unit(world, sh.owner);
  const x = ux(world, u);
  const z = uz(world, u);
  const id = sixOf('sword', 'bolt', sh.emo, sh.land);
  if (id && spellReaches(u, id)) {
    if (!sh.told) tell(world, id, x, z);
    sh.told = true;
    world.state.sharing = true; // the cut itself is not passed on: each one in the path gets its own
    hurt(world, u, k.spellDamage * sh.mul, team, owner);
    world.state.sharing = false;
    if (u.gone) return;
    if (id === 'statues') makeStone(world, u);
    else if (id === 'linked') tie(world, sh, u);
    else chop(world, u, dx, dz);
    return;
  }
  let power = sh.mul;
  if (sh.land === EMO.rage) power *= MAGE.landRage;
  applyCarried(world, sh.emo, u, team, owner, k.damage, x - dx, z - dz, power, sh.land === EMO.calm ? MAGE.landCalm : 1);
  if (sh.emo === EMO.none && !u.gone) knock(world, u, x - dx, z - dz, k.knock);
}

/* ======================================================= family rules */

/**
 * How much of a hit carrying `emo` reaches this body (the families' rules,
 * Gus 2026-12-18): the Unquiet feed on their own emotion and take extra from
 * its opposite; demons take only their counter (more once named), and a boss
 * nothing while its heart beats; witch hunters resist anything with an
 * emotion. Everyone else takes it at face value.
 */
function familyMul(u: Unit, emo: Emotion): { mul: number; feed: boolean; note: string } {
  switch (u.family) {
    case 'unquiet':
      if (emo !== EMO.none && emo === u.emo) return { mul: 0, feed: true, note: '' };
      if (emo !== EMO.none && emo === OPPOSITE[u.emo]) return { mul: MAGE.unquiet.oppositeMul, feed: false, note: '' };
      return { mul: 1, feed: false, note: '' };
    case 'demon':
    case 'boss':
      if (u.heart) return { mul: 0, feed: false, note: 'its heart is elsewhere' };
      if (emo === EMO.none || emo !== u.emo) return { mul: MAGE.demon.chip, feed: false, note: 'shrugs it off' };
      return { mul: u.named ? MAGE.demon.namedMul : 1, feed: false, note: '' };
    case 'hunter':
      return emo === EMO.none ? { mul: 1, feed: false, note: '' } : { mul: MAGE.hunter.resist, feed: false, note: 'resists' };
    default:
      return { mul: 1, feed: false, note: '' };
  }
}

/** Whether a hit's or a field's effects (slow, flee, steal, knockback...) reach this body. */
function touched(u: Unit, emo: Emotion): boolean {
  switch (u.family) {
    case 'unquiet':
      return emo === EMO.none || emo !== u.emo;
    case 'demon':
    case 'boss':
      return !u.heart && emo !== EMO.none && emo === u.emo;
    case 'hunter':
      return emo === EMO.none;
    default:
      return true;
  }
}

/** Rage on a beast: a frenzy that bites whatever is nearest, its own pack included. */
function enrage(world: MageWorld, u: Unit): void {
  if (u.family !== 'beast' || u.gone) return;
  if (u.frenzyT <= 0) world.emit({ kind: 'text', x: world.store.x[u.slot]!, z: world.store.z[u.slot]!, text: 'frenzy', color: emoColor(EMO.rage) });
  u.frenzyT = MAGE.beast.frenzyTime;
}

/** Fear: flee from a point. On a beast the whole pack near it scatters, each its own way. */
function scare(world: MageWorld, u: Unit, fromX: number, fromZ: number, t: number): void {
  if (!touched(u, EMO.fear)) return;
  u.fleeT = Math.max(u.fleeT, t);
  u.fleeX = fromX;
  u.fleeZ = fromZ;
  if (u.family !== 'beast') return;
  const store = world.store;
  const ux0 = store.x[u.slot]!;
  const uz0 = store.z[u.slot]!;
  let k = 0;
  for (const id of world.state.units) {
    const b = unit(world, id);
    if (!b || b.gone || b.family !== 'beast') continue;
    const bx = store.x[b.slot]!;
    const bz = store.z[b.slot]!;
    if (Math.hypot(bx - ux0, bz - uz0) > MAGE.beast.packReach) continue;
    // Away from the scare, each turned a little further to one side or the other.
    let dx = bx - fromX;
    let dz = bz - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    const side = k % 2 === 0 ? 1 : -1;
    const a = side * MAGE.beast.scatterSpread * Math.ceil(k / 2);
    const rx = dx * Math.cos(a) - dz * Math.sin(a);
    const rz = dx * Math.sin(a) + dz * Math.cos(a);
    // Flee from a point just behind it along the turned direction.
    b.fleeX = bx - rx;
    b.fleeZ = bz - rz;
    b.fleeT = Math.max(b.fleeT, MAGE.beast.scatterTime);
    b.frenzyT = 0;
    k++;
  }
  if (k > 1) world.emit({ kind: 'text', x: ux0, z: uz0, text: 'the pack scatters', color: emoColor(EMO.fear) });
}

/** A knockback from Fear (staff, scythe, walls, landings): on a beast it scatters the pack too. */
function knockFear(world: MageWorld, u: Unit, fromX: number, fromZ: number, distance: number): void {
  if (!touched(u, EMO.fear)) return;
  knock(world, u, fromX, fromZ, distance);
  if (u.family === 'beast') scare(world, u, fromX, fromZ, MAGE.fearFlee);
}

/** A foe falls for good: the Unquiet leave their emotion behind; a heart frees its boss. */
function fall(world: MageWorld, u: Unit): void {
  if (u.gone) return;
  const store = world.store;
  const st = world.state;
  const s = u.slot;
  const x = store.x[s]!;
  const z = store.z[s]!;
  u.gone = true;
  u.downedT = Infinity;
  u.arm = null;
  store.hp[s] = 0;
  store.flags[s] = store.flags[s]! | Flags.DEAD;
  world.emit({ kind: 'burst', x, z, color: u.family === 'unquiet' ? emoColor(u.emo) : 0xffffff, count: 30, speed: 5 });
  if (u.family === 'unquiet' && u.emo !== EMO.none) {
    // Its emotion stays where it fell: a neutral field anyone can weave.
    shapeField(world, world.spawn<Field>('field', x, z, {
      team: TEAM.neutral,
      state: u.emo,
      yaw: store.yaw[s]!,
      radius: MAGE.fieldRadius,
      hp: MAGE.unquiet.dropLife,
      maxHp: MAGE.unquiet.dropLife,
      flags: Flags.IMMOVABLE | Flags.NO_SEPARATE,
      cold: { kind: 'field', emo: u.emo, owner: 0, life: MAGE.unquiet.dropLife, big: false, permanent: false, stolen: false }
    }));
    world.emit({ kind: 'text', x, z, text: `${label(u.emo)} left behind`, color: emoColor(u.emo) });
  } else if (u.family === 'heart') {
    for (const id of st.units) {
      const b = unit(world, id);
      if (b && b.heart === u.id) {
        b.heart = 0;
        world.emit({ kind: 'text', x: store.x[b.slot]!, z: store.z[b.slot]!, text: 'its heart is broken', color: 0xffffff });
      }
    }
    world.emit({ kind: 'text', x, z, text: 'heart broken', color: 0xff6a6a });
  } else world.emit({ kind: 'text', x, z, text: 'falls', color: 0xffffff });
}

/** The units a foe (or the armed ally) may go for: the other sides' bodies, never a hidden heart. */
function nearestTarget(world: MageWorld, u: Unit, anyone: boolean): Unit | undefined {
  const store = world.store;
  const x = store.x[u.slot]!;
  const z = store.z[u.slot]!;
  const team = store.team[u.slot]!;
  let best: Unit | undefined;
  let bd = Infinity;
  for (const id of world.state.units) {
    const t = unit(world, id);
    if (!t || t === u || t.gone || t.downedT > 0 || t.family === 'heart' || t.unseen > 0) continue;
    if (!anyone && store.team[t.slot] === team) continue;
    const d = Math.hypot(store.x[t.slot]! - x, store.z[t.slot]! - z);
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  return best;
}

/* ================================================================ casting */

function takeEmpower(u: Unit): number {
  if (!u.empower) return 1;
  u.empower = false;
  return MAGE.empowerMul;
}

function startRecovery(world: MageWorld, u: Unit, shape: keyof typeof MAGE.recovery | 'slash', crossed: boolean, extra = 1): void {
  if (u.role !== 'mage') return;
  const st = world.state;
  st.recover = (shape === 'slash' ? MAGE.six.slash.recovery : MAGE.recovery[shape]) * (crossed ? MAGE.crossedRecovery : 1) * extra;
  st.recoverMax = st.recover;
}

/** A bolt or orb toward a point. `carry`: an emotion it starts with (an Unquiet spirit's own). */
function fireShot(world: MageWorld, caster: Unit, shape: 'bolt' | 'orb' | 'slash', tx: number, tz: number, carry: Emotion = EMO.none, echoOf: Shot | null = null): Shot {
  const store = world.store;
  const team = teamOf(world, caster);
  const x = store.x[caster.slot]!;
  const z = store.z[caster.slot]!;
  let dx = tx - x;
  let dz = tz - z;
  const d = Math.hypot(dx, dz) || 1;
  dx /= d;
  dz /= d;
  const slash = MAGE.six.slash;
  const speed = shape === 'bolt' ? MAGE.boltSpeed : shape === 'slash' ? slash.speed : MAGE.orbSpeed;
  const range = shape === 'bolt' ? MAGE.boltRange : shape === 'slash' ? slash.range : MAGE.orbRange;
  const r = shape === 'bolt' ? MAGE.boltRadius : shape === 'slash' ? slash.half : MAGE.orbRadius;
  const sx = x + dx * (caster.role === 'caster' ? 0.6 : 0.5);
  const sz = z + dz * (caster.role === 'caster' ? 0.6 : 0.5);
  // Recovery is chosen at the cast: does the path ahead cross a field it can carry?
  const crossed = !echoOf && fieldsOnPath(world, x, z, x + dx * range, z + dz * range, team).length > 0;
  const shot = world.spawn<Shot>(shape, sx, sz, {
    team,
    radius: r,
    yaw: Math.atan2(dx, dz),
    state: echoOf ? echoOf.emo | (echoOf.land << 4) : carry,
    flags: Flags.PROJECTILE | Flags.NO_SEPARATE,
    cold: {
      kind: 'shot', shape, owner: caster.id, vx: dx * speed, vz: dz * speed, left: range,
      emo: echoOf ? echoOf.emo : carry, land: echoOf ? echoOf.land : EMO.none, crossed: echoOf ? [NONE, NONE] : carry ? [NONE] : [],
      mul: echoOf ? echoOf.mul : takeEmpower(caster), weapon: EMO.none, ...(shape === 'slash' ? { cut: [] } : {})
    }
  });
  if (echoOf) return shot;
  store.yaw[caster.slot] = Math.atan2(dx, dz);
  startRecovery(world, caster, shape, crossed);
  return shot;
}

/** The first two areas a cast from here would go through (two of one emotion in a row are one). */
function areasAhead(world: MageWorld, x: number, z: number, dx: number, dz: number, range: number, team: number): [Emotion, Emotion] {
  const on = fieldsOnPath(world, x, z, x + dx * range, z + dz * range, team);
  const first = on[0]?.emo ?? EMO.none;
  return [first, on.find((f) => f.emo !== first)?.emo ?? EMO.none];
}

/** Cast in an Echo chamber: the same spell again, a random way. It is the spell the first is about to be. */
function echoCast(world: MageWorld, u: Unit, shape: CastShape, first: Shot | null, tx: number, tz: number): void {
  const store = world.store;
  const x = store.x[u.slot]!;
  const z = store.z[u.slot]!;
  const min = MAGE.six.echo.turn;
  const a = Math.atan2(tx - x, tz - z) + min + world.rng.float() * (Math.PI * 2 - min * 2);
  const d = Math.max(1, Math.hypot(tx - x, tz - z));
  const ex = x + Math.sin(a) * d;
  const ez = z + Math.cos(a) * d;
  if (first) {
    const v = Math.hypot(first.vx, first.vz) || 1;
    const [emo, land] = areasAhead(world, x, z, first.vx / v, first.vz / v, first.left, teamOf(world, u));
    fireShot(world, u, first.shape as 'bolt' | 'orb' | 'slash', ex, ez, EMO.none, { ...first, emo, land });
  } else if (shape === 'wall') castWall(world, u, ex, ez);
  else return;
  world.emit({ kind: 'custom', type: 'echo', data: { x, z } });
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
    // It spreads from where you aimed, on the way the field was going.
    const at = fieldSpot(world, u, tx, tz, MAGE.zoneRange);
    const was = f.shape && !f.permanent ? readYaw(store.yaw[f.slot]!).push : 0;
    if (was) at.yaw = store.yaw[f.slot]!;
    const big = world.spawn<Field>('field', at.x, at.z, {
      team,
      state: f.emo | FIELD.BIG,
      yaw: at.yaw,
      radius: MAGE.bigFieldRadius,
      hp: MAGE.bigFieldLife,
      maxHp: MAGE.bigFieldLife,
      flags: Flags.IMMOVABLE | Flags.NO_SEPARATE,
      cold: { kind: 'field', emo: f.emo, owner: u.id, life: MAGE.bigFieldLife, big: true, permanent: false, stolen: false }
    });
    if (u.role === 'mage' && world.state.six && sixOf(world.state.weapon, 'zone', f.emo) === 'echo') {
      big.echo = true;
      store.state[big.slot] = store.state[big.slot]! | FIELD.ECHO;
      tell(world, 'echo', at.x, at.z);
    }
    shapeField(world, big, was);
    world.emit({ kind: 'burst', x: p.x, z: p.z, color: emoColor(f.emo), count: 30, speed: 3 });
  } else {
    const at = fieldSpot(world, u, tx, tz, MAGE.zoneRange);
    shapeField(world, world.spawn<ZoneE>('zone', at.x, at.z, {
      team,
      state: EMO.none,
      yaw: at.yaw,
      radius: MAGE.zoneRadius,
      hp: MAGE.zoneLife,
      maxHp: MAGE.zoneLife,
      flags: Flags.IMMOVABLE | Flags.NO_SEPARATE,
      cold: { kind: 'zone', emo: EMO.none, owner: u.id, life: MAGE.zoneLife, pulse: 0, radius: MAGE.zoneRadius, damage: MAGE.zoneDamage * mul, share: 1 }
    }));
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
  const sword = !arm && u.role === 'mage' && world.state.six && world.state.weapon === 'sword';
  let damage = info ? info.damage : sword ? MAGE.six.cut.damage : MAGE.staffDamage;
  const reach = info ? info.reach : sword ? MAGE.six.cut.reach : MAGE.staffReach;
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
    hurt(world, t, damage, team, u, false, emo);
    // Any close hit pushes a statue over, whatever it carries.
    if (t.stone > 0 && !t.gone) {
      topple(world, t, dx, dz);
      continue;
    }
    if (primed && touched(t, EMO.grief)) slow(t, MAGE.griefSlowHit, MAGE.griefSlowTime);
    if (arm) weaponEffect(world, arm.emo, u, t, x, z, last ? MAGE.armStrong : 1);
    else if (touched(t, emo)) {
      switch (emo) {
        case EMO.none:
          knock(world, t, x, z, MAGE.staffKnock);
          break;
        case EMO.rage:
          knock(world, t, x, z, MAGE.staffKnock);
          enrage(world, t);
          break;
        case EMO.fear:
          knockFear(world, t, x, z, MAGE.staffFearKnock);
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
  // The Loom reversal: a staff hit sends an enemy spell in reach back where it came from, as its opposite.
  if (!arm) reverseSpells(world, u, x, z, fx, fz, reach);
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
    if (u.role === 'mage') logCast(world, team, 'staff', emo, EMO.none, sword ? 'sword' : '');
    startRecovery(world, u, 'staff', emo !== EMO.none);
  }
}

/**
 * The Loom reversal (my reading of the reference: a spell sent back the way
 * it came turns into its opposite): enemy bolts and orbs within a staff hit's
 * reach and arc fly back at whoever cast them, now the swinger's, carrying
 * the opposite emotion and landing as the opposite too.
 */
function reverseSpells(world: MageWorld, u: Unit, x: number, z: number, fx: number, fz: number, reach: number): void {
  const store = world.store;
  const team = store.team[u.slot]!;
  for (let i = 0; i < store.count; i++) {
    const a = store.arch[i]!;
    if ((a !== MA.bolt && a !== MA.orb) || store.team[i] === team) continue;
    const dx = store.x[i]! - x;
    const dz = store.z[i]! - z;
    const d = Math.hypot(dx, dz);
    if (d > reach + store.radius[i]!) continue;
    if (d > 0.3 && (dx * fx + dz * fz) / d < Math.cos(MAGE.staffArc)) continue;
    const sh = store.cold[i] as Shot;
    if (sh.left <= 0) continue;
    // Back at its caster if it still stands, else straight back.
    const from = unit(world, sh.owner);
    let vx = -sh.vx;
    let vz = -sh.vz;
    if (from && !from.gone) {
      vx = store.x[from.slot]! - store.x[i]!;
      vz = store.z[from.slot]! - store.z[i]!;
    }
    const l = Math.hypot(vx, vz) || 1;
    sh.vx = (vx / l) * MAGE.reverseSpeed;
    sh.vz = (vz / l) * MAGE.reverseSpeed;
    sh.left = MAGE.reverseRange;
    sh.owner = u.id;
    sh.emo = OPPOSITE[sh.emo];
    sh.land = OPPOSITE[sh.land];
    sh.crossed = sh.land ? [NONE, NONE] : sh.emo ? [NONE] : [];
    store.team[i] = team;
    store.state[i] = sh.emo | (sh.land << 4);
    store.yaw[i] = Math.atan2(sh.vx, sh.vz);
    world.emit({ kind: 'text', x: store.x[i]!, z: store.z[i]!, text: sh.emo ? `reversed: ${label(sh.emo)}` : 'reversed', color: emoColor(sh.emo) });
    world.emit({ kind: 'burst', x: store.x[i]!, z: store.z[i]!, color: emoColor(sh.emo), count: 14, speed: 3 });
    logCast(world, team, 'staff', sh.emo, sh.land, 'Loom reversal');
  }
}

/** What each Arm weapon adds to a hit (its first pass, from the page's grid). */
function weaponEffect(world: MageWorld, emo: Emotion, holder: Unit, t: Unit, x: number, z: number, power: number): void {
  if (!touched(t, emo)) return;
  switch (emo) {
    case EMO.none:
      knock(world, t, x, z, MAGE.staffKnock * power);
      break;
    case EMO.rage:
      knock(world, t, x, z, MAGE.staffKnock * power);
      enrage(world, t);
      break;
    case EMO.fear:
      knockFear(world, t, x, z, MAGE.scytheKnock * power);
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
    hurt(world, t, dmg, team, u, false, arm.emo);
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
  if (u.role === 'mage' && world.state.six && sixOf(world.state.weapon, 'dodge', emo) === 'behind' && stepBehind(world, u)) return;
  switch (emo) {
    case EMO.rage:
      u.empower = true;
      world.emit({ kind: 'text', x, z, text: 'next cast stronger', color: emoColor(EMO.rage) });
      break;
    case EMO.fear:
      for (const t of enemiesNear(world, x, z, MAGE.dodgeFearReach, team)) {
        if (!touched(t, EMO.fear)) continue;
        knock(world, t, x, z, MAGE.dodgeFearKnock);
        scare(world, t, x, z, MAGE.fearFlee);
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

function dropField(world: MageWorld, u: Unit, emo: Emotion, tx: number, tz: number, list: number[], range: number = MAGE.fieldRange, px = 0, pz = 0): void {
  const store = world.store;
  const team = teamOf(world, u);
  const p = fieldSpot(world, u, tx, tz, range, px, pz);
  const f = world.spawn<Field>('field', p.x, p.z, {
    team,
    state: emo,
    yaw: p.yaw,
    radius: MAGE.fieldRadius,
    hp: MAGE.fieldLife,
    maxHp: MAGE.fieldLife,
    flags: Flags.IMMOVABLE | Flags.NO_SEPARATE,
    cold: { kind: 'field', emo, owner: u.id, life: MAGE.fieldLife, big: false, permanent: false, stolen: false }
  });
  shapeField(world, f, p.push);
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
  foesAct(world, dt);
  gooseAct(world, dt);
  allyAct(world, dt);
  moveUnits(world, dt);
  statuesFall(world, dt);
  moveShots(world, dt);
  moveSlashes(world, dt);
  wallsAndZones(world, dt);
  huntersErase(world);
  envyTakesFields(world);
  fieldsAge(world, dt);
  pruneFallen(world);
  waves(world, dt);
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
      case 'shapes':
        st.shapes = !!(cmd.data as { on: boolean }).on;
        // What is always there changes at once; the rest as it is dropped.
        for (let i = 0; i < world.store.count; i++) {
          const f = world.store.cold[i] as Field;
          if (world.store.arch[i] !== MA.field || !f.permanent) continue;
          f.shape = undefined;
          world.store.state[i] = world.store.state[i]! & ~FIELD.SHAPED;
          shapeField(world, f);
        }
        break;
      case 'casterFields':
        st.casterFields = !!(cmd.data as { on: boolean }).on;
        break;
      case 'six':
        st.six = !!(cmd.data as { on: boolean }).on;
        break;
      case 'weapon': {
        const w = (cmd.data as { weapon: CarriedWeapon }).weapon;
        if (w !== 'staff' && w !== 'sword') break;
        st.weapon = w;
        st.loadout = [...SIX_LOADOUT[w]];
        break;
      }
      case 'spawn': {
        const set = (cmd.data as { set: EnemySet }).set;
        if (ENEMY_SETS.includes(set)) spawnSet(world, set);
        break;
      }
    }
    if (mage.downedT > 0) continue;
    switch (cmd.type) {
      case 'cast': {
        if (st.recover > 0 || mage.dodgeT > 0) break;
        const c = cmd.data as { shape: CastShape; x: number; z: number };
        if (!Number.isFinite(c.x) || !Number.isFinite(c.z)) break;
        const echo = st.six && inEcho(world, store.x[mage.slot]!, store.z[mage.slot]!);
        let first: Shot | null = null;
        if (c.shape === 'bolt' || c.shape === 'orb') first = fireShot(world, mage, c.shape === 'bolt' && st.six && st.weapon === 'sword' ? 'slash' : c.shape, c.x, c.z);
        else if (c.shape === 'wall') castWall(world, mage, c.x, c.z);
        else if (c.shape === 'zone') castZone(world, mage, c.x, c.z);
        else if (c.shape === 'arm') castArm(world, mage, c.x, c.z);
        if (echo) echoCast(world, mage, c.shape, first, c.x, c.z);
        mage.unseen = 0;
        break;
      }
      case 'drop': {
        if (st.dropCd > 0) break;
        const slot = d.slot ?? -1;
        const emo = st.loadout[slot];
        if (emo === undefined || !Number.isFinite(d.x) || !Number.isFinite(d.z)) break;
        dropField(world, mage, emo, d.x!, d.z!, st.ownFields, MAGE.fieldRange, Number.isFinite(d.px) ? d.px : 0, Number.isFinite(d.pz) ? d.pz : 0);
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
        mage.unseen = 0;
        break;
      case 'throw':
        if (st.recover > 0 || !mage.arm || !Number.isFinite(d.x) || !Number.isFinite(d.z)) break;
        throwWeapon(world, mage, d.x!, d.z!);
        mage.unseen = 0;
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
    const tiny = u.small > 0;
    u.inMul = 1;
    u.outMul = tiny ? MAGE.six.chop.hits : 1;
    u.knockMul = tiny ? MAGE.six.chop.knocked : u.goose > 0 ? MAGE.six.goose.knocked : 1;
    u.slowImmune = u.noHeal = u.buffSafe = false;
  }
  for (let i = 0; i < store.count; i++) {
    if (store.arch[i] !== MA.field) continue;
    const fteam = store.team[i]!;
    const f = store.cold[i] as Field;
    const fx = store.x[i]!;
    const fz = store.z[i]!;
    for (const id of st.units) {
      const u = unit(world, id)!;
      if (u.downedT > 0) continue;
      const s = u.slot;
      if (!inField(world, f, store.x[s]!, store.z[s]!)) continue;
      // The Unquiet feel every field of their emotion or its opposite, whoever owns it (world ones too).
      if (u.family === 'unquiet' && f.emo === u.emo) {
        heal(world, u, MAGE.unquiet.feedPerSec * dt, true);
        continue;
      }
      if (u.family === 'unquiet' && f.emo === OPPOSITE[u.emo]) {
        hurt(world, u, MAGE.unquiet.oppositeDrain * dt, NONE, undefined, true);
        continue;
      }
      if (fteam === TEAM.neutral) continue; // world-object fields are sources only
      const ally = store.team[s] === fteam;
      // Enemy sides reach only those the family rules let them (demons, witch hunters).
      if (!ally && !touched(u, f.emo)) continue;
      if (u.family === 'hunter') continue;
      switch (f.emo) {
        case EMO.rage:
          if (ally) u.outMul = MAGE.rageOut;
          else {
            u.inMul = MAGE.rageIn;
            enrage(world, u);
          }
          break;
        case EMO.fear:
          if (ally) u.knockMul = MAGE.fearKnockAlly;
          else if (u.stone <= 0) {
            // Out across its edge, not along its length.
            const ax = store.x[s]! - fx;
            const az = store.z[s]! - fz;
            const l = Math.hypot(ax, az) || 1;
            const out = f.shape ? wayOut(f.shape, store.x[s]!, store.z[s]!) : { x: ax / l, z: az / l };
            const push = MAGE.fearPush * dt * (u.role === 'caster' ? 0.5 : 1);
            store.x[s] = store.x[s]! + out.x * push;
            store.z[s] = store.z[s]! + out.z * push;
            if (u.family === 'beast' && u.fleeT <= 0) scare(world, u, store.x[s]! - out.x, store.z[s]! - out.z, MAGE.fearFlee);
          }
          break;
        case EMO.grief:
          if (ally) u.slowImmune = true;
          else {
            slow(u, MAGE.griefSlow, 0.1);
            hurt(world, u, MAGE.griefDrain * dt, fteam, undefined, true, EMO.grief);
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
      hurt(world, u, u.drainDps * dt, teamOf(world, u) === TEAM.players ? TEAM.enemies : TEAM.players, undefined, true, EMO.grief);
      if (u.drainT <= 0) u.drainDps = 0;
    }
    if (u.dodgeT > 0) u.dodgeT -= dt;
    if (u.frenzyT > 0) u.frenzyT -= dt;
    if (u.goose > 0 && (u.goose -= dt) <= 0) {
      u.goose = 0;
      poof(world, u, EMO.envy, 16);
    }
    // A statue on its way down stays one until it lands.
    if (u.stone > 0 && u.tipT <= 0) u.stone = Math.max(0, u.stone - dt);
    if (u.linkT > 0) u.linkT = Math.max(0, u.linkT - dt);
    if (u.unseen > 0) u.unseen = Math.max(0, u.unseen - dt);
    if (u.small > 0 && !u.gone && !u.copyOf && (u.small -= dt) <= 0) joinUp(world, u);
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
    if (u.mark) bits |= UNIT.MARK;
    store.state[s] = bits;
    if (u.downedT > 0) store.flags[s] = store.flags[s]! | Flags.DEAD;
    else store.flags[s] = store.flags[s]! & ~Flags.DEAD;
  }
}

/** The enemy caster: a plain bolt at the mage, and (when on) one of its fields under the mage. */
function enemyCaster(world: MageWorld, dt: number): void {
  const st = world.state;
  const c = st.caster === NONE ? undefined : unit(world, st.caster);
  const m = unit(world, st.mage)!;
  const store = world.store;
  if (!c || m.downedT > 0 || m.unseen > 0 || c.goose > 0 || c.stone > 0) return;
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

/**
 * The family sets' simple behaviour, enough to test each rule: everyone goes
 * for the nearest body of another side (witch hunters are a side of their
 * own, so they fight everyone, and everyone fights them). Beasts, demons and
 * hunters close in and strike; a boss smashes all around it; the Unquiet and
 * dark sorcerers keep their distance and cast, the sorcerers laying their own
 * fields under their target to cast through.
 */
function foesAct(world: MageWorld, dt: number): void {
  const st = world.state;
  const store = world.store;
  const mage = unit(world, st.mage)!;
  const mx = store.x[mage.slot]!;
  const mz = store.z[mage.slot]!;
  // Name stones: walk up to one to learn its demon's name.
  for (const sid of st.stones) {
    const s = store.slot(sid);
    if (s < 0) continue;
    const stone = store.cold[s] as Stone;
    if (stone.read || mage.downedT > 0) continue;
    if (Math.hypot(store.x[s]! - mx, store.z[s]! - mz) > MAGE.demon.nameReach + MAGE.mageRadius) continue;
    stone.read = true;
    store.state[s] = 1;
    const d = unit(world, stone.demon);
    if (d && !d.gone) {
      d.named = true;
      world.emit({ kind: 'text', x: store.x[s]!, z: store.z[s]!, text: `${d.name}: ${label(d.emo)} binds it`, color: emoColor(d.emo) });
    }
  }
  for (const id of st.units) {
    const u = unit(world, id)!;
    if (!isFoe(u)) continue;
    const s = u.slot;
    const x = store.x[s]!;
    const z = store.z[s]!;
    if (u.goose > 0) continue; // gooseAct has it
    u.wantX = u.wantZ = 0;
    if (u.stone > 0) continue;
    if (u.family === 'heart') {
      u.mark = store.hp[s]! < store.maxHp[s]! || (mage.downedT <= 0 && Math.hypot(mx - x, mz - z) <= MAGE.boss.heartReveal);
      continue;
    }
    u.mark = u.family === 'beast' ? u.frenzyT > 0 : u.named;
    u.attackT -= dt;
    const frenzy = u.family === 'beast' && u.frenzyT > 0;
    const t = nearestTarget(world, u, frenzy);
    u.target = t ? t.id : NONE;
    if (!t) continue;
    const tx = store.x[t.slot]!;
    const tz = store.z[t.slot]!;
    let dx = tx - x;
    let dz = tz - z;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    store.yaw[s] = Math.atan2(dx, dz);
    const busy = u.fleeT > 0 || u.knockT > 0;
    const gap = d - store.radius[s]! - store.radius[t.slot]!;
    switch (u.family) {
      case 'beast':
      case 'demon':
      case 'boss':
      case 'hunter': {
        const f = MAGE[u.family];
        const reach = f.reach;
        const speed = f.speed * (frenzy ? MAGE.beast.frenzySpeed : 1);
        if (gap > reach * 0.7) {
          u.wantX = dx * speed;
          u.wantZ = dz * speed;
        }
        if (busy || gap > reach || u.attackT > 0) break;
        u.attackT = u.family === 'beast' ? MAGE.beast.every : u.family === 'demon' ? MAGE.demon.every : u.family === 'boss' ? MAGE.boss.every : MAGE.hunter.every;
        u.swingFlash = 0.15;
        world.emit({ kind: 'custom', type: 'swing', data: { x, z, yaw: store.yaw[s]!, reach: reach + store.radius[s]!, emo: EMO.none, armed: false } });
        if (u.family === 'boss') {
          // A smash: everyone of another side around it.
          for (const v of enemiesNear(world, x, z, reach + store.radius[s]!, store.team[s]!)) if (v.family !== 'heart') hurt(world, v, MAGE.boss.smash, store.team[s]!, u);
        } else {
          const dmg = u.family === 'beast' ? MAGE.beast.bite * (frenzy ? MAGE.beast.frenzyBite : 1) : u.family === 'demon' ? MAGE.demon.claw : MAGE.hunter.cut;
          // A frenzied beast bites its own pack too: damage from no side.
          hurt(world, t, dmg, store.team[t.slot] === store.team[s] ? NONE : store.team[s]!, u);
        }
        break;
      }
      case 'unquiet':
      case 'sorcerer': {
        const f = u.family === 'unquiet' ? MAGE.unquiet : MAGE.sorcerer;
        if (d > f.keepAt + 0.5) {
          u.wantX = dx * f.speed;
          u.wantZ = dz * f.speed;
        } else if (d < f.keepAt - 1.5) {
          u.wantX = -dx * f.speed;
          u.wantZ = -dz * f.speed;
        }
        if (busy) break;
        if (u.family === 'unquiet') {
          if (u.attackT <= 0 && d <= MAGE.unquiet.shotRange) {
            u.attackT = MAGE.unquiet.shotEvery;
            fireShot(world, u, 'bolt', tx, tz, u.emo);
          }
        } else {
          if (u.attackT <= 0 && d <= MAGE.sorcerer.range) {
            u.attackT = MAGE.sorcerer.boltEvery;
            fireShot(world, u, 'bolt', tx, tz);
          }
          u.fieldT -= dt;
          if (u.fieldT <= 0 && d <= MAGE.sorcerer.range && u.fields.length) {
            u.fieldT = MAGE.sorcerer.fieldEvery;
            const emo = u.fields[u.cycle % u.fields.length]!;
            u.cycle++;
            dropField(world, u, emo, tx, tz, u.fieldIds, MAGE.sorcerer.range);
          }
        }
        break;
      }
    }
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
    const slowK = (1 - (u.slowT > 0 ? u.slowAmt : 0)) * (u.small > 0 ? MAGE.six.chop.speed : 1);
    if (u.stone > 0) {
      if (u.tipT > 0) {
        vx = u.tipX * MAGE.six.stone.fallSpeed;
        vz = u.tipZ * MAGE.six.stone.fallSpeed;
      }
    } else if (u.dodgeT > 0) {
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
    } else if (u.role === 'foe' || u.goose > 0) {
      vx = u.wantX * slowK;
      vz = u.wantZ * slowK;
    } else if (u.role === 'ally' && u.arm) {
      // Walk to the nearest enemy.
      const best = nearestTarget(world, u, false);
      const bd = best ? Math.hypot(ux(world, best) - store.x[s]!, uz(world, best) - store.z[s]!) : Infinity;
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
      if (ua.tipT > 0 || ub.tipT > 0) continue; // a falling statue goes through
      if (ua.downedT > 0 || ub.downedT > 0 || ua.family === 'heart' || ub.family === 'heart') continue;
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
      if (inField(world, store.cold[i] as Field, x, z)) return MAGE.calmSpell;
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

/** Fields a spell passes through: the first is what it carries, the second how it lands. */
function crossAreas(world: MageWorld, i: number, sh: Shot, x0: number, z0: number, x1: number, z1: number, team: number): void {
  if (sh.crossed.length < 2) {
    for (const f of fieldsOnPath(world, x0, z0, x1, z1, team)) {
      if (sh.crossed.includes(f.id) || sh.crossed.length >= 2) continue;
      // With the six spells on, two areas of one emotion in a row are one.
      if (world.state.six && sh.crossed.length === 1 && f.emo === sh.emo) continue;
      sh.crossed.push(f.id);
      if (sh.crossed.length === 1) sh.emo = f.emo;
      else sh.land = f.emo;
      world.store.state[i] = sh.emo | (sh.land << 4);
      world.emit({ kind: 'burst', x: x1, z: z1, color: emoColor(f.emo), count: 6, speed: 1.5, life: 0.4 });
    }
  }
  // A spell carrying Envy takes the other side's fields it passes through (the dark sorcerers' rule).
  if (sh.emo === EMO.envy || sh.land === EMO.envy) {
    for (const f of fieldsOnPath(world, x0, z0, x1, z1, team, true)) takeField(world, f, team, sh.owner);
  }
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
    if (sh.shape !== 'weapon') crossAreas(world, i, sh, x0, z0, x1, z1, team);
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
        // A statue stands in the way of its own side's spells.
        if (ally && u.stone <= 0 && !(sh.emo === EMO.hope || sh.emo === EMO.calm)) continue;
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
        hit = ally && u.stone > 0 ? { x: x1, z: z1 } : { x: x1, z: z1, u };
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
  if (sh.shape === 'bolt' && direct && owner?.role === 'mage' && world.state.six && teamOf(world, direct) !== team && sixOf('staff', 'bolt', sh.emo, sh.land) === 'goose' && spellReaches(direct, 'goose')) {
    makeGoose(world, direct);
    tell(world, 'goose', x, z);
    return;
  }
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
      dealt += hurt(world, t, info.damage * power, team, owner, false, sh.weapon);
      if (owner) weaponEffect(world, sh.weapon, owner, t, x, z, MAGE.armStrong);
    }
  }
  world.emit({ kind: 'burst', x, z, color: emoColor(sh.shape === 'weapon' ? sh.weapon : sh.emo), count: sh.shape === 'orb' ? 28 : 12, speed: sh.shape === 'orb' ? 4 : 2.5 });
  // How it lands (the second field).
  switch (sh.land) {
    case EMO.fear:
      for (const t of enemiesNear(world, x, z, MAGE.landFearReach, team)) knockFear(world, t, x, z, MAGE.landFearKnock);
      world.emit({ kind: 'custom', type: 'ring', data: { x, z, r: MAGE.landFearReach, emo: EMO.fear } });
      break;
    case EMO.grief:
      shapeField(world, world.spawn<ZoneE>('zone', x, z, {
        team,
        state: sh.emo | 0x80,
        radius: MAGE.landGriefRadius,
        hp: MAGE.landGriefLife,
        maxHp: MAGE.landGriefLife,
        flags: Flags.IMMOVABLE | Flags.NO_SEPARATE,
        cold: { kind: 'zone', emo: sh.emo, owner: sh.owner, life: MAGE.landGriefLife, pulse: MAGE.zonePulse, radius: MAGE.landGriefRadius, damage: sh.shape === 'orb' ? MAGE.orbDamage : MAGE.boltDamage, share: MAGE.landGriefShare }
      }));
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
  if (sh.shape === 'bolt' || sh.shape === 'orb') logCast(world, team, sh.shape, sh.emo, sh.land);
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
        if (ally || u.gone || d > MAGE.wallReach + store.radius[s]!) continue;
        if (!touched(u, w.emo)) {
          // An Unquiet of the wall's emotion feeds on it.
          if (u.family === 'unquiet' && w.emo === u.emo) hurt(world, u, MAGE.griefDrainHit * MAGE.wallPulse * w.mul, team, owner, true, w.emo);
          continue;
        }
        switch (w.emo) {
          case EMO.rage:
            u.vulnT = Math.max(u.vulnT, MAGE.wallPulse * 2);
            enrage(world, u);
            break;
          case EMO.fear:
            knockFear(world, u, p.x, p.z, MAGE.fearKnock * w.mul);
            break;
          case EMO.grief:
            slow(u, MAGE.griefSlowHit, MAGE.wallPulse * 2);
            hurt(world, u, MAGE.griefDrainHit * MAGE.wallPulse * w.mul, team, owner, true, EMO.grief);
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
      for (const t of onZone(world, zn, enemiesNear(world, x, z, zn.shape ? zn.radius * 3 : zn.radius, team))) applyCarried(world, zn.emo, t, team, owner, zn.damage, x, z, zn.share, zn.share);
      if (zn.emo === EMO.hope || zn.emo === EMO.calm) for (const t of onZone(world, zn, alliesNear(world, x, z, zn.shape ? zn.radius * 3 : zn.radius, team))) applyCarried(world, zn.emo, t, team, owner, 0, x, z, zn.share, zn.share);
      world.emit({ kind: 'custom', type: 'ring', data: { x, z, r: zn.radius, emo: zn.emo, uneven: zn.shape ? 1 : 0 } });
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
  const lists = [st.ownFields, st.casterOwnFields];
  for (const id of st.units) {
    const u = unit(world, id)!;
    if (u.fieldIds.length) lists.push(u.fieldIds);
  }
  for (const list of lists) {
    for (let k = list.length - 1; k >= 0; k--) {
      const s = store.slot(list[k]!);
      if (s < 0 || (store.cold[s] as Field).life <= 0 || (store.cold[s] as Field).stolen) list.splice(k, 1);
    }
  }
}

/** Envy takes a field of another side: it turns to `team`, owned by `owner`, and stays so. */
function takeField(world: MageWorld, f: Field, team: number, owner: number): void {
  const store = world.store;
  const s = f.slot;
  if (f.stolen || f.permanent || store.team[s] === team || store.team[s] === TEAM.neutral) return;
  f.stolen = true;
  f.owner = owner;
  store.team[s] = team;
  world.emit({ kind: 'text', x: store.x[s]!, z: store.z[s]!, text: `${label(f.emo)} field taken`, color: emoColor(EMO.envy) });
  world.emit({ kind: 'burst', x: store.x[s]!, z: store.z[s]!, color: emoColor(EMO.envy), count: 18, speed: 2 });
}

/** A side's Envy field takes every other side's field whose centre lies inside it. */
function envyTakesFields(world: MageWorld): void {
  const store = world.store;
  for (let i = 0; i < store.count; i++) {
    if (store.arch[i] !== MA.field) continue;
    const e = store.cold[i] as Field;
    const team = store.team[i]!;
    if (e.emo !== EMO.envy || team === TEAM.neutral) continue;
    for (let j = 0; j < store.count; j++) {
      if (j === i || store.arch[j] !== MA.field) continue;
      const tj = store.team[j]!;
      if (tj === team || tj === TEAM.neutral) continue;
      if (!inField(world, e, store.x[j]!, store.z[j]!)) continue;
      takeField(world, store.cold[j] as Field, team, e.owner);
    }
  }
}

/** Witch hunters erase every field near them; world objects' fields stay. */
function huntersErase(world: MageWorld): void {
  const store = world.store;
  for (const id of world.state.units) {
    const h = unit(world, id)!;
    if (h.family !== 'hunter' || h.gone) continue;
    const hx = store.x[h.slot]!;
    const hz = store.z[h.slot]!;
    for (let i = 0; i < store.count; i++) {
      if (store.arch[i] !== MA.field) continue;
      const f = store.cold[i] as Field;
      if (f.permanent || f.life <= 0) continue;
      if (f.shape ? !inField(world, f, hx, hz, MAGE.shapes.eraseEdge) : Math.hypot(store.x[i]! - hx, store.z[i]! - hz) > MAGE.hunter.eraseReach) continue;
      f.life = 0;
      world.emit({ kind: 'text', x: store.x[i]!, z: store.z[i]!, text: `${label(f.emo)} erased`, color: 0xe8e0c8 });
      world.emit({ kind: 'burst', x: store.x[i]!, z: store.z[i]!, color: 0xe8e0c8, count: 20, speed: 3 });
    }
  }
}

/** Fallen foes leave the world at the end of the tick. */
function pruneFallen(world: MageWorld): void {
  const st = world.state;
  if (!st.units.some((id) => unit(world, id)!.gone)) return;
  const keep: number[] = [];
  for (const id of st.units) {
    const u = unit(world, id)!;
    if (u.gone) world.despawnLater(id);
    else keep.push(id);
  }
  st.units = keep;
  // A demon gone takes its name stone with it.
  st.stones = st.stones.filter((sid) => {
    const s = world.store.slot(sid);
    if (s < 0) return false;
    if (keep.includes((world.store.cold[s] as Stone).demon)) return true;
    world.despawnLater(sid);
    return false;
  });
}

/** A family set wiped out comes back after a moment, so each rule can be tried again. */
function waves(world: MageWorld, dt: number): void {
  const st = world.state;
  if (st.set === 'training' || st.set === 'row') return;
  const left = st.units.some((id) => {
    const u = unit(world, id)!;
    return u.role === 'foe' && u.family !== 'heart';
  });
  if (left) {
    st.waveT = 0;
    return;
  }
  if (st.waveT <= 0) st.waveT = MAGE.waveRespawn;
  st.waveT -= dt;
  if (st.waveT <= 0) spawnSet(world, st.set);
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
    const f = store.cold[i] as Field;
    if (!inField(world, f, store.x[s]!, store.z[s]!)) continue;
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
  if (m.unseen > 0) buffs.push('unseen');
  if (st.six && inEcho(world, store.x[s]!, store.z[s]!)) buffs.push('spells come out twice');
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
    shapes: st.shapes,
    counts: { ...st.counts },
    set: st.set,
    foes: foesHud(world),
    waveIn: Math.max(0, st.waveT),
    six: { on: st.six, weapon: st.weapon, ready: st.six ? readySix(world, m) : [], done: { ...st.done } },
    ...oddities(world)
  };
  world.publish(hud);
}

/** Which of the carried weapon's three would come out now, where you aim and stand. */
function readySix(world: MageWorld, m: Unit): SixId[] {
  const st = world.state;
  const store = world.store;
  const x = store.x[m.slot]!;
  const z = store.z[m.slot]!;
  const team = teamOf(world, m);
  const out: SixId[] = [];
  const d = Math.hypot(st.aimX - x, st.aimZ - z) || 1;
  let range: number = st.weapon === 'sword' ? MAGE.six.slash.range : MAGE.boltRange;
  // A bolt goes no further than the first enemy in its way.
  if (st.weapon === 'staff')
    for (const id of st.units) {
      const u = unit(world, id)!;
      if (u.gone || u.downedT > 0 || teamOf(world, u) === team) continue;
      const ax = ux(world, u) - x;
      const az = uz(world, u) - z;
      const along = (ax * (st.aimX - x) + az * (st.aimZ - z)) / d;
      if (along > 0 && Math.abs(ax * (st.aimZ - z) - az * (st.aimX - x)) / d < store.radius[u.slot]! + MAGE.boltRadius) range = Math.min(range, along);
    }
  const [first, second] = areasAhead(world, x, z, (st.aimX - x) / d, (st.aimZ - z) / d, range, team);
  const p = clampToRange(x, z, st.aimX, st.aimZ, MAGE.zoneRange, st.scratch);
  const under = fieldAt(world, p.x, p.z, team);
  const stand = fieldAt(world, x, z, team);
  for (const id of [
    sixOf(st.weapon, 'bolt', first, second),
    sixOf(st.weapon, 'zone', under?.emo ?? EMO.none),
    sixOf(st.weapon, 'dodge', stand?.emo ?? EMO.none)
  ]) if (id) out.push(id);
  return out;
}

/** Bodies one of the six has changed, for the client to draw. */
function oddities(world: MageWorld): Pick<MageHud, 'odd' | 'links'> {
  const odd: MageHud['odd'] = [];
  const links = new Map<number, number[]>();
  for (const id of world.state.units) {
    const u = unit(world, id)!;
    if (u.gone) continue;
    if (u.goose > 0 || u.stone > 0 || u.small > 0 || u.unseen > 0)
      odd.push({ id, goose: u.goose > 0, stone: u.stone, tip: u.tipT > 0 ? 1 - u.tipT / MAGE.six.stone.fallTime : 0, tipYaw: Math.atan2(u.tipX, u.tipZ), small: u.small > 0, unseen: u.unseen > 0 });
    if (u.linkT > 0) (links.get(u.linkId) ?? links.set(u.linkId, []).get(u.linkId)!).push(id);
  }
  return { odd, links: [...links.values()].filter((l) => l.length > 1) };
}

/** Who stands in a family set, in words the player can test against. */
function foesHud(world: MageWorld): FoeHud[] {
  const store = world.store;
  const out: FoeHud[] = [];
  for (const id of world.state.units) {
    const u = unit(world, id)!;
    if (!isFoe(u) || !u.family || u.copyOf) continue;
    let text: string;
    switch (u.family) {
      case 'beast':
        text = u.frenzyT > 0 ? 'Beast, in a frenzy' : u.fleeT > 0 ? 'Beast, scattering' : 'Beast';
        break;
      case 'unquiet':
        text = `Unquiet of ${label(u.emo)}: fed by ${label(u.emo)}, hurt by ${label(OPPOSITE[u.emo])}`;
        break;
      case 'demon':
      case 'boss': {
        const who = u.family === 'boss' ? 'Demon lord' : 'Demon';
        text = u.named ? `${u.name}, bound by ${label(u.emo)}` : `${who}, name unknown`;
        if (u.heart) text += ': its heart is hidden';
        break;
      }
      case 'heart':
        if (!u.mark) continue;
        text = 'A hidden heart';
        break;
      case 'sorcerer':
        text = `Dark sorcerer (${u.fields.map(label).join(', ')})`;
        break;
      case 'hunter':
        text = 'Witch hunter';
        break;
    }
    if (u.goose > 0) text = 'Goose';
    else if (u.small > 0) text += ', in pieces';
    out.push({ id, family: u.family, label: text, hp: store.hp[u.slot]!, maxHp: store.maxHp[u.slot]!, emo: u.family === 'unquiet' ? u.emo : EMO.none });
  }
  return out;
}
