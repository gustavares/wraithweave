/**
 * The mage test's shared constants: archetypes, emotions, finishers, teams and
 * every gameplay number (MAGE). The design these numbers serve is on the
 * "Mage game so far" page and in docs/mage/README.md; the numbers themselves
 * are first guesses to tune by playing.
 *
 * Every gameplay number lives in MAGE (seconds, world units: 1 unit = 1 tile
 * = 1 m). A tunable hardcoded anywhere else in `src/mage/sim/` is a bug.
 *
 * Pure data: no Three, no DOM, no module-level mutable state.
 */
import { configHash } from 'gravemind/core';

/** Archetype names, in wire order (`store.arch` indexes this list). Append only. */
export const MAGE_ARCHETYPES = ['mage', 'ally', 'dummy', 'caster', 'grave', 'field', 'zone', 'bolt', 'orb', 'wall', 'weapon', 'beast', 'spirit', 'demon', 'boss', 'hunter', 'stone', 'heart', 'slash'] as const;
export type MageArchetype = (typeof MAGE_ARCHETYPES)[number];
export const MA = {
  mage: 0,
  ally: 1,
  dummy: 2,
  caster: 3,
  grave: 4,
  field: 5,
  zone: 6,
  bolt: 7,
  orb: 8,
  wall: 9,
  weapon: 10,
  beast: 11,
  spirit: 12,
  demon: 13,
  boss: 14,
  hunter: 15,
  stone: 16,
  heart: 17,
  slash: 18
} as const;
/** Archetypes that are bodies (units: hp, the state byte's UNIT bits). Dark sorcerers use 'caster'. */
export const UNIT_ARCHES: readonly number[] = [MA.mage, MA.ally, MA.dummy, MA.caster, MA.beast, MA.spirit, MA.demon, MA.boss, MA.hunter, MA.heart];

/**
 * The six fields, emotions of the dead (Gus, 2026-12-16), and NONE: plain
 * ghost energy (a cast that crossed no field, Gus, 2026-12-17). The index is
 * the `state` byte of fields, zones, bolts, orbs, walls and weapons.
 */
export const EMOTIONS = ['ghost', 'rage', 'fear', 'grief', 'hope', 'envy', 'calm'] as const;
export type EmotionName = (typeof EMOTIONS)[number];
export const EMO = { none: 0, rage: 1, fear: 2, grief: 3, hope: 4, envy: 5, calm: 6 } as const;
export type Emotion = (typeof EMO)[keyof typeof EMO];
/** The six that can be brought into a match (not ghost). */
export const FIELD_EMOTIONS: readonly Emotion[] = [EMO.rage, EMO.fear, EMO.grief, EMO.hope, EMO.envy, EMO.calm];
export const EMOTION_LABEL: Record<Emotion, string> = { 0: 'Ghost', 1: 'Rage', 2: 'Fear', 3: 'Grief', 4: 'Hope', 5: 'Envy', 6: 'Calm' };

/**
 * Each emotion's opposite (my suggestion, 2026-12-19; not decided): Rage and
 * Calm, Fear and Envy (running from against reaching for), Grief and Hope.
 * The Unquiet are hurt by their emotion's opposite, and the Loom reversal
 * sends a spell back as its opposite. Ghost is its own opposite.
 */
export const OPPOSITE: Record<Emotion, Emotion> = { 0: 0, 1: 6, 2: 5, 3: 4, 4: 3, 5: 2, 6: 1 };

/** Placeholder colours per emotion (index as EMO): ghost pale blue, Rage red, Fear violet, Grief blue, Hope gold, Envy green, Calm teal. */
export const EMOTION_COLOR: readonly number[] = [0xcfe8ff, 0xff4a3a, 0xa070ff, 0x5b8cff, 0xffd86b, 0x6fdc5a, 0x7fe9e0];

/**
 * `store.team`: the player's side, the enemies, world objects (neutral), and
 * the witch hunters, a side of their own that fights everyone (Gus, 2026-12-18).
 */
export const TEAM = { players: 0, enemies: 1, neutral: 2, hunters: 3 } as const;
/** Team colours for the rings around fields and units (fields are team-owned in team colour, Gus 2026-12-16). */
export const TEAM_COLOR: readonly number[] = [0x7cc8ff, 0xff5a4a, 0xd8cfbf, 0xe8e0c8];

/**
 * The five enemy families (Gus, 2026-12-18), each with one rule against
 * fields. A demon boss is a demon; its heart is a body of its own.
 */
export const FAMILIES = ['beast', 'unquiet', 'demon', 'boss', 'sorcerer', 'hunter', 'heart'] as const;
export type Family = (typeof FAMILIES)[number];

/** What the arena can spawn: the training cast, one family, or a mix. */
export const ENEMY_SETS = ['training', 'beasts', 'unquiet', 'demons', 'sorcerers', 'hunters', 'mix', 'row', 'pack'] as const;
export type EnemySet = (typeof ENEMY_SETS)[number];
export const ENEMY_SET_LABEL: Record<EnemySet, string> = {
  training: 'Training dummies',
  beasts: 'Beasts',
  unquiet: 'Unquiet',
  demons: 'Demons',
  sorcerers: 'Dark sorcerers',
  hunters: 'Witch hunters',
  mix: 'A mix of all five',
  row: 'Dummies close together',
  pack: 'A pack to fight'
};

/** The seven finishers (Gus, 2026-12-15/16). */
export const FINISHERS = ['bolt', 'orb', 'wall', 'zone', 'arm', 'dodge', 'staff'] as const;
export type Finisher = (typeof FINISHERS)[number];

/** `state` byte bits of fields, over the emotion in the low nibble. */
export const FIELD = {
  /** A zone cast on a field: bigger and longer. */
  BIG: 0x10,
  /** Covers an uneven patch of ground (shapes.ts); without it, a circle. */
  SHAPED: 0x20,
  /** Always there (a world object's). */
  LASTING: 0x40,
  /** An Echo chamber (six.ts). */
  ECHO: 0x80
} as const;

/** `state` byte bits of units (mage, ally, dummies): what the client shows on them. */
export const UNIT = {
  /** Dashing (dodge): invulnerable. */
  DODGING: 1 << 0,
  /** Holding an Arm weapon. */
  ARMED: 1 << 1,
  /** Took damage this tick (hit flash). */
  HIT: 1 << 2,
  /** Has a shield. */
  SHIELD: 1 << 3,
  /** Slowed. */
  SLOWED: 1 << 4,
  /** Fleeing (Fear). */
  FLEEING: 1 << 5,
  /** Swinging (staff or weapon hit this tick). */
  SWING: 1 << 6,
  /** The family's mark: a beast in frenzy, a demon named, a hidden heart revealed. */
  MARK: 1 << 7
} as const;

/** The loadout a match starts with until the player picks one: 3 of the 6 (Gus, 2026-12-17). */
export const DEFAULT_LOADOUT: readonly [Emotion, Emotion, Emotion] = [EMO.rage, EMO.fear, EMO.hope];

export const MAGE = {
  /* ------------------------------------------------------------- units */
  mageRadius: 0.4,
  mageSpeed: 5,
  mageHp: 100,
  /** The mage gets up at the start with full hp after this long at 0 (a training room: no death). */
  downedTime: 1.5,
  /** Hp per second the mage regains after `regenDelay` without damage. */
  mageRegen: 6,
  regenDelay: 4,
  allyRadius: 0.4,
  allyHp: 100,
  /** The ally dummy starts hurt, so healing shows. */
  allyStartHp: 50,
  allySpeed: 3.5,
  /** Seconds between the ally's swings with a handed weapon. */
  allySwing: 0.9,
  dummyRadius: 0.45,
  dummyHp: 200,
  /** Training dummies heal to full after this long without damage. */
  dummyResetDelay: 4,
  /** A knocked or scared dummy walks back to its post at this speed. */
  dummyReturnSpeed: 1.6,
  /** Enemy dummies carry a ward (a buff Envy can steal), renewed this often. */
  wardEvery: 8,
  wardTime: 8,
  /** A ward takes this share of damage off. */
  wardReduce: 0.2,
  /** The enemy caster's plain bolt at the mage, this often. */
  casterBoltEvery: 3,
  /** The enemy caster drops one of its fields under the mage this often (cycling all six). */
  casterFieldEvery: 8,
  casterRange: 12,

  /* ------------------------------------------------------------ fields */
  fieldRadius: 2,
  /** ~8 s (Gus, 2026-12-15). */
  fieldLife: 8,
  /** Fields a player keeps at once; a new one replaces the oldest (Gus, 2026-12-15). */
  fieldCap: 3,
  /** Fields drop where you aim (Gus, 2026-12-17), up to this far (suggested ~6 m). */
  fieldRange: 6,
  /** Gamepad: a drop lands this far out along the aim when the aiming stick rests; pushed, it says how far. */
  padTapRange: 4,
  fieldDropCooldown: 0.35,
  /**
   * How fields and zones spread over the ground (Gus, 2026-12-23: random, never
   * a circle, pushed in a direction and not fully in your control). See shapes.ts.
   */
  shapes: {
    /** Cells a side and metres a cell of the grid a spread is kept in. */
    grid: 64,
    cell: 0.2,
    /** How near a hunter must come to a field's ground to erase it (a circle's 3 m from its centre is 1 m from its edge). */
    eraseEdge: 1,
    /** A drag of under `min` metres is a tap; one of `max` pushes as hard as it gets. */
    pull: { min: 0.8, max: 5 },
    /** How far a spread runs ahead rather than around: a tap up to `tap` some way of its own, a push from the first to the second. */
    lean: { tap: 0.45, push: [0.65, 0.95] },
    /** How far from what you asked: `turn` and `bend` radians to either side, `force` and `size` as shares, `wander` radians on the way. */
    fickle: { turn: 0.35, bend: 0.45, force: 0.3, size: 0.15, wander: 1.4 },
    /** How uneven the ground is to it. */
    rough: 4,
    /** It bursts over `start` of its ground, then spreads for `time` seconds, ever slower. */
    grow: { start: 0.2, time: 1.4, ease: 2.4 }
  },
  /** The grave's neutral field (a world object: a permanent source; Grief is my pick for a grave). */
  graveRadius: 1.8,
  graveEmotion: 3 as 3,

  /* ------------------------------------------------ standing (in a field) */
  /** Rage, ally side: you hit harder. */
  rageOut: 1.25,
  /** Rage, enemy side: you take more damage. */
  rageIn: 1.25,
  /** Fear, ally side: knockback you take is scaled by this. */
  fearKnockAlly: 0.4,
  /** Fear, enemy side: you are pushed out of the field at this speed. */
  fearPush: 2.6,
  /** Grief, enemy side: slowed by this share and drained. */
  griefSlow: 0.3,
  griefDrain: 3,
  /** Hope, ally side: heal per second and shield per second up to the cap. */
  hopeHeal: 3,
  hopeShield: 2,
  hopeShieldCap: 12,
  /** Envy, enemy side: you lose one buff to the field's owner this often. */
  envyEvery: 2,
  /** Calm, enemy side: your spells inside it move at this share of their speed. */
  calmSpell: 0.5,

  /* ---------------------------------------------------------- finishers */
  boltSpeed: 16,
  boltRange: 13,
  boltRadius: 0.18,
  boltDamage: 10,
  orbSpeed: 8,
  orbRange: 10,
  orbRadius: 0.35,
  orbDamage: 14,
  orbBurst: 2,
  /** A wall stands across your aim, this long, this far out at most. */
  wallLength: 4,
  wallThick: 0.5,
  wallLife: 5,
  wallRange: 6,
  /** A wall with an emotion pulses on what stands within this of it. */
  wallReach: 1.1,
  wallPulse: 0.5,
  /** Hope wall: allies within this distance behind it get shield per pulse, up to the cap. */
  wallHopeBehind: 3,
  wallHopeShield: 3,
  /** Calm wall: enemy spells within this distance of it are slowed (calmSpell). */
  wallCalmReach: 3,
  zoneRange: 8,
  /** Plain zone: ghost energy in a circle, hurting enemies each pulse. */
  zoneRadius: 2.5,
  zoneLife: 4,
  zonePulse: 1,
  zoneDamage: 4,
  /** Zone with an emotion: a bigger, longer field of it (not counted in the cap of 3). */
  bigFieldRadius: 3.2,
  bigFieldLife: 12,
  /** Recovery after each finisher, plain. Field-crossed casts take `crossedRecovery` times longer. */
  recovery: { bolt: 0.22, orb: 0.5, wall: 0.8, zone: 0.8, arm: 0.6, staff: 0.4 },
  /** Plain casts recover faster than field-crossed ones (Gus, 2026-12-17). */
  crossedRecovery: 1.6,
  staffDamage: 6,
  staffReach: 1.6,
  /** Half the swing's arc, radians (100 degrees in all). */
  staffArc: 0.87,
  staffKnock: 0.8,
  dodgeDistance: 3.5,
  dodgeTime: 0.2,
  dodgeCooldown: 1,

  /* --------------------------------------------------------------- Arm */
  armRange: 8,
  /** An Arm weapon replaces the staff for ~5 hits or 10 s (Gus, 2026-12-16). */
  armHits: 5,
  armLife: 10,
  /** The last hit, a throw and a drop at the end of its time are strong hits: damage times this. */
  armStrong: 2,
  throwSpeed: 14,
  throwRange: 10,
  /** G with the aim this close to an ally hands them the weapon instead of throwing it. */
  handReach: 1.8,
  /** A weapon dropped when its time runs out bursts on enemies within this. */
  dropBurst: 1.8,

  /* --------------------------------------------------------- effects */
  rageMul: 1.6,
  fearFlee: 1.5,
  fearKnock: 1.5,
  fleeSpeed: 3,
  griefSlowHit: 0.4,
  griefSlowTime: 3,
  griefDrainHit: 4,
  griefDrainTime: 3,
  hopeHealHit: 15,
  hopeShieldHit: 10,
  shieldLife: 8,
  /** Dodge through Rage: the next cast is stronger by this. */
  empowerMul: 1.5,
  dodgeFearReach: 2.5,
  dodgeFearKnock: 2.5,
  dodgeHopeHeal: 12,
  dodgeEnvyReach: 6,
  staffHopeHeal: 3,
  staffFearKnock: 2.5,
  vulnerableIn: 1.25,
  vulnerableTime: 1,
  knockTime: 0.2,

  /* ------------------------------------------ second field: how it lands */
  /** Rage second: lands harder. */
  landRage: 1.5,
  /** Fear second: a burst that knocks enemies near the hit away. */
  landFearReach: 1.8,
  landFearKnock: 2,
  /** Grief second: leaves a puddle that repeats what it carried. */
  landGriefRadius: 1.6,
  landGriefLife: 3,
  landGriefShare: 0.4,
  /** Hope second: the caster heals this share of the damage dealt (at least landHopeMin). */
  landHopeShare: 0.3,
  landHopeMin: 3,
  /** Envy second: what it carried jumps to a second enemy this close. */
  landEnvyReach: 4,
  /** Calm second: every duration it carried lasts this much longer. */
  landCalm: 2,

  /* ------------------------------------------------------------ weapons */
  /** Per weapon (by emotion): damage, reach, recovery. Ghost is the blade from empty ground. */
  weapons: [
    { name: 'Ghost blade', damage: 10, reach: 1.8, recovery: 0.4 },
    { name: 'Heavy blade', damage: 18, reach: 1.8, recovery: 0.6 },
    { name: 'Scythe', damage: 9, reach: 2.6, recovery: 0.45 },
    { name: 'Chain whip', damage: 8, reach: 3, recovery: 0.45 },
    { name: 'Shield', damage: 7, reach: 1.6, recovery: 0.4 },
    { name: 'Hooked dagger', damage: 9, reach: 1.6, recovery: 0.3 },
    { name: 'Quarterstaff', damage: 9, reach: 2.2, recovery: 0.4 }
  ],
  scytheKnock: 2.5,
  /** Shield: blocks enemy spells from the front (half-arc, radians) and heals allies near the holder when it does. */
  shieldArc: 1.2,
  shieldHeal: 6,
  shieldHealReach: 4,
  /** Quarterstaff: enemy spells this close to the holder are slowed (calmSpell). */
  staffCalmReach: 2.5,

  /* ------------------------------------------------------ enemy families */
  /** A family set that is wiped out comes back after this long. */
  waveRespawn: 4,
  /** A spell hit back with a staff hit (the Loom reversal) flies this fast and far, as its opposite. */
  reverseSpeed: 16,
  reverseRange: 13,
  /** Beasts: no emotions, fields at face value. Fear scatters the pack; Rage sends one into a frenzy that bites its own pack. */
  beast: { hp: 40, radius: 0.4, speed: 4.2, bite: 6, reach: 0.8, every: 1, packReach: 6, scatterTime: 2.5, scatterSpread: 0.9, frenzyTime: 4, frenzySpeed: 1.4, frenzyBite: 1.5 },
  /**
   * The Unquiet: spirits carrying one emotion. Their own emotion feeds them
   * (heals this share of the hit, or this much per second standing in it);
   * its opposite hurts this many times over (or drains per second standing
   * in it). They drop a neutral field of their emotion when they fall.
   */
  unquiet: { hp: 50, radius: 0.4, speed: 2.2, keepAt: 5, shotEvery: 2.6, shotRange: 10, feedShare: 1, feedPerSec: 6, oppositeMul: 2.5, oppositeDrain: 8, dropLife: 8 },
  /**
   * Demons shrug off everything but their counter field (this share gets
   * through: none); naming one, at its name stone, binds it: the counter
   * hurts it this much more. A boss takes nothing at all while its hidden
   * heart beats; the heart shows itself within `heartReveal` of the mage.
   */
  demon: { hp: 120, radius: 0.5, speed: 2.6, claw: 12, reach: 1.1, every: 1.4, chip: 0, namedMul: 1.5, nameReach: 1.3 },
  boss: { hp: 300, radius: 0.8, speed: 2, smash: 20, reach: 1.9, every: 2, heartHp: 30, heartReveal: 5 },
  /** Dark sorcerers keep their distance, cast through their own fields, and lay them (3 each) under their target. */
  sorcerer: { hp: 90, radius: 0.45, speed: 2, keepAt: 7, boltEvery: 2.5, fieldEvery: 6, range: 11 },
  /**
   * Witch hunters: erase every field within `eraseReach` (world objects'
   * fields stay), take this share of damage from anything with an emotion
   * and none of its effects; plain casts, the ghost blade and plain staff
   * hits land in full. A side of their own: they fight everyone.
   */
  hunter: { hp: 80, radius: 0.45, speed: 3.4, cut: 9, reach: 1.2, every: 1.1, eraseReach: 3, resist: 0.25 },

  /* ------------------------------------------- the six test spells (six.ts) */
  six: {
    /** The sword's cut flies out as a wide slash, through everyone in its path. `half`: half its width. */
    slash: { speed: 15, range: 10, half: 1.5, damage: 8, spellDamage: 4, knock: 0.7, recovery: 0.4 },
    /** The sword in hand, in place of the staff hit's numbers. */
    cut: { damage: 9, reach: 1.9 },
    /** A goose goes for whoever is nearest, its own side too. */
    goose: { time: 6, speed: 4.6, bite: 4, every: 0.7, reach: 0.55, nudge: 0.6, knocked: 2.2 },
    /** Echo chamber: the second cast turns away by at least `turn` radians, any way. */
    echo: { turn: 0.5 },
    /** Behind you: how near an enemy must be, how far behind it you come out, how long you stay unseen. */
    behind: { reach: 11, back: 1.5, unseen: 3 },
    /** A statue pushed over slides this fast for this long; within `cone` radians it leans toward the next one. */
    stone: { time: 5, fallTime: 0.55, fallSpeed: 6.5, hit: 0.35, damage: 16, knock: 1.6, cone: 1.1, lean: 5 },
    /** Linked: how long, and how near a second enemy must be when the slash only met one. */
    link: { time: 9, reach: 7 },
    /** Chopped in three: size, speed, how hard they hit, how far they fly. Whoever is left joins up again. */
    chop: { time: 10, size: 0.5, speed: 1.35, hits: 0.4, knocked: 3, apart: 0.9 }
  }
} as const;

/** Hash of MAGE: two sessions with the same hash were played on the same numbers. */
export const MAGE_HASH = configHash(MAGE);
export const MAGE_VERSION = '0.7.0';
