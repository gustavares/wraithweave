/**
 * The ground of fields for drawing: the very grids the rules use
 * (../sim/shapes.ts), made again here from what the view carries, kept while the
 * field lasts, and laid in a texture for the looks' shader. Plain traces them.
 */
import * as THREE from 'three';
import type { RenderView } from 'gravemind/core';
import { arenaTilemap } from '../sim/arena.js';
import { FIELD, MA, MAGE } from '../sim/config.js';
import { placeField, shapeCut, shapeEdge, shapeOfField, type FieldShape } from '../sim/shapes.js';

/** Triangles (x, z) of the ground covered. */
export interface Trace {
  cut: number;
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
  /** The middle of its ground, where its light stands. */
  cx: number;
  cz: number;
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
  /** One layer a field: when the spread gets to each spot. */
  readonly texture = new THREE.DataArrayTexture(new Uint16Array(N * N * LAYERS), N, N, LAYERS);
  private readonly map = arenaTilemap();
  private readonly solid = (x: number, z: number): boolean => this.map.solidAtWorld(x, z);
  private readonly byId = new Map<number, DrawnShape>();
  private readonly free = Array.from({ length: LAYERS }, (_, i) => i);
  private n = 0;

  constructor() {
    this.texture.format = THREE.RedFormat;
    this.texture.type = THREE.HalfFloatType;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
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

  /** Where a drop held there would start and the way it would be pushed: all that can be known before it spreads. */
  aim(mx: number, mz: number, x: number, z: number, shaped: boolean, px = 0, pz = 0): { x: number; z: number; yaw: number; push: number } {
    return placeField(shaped, mx, mz, x, z, MAGE.fieldRange, this.solid, px, pz);
  }

  private lay(s: FieldShape, layer: number): DrawnShape {
    const out = this.texture.image.data as Uint16Array;
    const base = layer * N * N;
    const most = s.levels[100]!;
    let x0 = N;
    let x1 = 0;
    let z0 = N;
    let z1 = 0;
    let sx = 0;
    let sz = 0;
    let n = 0;
    for (let i = 0; i < N * N; i++) {
      const e = s.edge[i]!;
      out[base + i] = THREE.DataUtils.toHalfFloat(Math.min(200, e));
      if (e > most) continue;
      x0 = Math.min(x0, i % N);
      x1 = Math.max(x1, i % N);
      z0 = Math.min(z0, (i / N) | 0);
      z1 = Math.max(z1, (i / N) | 0);
      sx += i % N;
      sz += (i / N) | 0;
      n++;
    }
    this.texture.addLayerUpdate(layer);
    this.texture.needsUpdate = true;
    return {
      shape: s,
      layer,
      bx: s.x0 + ((x0 + x1 + 1) / 2) * s.cell,
      bz: s.z0 + ((z0 + z1 + 1) / 2) * s.cell,
      // Room past its edge for what fades out over the ground around it.
      half: ((Math.max(x1 - x0, z1 - z0) + 1) / 2) * s.cell + 0.9,
      cx: s.x0 + (sx / n + 0.5) * s.cell,
      cz: s.z0 + (sz / n + 0.5) * s.cell,
      used: this.n,
      trace: { cut: -1, tris: new Float32Array(0), triN: 0 }
    };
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
  t.triN = 0;
  const s = d.shape;
  const at = (i: number): number => s.edge[i]! - cut;
  const grow = (a: Float32Array, n: number): Float32Array => {
    if (n + 24 <= a.length) return a;
    const b = new Float32Array(Math.max(1024, a.length * 2));
    b.set(a);
    return b;
  };
  const px: number[] = [];
  const pz: number[] = [];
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
      px.length = pz.length = 0;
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
        }
        if (a <= 0 !== b <= 0) {
          const u = a / (a - b);
          px.push(ax + (bx - ax) * u);
          pz.push(az + (bz - az) * u);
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
  return [d.shape.x, d.shape.z];
}

export { shapeCut };
