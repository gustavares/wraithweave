/**
 * The ground a field covers when it is not a circle (Gus, 2026-12-23): Rage is
 * a long crack, Grief a spreading pool. The emotion sets the shape, the aim
 * turns it, and the room's walls stop it: the crack slides along a wall it
 * meets, the pool flows round corners and through doorways, and because it
 * holds the same amount of water it runs further where the room is narrow.
 *
 * A shape is a small grid of distances, made once when the field drops. It is a
 * pure function of what a snapshot carries (emotion, place, heading, size) and
 * the room, so the client makes the very same grid: the drop preview shows the
 * shape that will be there, and a field is drawn to the edge the rules use. Its
 * roughness comes from the ground itself, so it changes smoothly with the aim. `shapeEdge` is that edge: 0 or less is inside.
 *
 * Pure: no Three, no DOM, no module-level mutable state.
 */
import { EMO, FIELD, MAGE, type Emotion } from './config.js';

/** Solid ground test at a point (walls, the void, gaps). */
export type Solid = (x: number, z: number) => boolean;

export interface FieldShape {
  kind: 'crack' | 'pool';
  /** The grid's low corner, cell size and cells a side. Values sit at cell centres. */
  x0: number;
  z0: number;
  cell: number;
  n: number;
  /** Crack: metres outside its edge (negative inside). Pool: how late the water gets there. */
  edge: Float32Array;
  /** Crack: metres along it from where it was aimed, behind that negative. */
  along: Float32Array;
  /** Crack: metres from its middle line. */
  side: Float32Array;
  /** Pool: the water's level per area filled, in steps of a hundredth of its full area. */
  levels: Float32Array;
  /** Crack: its middle line (x, z, metres along from where it was aimed). Pool: where it was poured. */
  path: { x: number; z: number; s: number }[];
}

export interface ShapeSpec {
  emo: Emotion;
  x: number;
  z: number;
  /** The way it was aimed (0 is +Z, as every yaw here). */
  yaw: number;
  /** The radius of the circle whose area it covers. */
  radius: number;
  /** No way was aimed (a world object's): the pool spreads evenly. */
  even?: boolean;
}

/** The shape of a field from its columns in the store or a snapshot; undefined when it is a circle. */
export function shapeOfField(state: number, radius: number, x: number, z: number, yaw: number, solid: Solid): FieldShape | undefined {
  if (!(state & FIELD.SHAPED)) return undefined;
  const even = (state & FIELD.LASTING) !== 0;
  // One that is always there has done its spreading: it covers its circle's ground, no more.
  return makeShape({ emo: (state & 0x0f) as Emotion, x, z, yaw, radius: even ? radius / Math.sqrt(MAGE.shapes.pool.full) : radius, even }, solid);
}

/** Which emotions have a shape of their own; the others are circles for now. */
export const isShaped = (emo: number): boolean => emo === EMO.rage || emo === EMO.grief;

const FAR = 1e3;

function hash(x: number, z: number, s: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth noise, 0..1. */
function noise(x: number, z: number, s: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  return (hash(ix, iz, s) * (1 - u) + hash(ix + 1, iz, s) * u) * (1 - v) + (hash(ix, iz + 1, s) * (1 - u) + hash(ix + 1, iz + 1, s) * u) * v;
}

/** The sixteen steps of a flood (a cell, a corner, a knight's move) and the cells each passes. */
const STEPS: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];

/**
 * Flood the grid from `start` cells, nearest first, never through a wall.
 * `cost(i, dx, dz)` scales a step out of cell i. Stops after `limit` cells
 * and goes no further than `within`. Returns the cells in the order they were reached.
 */
function flood(n: number, cell: number, blocked: Uint8Array, dist: Float32Array, start: number[], cost: (i: number, dx: number, dz: number) => number, limit: number, within: number, from?: Int32Array): number[] {
  const heap: number[] = [...start].sort((a, b) => dist[a]! - dist[b]!);
  const key: number[] = heap.map((i) => dist[i]!);
  const done = new Uint8Array(n * n);
  const order: number[] = [];
  const push = (i: number, d: number): void => {
    let k = heap.length;
    heap.push(i);
    key.push(d);
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (key[p]! <= d) break;
      heap[k] = heap[p]!;
      key[k] = key[p]!;
      k = p;
    }
    heap[k] = i;
    key[k] = d;
  };
  const pop = (): number => {
    const top = heap[0]!;
    const i = heap.pop()!;
    const d = key.pop()!;
    const m = heap.length;
    if (m > 0) {
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= m) break;
        if (c + 1 < m && key[c + 1]! < key[c]!) c++;
        if (key[c]! >= d) break;
        heap[k] = heap[c]!;
        key[k] = key[c]!;
        k = c;
      }
      heap[k] = i;
      key[k] = d;
    }
    return top;
  };
  while (heap.length && order.length < limit) {
    const i = pop();
    if (done[i]) continue;
    done[i] = 1;
    order.push(i);
    const cx = i % n;
    const cz = (i / n) | 0;
    for (let k = 0; k < 16; k++) {
      const dx = STEPS[k]![0];
      const dz = STEPS[k]![1];
      const x = cx + dx;
      const z = cz + dz;
      if (x < 0 || z < 0 || x >= n || z >= n) continue;
      const j = z * n + x;
      if (blocked[j] || done[j]) continue;
      // A slanted step may not cut a wall's corner.
      const hx = Math.sign(dx);
      const hz = Math.sign(dz);
      if (dx && dz && (blocked[cz * n + cx + hx] || blocked[(cz + hz) * n + cx] || blocked[(cz + hz) * n + cx + hx])) continue;
      const d = dist[i]! + (k < 4 ? 1 : k < 8 ? Math.SQRT2 : 2.23607) * cell * cost(i, dx, dz);
      if (d < dist[j]! && d <= within) {
        dist[j] = d;
        if (from) from[j] = from[i]!;
        push(j, d);
      }
    }
  }
  return order;
}

/** Let a grid's values run a little way into the walls, so the ground is covered right up to them. */
function intoWalls(n: number, blocked: Uint8Array, grids: Float32Array[]): void {
  const solid = blocked.slice();
  for (let pass = 0; pass < 2; pass++) {
    const was = solid.slice();
    for (let z = 0; z < n; z++)
      for (let x = 0; x < n; x++) {
        const i = z * n + x;
        if (!was[i]) continue;
        let best = -1;
        for (const [dx, dz] of STEPS.slice(0, 8)) {
          const a = x + dx;
          const b = z + dz;
          if (a < 0 || b < 0 || a >= n || b >= n) continue;
          const j = b * n + a;
          if (!was[j] && (best < 0 || grids[0]![j]! < grids[0]![best]!)) best = j;
        }
        if (best < 0) continue;
        for (const g of grids) g[i] = g[best]!;
        solid[i] = 0;
      }
  }
}

function wallsOf(solid: Solid, x0: number, z0: number, cell: number, n: number): Uint8Array {
  const b = new Uint8Array(n * n);
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) b[z * n + x] = solid(x0 + (x + 0.5) * cell, z0 + (z + 0.5) * cell) ? 1 : 0;
  return b;
}

/** One arm of a crack: a jagged walk of `steps` legs along a heading that slides along what it meets. */
function crackArm(solid: Solid, yaw: number, x: number, z: number, steps: number, salt: number): { x: number; z: number }[] {
  const c = MAGE.shapes.crack;
  const pts: { x: number; z: number }[] = [];
  for (let i = 0; i < steps; i++) {
    // Zigzag about the aim: each leg leans the other way, by its own amount.
    const lean = ((i + salt) % 2 ? 1 : -1) * c.wander * (0.35 + 0.65 * noise(x * 0.9, z * 0.9, salt)) * (i === 0 ? 0.3 : 1);
    let found = false;
    for (let k = 0; k < 13 && !found; k++) {
      // Straight on first, then ever further to either side, up to straight along a wall it hits.
      const turn = Math.ceil(k / 2) * 0.28 * ((k % 2 ? 1 : -1) * (lean < 0 ? -1 : 1));
      const h = yaw + lean + turn;
      const dx = Math.sin(h);
      const dz = Math.cos(h);
      const nx = x + dx * c.step;
      const nz = z + dz * c.step;
      if (solid(nx, nz) || solid(x + dx * c.step * 0.5, z + dz * c.step * 0.5) || solid(nx + dx * c.clear, nz + dz * c.clear)) continue;
      x = nx;
      z = nz;
      found = true;
    }
    if (!found) break;
    pts.push({ x, z });
  }
  return pts;
}

/**
 * The crack's middle line. It opens under the aim: most of it runs on ahead,
 * the rest back toward the caster, so the spot aimed at is always in it and a
 * shot from behind it crosses it. What a wall takes from one arm the other gets.
 */
function crackPath(q: ShapeSpec, solid: Solid, length: number): FieldShape['path'] {
  const c = MAGE.shapes.crack;
  const steps = Math.round(length / c.step);
  const back = Math.round(steps * c.back);
  let ahead = crackArm(solid, q.yaw, q.x, q.z, steps - back, 7);
  const behind = crackArm(solid, q.yaw + Math.PI, q.x, q.z, steps - ahead.length, 8);
  if (behind.length < back) ahead = crackArm(solid, q.yaw, q.x, q.z, steps - behind.length, 7);
  return [...behind.map((p, i) => ({ ...p, s: -(i + 1) * c.step })).reverse(), { x: q.x, z: q.z, s: 0 }, ...ahead.map((p, i) => ({ ...p, s: (i + 1) * c.step }))];
}

export function makeShape(q: ShapeSpec, solid: Solid): FieldShape {
  const N = MAGE.shapes.grid;
  const scale = q.radius / MAGE.fieldRadius;
  const area = Math.PI * q.radius * q.radius;
  const empty = new Float32Array(0);
  if (q.emo === EMO.rage) {
    const c = MAGE.shapes.crack;
    const length = c.length * scale;
    const half = c.half * scale;
    const path = crackPath(q, solid, length);
    const lo = path[0]!.s;
    const hi = path[path.length - 1]!.s;
    let lx = Infinity;
    let hx = -Infinity;
    let lz = Infinity;
    let hz = -Infinity;
    for (const p of path) {
      lx = Math.min(lx, p.x);
      hx = Math.max(hx, p.x);
      lz = Math.min(lz, p.z);
      hz = Math.max(hz, p.z);
    }
    const cell = Math.max(MAGE.shapes.cell, (Math.max(hx - lx, hz - lz) + 2 * half + 1.6) / N);
    const x0 = (lx + hx) / 2 - (N * cell) / 2;
    const z0 = (lz + hz) / 2 - (N * cell) / 2;
    const blocked = wallsOf(solid, x0, z0, cell, N);
    const side = new Float32Array(N * N).fill(FAR);
    const along = new Float32Array(N * N);
    const edge = new Float32Array(N * N).fill(FAR);
    /** The nearest point of the middle line to a cell: [metres off it, metres along it]. */
    const near = (x: number, z: number): [number, number] => {
      let d = Math.hypot(x - path[0]!.x, z - path[0]!.z);
      let s = path[0]!.s;
      for (let k = 1; k < path.length; k++) {
        const a = path[k - 1]!;
        const b = path[k]!;
        const ux = b.x - a.x;
        const uz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((x - a.x) * ux + (z - a.z) * uz) / (ux * ux + uz * uz)));
        const e = Math.hypot(x - a.x - ux * t, z - a.z - uz * t);
        if (e < d) {
          d = e;
          s = a.s + (b.s - a.s) * t;
        }
      }
      return [d, s];
    };
    const start: number[] = [];
    const from = new Int32Array(N * N);
    const line = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) {
      if (blocked[i]) continue;
      const [d, s] = near(x0 + ((i % N) + 0.5) * cell, z0 + (((i / N) | 0) + 0.5) * cell);
      line[i] = d;
      along[i] = s;
      if (d < cell) {
        side[i] = d;
        from[i] = i;
        start.push(i);
      }
    }
    const flat = along.slice();
    for (const i of flood(N, cell, blocked, side, start, () => 1, N * N, half * 1.5 + 1, from)) {
      // With nothing in the way the plain distance is the exact one.
      if (side[i]! < line[i]! * 1.08 + cell) side[i] = line[i]!;
      else along[i] = flat[from[i]!]!;
      const s = along[i]!;
      // The far end tapers to a point; the near end stays blunt, a mouth to shoot into.
      const wide = half * Math.min(1, 0.6 + (s - lo) / 1.6, 0.16 + (hi - s) / 2.2);
      const jag = (noise((x0 + (i % N) * cell) * 2.3, (z0 + ((i / N) | 0) * cell) * 2.3, 3) - 0.5) * c.jag * scale;
      edge[i] = side[i]! - wide + jag;
    }
    intoWalls(N, blocked, [edge, along, side]);
    return { kind: 'crack', x0, z0, cell, n: N, edge, along, side, levels: empty, path };
  }
  /* The pool. */
  const p = MAGE.shapes.pool;
  const cell = MAGE.shapes.cell * Math.max(1, scale);
  const ax = q.even ? 0 : Math.sin(q.yaw);
  const az = q.even ? 0 : Math.cos(q.yaw);
  // It leans forward, so the grid does too.
  const ahead = q.even ? 0 : q.radius * 0.45;
  const x0 = q.x + ax * ahead - (N * cell) / 2;
  const z0 = q.z + az * ahead - (N * cell) / 2;
  const blocked = wallsOf(solid, x0, z0, cell, N);
  const edge = new Float32Array(N * N).fill(FAR);
  const at = Math.floor((q.z - z0) / cell) * N + Math.floor((q.x - x0) / cell);
  edge[at] = 0;
  blocked[at] = 0;
  const wobble = q.even ? p.wobble * 0.4 : p.wobble;
  const cells = (area * p.full) / (cell * cell);
  const order = flood(
    N,
    cell,
    blocked,
    edge,
    [at],
    (i, dx, dz) => {
      const against = q.even ? 0 : (1 - (dx * ax + dz * az) / Math.hypot(dx, dz)) / 2;
      const rough = noise((x0 + (i % N) * cell) * p.rough, (z0 + ((i / N) | 0) * cell) * p.rough, 5);
      return (1 + p.lean * against) * Math.exp((rough - 0.5) * wobble);
    },
    Math.ceil(cells * 1.5),
    FAR
  );
  const levels = new Float32Array(101);
  for (let k = 0; k <= 100; k++) levels[k] = edge[order[Math.min(order.length - 1, Math.floor((cells * k) / 100))]!]!;
  // Cells the flood stopped short of are simply dry, a step beyond the last wet one.
  const last = edge[order[order.length - 1]!]!;
  for (let i = 0; i < N * N; i++) if (edge[i]! > last) edge[i] = last + 0.5;
  intoWalls(N, blocked, [edge]);
  return { kind: 'pool', x0, z0, cell, n: N, edge, along: empty, side: empty, levels, path: [{ x: q.x, z: q.z, s: 0 }] };
}

function sample(s: FieldShape, g: Float32Array, x: number, z: number): number {
  const u = (x - s.x0) / s.cell - 0.5;
  const v = (z - s.z0) / s.cell - 0.5;
  const i = Math.floor(u);
  const j = Math.floor(v);
  if (i < 0 || j < 0 || i >= s.n - 1 || j >= s.n - 1) return FAR;
  const a = u - i;
  const b = v - j;
  const k = j * s.n + i;
  return (g[k]! * (1 - a) + g[k + 1]! * a) * (1 - b) + (g[k + s.n]! * (1 - a) + g[k + s.n + 1]! * a) * b;
}

/** How much of itself a shape has reached at this age: the crack's length, or the pool's area, 0..1. */
export function shapeGrown(kind: FieldShape['kind'], age: number): number {
  const c = kind === 'crack' ? MAGE.shapes.crack : MAGE.shapes.pool;
  const from = kind === 'crack' ? c.start : c.start / MAGE.shapes.pool.full;
  return Math.min(1, from + (1 - from) * Math.max(0, age / c.grow));
}
/** The pool's water level at this age. */
export function poolLevel(s: FieldShape, age: number): number {
  const k = shapeGrown('pool', age) * 100;
  const i = Math.min(99, Math.floor(k));
  return s.levels[i]! + (s.levels[i + 1]! - s.levels[i]!) * (k - i);
}
/** Metres from the aim to a crack's further end. */
export const crackReach = (s: FieldShape): number => Math.max(s.path[s.path.length - 1]!.s, -s.path[0]!.s);

/** The edge at a point: 0 or less is inside the field, more is outside it. */
export function shapeEdge(s: FieldShape, x: number, z: number, age: number): number {
  const e = sample(s, s.edge, x, z);
  if (s.kind === 'pool') return e - poolLevel(s, age);
  if (e >= FAR / 2) return e;
  // It opens both ways from the aim.
  return Math.max(e, Math.abs(sample(s, s.along, x, z)) - shapeGrown('crack', age) * crackReach(s) - 0.001);
}

/** How far a shape has got at this age, in the units of its own edge: a pool's water level, a crack's metres from the aim. */
export const shapeCut = (s: FieldShape, age: number): number => (s.kind === 'pool' ? poolLevel(s, age) : shapeGrown('crack', age) * crackReach(s));

/**
 * Where a field lands when someone at (x, z) drops it at a spot: no further than
 * `range`, turned the way it was aimed (`facing` when that is underfoot), and,
 * when it has a shape, back out of a wall it was aimed into. The rules and the
 * drop preview both ask this.
 */
export function placeField(emo: number, shaped: boolean, x: number, z: number, tx: number, tz: number, range: number, facing: number, solid: Solid): { x: number; z: number; yaw: number } {
  let dx = tx - x;
  let dz = tz - z;
  const d = Math.hypot(dx, dz);
  if (d > range) {
    dx *= range / d;
    dz *= range / d;
  }
  let k = 1;
  if (shaped && isShaped(emo)) while (k > 0 && solid(x + dx * k, z + dz * k)) k = Math.max(0, k - 0.04);
  return { x: x + dx * k, z: z + dz * k, yaw: d < 0.2 ? facing : Math.atan2(dx, dz) };
}
