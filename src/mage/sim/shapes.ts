/**
 * The ground a field covers. Gus, 2026-12-23: no area is a perfect circle. A
 * tap lands a splash with a random, uneven outline, a new one every time; held
 * and dragged, the same ground is pulled into a strip from where you pressed to
 * where you let go, thinner the longer it is. The room's walls stop both: a
 * splash runs round corners and through doorways, a strip slides along a wall.
 *
 * A shape is a small grid of distances, made once when the field drops. It is a
 * pure function of what a snapshot carries (emotion, place, heading, size) and
 * the room, so the client makes the very same grid: the drop preview shows the
 * shape that will be there, and a field is drawn to the edge the rules use. Its
 * roughness comes from the ground itself, so it changes smoothly with the aim. `shapeEdge` is that edge: 0 or less is inside.
 *
 * Pure: no Three, no DOM, no module-level mutable state.
 */
import { FIELD, MAGE } from './config.js';

/** Solid ground test at a point (walls, the void, gaps). */
export type Solid = (x: number, z: number) => boolean;

export interface FieldShape {
  kind: 'strip' | 'splash';
  /** The grid's low corner, cell size and cells a side. Values sit at cell centres. */
  x0: number;
  z0: number;
  cell: number;
  n: number;
  /** Strip: metres outside its edge (negative inside). Splash: how late the water gets there. */
  edge: Float32Array;
  /** Strip: metres along it from where it starts. */
  along: Float32Array;
  /** Strip: metres from its middle line. */
  side: Float32Array;
  /** Splash: the water's level per area filled, in steps of a hundredth of its full area. */
  levels: Float32Array;
  /** Strip: its middle line (x, z, metres along from its start). Splash: where it was poured. */
  path: { x: number; z: number; s: number }[];
}

export interface ShapeSpec {
  /** Metres it was pulled out to; 0 a splash. */
  long?: number;
  x: number;
  z: number;
  /** The way it was aimed (0 is +Z, as every yaw here). */
  yaw: number;
  /** Which of the random outlines it has. */
  seed: number;
  /** The radius of the circle whose area it covers. */
  radius: number;
  /** Always there (a world object's): a calmer outline. */
  even?: boolean;
}

/** The shape of a field from its columns in the store or a snapshot; undefined when it is a circle. */
export function shapeOfField(state: number, radius: number, x: number, z: number, yaw: number, solid: Solid): FieldShape | undefined {
  if (!(state & FIELD.SHAPED)) return undefined;
  const { outline, long } = readYaw(yaw);
  return makeShape({ x, z, yaw, seed: outline, long, radius, even: (state & FIELD.LASTING) !== 0 }, solid);
}

const TURN = Math.PI * 2;
/** How many random outlines there are to draw from. */
export const OUTLINES = 64;
/**
 * A field's yaw also says which random outline it has and how far it was pulled
 * out: both are whole turns on top of its heading. So a snapshot carries them
 * with no new column.
 */
export const outlineYaw = (yaw: number, outline: number, long = 0): number => Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 0.998 + (outline + OUTLINES * Math.round(long / MAGE.shapes.strip.notch)) * TURN;
export function readYaw(yaw: number): { outline: number; long: number } {
  const n = Math.max(0, Math.round(yaw / TURN));
  return { outline: n % OUTLINES, long: Math.floor(n / OUTLINES) * MAGE.shapes.strip.notch };
}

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

/** A strip's middle line: a slightly jagged walk to where it was pulled, sliding along what it meets. */
function stripPath(q: ShapeSpec, solid: Solid, long: number): FieldShape['path'] {
  const c = MAGE.shapes.strip;
  const ex = q.x + Math.sin(q.yaw) * long;
  const ez = q.z + Math.cos(q.yaw) * long;
  const pts = [{ x: q.x, z: q.z, s: 0 }];
  const steps = Math.max(1, Math.round(long / c.step));
  const step = long / steps;
  let x = q.x;
  let z = q.z;
  for (let i = 0; i < steps; i++) {
    const left = Math.hypot(ex - x, ez - z);
    if (left < step * 0.4) break;
    // Each leg leans the other way by its own amount, and the last ones not at all, so it ends where you let go.
    const lean = i > steps - 3 ? 0 : (i % 2 ? 1 : -1) * c.wander * (0.3 + 0.7 * hash(i, 7, q.seed));
    const yaw = Math.atan2(ex - x, ez - z);
    let found = false;
    for (let k = 0; k < 13 && !found; k++) {
      // Straight on first, then ever further to either side, up to straight along a wall it hits.
      const h = yaw + lean + Math.ceil(k / 2) * 0.28 * ((k % 2 ? 1 : -1) * (lean < 0 ? -1 : 1));
      const go = Math.min(step, left);
      const nx = x + Math.sin(h) * go;
      const nz = z + Math.cos(h) * go;
      if (solid(nx, nz) || solid((x + nx) / 2, (z + nz) / 2) || solid(nx + Math.sin(h) * c.clear, nz + Math.cos(h) * c.clear)) continue;
      x = nx;
      z = nz;
      found = true;
    }
    if (!found) break;
    const p = pts[pts.length - 1]!;
    pts.push({ x, z, s: p.s + Math.hypot(x - p.x, z - p.z) });
  }
  return pts;
}

export function makeShape(q: ShapeSpec, solid: Solid): FieldShape {
  const N = MAGE.shapes.grid;
  const scale = q.radius / MAGE.fieldRadius;
  const area = Math.PI * q.radius * q.radius;
  const empty = new Float32Array(0);
  const path = q.long ? stripPath(q, solid, q.long) : [];
  // Pulled straight into a wall there is nowhere to go: a splash after all.
  if (path.length && path[path.length - 1]!.s >= 0.5) {
    const c = MAGE.shapes.strip;
    const long = path[path.length - 1]!.s;
    // As much ground as the splash: with round ends, a strip this long is this wide (to a side).
    const half = Math.min(q.radius, (Math.sqrt(long * long + Math.PI * area) - long) / Math.PI);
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
    const cos = Math.cos(q.yaw);
    const sin = Math.sin(q.yaw);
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
    for (const i of flood(N, cell, blocked, side, start, () => 1, N * N, half * 1.7 + 1.2, from)) {
      // With nothing in the way the plain distance is the exact one.
      if (side[i]! < line[i]! * 1.08 + cell) side[i] = line[i]!;
      else along[i] = flat[from[i]!]!;
      const s = along[i]!;
      // Never an even band: it swells and narrows along the way, and its edge is ragged.
      const wide = half * (1 + c.swell * (noise(s * 0.7 + 20, 3, q.seed) - 0.5));
      const u = x0 + ((i % N) + 0.5) * cell - q.x;
      const v = z0 + (((i / N) | 0) + 0.5) * cell - q.z;
      const rag = (noise((u * cos - v * sin) * 1.5 + 50, (u * sin + v * cos) * 1.5 + 50, q.seed) - 0.5) * c.rag * half;
      edge[i] = side[i]! - wide + rag;
    }
    // Then let the edge out or in until it covers exactly its ground, where walls leave room.
    const wet = Array.from(edge).filter((e) => e < FAR / 2).sort((a, b) => a - b);
    const off = wet[Math.min(wet.length - 1, Math.round(area / (cell * cell)))]!;
    for (let i = 0; i < N * N; i++) if (edge[i]! < FAR / 2) edge[i] = edge[i]! - Math.max(-0.6 * half, Math.min(0.6 * half, off));
    intoWalls(N, blocked, [edge, along, side]);
    return { kind: 'strip', x0, z0, cell, n: N, edge, along, side, levels: empty, path };
  }
  /* The splash. */
  const p = MAGE.shapes.splash;
  const cell = MAGE.shapes.cell * Math.max(1, scale);
  const x0 = q.x - (N * cell) / 2;
  const z0 = q.z - (N * cell) / 2;
  const blocked = wallsOf(solid, x0, z0, cell, N);
  const edge = new Float32Array(N * N).fill(FAR);
  const at = Math.floor((q.z - z0) / cell) * N + Math.floor((q.x - x0) / cell);
  edge[at] = 0;
  blocked[at] = 0;
  // Arms of its own: how many, which way (turned with the aim), how long and how wide.
  const reach = splashReach(q);
  const cos = Math.cos(q.yaw);
  const sin = Math.sin(q.yaw);
  // The flood runs at each heading's own speed, so its front has the arms' outline until a wall says otherwise.
  const cells = area / (cell * cell);
  const order = flood(
    N,
    cell,
    blocked,
    edge,
    [at],
    (i) => {
      const dx = x0 + ((i % N) + 0.5) * cell;
      const dz = z0 + (((i / N) | 0) + 0.5) * cell;
      // The ruffle turns and moves with the splash, so a preview is one steady outline.
      const u = ((dx - q.x) * cos - (dz - q.z) * sin) / scale;
      const v = ((dx - q.x) * sin + (dz - q.z) * cos) / scale;
      return Math.exp((noise(u * p.rough + 50, v * p.rough + 50, q.seed) - 0.5) * p.wobble) / reach(Math.atan2(dx - q.x, dz - q.z));
    },
    Math.ceil(cells * 1.6),
    FAR
  );
  const levels = new Float32Array(101);
  for (let k = 0; k <= 100; k++) levels[k] = edge[order[Math.min(order.length - 1, Math.floor((cells * k) / 100))]!]!;
  // Cells the flood stopped short of are simply dry, a step beyond the last wet one.
  const last = edge[order[order.length - 1]!]!;
  for (let i = 0; i < N * N; i++) if (edge[i]! > last) edge[i] = last + 0.5;
  intoWalls(N, blocked, [edge]);
  return { kind: 'splash', x0, z0, cell, n: N, edge, along: empty, side: empty, levels, path: [{ x: q.x, z: q.z, s: 0 }] };
}

/** How far a splash runs at each heading, 1 being its longest arm's scale: a low body with a few uneven arms. */
function splashReach(q: ShapeSpec): (heading: number) => number {
  const p = MAGE.shapes.splash;
  const mild = q.even ? p.lasting : 1;
  const n = p.arms[0] + Math.floor(hash(1, 1, q.seed) * (p.arms[1] - p.arms[0] + 1));
  const arms: [number, number, number][] = [];
  let h = q.yaw + hash(2, 1, q.seed) * Math.PI * 2;
  for (let k = 0; k < n; k++) {
    arms.push([h, mild * (p.long[0] + (p.long[1] - p.long[0]) * hash(3, k, q.seed)), p.wide[0] + (p.wide[1] - p.wide[0]) * hash(4, k, q.seed)]);
    h += ((Math.PI * 2) / n) * (0.55 + 0.9 * hash(5, k, q.seed));
  }
  return (heading) => {
    let r = 1;
    for (const [at, long, wide] of arms) {
      const d = Math.atan2(Math.sin(heading - at), Math.cos(heading - at)) / wide;
      r += long * Math.exp(-d * d);
    }
    return r;
  };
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

/** How much of itself a shape has reached at this age: the strip's length, or the splash's area, 0..1. */
export function shapeGrown(kind: FieldShape['kind'], age: number): number {
  const c = kind === 'strip' ? MAGE.shapes.strip : MAGE.shapes.splash;
  return Math.min(1, c.start + (1 - c.start) * Math.max(0, age / c.grow));
}
/** A splash's water level at this age. */
export function splashLevel(s: FieldShape, age: number): number {
  const k = shapeGrown('splash', age) * 100;
  const i = Math.min(99, Math.floor(k));
  return s.levels[i]! + (s.levels[i + 1]! - s.levels[i]!) * (k - i);
}
/** Metres from the aim to a strip's further end. */
export const stripReach = (s: FieldShape): number => s.path[s.path.length - 1]!.s;

/** The edge at a point: 0 or less is inside the field, more is outside it. */
export function shapeEdge(s: FieldShape, x: number, z: number, age: number): number {
  const e = sample(s, s.edge, x, z);
  if (s.kind === 'splash') return e - splashLevel(s, age);
  if (e >= FAR / 2) return e;
  // It runs out from its start.
  return Math.max(e, sample(s, s.along, x, z) - shapeGrown('strip', age) * stripReach(s) - 0.02);
}

/** How far a shape has got at this age, in the units of its own edge: a splash's water level, a strip's metres from the aim. */
export const shapeCut = (s: FieldShape, age: number): number => (s.kind === 'splash' ? splashLevel(s, age) : shapeGrown('strip', age) * stripReach(s) + 0.02);

/** The spot of a strip's middle line nearest a point (a splash's middle): what its ground pushes away from. */
export function middleOf(s: FieldShape, x: number, z: number): { x: number; z: number } {
  let best = s.path[0]!;
  let bx = best.x;
  let bz = best.z;
  let d = Infinity;
  for (let k = 0; k < s.path.length; k++) {
    const a = s.path[Math.max(0, k - 1)]!;
    best = s.path[k]!;
    const ux = best.x - a.x;
    const uz = best.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * ux + (z - a.z) * uz) / (ux * ux + uz * uz + 1e-9)));
    const e = Math.hypot(x - a.x - ux * t, z - a.z - uz * t);
    if (e < d) {
      d = e;
      bx = a.x + ux * t;
      bz = a.z + uz * t;
    }
  }
  return { x: bx, z: bz };
}

/**
 * Where a field lands when someone at (x, z) drops it at a spot: no further than
 * `range`, turned the way it was aimed (`facing` when that is underfoot), and
 * back out of a wall it was aimed into. Pulled by (px, pz) from there, it is a
 * strip that way, that long. The rules and the drop preview both ask this.
 */
export function placeField(shaped: boolean, x: number, z: number, tx: number, tz: number, range: number, facing: number, solid: Solid, px = 0, pz = 0): { x: number; z: number; yaw: number; long: number } {
  let dx = tx - x;
  let dz = tz - z;
  const d = Math.hypot(dx, dz);
  if (d > range) {
    dx *= range / d;
    dz *= range / d;
  }
  let k = 1;
  if (shaped) while (k > 0 && solid(x + dx * k, z + dz * k)) k = Math.max(0, k - 0.04);
  const pull = shaped ? Math.hypot(px, pz) : 0;
  const c = MAGE.shapes.strip;
  if (pull >= c.min) return { x: x + dx * k, z: z + dz * k, yaw: Math.atan2(px, pz), long: Math.round(Math.min(c.max, pull) / c.notch) * c.notch };
  return { x: x + dx * k, z: z + dz * k, yaw: d < 0.2 ? facing : Math.atan2(dx, dz), long: 0 };
}
