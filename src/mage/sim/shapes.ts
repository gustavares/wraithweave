/**
 * The ground a field covers. Gus, 2026-12-23: no perfect circles, no exact
 * placement. You say where it starts and which way to push it; from there it
 * spreads on its own, like fire over uneven ground, so it goes roughly that way
 * and never quite as you meant. Fast ground pulls it out in tongues, slow
 * ground holds it back, walls stop it and doorways let it through.
 *
 * A field is a small grid of when the spread reaches each spot, made once when
 * it drops. It is a pure function of what a snapshot carries (place, heading,
 * push, chance) and the room, so the client makes the very same grid and draws
 * the ground the rules use. How far it has got is a level: `shapeEdge` is 0 or
 * less where it has arrived.
 *
 * Pure: no Three, no DOM, no module-level mutable state.
 */
import { FIELD, MAGE } from './config.js';

/** Solid ground test at a point (walls, the void, gaps). */
export type Solid = (x: number, z: number) => boolean;

export interface FieldShape {
  /** The grid's low corner, cell size and cells a side. Values sit at cell centres. */
  x0: number;
  z0: number;
  cell: number;
  n: number;
  /** When the spread gets there, in its own units (about metres of easy ground). */
  edge: Float32Array;
  /** The value of `edge` at its front, per hundredth of its full area covered. */
  levels: Float32Array;
  /** Where it started. */
  x: number;
  z: number;
}

export interface ShapeSpec {
  x: number;
  z: number;
  /** The way it was pushed (0 is +Z, as every yaw here). */
  yaw: number;
  /** How hard, 0..1: 0 is a tap, which spreads all round. */
  push: number;
  /** Its throw of the dice. */
  seed: number;
  /** The radius of the circle whose area it covers, give or take. */
  radius: number;
  /** Always there (a world object's): calmer, and exactly its size. */
  even?: boolean;
}

/** The shape of a field from its columns in the store or a snapshot; undefined when it is a circle. */
export function shapeOfField(state: number, radius: number, x: number, z: number, yaw: number, solid: Solid): FieldShape | undefined {
  if (!(state & FIELD.SHAPED)) return undefined;
  const { chance, push } = readYaw(yaw);
  return makeShape({ x, z, yaw, seed: chance, push, radius, even: (state & FIELD.LASTING) !== 0 }, solid);
}

const TURN = Math.PI * 2;
/** How many throws of the dice there are. */
export const CHANCES = 128;
/** Steps a push is counted in. */
const NOTCHES = 16;
/**
 * A field's yaw also carries its chance and how hard it was pushed: both are
 * whole turns on top of its heading, so a snapshot needs no new column.
 */
export const fieldYaw = (yaw: number, chance: number, push = 0): number => Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 0.998 + (chance + CHANCES * Math.round(push * NOTCHES)) * TURN;
export function readYaw(yaw: number): { chance: number; push: number } {
  const n = Math.max(0, Math.round(yaw / TURN));
  return { chance: n % CHANCES, push: Math.floor(n / CHANCES) / NOTCHES };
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

/** How easily the spread runs over a spot, about 0..1: broad patches with finer ones in them. */
function ground(x: number, z: number, s: number): number {
  return noise(x * 0.55, z * 0.55, s) * 0.5 + noise(x * 1.25 + 9, z * 1.25, s + 1) * 0.3 + noise(x * 2.7, z * 2.7 + 9, s + 2) * 0.2;
}

export function makeShape(q: ShapeSpec, solid: Solid): FieldShape {
  const c = MAGE.shapes;
  const N = c.grid;
  const dice = (k: number): number => hash(k, 11, q.seed) * 2 - 1;
  // What you asked for, and what you get: off to one side, more or less far, bending as it goes.
  const push = q.push <= 0 ? 0 : Math.max(0.15, Math.min(1, q.push * (1 + c.fickle.force * dice(1))));
  const heading = q.push > 0 ? q.yaw + c.fickle.turn * dice(2) : dice(3) * Math.PI;
  const bend = c.fickle.bend * dice(4);
  const size = q.even ? 1 : 1 + c.fickle.size * dice(5);
  // A wind behind a fire: 0 spreads all round, near 1 runs almost only ahead.
  const lean = q.even ? 0 : push > 0 ? c.lean.push[0] + (c.lean.push[1] - c.lean.push[0]) * push : c.lean.tap * hash(6, 11, q.seed);
  const area = Math.PI * q.radius * q.radius * size;
  const scale = q.radius / MAGE.fieldRadius;
  const cell = c.cell * Math.max(1, scale);
  const ahead = lean * q.radius * 1.5;
  const x0 = q.x + Math.sin(heading) * ahead - (N * cell) / 2;
  const z0 = q.z + Math.cos(heading) * ahead - (N * cell) / 2;
  const blocked = wallsOf(solid, x0, z0, cell, N);
  const edge = new Float32Array(N * N).fill(FAR);
  // It lands on a spot half a metre or so across, and goes from there.
  const from: number[] = [];
  const own = Math.floor((q.z - z0) / cell) * N + Math.floor((q.x - x0) / cell);
  blocked[own] = 0;
  for (let i = 0; i < N * N; i++)
    if (i === own || (!blocked[i] && Math.hypot(x0 + ((i % N) + 0.5) * cell - q.x, z0 + (((i / N) | 0) + 0.5) * cell - q.z) < cell * 1.5)) {
      edge[i] = 0;
      from.push(i);
    }
  const cells = area / (cell * cell);
  const rough = q.even ? c.rough * 0.5 : c.rough;
  // Each cell's own wind and ground, worked out the first time the front gets there.
  const slow = new Float32Array(N * N);
  const wx = new Float32Array(N * N);
  const wz = new Float32Array(N * N);
  const order = flood(
    N,
    cell,
    blocked,
    edge,
    from,
    (i, dx, dz) => {
      if (!slow[i]) {
        const x = (x0 + ((i % N) + 0.5) * cell) / scale;
        const z = (z0 + (((i / N) | 0) + 0.5) * cell) / scale;
        const far = Math.hypot(x - q.x / scale, z - q.z / scale);
        slow[i] = Math.exp((0.5 - ground(x, z, q.seed * 3)) * rough);
        const h = heading + (bend * far) / 5 + (noise(x * 0.5 + 31, z * 0.5, q.seed) - 0.5) * c.fickle.wander;
        wx[i] = Math.sin(h);
        wz[i] = Math.cos(h);
      }
      const along = (dx * wx[i]! + dz * wz[i]!) / Math.hypot(dx, dz);
      return (slow[i]! * (1 - lean * along)) / (1 - lean);
    },
    Math.ceil(cells * 1.5),
    FAR
  );
  const levels = new Float32Array(101);
  for (let k = 0; k <= 100; k++) levels[k] = edge[order[Math.min(order.length - 1, Math.floor((cells * k) / 100))]!]!;
  // Cells the spread stopped short of are a step beyond the last it reached.
  const last = edge[order[order.length - 1]!]!;
  for (let i = 0; i < N * N; i++) if (edge[i]! > last) edge[i] = last + 0.5;
  intoWalls(N, blocked, [edge]);
  return { x0, z0, cell, n: N, edge, levels, x: q.x, z: q.z };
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

/** How much of its ground a field covers at this age, 0..1: a burst, then a creep that slows down. */
export function shapeGrown(age: number): number {
  const c = MAGE.shapes.grow;
  const t = Math.max(0, Math.min(1, age / c.time));
  return c.start + (1 - c.start) * (1 - (1 - t) ** c.ease);
}
/** The front's level at this age, in the units of `edge`. */
export function shapeCut(s: FieldShape, age: number): number {
  const k = shapeGrown(age) * 100;
  const i = Math.min(99, Math.floor(k));
  return s.levels[i]! + (s.levels[i + 1]! - s.levels[i]!) * (k - i);
}

/** 0 or less where the field has arrived. */
export const shapeEdge = (s: FieldShape, x: number, z: number, age: number): number => sample(s, s.edge, x, z) - shapeCut(s, age);

/** The nearest way out of a field from a spot in it, a unit vector: across its front, away from where it started. */
export function wayOut(s: FieldShape, x: number, z: number): { x: number; z: number } {
  const h = s.cell * 1.5;
  let dx = sample(s, s.edge, x + h, z) - sample(s, s.edge, x - h, z);
  let dz = sample(s, s.edge, x, z + h) - sample(s, s.edge, x, z - h);
  if (!(Math.abs(dx) + Math.abs(dz) > 1e-4) || Math.abs(dx) + Math.abs(dz) > FAR / 2) {
    dx = x - s.x;
    dz = z - s.z;
  }
  const d = Math.hypot(dx, dz) || 1;
  return { x: dx / d, z: dz / d };
}

/**
 * Where a field starts when someone at (x, z) drops it at a spot, and its push:
 * no further than `range`, back out of a wall it was aimed into, pushed along
 * (px, pz), harder the longer that is. The rules and the aim's hint both ask this.
 */
export function placeField(shaped: boolean, x: number, z: number, tx: number, tz: number, range: number, solid: Solid, px = 0, pz = 0): { x: number; z: number; yaw: number; push: number } {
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
  const c = MAGE.shapes.pull;
  const push = pull >= c.min ? Math.max(1 / NOTCHES, Math.min(1, pull / c.max)) : 0;
  return { x: x + dx * k, z: z + dz * k, yaw: push ? Math.atan2(px, pz) : Math.atan2(dx, dz), push };
}
