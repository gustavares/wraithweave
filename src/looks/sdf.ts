/**
 * Sculpting in code: shapes as signed distance fields, blended into one body
 * and meshed with surface nets. Every vertex carries its colour, how hidden it
 * is from the light (`ao`, read off the distance field itself) and how much it
 * glows, so a figure looks shaded and worn without any texture.
 *
 * Runs once at load (tens of milliseconds a figure). Client side only.
 */
import * as THREE from 'three';

export type F = (x: number, y: number, z: number) => number;
export type RGB = readonly [number, number, number];
export type Paint = RGB | ((x: number, y: number, z: number) => RGB);
export interface Blob {
  f: F;
  c: Paint;
  /** Blend radius with what came before (0 = a hard join). */
  k?: number;
  /** Carve this shape out instead of adding it. */
  sub?: boolean;
  /** Emission 0..1, by place. */
  glow?: number | F;
}

const { sqrt, max, min, abs, hypot, floor, cos, sin } = Math;
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** sRGB hex to a linear triple. */
export function rgb(hex: number, k = 1): RGB {
  const c = new THREE.Color(hex);
  return [c.r * k, c.g * k, c.b * k];
}
export const mixRgb = (a: RGB, b: RGB, t: number): RGB => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/* ------------------------------------------------------------- noise */
function h3(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 ^ 0x5bd1e995);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise(x: number, y: number, z: number): number {
  const ix = floor(x), iy = floor(y), iz = floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h3(ix, iy, iz), h3(ix + 1, iy, iz), u), l(h3(ix, iy + 1, iz), h3(ix + 1, iy + 1, iz), u), v),
    l(l(h3(ix, iy, iz + 1), h3(ix + 1, iy, iz + 1), u), l(h3(ix, iy + 1, iz + 1), h3(ix + 1, iy + 1, iz + 1), u), v),
    w
  );
}
export const fbm = (x: number, y: number, z: number, oct = 3): number => {
  let a = 0.5, s = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise(x, y, z);
    x = x * 2.03 + 7.1; y = y * 2.03 + 3.7; z = z * 2.03 + 1.9;
    a *= 0.5;
  }
  return s;
};

/* ------------------------------------------------------------ shapes */
export const sphere = (cx: number, cy: number, cz: number, r: number): F => (x, y, z) => hypot(x - cx, y - cy, z - cz) - r;
export const ellipsoid = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): F => {
  const m = min(rx, ry, rz);
  return (x, y, z) => {
    const k = hypot((x - cx) / rx, (y - cy) / ry, (z - cz) / rz);
    return (k - 1) * mix(m, max(rx, ry, rz), 0.35);
  };
};
/** A rod from a to b whose radius goes from ra to rb. */
export const cone = (a: RGB, b: RGB, ra: number, rb: number): F => {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const l2 = bx * bx + by * by + bz * bz;
  return (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const t = clamp((px * bx + py * by + pz * bz) / l2);
    return hypot(px - bx * t, py - by * t, pz - bz * t) - mix(ra, rb, t);
  };
};
/** Several rods end to end: points as [x, y, z, radius]. */
export const chain = (pts: readonly (readonly [number, number, number, number])[]): F => {
  const segs = pts.slice(1).map((p, i) => cone([pts[i]![0], pts[i]![1], pts[i]![2]], [p[0], p[1], p[2]], pts[i]![3], p[3]));
  return (x, y, z) => {
    let d = 1e9;
    for (const s of segs) d = min(d, s(x, y, z));
    return d;
  };
};
export const box = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, r = 0.02): F => (x, y, z) => {
  const qx = abs(x - cx) - hx + r, qy = abs(y - cy) - hy + r, qz = abs(z - cz) - hz + r;
  return hypot(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, qy, qz), 0) - r;
};
/** Cloth hanging round the y axis: radius by height (points low to high), with folds that deepen toward the hem. */
export const cloth = (pts: readonly (readonly [number, number])[], folds = 9, depth = 0.035, phase = 0, squash = 0.86): F => {
  const y0 = pts[0]![0], y1 = pts[pts.length - 1]![0];
  const rad = (y: number) => {
    for (let i = 1; i < pts.length; i++) if (y <= pts[i]![0]) return mix(pts[i - 1]![1], pts[i]![1], smooth(pts[i - 1]![0], pts[i]![0], y));
    return pts[pts.length - 1]![1];
  };
  return (x, y, z) => {
    const yy = clamp(y, y0, y1);
    const zz = z / squash;
    const a = Math.atan2(x, zz);
    const low = 1 - (yy - y0) / (y1 - y0);
    const fold = (cos(a * folds + phase + sin(yy * 4 + a * 2) * 0.7) + 0.4 * cos(a * (folds * 2 - 3) + phase * 2)) * depth * low * low;
    const d = (sqrt(x * x + zz * zz) - rad(yy) - fold) * 0.72;
    const cap = max(y0 - y, y - y1);
    return cap > 0 ? hypot(max(d, 0), cap) : max(d, cap);
  };
};
/** Move or turn a shape. */
export const at = (f: F, tx: number, ty: number, tz: number, ry = 0, rx = 0, rz = 0): F => {
  const cy = cos(-ry), sy = sin(-ry), cx = cos(-rx), sx = sin(-rx), cz = cos(-rz), sz = sin(-rz);
  return (x, y, z) => {
    x -= tx; y -= ty; z -= tz;
    let a = x * cy + z * sy, b = z * cy - x * sy;
    x = a; z = b;
    a = y * cx - z * sx; b = y * sx + z * cx;
    y = a; z = b;
    a = x * cz - y * sz; b = x * sz + y * cz;
    return f(a, b, z);
  };
};
/** Rough up a surface. */
export const rough = (f: F, amp: number, freq: number, oct = 3): F => (x, y, z) => f(x, y, z) + (fbm(x * freq, y * freq, z * freq, oct) - 0.45) * amp;

/* ------------------------------------------------------------ meshing */
export interface SculptOptions {
  /** Grid cell size (world units): smaller is finer. */
  cell?: number;
  min: RGB;
  max: RGB;
  /** How far the ambient shadow reaches. */
  aoReach?: number;
}

export function sculpt(blobs: readonly Blob[], o: SculptOptions): THREE.BufferGeometry {
  const cell = o.cell ?? 0.035;
  const dist: F = (x, y, z) => {
    let d = 1e9;
    for (const b of blobs) {
      const e = b.f(x, y, z);
      const k = b.k ?? 0;
      if (b.sub) {
        const h = k > 0 ? max(k - abs(d + e), 0) / k : 0;
        d = max(d, -e) + h * h * k * 0.25;
      } else {
        const h = k > 0 ? max(k - abs(d - e), 0) / k : 0;
        d = min(d, e) - h * h * k * 0.25;
      }
    }
    return d;
  };
  const nx = Math.ceil((o.max[0] - o.min[0]) / cell) + 2, ny = Math.ceil((o.max[1] - o.min[1]) / cell) + 2, nz = Math.ceil((o.max[2] - o.min[2]) / cell) + 2;
  const grid = new Float32Array(nx * ny * nz);
  const X = (i: number) => o.min[0] + (i - 0.5) * cell, Y = (i: number) => o.min[1] + (i - 0.5) * cell, Z = (i: number) => o.min[2] + (i - 0.5) * cell;
  for (let k = 0, p = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, p++) grid[p] = dist(X(i), Y(j), Z(k));
  const id = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const sx = 1, sy = nx, sz = nx * ny;
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const p = i + j * sy + k * sz;
        let cx = 0, cy = 0, cz = 0, n = 0;
        const edge = (a: number, b: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
          const da = grid[a]!, db = grid[b]!;
          if (da < 0 === db < 0) return;
          const t = da / (da - db);
          cx += ax + (bx - ax) * t; cy += ay + (by - ay) * t; cz += az + (bz - az) * t;
          n++;
        };
        for (let u = 0; u < 2; u++)
          for (let v = 0; v < 2; v++) {
            edge(p + u * sy + v * sz, p + sx + u * sy + v * sz, 0, u, v, 1, u, v);
            edge(p + u * sx + v * sz, p + sy + u * sx + v * sz, u, 0, v, u, 1, v);
            edge(p + u * sx + v * sy, p + sz + u * sx + v * sy, u, v, 0, u, v, 1);
          }
        if (!n) continue;
        id[p] = pos.length / 3;
        pos.push(X(i) + (cx / n) * cell, Y(j) + (cy / n) * cell, Z(k) + (cz / n) * cell);
      }
  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const p = i + j * sy + k * sz;
        const s = grid[p]! < 0;
        if (s !== grid[p + sx]! < 0) quad(id[p]!, id[p - sy]!, id[p - sy - sz]!, id[p - sz]!, !s);
        if (s !== grid[p + sy]! < 0) quad(id[p]!, id[p - sz]!, id[p - sx - sz]!, id[p - sx]!, !s);
        if (s !== grid[p + sz]! < 0) quad(id[p]!, id[p - sx]!, id[p - sx - sy]!, id[p - sy]!, !s);
      }
  const n = pos.length / 3;
  const nor = new Float32Array(n * 3), col = new Float32Array(n * 3), extra = new Float32Array(n * 2);
  const e = cell * 0.45, reach = o.aoReach ?? 0.32;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!;
    let ax = dist(x + e, y, z) - dist(x - e, y, z), ay = dist(x, y + e, z) - dist(x, y - e, z), az = dist(x, y, z + e) - dist(x, y, z - e);
    const l = hypot(ax, ay, az) || 1;
    ax /= l; ay /= l; az /= l;
    nor.set([ax, ay, az], i * 3);
    // How much open air stands over this point (Inigo Quilez's five-tap AO), with its own hollows darker and its ridges paler.
    let occ = 0, w = 1;
    for (let t = 1; t <= 5; t++) {
      const h = (reach * t) / 5;
      occ += max(0, h - dist(x + ax * h, y + ay * h, z + az * h)) * w;
      w *= 0.7;
    }
    const near = dist(x + ax * cell * 1.4, y + ay * cell * 1.4, z + az * cell * 1.4) / (cell * 1.4);
    extra[i * 2] = clamp(1 - occ * (1.5 / reach) * 0.55) * clamp(0.35 + near * 0.68, 0.3, 1.08);
    // Colour: each shape near the surface, weighed by how close it is.
    let r = 0, g = 0, b = 0, s = 0, gl = 0;
    for (const q of blobs) {
      if (q.sub && !Array.isArray(q.c) && typeof q.c !== 'function') continue;
      const d = q.sub ? abs(q.f(x, y, z)) : max(0, q.f(x, y, z));
      const k = 1 / (d * d * d + (cell * 0.35) ** 3);
      const c = typeof q.c === 'function' ? q.c(x, y, z) : q.c;
      r += c[0] * k; g += c[1] * k; b += c[2] * k; s += k;
      if (q.glow) gl += (typeof q.glow === 'function' ? q.glow(x, y, z) : q.glow) * k;
    }
    col.set([r / s, g / s, b / s], i * 3);
    extra[i * 2 + 1] = gl / s;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('extra', new THREE.BufferAttribute(extra, 2));
  geo.setIndex(index);
  geo.computeBoundingSphere();
  return geo;
}
