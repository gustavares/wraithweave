/**
 * Level files, format versions 1 and 2: one level per file in `levels/`,
 * loaded by `parseLevel` (which validates everything) and written by
 * `serializeLevel` (a stable writer: one terrain row, one entity and one link
 * per line, so a git diff of a level shows exactly what moved). `buildRoomData`
 * in room.ts turns a parsed level into what the sim and the client use.
 *
 *   {
 *     "version": 2,
 *     "name": "kit-2-oldest-goes-out",
 *     "rules": { "cap": 2, "persistence": "held" },     version 2 only
 *     "terrain": [
 *       "#####",                    one string per row, z = row, x = column
 *       "#..~#"                     # wall  . floor  ~ chasm  (space) void
 *     ],
 *     "entities": [
 *       { "id": "start", "type": "start", "at": [1, 1] },
 *       { "id": "tree-1", "type": "tree", "at": [12, 8] },
 *       { "id": "bridge-1", "type": "bridge", "at": [13, 9], "length": 3, "dir": "east" },
 *       { "id": "gate-1", "type": "gate", "at": [21, 12], "width": 2, "facing": "north" }
 *     ],
 *     "links": [
 *       { "from": "tree-1", "to": "bridge-1", "kind": "bridge" }
 *     ]
 *   }
 *
 * Versions: a level without rules is version 1 and loads exactly as before
 * rules existed; a level with rules is version 2 (the writer picks the version
 * from the rules, and the loader refuses rules in a version 1 file and a
 * version 2 file without them, so every file has one spelling).
 *
 * Rules (`LevelRules`), each optional but at least one:
 * - cap: the life cap, 1 to 3 (`CAP_RANGE`). The room holds that many lives
 *   at once and each new one puts out the oldest (game.ts). No cap: none.
 * - persistence: the persistence rule the level starts in ('held', 'byKind',
 *   'inside', 'permanent'; defs.ts). Without it the game's default
 *   (CONFIG.persistence). The debug switch can still change it in play.
 *
 * Entities (`at` is a tile [x, z]):
 * - start, corpse, tree, root, shrub, plate: one floor tile. Exactly one
 *   start. A shrub is a spare life: it revives like a tree and drives
 *   nothing. A plate is pressed while a body is on it and drives bridges and
 *   gates like a tree or a root (game.ts); it is walkable floor.
 * - bridge: `at` is the near-end tile (the first chasm tile next to the bank
 *   it grows from), `dir` the way it grows across, `length` the tiles it
 *   spans, every one of them chasm.
 * - gate, exit: `at` is the run's first tile (lowest x, or lowest z), `width`
 *   its tiles, `facing` the side its front faces (where the player comes
 *   from); north/south runs lie along x, east/west runs along z. Every tile is
 *   floor (the gate makes it solid while closed). At most one exit.
 * No two entities share a tile, except a corpse lying on a plate (the room
 * starts with the plate pressed). Their order in the file matters: lives that
 * rise on the same tick queue in file order.
 *
 * Limits: the name is lowercase letters, digits and '-' (it is the file name:
 * `levels/<name>.json`). Each entity type has a most-per-level
 * (`LEVEL_LIMITS`: what the client draws; parseLevel rejects more). A
 * bridge or span may not be longer than the terrain. The models draw one
 * size only (`MODEL_SIZES`: a 3-tile bridge, a 2-tile gate or exit); other
 * sizes parse (the format is ready for stretched models) but the editor's
 * checks flag them as errors.
 *
 * Links: `{ from, to, kind }`. The kind names the target ("bridge" or
 * "gate"), and `LINK_ENDS` the source kinds each one takes: a tree or a plate
 * drives a bridge, a root or a plate drives a gate. Never inferred from
 * positions. A source may drive several targets and a target may have several
 * sources (it is on while ANY of them is: a tree or root alive, a plate
 * pressed). A bridge or gate with no link is valid and never opens; the
 * editor's checks warn about it. Files from before plates read the same: their
 * links name a tree or a root, as they always did.
 *
 * A link may draw its own vine (since Kit step 5): `"via": [[6, 5], [6, 1]]`
 * names 1 to VIA_MAX tiles inside the terrain, and the vine runs straight from
 * the source through each tile's centre in turn to the target, over anything,
 * a wall included (it is hidden under one). Without it the vine finds its own
 * way (room.ts). Presentation only: the sim never reads it. For a room whose
 * vine would otherwise trace the way to walk (room 9's ran along the solution's
 * road).
 *
 * Pure data and pure functions: no Three, no DOM, no module-level mutable state.
 */
import { PERSISTENCE_MODES, type Persistence } from './defs.js';

/** The newest format version this build reads and writes (it reads every one in `LEVEL_VERSIONS`). */
export const LEVEL_VERSION = 2;
/** Version 1: no rules. Version 2: rules (the life cap, the persistence rule). */
export const LEVEL_VERSIONS = [1, 2] as const;
export type LevelVersion = (typeof LEVEL_VERSIONS)[number];

/** The life cap a level's rules may set: a room holds 1 to 3 lives (the HUD draws at most 3 slots). */
export const CAP_RANGE = { min: 1, max: 3 } as const;

/** A level's rules (format version 2). */
export interface LevelRules {
  /** The life cap: how many lives the room holds at once. Absent: no cap. */
  readonly cap?: number;
  /** The persistence rule the level starts in. Absent: the game's default. */
  readonly persistence?: Persistence;
}
const RULE_FIELDS = ['cap', 'persistence'];

/** Terrain glyphs. Entities carry their own tiles (a tree stands on floor, a bridge spans chasm). */
export const TERRAIN = { '#': 'wall', '.': 'floor', '~': 'chasm', ' ': 'void' } as const;
export type TerrainGlyph = keyof typeof TERRAIN;

/** Entity types. Append only (a level file names them; the editor lists them in this order). */
export const ENTITY_TYPES = ['start', 'corpse', 'tree', 'bridge', 'root', 'gate', 'exit', 'shrub', 'plate'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

/** North is -z (row 0 is the top), east is +x. */
export const DIRECTIONS = ['north', 'east', 'south', 'west'] as const;
export type Direction = (typeof DIRECTIONS)[number];
/** Unit step of each direction, in tiles. */
export const DIR_STEP: Readonly<Record<Direction, readonly [dx: number, dz: number]>> = {
  north: [0, -1],
  east: [1, 0],
  south: [0, 1],
  west: [-1, 0]
};

export const LINK_KINDS = ['bridge', 'gate'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];
/** The entity types that can drive a link. */
export type SourceType = 'tree' | 'root' | 'plate';
/** The source types and the target type of each link kind (the kind names the target). */
export const LINK_ENDS: Readonly<Record<LinkKind, { from: readonly SourceType[]; to: 'bridge' | 'gate' }>> = {
  bridge: { from: ['tree', 'plate'], to: 'bridge' },
  gate: { from: ['root', 'plate'], to: 'gate' }
};
/** Whether an entity type can drive a link of this kind. */
export function drives(type: string | undefined, kind: LinkKind): boolean {
  return type !== undefined && (LINK_ENDS[kind].from as readonly string[]).includes(type);
}

/**
 * The most entities of each type a level may hold: the client draws each
 * type with a fixed number of instances (src/client/visuals.ts sizes them
 * from this), and the sim sizes its store from the level. parseLevel rejects
 * more; the editor's checks name the extra ones.
 */
export const LEVEL_LIMITS: Readonly<Record<EntityType, number>> = { start: 1, corpse: 32, tree: 8, bridge: 8, root: 8, gate: 8, exit: 1, shrub: 8, plate: 8 };

/**
 * The sizes the forge models draw: the bridge spans exactly 3 tiles, the gate
 * and the exit are 2 tiles wide (visuals.ts scales models uniformly). Other
 * sizes are valid level data, but walkable tiles and the drawn model then
 * disagree, so the editor's checks report them as errors.
 */
export const MODEL_SIZES = { bridgeLength: 3, spanWidth: 2 } as const;

/** The pattern of a level name: it is the file name (`levels/<name>.json`). */
export const LEVEL_NAME = /^[a-z0-9][a-z0-9-]*$/;

/** A tile position [x, z]. */
export type TilePos = readonly [x: number, z: number];

export interface PointEntity {
  readonly id: string;
  readonly type: 'start' | 'corpse' | 'tree' | 'root' | 'shrub' | 'plate';
  readonly at: TilePos;
}
export interface BridgeEntity {
  readonly id: string;
  readonly type: 'bridge';
  readonly at: TilePos;
  readonly length: number;
  readonly dir: Direction;
}
export interface SpanEntity {
  readonly id: string;
  readonly type: 'gate' | 'exit';
  readonly at: TilePos;
  readonly width: number;
  readonly facing: Direction;
}
export type LevelEntity = PointEntity | BridgeEntity | SpanEntity;

export interface LevelLink {
  readonly from: string;
  readonly to: string;
  readonly kind: LinkKind;
  /** The vine's corners, when the level draws it (tiles [x, z]); absent, the vine finds its own way. */
  readonly via?: readonly TilePos[];
}

/** The most corners a link's `via` may name. */
export const VIA_MAX = 8;

export interface Level {
  /** 2 when the level has rules, else 1 (`levelVersion`). */
  readonly version: LevelVersion;
  readonly name: string;
  /** Version 2 only. */
  readonly rules?: LevelRules;
  readonly terrain: readonly string[];
  readonly entities: readonly LevelEntity[];
  readonly links: readonly LevelLink[];
}

/** Every problem `parseLevel` found, one line each (`message` joins them). */
export class LevelError extends Error {
  constructor(
    readonly level: string,
    readonly errors: readonly string[]
  ) {
    super(`${level}: ${errors.length === 1 ? errors[0] : `${errors.length} problems\n  ${errors.join('\n  ')}`}`);
    this.name = 'LevelError';
  }
}

/** The tiles an entity covers, in order (a bridge from its near end across; a span from `at` along its axis). */
export function entityTiles(e: LevelEntity): TilePos[] {
  const [x, z] = e.at;
  if (e.type === 'bridge') {
    const [dx, dz] = DIR_STEP[e.dir];
    return Array.from({ length: e.length }, (_, i) => [x + dx * i, z + dz * i] as const);
  }
  if (e.type === 'gate' || e.type === 'exit') {
    const alongX = e.facing === 'north' || e.facing === 'south';
    return Array.from({ length: e.width }, (_, i) => (alongX ? ([x + i, z] as const) : ([x, z + i] as const)));
  }
  return [[x, z]];
}

const FIELDS: Readonly<Record<EntityType, readonly string[]>> = {
  start: ['id', 'type', 'at'],
  corpse: ['id', 'type', 'at'],
  tree: ['id', 'type', 'at'],
  root: ['id', 'type', 'at'],
  shrub: ['id', 'type', 'at'],
  plate: ['id', 'type', 'at'],
  bridge: ['id', 'type', 'at', 'length', 'dir'],
  gate: ['id', 'type', 'at', 'width', 'facing'],
  exit: ['id', 'type', 'at', 'width', 'facing']
};
const TOP_FIELDS = ['version', 'name', 'rules', 'terrain', 'entities', 'links'];
const LINK_FIELDS = ['from', 'to', 'kind', 'via'];
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** parseLevel's message for more entities of a type than LEVEL_LIMITS allows (the editor's checks match it). */
export function tooMany(type: EntityType, n: number): string {
  return `too many ${type}s: ${n} (a level holds at most ${LEVEL_LIMITS[type]}; the game draws no more)`;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const show = (v: unknown) => (typeof v === 'string' ? `'${v}'` : JSON.stringify(v) ?? String(v));
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);

/**
 * Validate a level (a JSON string or an already parsed value) and return it
 * as a fresh `Level`. Throws a `LevelError` listing every problem: an unknown
 * version, field or type, ragged or unknown terrain, a position out of
 * bounds or on the wrong terrain, overlapping entities, a duplicate id, a
 * missing or second start, a second exit, and links to missing or
 * wrong-typed entities. Errors name the entity id (or the link's position).
 */
export function parseLevel(json: unknown): Level {
  let raw: unknown = json;
  if (typeof json === 'string') {
    try {
      raw = JSON.parse(json);
    } catch (e) {
      throw new LevelError('level', [`not JSON (${(e as Error).message})`]);
    }
  }
  if (!isObj(raw)) throw new LevelError('level', ['a level is a JSON object']);
  const name = typeof raw.name === 'string' && raw.name.length > 0 ? raw.name : 'level';
  const errors: string[] = [];
  const fail = (msg: string) => errors.push(msg);

  if (!(LEVEL_VERSIONS as readonly unknown[]).includes(raw.version)) {
    throw new LevelError(name, [`unsupported version ${show(raw.version)} (this build reads versions ${LEVEL_VERSIONS.join(' and ')})`]);
  }
  const version = raw.version as LevelVersion;
  for (const k of Object.keys(raw)) if (!TOP_FIELDS.includes(k)) fail(`unknown field '${k}'`);
  if (typeof raw.name !== 'string' || !LEVEL_NAME.test(raw.name)) fail(`name must be lowercase letters, digits and '-', like the file name (got ${show(raw.name)})`);

  // Rules (version 2).
  let rules: LevelRules | undefined;
  if (version === 1 && 'rules' in raw) fail("'rules' need version 2 (this level says version 1)");
  else if (version === 2 && !('rules' in raw)) fail("version 2 is a level with rules: add 'rules' or write version 1");
  else if ('rules' in raw) rules = parseRules(raw.rules, fail);

  // Terrain.
  const terrain: string[] = [];
  if (!Array.isArray(raw.terrain) || raw.terrain.length === 0) fail('terrain must be a non-empty list of rows');
  else {
    for (const [z, row] of raw.terrain.entries()) {
      if (typeof row !== 'string') {
        fail(`terrain row ${z} is not a string`);
        continue;
      }
      terrain.push(row);
      for (let x = 0; x < row.length; x++) if (!(row[x]! in TERRAIN)) fail(`terrain row ${z}: unknown glyph '${row[x]}' at ${x},${z} (use ${Object.keys(TERRAIN).map((g) => `'${g}'`).join(' ')})`);
    }
  }
  const width = terrain[0]?.length ?? 0;
  const height = terrain.length;
  if (height > 0 && width === 0) fail('terrain rows are empty');
  for (const [z, row] of terrain.entries()) if (row.length !== width) fail(`terrain row ${z} is ${row.length} wide, expected ${width}`);
  const glyph = (x: number, z: number) => terrain[z]?.[x];

  // Entities.
  const entities: LevelEntity[] = [];
  /** Type of every entity with a valid id and type, even one with other problems (so its links are not reported as dangling too). */
  const typeOf = new Map<string, EntityType>();
  const occupied = new Map<string, { id: string; type: EntityType }>();
  /** Tiles holding the one pair allowed to share: a corpse lying on a plate. */
  const shared = new Set<string>();
  if (!Array.isArray(raw.entities)) fail('entities must be a list');
  for (const [i, e] of (Array.isArray(raw.entities) ? raw.entities : []).entries()) {
    if (!isObj(e)) {
      fail(`entity ${i} is not an object`);
      continue;
    }
    const id = typeof e.id === 'string' && ID.test(e.id) ? e.id : null;
    const who = id ?? `entity ${i}`;
    if (!id) {
      fail(`${who}: id must be letters, digits, '-' or '_' (got ${show(e.id)})`);
      continue;
    }
    if (typeOf.has(id)) {
      fail(`${id}: duplicate id`);
      continue;
    }
    if (!oneOf(ENTITY_TYPES, e.type)) {
      fail(`${id}: unknown type ${show(e.type)} (one of ${ENTITY_TYPES.join(', ')})`);
      continue;
    }
    const type = e.type;
    typeOf.set(id, type);
    let ok = true;
    for (const k of Object.keys(e)) {
      if (!FIELDS[type].includes(k)) {
        fail(`${id}: unknown field '${k}' for a ${type}`);
        ok = false;
      }
    }
    const at = e.at;
    if (!Array.isArray(at) || at.length !== 2 || !isInt(at[0]) || !isInt(at[1])) {
      fail(`${id}: 'at' must be a tile [x, z] of two integers (got ${show(at)})`);
      continue;
    }
    const pos: TilePos = [at[0], at[1]];
    let ent: LevelEntity;
    if (type === 'bridge') {
      if (!isInt(e.length) || e.length < 1) {
        fail(`${id}: 'length' must be a whole number of tiles >= 1 (got ${show(e.length)})`);
        ok = false;
      }
      if (!oneOf(DIRECTIONS, e.dir)) {
        fail(`${id}: 'dir' must be one of ${DIRECTIONS.join(', ')} (got ${show(e.dir)})`);
        ok = false;
      }
      // Before any tile list is built: a huge length would take seconds (or throw).
      const room = e.dir === 'east' || e.dir === 'west' ? width : height;
      if (ok && (e.length as number) > room) {
        fail(`${id}: 'length' ${e.length} is longer than the terrain (${room} tiles that way)`);
        ok = false;
      }
      if (!ok) continue;
      ent = { id, type, at: pos, length: e.length as number, dir: e.dir as Direction };
    } else if (type === 'gate' || type === 'exit') {
      if (!isInt(e.width) || e.width < 1) {
        fail(`${id}: 'width' must be a whole number of tiles >= 1 (got ${show(e.width)})`);
        ok = false;
      }
      if (!oneOf(DIRECTIONS, e.facing)) {
        fail(`${id}: 'facing' must be one of ${DIRECTIONS.join(', ')} (got ${show(e.facing)})`);
        ok = false;
      }
      const room = e.facing === 'north' || e.facing === 'south' ? width : height;
      if (ok && (e.width as number) > room) {
        fail(`${id}: 'width' ${e.width} is wider than the terrain (${room} tiles that way)`);
        ok = false;
      }
      if (!ok) continue;
      ent = { id, type, at: pos, width: e.width as number, facing: e.facing as Direction };
    } else {
      if (!ok) continue;
      ent = { id, type, at: pos };
    }
    entities.push(ent);

    // Where it stands.
    const want = type === 'bridge' ? '~' : '.';
    for (const [x, z] of entityTiles(ent)) {
      if (x < 0 || z < 0 || x >= width || z >= height) {
        fail(`${id}: tile ${x},${z} is outside the ${width} x ${height} terrain`);
        break;
      }
      if (glyph(x, z) !== want) {
        fail(`${id}: tile ${x},${z} is ${TERRAIN[glyph(x, z) as TerrainGlyph] ?? 'nothing'}; ${type === 'exit' ? 'an' : 'a'} ${type} needs ${TERRAIN[want]}`);
        break;
      }
      const key = `${x},${z}`;
      const other = occupied.get(key);
      if (other) {
        // A corpse may lie on a plate: the one pair that shares a tile.
        const pair = (other.type === 'plate' && type === 'corpse') || (other.type === 'corpse' && type === 'plate');
        if (!pair || shared.has(key)) {
          fail(`${id}: tile ${key} is already taken by ${other.id}${pair ? ' (a plate holds one corpse)' : ''}`);
          break;
        }
        shared.add(key);
        continue;
      }
      occupied.set(key, { id, type });
    }
  }
  const count = (t: EntityType) => entities.filter((e) => e.type === t).length;
  if (count('start') === 0) fail("no start (an entity of type 'start')");
  if (count('start') > 1) fail(`more than one start: ${entities.filter((e) => e.type === 'start').map((e) => e.id).join(', ')}`);
  if (count('exit') > 1) fail(`more than one exit: ${entities.filter((e) => e.type === 'exit').map((e) => e.id).join(', ')}`);
  for (const t of ENTITY_TYPES) {
    if (t === 'start' || t === 'exit') continue;
    if (count(t) > LEVEL_LIMITS[t]) fail(tooMany(t, count(t)));
  }

  // Links.
  const links: LevelLink[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(raw.links)) fail('links must be a list');
  for (const [i, l] of (Array.isArray(raw.links) ? raw.links : []).entries()) {
    const who = `link ${i}`;
    if (!isObj(l)) {
      fail(`${who} is not an object`);
      continue;
    }
    let ok = true;
    for (const k of Object.keys(l)) {
      if (!LINK_FIELDS.includes(k)) {
        fail(`${who}: unknown field '${k}'`);
        ok = false;
      }
    }
    if (!oneOf(LINK_KINDS, l.kind)) {
      fail(`${who}: kind must be one of ${LINK_KINDS.join(', ')} (got ${show(l.kind)})`);
      continue;
    }
    const kind = l.kind;
    const ends = LINK_ENDS[kind];
    const label = `${who} (${show(l.from)} -> ${show(l.to)})`;
    for (const [end, want] of [['from', ends.from], ['to', [ends.to]]] as const) {
      const ref = l[end];
      const type = typeof ref === 'string' ? typeOf.get(ref) : undefined;
      if (typeof ref !== 'string') {
        fail(`${label}: '${end}' must be an entity id`);
        ok = false;
      } else if (!type) {
        fail(`${label}: '${end}' names ${ref}, which does not exist`);
        ok = false;
      } else if (!(want as readonly string[]).includes(type)) {
        fail(`${label}: a ${kind} link goes from a ${ends.from.join(' or a ')} to a ${ends.to}; ${ref} is a ${type}`);
        ok = false;
      }
    }
    let via: TilePos[] | undefined;
    if ('via' in l) {
      const v = l.via;
      const inside = (p: unknown) => Array.isArray(p) && p.length === 2 && isInt(p[0]) && isInt(p[1]) && p[0] >= 0 && p[1] >= 0 && p[0] < width && p[1] < height;
      if (!Array.isArray(v) || v.length === 0 || v.length > VIA_MAX || !v.every(inside)) {
        fail(`${label}: 'via' must be a list of 1 to ${VIA_MAX} tiles [x, z] inside the terrain (got ${show(v)})`);
        ok = false;
      } else via = (v as [number, number][]).map(([x, z]) => [x, z] as const);
    }
    if (!ok) continue;
    const key = `${l.from}>${l.to}`;
    if (seen.has(key)) {
      fail(`${label}: duplicate link`);
      continue;
    }
    seen.add(key);
    links.push(via ? { from: l.from as string, to: l.to as string, kind, via } : { from: l.from as string, to: l.to as string, kind });
  }

  if (errors.length) throw new LevelError(name, errors);
  const level: Level = { version, name: raw.name as string, terrain, entities, links };
  return rules ? { ...level, rules } : level;
}

/** A level's `rules` value checked (problems go to `fail`), or undefined when it is broken. */
function parseRules(raw: unknown, fail: (msg: string) => void): LevelRules | undefined {
  if (!isObj(raw)) {
    fail(`'rules' must be an object like { "cap": 2, "persistence": "held" } (got ${show(raw)})`);
    return undefined;
  }
  let ok = true;
  for (const k of Object.keys(raw)) {
    if (!RULE_FIELDS.includes(k)) {
      fail(`rules: unknown field '${k}' (one of ${RULE_FIELDS.join(', ')})`);
      ok = false;
    }
  }
  const out: { cap?: number; persistence?: Persistence } = {};
  if ('cap' in raw) {
    if (!isInt(raw.cap) || raw.cap < CAP_RANGE.min || raw.cap > CAP_RANGE.max) {
      fail(`rules: 'cap' must be a whole number from ${CAP_RANGE.min} to ${CAP_RANGE.max} (got ${show(raw.cap)})`);
      ok = false;
    } else out.cap = raw.cap;
  }
  if ('persistence' in raw) {
    if (!oneOf(PERSISTENCE_MODES, raw.persistence)) {
      fail(`rules: 'persistence' must be one of ${PERSISTENCE_MODES.join(', ')} (got ${show(raw.persistence)})`);
      ok = false;
    } else out.persistence = raw.persistence;
  }
  if (ok && out.cap === undefined && out.persistence === undefined) {
    fail("'rules' is empty: give a 'cap' or a 'persistence', or drop 'rules' (and write version 1)");
    ok = false;
  }
  return ok ? out : undefined;
}

/** The version a level is written as: 2 with rules, 1 without. */
export function levelVersion(rules: LevelRules | undefined): LevelVersion {
  return rules ? 2 : 1;
}

function entityLine(e: LevelEntity): string {
  const q = JSON.stringify;
  let s = `{ "id": ${q(e.id)}, "type": ${q(e.type)}, "at": [${e.at[0]}, ${e.at[1]}]`;
  if (e.type === 'bridge') s += `, "length": ${e.length}, "dir": ${q(e.dir)}`;
  else if (e.type === 'gate' || e.type === 'exit') s += `, "width": ${e.width}, "facing": ${q(e.facing)}`;
  return `${s} }`;
}

function rulesLine(r: LevelRules): string {
  const q = JSON.stringify;
  const parts: string[] = [];
  if (r.cap !== undefined) parts.push(`"cap": ${r.cap}`);
  if (r.persistence !== undefined) parts.push(`"persistence": ${q(r.persistence)}`);
  return `{ ${parts.join(', ')} }`;
}

function linkLine(l: LevelLink): string {
  const q = JSON.stringify;
  const via = l.via ? `, "via": [${l.via.map(([x, z]) => `[${x}, ${z}]`).join(', ')}]` : '';
  return `{ "from": ${q(l.from)}, "to": ${q(l.to)}, "kind": ${q(l.kind)}${via} }`;
}

function list(key: string, items: readonly string[], last: boolean): string[] {
  const end = last ? '' : ',';
  if (items.length === 0) return [`  "${key}": []${end}`];
  return [`  "${key}": [`, ...items.map((s, i) => `    ${s}${i < items.length - 1 ? ',' : ''}`), `  ]${end}`];
}

/**
 * The level as stable JSON: fixed key order, the rules on one line, one
 * terrain row, one entity and one link per line, a trailing newline; version
 * 2 with rules, 1 without. `serializeLevel(parseLevel(text))` gives `text`
 * back byte for byte for any file this wrote.
 */
export function serializeLevel(level: Level): string {
  const q = JSON.stringify;
  return [
    '{',
    `  "version": ${levelVersion(level.rules)},`,
    `  "name": ${q(level.name)},`,
    ...(level.rules ? [`  "rules": ${rulesLine(level.rules)},`] : []),
    ...list('terrain', level.terrain.map((r) => q(r)), false),
    ...list('entities', level.entities.map(entityLine), false),
    ...list('links', level.links.map(linkLine), true),
    '}',
    ''
  ].join('\n');
}

/**
 * A content hash of a level: FNV-1a (32 bit) over its `serializeLevel` text,
 * as 8 hex digits. Two levels with the same hash are the same file byte for
 * byte, so a run record that carries it maps to the exact level it was
 * played on (a file in `levels/` and the same level copied out of the editor
 * hash alike).
 */
export function levelHash(level: Level): string {
  const text = serializeLevel(level);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
