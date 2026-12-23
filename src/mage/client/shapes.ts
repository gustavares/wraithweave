/**
 * Field shapes for drawing: the very grids the rules use (../sim/shapes.ts),
 * made again here from what the view carries, kept while the field lasts, laid
 * in a texture for the looks' shader and traced for outlines.
 */
import * as THREE from 'three';
import type { RenderView } from 'gravemind/core';
import { arenaTilemap } from '../sim/arena.js';
import { FIELD, MA, MAGE } from '../sim/config.js';
import { stripReach, outlineYaw, placeField, shapeCut, shapeEdge, shapeOfField, type FieldShape } from '../sim/shapes.js';

/** One outline: line pieces (x, z, x, z) and triangles (x, z) of the ground inside. */
export interface Trace {
  cut: number;
  lines: Float32Array;
  lineN: number;
  tris: Float32Array;
  triN: number;
}

export interface DrawnShape {
  shape: FieldShape;
  /** Its layer in the texture. */
  layer: number;
  /** Middle and half the side of the square that holds it all. */
  bx: number;
  bz: number;
  half: number;
  /** Metres round its outline. */
  round: number;
  used: number;
  trace: Trace;
}

/** A held drop: where it was pressed, and how far it is pulled from there. */
export interface DropAim {
  x: number;
  z: number;
  px: number;
  pz: number;
}

const LAYERS = 24;
const N: number = MAGE.shapes.grid;

export class FieldShapes {
  /** One layer a shape: its edge, metres along it, metres off its middle line. */
  readonly texture = new THREE.DataArrayTexture(new Uint16Array(N * N * 4 * LAYERS), N, N, LAYERS);
  /** The same layers: how far round the outline the nearest bit of it is, as the cosine and sine of a turn (so it has no seam), and metres to it once it has stopped growing. */
  readonly rim = new THREE.DataArrayTexture(new Uint16Array(N * N * 4 * LAYERS), N, N, LAYERS);
  private readonly map = arenaTilemap();
  private readonly solid = (x: number, z: number): boolean => this.map.solidAtWorld(x, z);
  private readonly byId = new Map<number, DrawnShape>();
  private readonly free = Array.from({ length: LAYERS }, (_, i) => i);
  private n = 0;
  private aimed: { key: string; d: DrawnShape; x: number; z: number } | null = null;

  constructor() {
    for (const t of [this.texture, this.rim]) {
      t.format = THREE.RGBAFormat;
      t.type = THREE.HalfFloatType;
      t.magFilter = t.minFilter = THREE.LinearFilter;
      t.needsUpdate = true;
    }
  }

  /** Once a frame, before the first `get`: lets go of shapes that are gone. */
  begin(): void {
    this.n++;
    for (const [id, d] of this.byId)
      if (d.used < this.n - 2) {
        this.byId.delete(id);
        this.free.push(d.layer);
      }
  }

  /** The shape of a field or zone in the view, or undefined when it is a circle. */
  get(v: RenderView, i: number): DrawnShape | undefined {
    const st = v.state[i]!;
    if (!(st & FIELD.SHAPED)) return undefined;
    const id = v.id[i]!;
    let d = this.byId.get(id);
    if (!d) {
      const shape = shapeOfField(st, groundRadius(v, i), v.x[i]!, v.z[i]!, v.yaw[i]!, this.solid);
      const layer = this.free.pop();
      if (!shape || layer === undefined) return undefined;
      d = this.lay(shape, layer);
      this.byId.set(id, d);
    }
    d.used = this.n;
    return d;
  }

  /** Where a drop aimed there would land, and its shape when it has one. */
  aim(mx: number, mz: number, x: number, z: number, facing: number, outline: number, shaped: boolean, px = 0, pz = 0): { x: number; z: number; d?: DrawnShape } {
    const p = placeField(shaped, mx, mz, x, z, MAGE.fieldRange, facing, this.solid, px, pz);
    if (!shaped) return p;
    const key = `${outline} ${p.x.toFixed(2)} ${p.z.toFixed(2)} ${p.yaw.toFixed(2)} ${p.long}`;
    if (this.aimed?.key !== key) {
      const layer = this.aimed?.d.layer ?? this.free.pop();
      if (layer === undefined) return p;
      const shape = shapeOfField(FIELD.SHAPED, MAGE.fieldRadius, p.x, p.z, outlineYaw(p.yaw, outline, p.long), this.solid)!;
      this.aimed = { key, d: this.lay(shape, layer), x: p.x, z: p.z };
    }
    return this.aimed;
  }

  private lay(s: FieldShape, layer: number): DrawnShape {
    const out = this.texture.image.data as Uint16Array;
    const base = layer * N * N * 4;
    const most = s.kind === 'splash' ? s.levels[100]! : 0;
    let x0 = N;
    let x1 = 0;
    let z0 = N;
    let z1 = 0;
    for (let i = 0; i < N * N; i++) {
      const e = s.edge[i]!;
      out[base + i * 4] = THREE.DataUtils.toHalfFloat(Math.min(100, e));
      if (s.kind === 'strip') {
        out[base + i * 4 + 1] = THREE.DataUtils.toHalfFloat(s.along[i]!);
        out[base + i * 4 + 2] = THREE.DataUtils.toHalfFloat(Math.min(100, s.side[i]!));
      }
      if (e > most) continue;
      x0 = Math.min(x0, i % N);
      x1 = Math.max(x1, i % N);
      z0 = Math.min(z0, (i / N) | 0);
      z1 = Math.max(z1, (i / N) | 0);
    }
    const d: DrawnShape = {
      shape: s,
      layer,
      bx: s.x0 + ((x0 + x1 + 1) / 2) * s.cell,
      bz: s.z0 + ((z0 + z1 + 1) / 2) * s.cell,
      half: ((Math.max(x1 - x0, z1 - z0) + 1) / 2) * s.cell + 0.5,
      round: 0,
      used: this.n,
      trace: { cut: -1, lines: new Float32Array(0), lineN: 0, tris: new Float32Array(0), triN: 0 }
    };
    this.runRound(d);
    for (const t of [this.texture, this.rim]) {
      t.addLayerUpdate(layer);
      t.needsUpdate = true;
    }
    return d;
  }

  /** Lay how far round its outline each spot near the edge is, for thorns, dashes and the life left. */
  private runRound(d: DrawnShape): void {
    const s = d.shape;
    const t = trace(d, shapeCut(s, 1e3));
    const n = t.lineN / 4;
    if (!n) return;
    // Chain the pieces: each starts where another ends, to the last digit or nearly.
    const key = (x: number, z: number): string => `${Math.round(x * 500)} ${Math.round(z * 500)}`;
    const next = new Map<string, number>();
    for (let k = 0; k < n; k++) next.set(key(t.lines[k * 4]!, t.lines[k * 4 + 1]!), k);
    const at = new Float32Array(n).fill(-1);
    const len = (k: number): number => Math.hypot(t.lines[k * 4 + 2]! - t.lines[k * 4]!, t.lines[k * 4 + 3]! - t.lines[k * 4 + 1]!);
    let run = 0;
    for (let k0 = 0; k0 < n; k0++) {
      let k: number | undefined = k0;
      while (k !== undefined && at[k]! < 0) {
        at[k] = run;
        run += len(k);
        k = next.get(key(t.lines[k * 4 + 2]!, t.lines[k * 4 + 3]!));
      }
    }
    d.round = run;
    const out = this.rim.image.data as Uint16Array;
    const base = d.layer * N * N * 4;
    const cut = shapeCut(s, 1e3);
    for (let i = 0; i < N * N; i++) {
      // Only what lies near the edge is ever asked.
      const e = s.edge[i]! - (s.kind === 'splash' ? cut : 0);
      let turn = 0;
      let off = 3;
      if (e < 2.5 && e > -2.5) {
        const x = s.x0 + ((i % N) + 0.5) * s.cell;
        const z = s.z0 + (((i / N) | 0) + 0.5) * s.cell;
        let best = 1e9;
        for (let k = 0; k < n; k++) {
          const ax = t.lines[k * 4]!;
          const az = t.lines[k * 4 + 1]!;
          const ux = t.lines[k * 4 + 2]! - ax;
          const uz = t.lines[k * 4 + 3]! - az;
          const u = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz + 1e-9)));
          const q = (ax + ux * u - x) ** 2 + (az + uz * u - z) ** 2;
          if (q < best) {
            best = q;
            turn = at[k]! + u * Math.sqrt(ux * ux + uz * uz);
          }
        }
        off = Math.min(3, Math.sqrt(best));
      }
      const a = (turn / run) * Math.PI * 2;
      out[base + i * 4] = THREE.DataUtils.toHalfFloat(Math.cos(a));
      out[base + i * 4 + 1] = THREE.DataUtils.toHalfFloat(Math.sin(a));
      out[base + i * 4 + 2] = THREE.DataUtils.toHalfFloat(e < 0 ? -off : off);
    }
  }
}

/** The radius of the circle whose ground a field or zone covers. */
export function groundRadius(v: RenderView, i: number): number {
  const st = v.state[i]!;
  if (v.arch[i] === MA.zone) return st & 0x80 ? MAGE.landGriefRadius : MAGE.zoneRadius;
  return st & FIELD.LASTING || v.maxHp[i]! <= 1 ? MAGE.graveRadius : st & FIELD.BIG ? MAGE.bigFieldRadius : MAGE.fieldRadius;
}

/** A field's age in the rules, from the view: for ever when it is always there. */
export const viewAge = (v: RenderView, i: number): number => (v.state[i]! & FIELD.LASTING ? Infinity : Math.max(0, v.maxHp[i]! - v.hp[i]!));

/** Trace a shape where it has got to `cut`. The result is reused: read it before the next call for the same shape. */
export function trace(d: DrawnShape, cut: number, t: Trace = d.trace): Trace {
  if (t.cut === cut) return t;
  t.cut = cut;
  t.lineN = t.triN = 0;
  const s = d.shape;
  const pool = s.kind === 'splash';
  const at = (i: number): number => (pool ? s.edge[i]! - cut : Math.max(s.edge[i]!, Math.abs(s.along[i]!) - cut));
  const grow = (a: Float32Array, n: number): Float32Array => {
    if (n + 24 <= a.length) return a;
    const b = new Float32Array(Math.max(1024, a.length * 2));
    b.set(a);
    return b;
  };
  const px: number[] = [];
  const pz: number[] = [];
  const kind: number[] = [];
  const v = [0, 0, 0, 0];
  const i0 = Math.max(0, Math.floor((d.bx - d.half - s.x0) / s.cell));
  const i1 = Math.min(N - 1, Math.ceil((d.bx + d.half - s.x0) / s.cell));
  const j0 = Math.max(0, Math.floor((d.bz - d.half - s.z0) / s.cell));
  const j1 = Math.min(N - 1, Math.ceil((d.bz + d.half - s.z0) / s.cell));
  for (let j = j0; j < j1; j++)
    for (let i = i0; i < i1; i++) {
      const k = j * N + i;
      v[0] = at(k);
      v[1] = at(k + 1);
      v[2] = at(k + N + 1);
      v[3] = at(k + N);
      if (v[0]! > 0 && v[1]! > 0 && v[2]! > 0 && v[3]! > 0) continue;
      px.length = pz.length = kind.length = 0;
      for (let c = 0; c < 4; c++) {
        const a = v[c]!;
        const b = v[(c + 1) & 3]!;
        const ax = c === 1 || c === 2 ? 1 : 0;
        const az = c >> 1;
        const e = (c + 1) & 3;
        const bx = e === 1 || e === 2 ? 1 : 0;
        const bz = e >> 1;
        if (a <= 0) {
          px.push(ax);
          pz.push(az);
          kind.push(0);
        }
        if (a <= 0 !== b <= 0) {
          const u = a / (a - b);
          px.push(ax + (bx - ax) * u);
          pz.push(az + (bz - az) * u);
          // 1 where the outline leaves the ground, 2 where it comes back.
          kind.push(a <= 0 ? 1 : 2);
        }
      }
      const wx = (q: number): number => s.x0 + (i + 0.5 + px[q]!) * s.cell;
      const wz = (q: number): number => s.z0 + (j + 0.5 + pz[q]!) * s.cell;
      const m = px.length;
      t.tris = grow(t.tris, t.triN);
      for (let q = 1; q < m - 1; q++) for (const w of [0, q, q + 1]) {
        t.tris[t.triN++] = wx(w);
        t.tris[t.triN++] = wz(w);
      }
      t.lines = grow(t.lines, t.lineN);
      for (let q = 0; q < m; q++) {
        const w = (q + 1) % m;
        if (kind[q] !== 1 || kind[w] !== 2) continue;
        t.lines[t.lineN++] = wx(q);
        t.lines[t.lineN++] = wz(q);
        t.lines[t.lineN++] = wx(w);
        t.lines[t.lineN++] = wz(w);
      }
    }
  return t;
}

/** A spot in the ground a shape covers, by trying spots of its square; its anchor when luck runs out. */
export function spotIn(d: DrawnShape, age: number, rnd: () => number): [number, number] {
  for (let k = 0; k < 24; k++) {
    const x = d.bx + (rnd() * 2 - 1) * d.half;
    const z = d.bz + (rnd() * 2 - 1) * d.half;
    if (shapeEdge(d.shape, x, z, age) <= -0.08) return [x, z];
  }
  const p = d.shape.path.find((q) => q.s === 0)!;
  return [p.x, p.z];
}

export { stripReach, shapeCut };
