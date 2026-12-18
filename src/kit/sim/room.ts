/**
 * The room builder: turns a parsed level (level.ts) into the data the sim and
 * the client share: base tiles, spawn points, the bridge/gate/exit geometry
 * and the link polylines (the glowing vines the client draws on the floor).
 *
 * Pure data and pure functions: no Three, no DOM, no module-level mutable
 * state (the sim copies the tiles into each World's own Tilemap).
 *
 * Coordinates: 1 unit = 1 tile, Tilemap cell size 1, origin (0, 0). Terrain
 * row r is tile z = r; column c is tile x = c; tile (tx, tz) has its centre
 * at (tx + 0.5, tz + 0.5).
 */
import { DIR_STEP, LINK_ENDS, entityTiles, levelHash, type Direction, type Level, type SourceType, type SpanEntity } from './level.js';
import type { Persistence } from './defs.js';

/** Tile values in the sim's Tilemap (and in `RoomData.tiles`). Append only. */
export const TILE = {
  VOID: 0,
  FLOOR: 1,
  WALL: 2,
  /** Chasm. Never walkable. */
  GAP: 3,
  /** Chasm under the tree's bridge while the bridge is absent or growing. */
  BRIDGE_GAP: 4,
  /** Chasm under the bridge while the bridge is SOLID or WITHERING: walkable. */
  BRIDGE: 5,
  /** Gate tile, closed: solid. */
  GATE: 6,
  /** Gate tile, open: walkable. */
  GATE_OPEN: 7,
  /** Floor under the exit archway: walkable; standing on it clears the room. */
  EXIT: 8,
  /** Floor under a tree, a root or a shrub: solid (the trunk blocks). */
  PROP: 9
} as const;
export type TileValue = (typeof TILE)[keyof typeof TILE];

/** Tiles the movement code treats as solid. BRIDGE and GATE_OPEN are walkable. */
export const SOLID_TILES: readonly number[] = [TILE.VOID, TILE.WALL, TILE.GAP, TILE.BRIDGE_GAP, TILE.GATE, TILE.PROP];

/** Tiles that are walkable whatever the links do: the "last safe tile" a player is put back on. */
export function isStableFloor(t: number): boolean {
  return t === TILE.FLOOR || t === TILE.EXIT;
}

export interface Vec {
  readonly x: number;
  readonly z: number;
}

export interface TileRef {
  readonly tx: number;
  readonly tz: number;
}

/** A straight run of tiles carrying one 2-ish-unit model (gate, exit). */
export interface SpanDef {
  /** World centre of the run. */
  readonly x: number;
  readonly z: number;
  /** Heading (yaw = atan2(dx, dz)); the model's width lies along its local X. */
  readonly yaw: number;
  /** Run length in tiles. */
  readonly width: number;
  readonly tiles: readonly TileRef[];
}

export interface BridgeDef {
  /** Level entity id. */
  readonly id: string;
  /** Near end centre (the bank it grows from): the bridge model's origin. */
  readonly x: number;
  readonly z: number;
  /** Heading from the near end across the chasm (the model's +Z). */
  readonly yaw: number;
  /** Span in units (= tiles bridged). */
  readonly length: number;
  /** Middle of the span. */
  readonly mid: Vec;
  /** The tile at the near end (where its vines end). */
  readonly near: TileRef;
  readonly tiles: readonly TileRef[];
  /** Indices into `RoomData.links` of the links that drive it (none: it never grows). */
  readonly links: readonly number[];
}

export interface GateDef extends SpanDef {
  /** Level entity id. */
  readonly id: string;
  /** Indices into `RoomData.links` of the links that drive it (none: it never opens). */
  readonly links: readonly number[];
}

/** A revivable placed in the level: a corpse, a tree, a root or a shrub. */
export interface RevivableDef extends Vec {
  /** Level entity id. */
  readonly id: string;
  readonly tile: TileRef;
  /** Index in the level file's entity list: lives that rise on the same tick queue in this order. */
  readonly order: number;
}
/** A tree or a root: a revivable prop that drives links. */
export type SourceDef = RevivableDef;

/** A plate: pressed while a body is on its tile (widened by CONFIG.plateSlack), it drives links like a tree or a root. */
export interface PlateDef extends Vec {
  /** Level entity id. */
  readonly id: string;
  readonly tile: TileRef;
}

/** One cause -> effect link, drawn by the client as a glowing vine on the floor. */
export interface LinkDef {
  readonly kind: 'bridge' | 'gate';
  /** Archetype of the source that fires it: a tree or a plate for a bridge, a root or a plate for a gate. */
  readonly source: SourceType;
  /** Level ids of the source and the target. */
  readonly from: string;
  readonly to: string;
  /** Index of the source in `RoomData.trees` / `roots` / `plates` (by `source`), and of the target in `bridges` / `gates`. */
  readonly sourceIndex: number;
  readonly targetIndex: number;
  /** Polyline in world units (y = 0), from the source's base to the bridge's near end / the gate's centre. At least 2 points. */
  readonly points: readonly Vec[];
  /** Total polyline length in units. */
  readonly length: number;
  /**
   * False when nothing joins the two on the ground (floor, under gates, across
   * the chasm: the source walled in, say) and the vine is a straight line.
   * True for a vine the level draws (`drawn`).
   */
  readonly routed: boolean;
  /** The level draws this vine: the link's `via` corners, straight between them (it may pass under a wall). */
  readonly drawn: boolean;
  /** Where the camera pans the first time its target switches on (= the 'link' event's x, z): the bridge's mid-span, the gate's centre. */
  readonly target: Vec;
}

/** The entity id of a link's source (a tree, a root or a plate) in a run, from the run's id lists (game.ts `RunIds`). */
export function linkSourceId(ids: { readonly trees: readonly number[]; readonly roots: readonly number[]; readonly plates: readonly number[] }, l: LinkDef): number {
  return (l.source === 'tree' ? ids.trees : l.source === 'root' ? ids.roots : ids.plates)[l.sourceIndex]!;
}

export interface RoomData {
  readonly name: string;
  /** The level's content hash (`levelHash`): run records carry it, so a run maps to the exact level. */
  readonly hash: string;
  /** The level's life cap (rules.cap), 0 when it has none. */
  readonly cap: number;
  /** The persistence rule the level starts in (rules.persistence), null for the game's default. */
  readonly persistence: Persistence | null;
  readonly width: number;
  readonly height: number;
  /** The level's terrain rows. */
  readonly rows: readonly string[];
  /** Base tiles, row-major (index tz * width + tx): bridges as BRIDGE_GAP, gates as GATE (closed). */
  readonly tiles: Uint8Array;
  readonly playerStart: Vec;
  /** Corpses in level order (telemetry's corpse index). */
  readonly corpses: readonly RevivableDef[];
  /** Trees, bridges, roots, gates and shrubs in level order. */
  readonly trees: readonly SourceDef[];
  readonly roots: readonly SourceDef[];
  /** Spare lives: revive like a tree, drive nothing. */
  readonly shrubs: readonly RevivableDef[];
  /** Plates in level order (not lives: a body on one presses it). */
  readonly plates: readonly PlateDef[];
  readonly bridges: readonly BridgeDef[];
  readonly gates: readonly GateDef[];
  readonly exit: SpanDef | null;
  /** In level order. */
  readonly links: readonly LinkDef[];
}

const HALF_PI = Math.PI / 2;

function centre(t: TileRef): Vec {
  return { x: t.tx + 0.5, z: t.tz + 0.5 };
}

/** 8-neighbour BFS path (no corner cutting) over `passable` tiles, simplified to its corners. */
function linkPath(
  width: number,
  height: number,
  passable: (tx: number, tz: number) => boolean,
  from: TileRef,
  isTarget: (tx: number, tz: number) => boolean
): TileRef[] | null {
  const n = width * height;
  const prev = new Int32Array(n).fill(-1);
  const startI = from.tz * width + from.tx;
  prev[startI] = startI;
  const queue = [startI];
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1]
  ] as const;
  const ok = (tx: number, tz: number) => tx >= 0 && tz >= 0 && tx < width && tz < height && (passable(tx, tz) || isTarget(tx, tz));
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const tx = i % width;
    const tz = (i - tx) / width;
    if (i !== startI && isTarget(tx, tz)) {
      const path: TileRef[] = [];
      for (let j = i; ; j = prev[j]!) {
        const x = j % width;
        path.push({ tx: x, tz: (j - x) / width });
        if (j === startI) break;
      }
      return path.reverse();
    }
    if (i !== startI && !passable(tx, tz)) continue; // targets end the path, never relay it
    for (const [dx, dz] of dirs) {
      const nx = tx + dx;
      const nz = tz + dz;
      if (!ok(nx, nz)) continue;
      if (dx !== 0 && dz !== 0 && (!ok(tx + dx, tz) || !ok(tx, tz + dz))) continue;
      const j = nz * width + nx;
      if (prev[j] !== -1) continue;
      prev[j] = i;
      queue.push(j);
    }
  }
  return null;
}

/**
 * The vine's way when no floor path joins a link's ends (a plate in a sealed
 * pit or on a ledge, a source across a chasm or behind another gate): over
 * floor and under gates, across as few chasm tiles as it can, then in as few
 * steps (8-neighbour, as linkPath). A diagonal step needs floor or a gate on
 * both sides, so the vine never cuts a chasm's corner: it crosses square on,
 * and every chasm tile it passes over is one it counts.
 */
function vineAcross(
  width: number,
  height: number,
  tileAt: (tx: number, tz: number) => number,
  from: TileRef,
  isTarget: (tx: number, tz: number) => boolean
): TileRef[] | null {
  const n = width * height;
  const ground = (t: number) => t === TILE.FLOOR || t === TILE.EXIT || t === TILE.GATE;
  const drop = (t: number) => t === TILE.GAP || t === TILE.BRIDGE_GAP;
  // One chasm tile costs more than any number of steps.
  const across = n + 1;
  const cost = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const startI = from.tz * width + from.tx;
  cost[startI] = 0;
  prev[startI] = startI;
  // A binary heap of [cost, push order, tile]: equal costs come out in the order they went in.
  const heap: [number, number, number][] = [];
  let order = 0;
  const before = (a: [number, number, number], b: [number, number, number]) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const push = (c: number, i: number) => {
    heap.push([c, order++, i]);
    for (let k = heap.length - 1; k > 0; ) {
      const up = (k - 1) >> 1;
      if (!before(heap[k]!, heap[up]!)) break;
      [heap[k], heap[up]] = [heap[up]!, heap[k]!];
      k = up;
    }
  };
  const pop = (): [number, number, number] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let k = 0; ; ) {
        const a = 2 * k + 1;
        const b = a + 1;
        let m = k;
        if (a < heap.length && before(heap[a]!, heap[m]!)) m = a;
        if (b < heap.length && before(heap[b]!, heap[m]!)) m = b;
        if (m === k) break;
        [heap[k], heap[m]] = [heap[m]!, heap[k]!];
        k = m;
      }
    }
    return top;
  };
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1]
  ] as const;
  const inside = (tx: number, tz: number) => tx >= 0 && tz >= 0 && tx < width && tz < height;
  push(0, startI);
  while (heap.length) {
    const [c, , i] = pop();
    if (c > cost[i]!) continue;
    const tx = i % width;
    const tz = (i - tx) / width;
    if (i !== startI && isTarget(tx, tz)) {
      const path: TileRef[] = [];
      for (let j = i; ; j = prev[j]!) {
        const x = j % width;
        path.push({ tx: x, tz: (j - x) / width });
        if (j === startI) break;
      }
      return path.reverse();
    }
    for (const [dx, dz] of dirs) {
      const nx = tx + dx;
      const nz = tz + dz;
      if (!inside(nx, nz)) continue;
      const t = tileAt(nx, nz);
      if (!isTarget(nx, nz) && !ground(t) && !drop(t)) continue;
      if (dx !== 0 && dz !== 0 && (!inside(tx + dx, tz) || !inside(tx, tz + dz) || !ground(tileAt(tx + dx, tz)) || !ground(tileAt(tx, tz + dz)))) continue;
      const j = nz * width + nx;
      const next = c + 1 + (drop(t) ? across : 0);
      if (next >= cost[j]!) continue;
      cost[j] = next;
      prev[j] = i;
      push(next, j);
    }
  }
  return null;
}

/** The vine's polyline: start, the path's interior tile centres (a drawn vine: its `via` tiles), end; points where the direction holds are dropped. */
function polyline(path: TileRef[], start: Vec, end: Vec): { points: Vec[]; length: number } {
  const raw: Vec[] = [start, ...path.slice(1, -1).map(centre), end];
  // Drop points where the direction does not change.
  const pts: Vec[] = [raw[0]!];
  for (let i = 1; i < raw.length - 1; i++) {
    const a = pts[pts.length - 1]!;
    const b = raw[i]!;
    const c = raw[i + 1]!;
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    if (Math.abs(cross) > 1e-9) pts.push(b);
  }
  pts.push(raw[raw.length - 1]!);
  let length = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i]!.x - pts[i - 1]!.x;
    const dz = pts[i]!.z - pts[i - 1]!.z;
    length += Math.sqrt(dx * dx + dz * dz);
  }
  return { points: pts, length };
}

/** The tile each terrain glyph starts as (entities then overwrite theirs). */
export const TERRAIN_TILE: Readonly<Record<string, number>> = { '#': TILE.WALL, '.': TILE.FLOOR, '~': TILE.GAP, ' ': TILE.VOID };
/** Model heading (yaw = atan2(dx, dz)) of each direction. */
export const DIR_YAW: Readonly<Record<Direction, number>> = { north: Math.PI, east: HALF_PI, south: 0, west: -HALF_PI };

const tileOf = ([tx, tz]: readonly [number, number]): TileRef => ({ tx, tz });
const sortTiles = (tiles: TileRef[]) => tiles.sort((a, b) => a.tz - b.tz || a.tx - b.tx);

function spanDef(e: SpanEntity): SpanDef {
  const tiles = sortTiles(entityTiles(e).map(tileOf));
  const first = tiles[0]!;
  const last = tiles[tiles.length - 1]!;
  return { x: (first.tx + last.tx + 1) / 2, z: (first.tz + last.tz + 1) / 2, yaw: DIR_YAW[e.facing], width: tiles.length, tiles };
}

/**
 * Build a level's room. The level must come from `parseLevel`, which checked
 * ids, bounds, the terrain under each entity and the links. Each link gets a
 * vine: the corners the level names for it (`via`), straight between them;
 * otherwise the shortest floor path from its source to its target; when there
 * is none (a plate in a sealed pit or on a ledge, a source across a chasm or
 * behind another gate), the way that crosses the fewest chasm tiles, square
 * on, and passes under gates, so the vine still reads on the floor; a
 * straight line only when even that finds nothing.
 */
export function buildRoomData(level: Level): RoomData {
  const rows = level.terrain;
  const height = rows.length;
  const width = rows[0]!.length;
  const tiles = new Uint8Array(width * height);
  for (let tz = 0; tz < height; tz++) for (let tx = 0; tx < width; tx++) tiles[tz * width + tx] = TERRAIN_TILE[rows[tz]![tx]!]!;

  let playerStart: Vec | null = null;
  const corpses: RevivableDef[] = [];
  const trees: SourceDef[] = [];
  const roots: SourceDef[] = [];
  const shrubs: RevivableDef[] = [];
  const plates: PlateDef[] = [];
  const bridges: (BridgeDef & { links: number[] })[] = [];
  const gates: (GateDef & { links: number[] })[] = [];
  let exit: SpanDef | null = null;

  for (const [order, e] of level.entities.entries()) {
    const at = tileOf(e.at);
    switch (e.type) {
      case 'start':
        playerStart = centre(at);
        break;
      case 'corpse':
        corpses.push({ id: e.id, ...centre(at), tile: at, order });
        break;
      case 'tree':
      case 'root':
      case 'shrub':
        (e.type === 'tree' ? trees : e.type === 'root' ? roots : shrubs).push({ id: e.id, ...centre(at), tile: at, order });
        tiles[at.tz * width + at.tx] = TILE.PROP;
        break;
      case 'plate':
        // Walkable floor: the plate is a slab in it.
        plates.push({ id: e.id, ...centre(at), tile: at });
        break;
      case 'bridge': {
        const [dx, dz] = DIR_STEP[e.dir];
        const run = sortTiles(entityTiles(e).map(tileOf));
        for (const t of run) tiles[t.tz * width + t.tx] = TILE.BRIDGE_GAP;
        const first = run[0]!;
        const last = run[run.length - 1]!;
        // The model's origin is the near edge: the side of the near tile it grows from.
        const x = dx === 0 ? at.tx + 0.5 : dx > 0 ? at.tx : at.tx + 1;
        const z = dz === 0 ? at.tz + 0.5 : dz > 0 ? at.tz : at.tz + 1;
        const mid = dx !== 0 ? { x: (first.tx + last.tx + 1) / 2, z } : { x, z: (first.tz + last.tz + 1) / 2 };
        bridges.push({ id: e.id, x, z, yaw: DIR_YAW[e.dir], length: e.length, mid, near: at, tiles: run, links: [] });
        break;
      }
      case 'gate': {
        const g = { id: e.id, ...spanDef(e), links: [] };
        for (const t of g.tiles) tiles[t.tz * width + t.tx] = TILE.GATE;
        gates.push(g);
        break;
      }
      case 'exit':
        exit = spanDef(e);
        for (const t of exit.tiles) tiles[t.tz * width + t.tx] = TILE.EXIT;
        break;
    }
  }
  if (!playerStart) throw new Error(`${level.name}: no start`);

  const at = (tx: number, tz: number) => (tx >= 0 && tz >= 0 && tx < width && tz < height ? tiles[tz * width + tx]! : TILE.VOID);
  const floorish = (tx: number, tz: number) => isStableFloor(at(tx, tz));
  const links: LinkDef[] = [];
  const sourceLists: Readonly<Record<SourceType, readonly (Vec & { id: string; tile: TileRef })[]>> = { tree: trees, root: roots, plate: plates };
  for (const l of level.links) {
    let source: SourceType | null = null;
    let sourceIndex = -1;
    for (const kind of LINK_ENDS[l.kind].from) {
      sourceIndex = sourceLists[kind].findIndex((t) => t.id === l.from);
      if (sourceIndex >= 0) {
        source = kind;
        break;
      }
    }
    const src = source ? sourceLists[source][sourceIndex] : undefined;
    const targetIndex = (l.kind === 'bridge' ? bridges : gates).findIndex((t) => t.id === l.to);
    if (!source || !src || targetIndex < 0) {
      throw new Error(`${level.name}: link ${l.from} -> ${l.to} does not join a ${LINK_ENDS[l.kind].from.join(' or a ')} to a ${LINK_ENDS[l.kind].to} (parse the level first)`);
    }
    let end: Vec;
    let target: Vec;
    let isTarget: (tx: number, tz: number) => boolean;
    if (l.kind === 'bridge') {
      // The vine runs from the trunk to the bridge's near-end tile.
      const b = bridges[targetIndex]!;
      end = { x: b.x, z: b.z };
      target = b.mid;
      isTarget = (tx, tz) => tx === b.near.tx && tz === b.near.tz;
      b.links.push(links.length);
    } else {
      const g = gates[targetIndex]!;
      end = target = { x: g.x, z: g.z };
      isTarget = (tx, tz) => g.tiles.some((t) => t.tx === tx && t.tz === tz);
      g.links.push(links.length);
    }
    // The level's own corners (`via`), straight between them; else the floor path; failing that, across the
    // chasm and under gates; failing that (the source walled in, say), a straight vine still shows the link.
    const drawn = l.via !== undefined;
    const path = drawn ? [src.tile, ...l.via!.map(tileOf), src.tile] : (linkPath(width, height, floorish, src.tile, isTarget) ?? vineAcross(width, height, at, src.tile, isTarget));
    const line = polyline(path ?? [src.tile, src.tile], { x: src.x, z: src.z }, end);
    links.push({ kind: l.kind, source, from: l.from, to: l.to, sourceIndex, targetIndex, ...line, routed: path !== null, drawn, target });
  }

  return { name: level.name, hash: levelHash(level), cap: level.rules?.cap ?? 0, persistence: level.rules?.persistence ?? null, width, height, rows, tiles, playerStart, corpses, trees, roots, shrubs, plates, bridges, gates, exit, links };
}
