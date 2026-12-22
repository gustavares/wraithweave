/**
 * The arena, rebuilt from the same room data the game plays on: loose
 * flagstones, ruined walls that drop out of the camera's way, a grave, candles,
 * rubble and roots. Nothing here changes where anyone can walk.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TILE, type RoomData } from '../kit/sim/index.js';
import { at, box, chain, ellipsoid, fbm, mixRgb, noise, rough, sculpt, smooth, type RGB } from './sdf.js';
import { outline, surface } from './surfaces.js';
import type { Style } from './styles.js';

let seedN = 1;
const rnd = () => {
  seedN = Math.imul(seedN ^ (seedN >>> 15), 2246822519) + 0x9e3779b9;
  return (((seedN ^ (seedN >>> 13)) >>> 0) % 100000) / 100000;
};

/** A broken stone: a solid cut by a dozen planes, so its faces are flat and its edges sharp. */
function chip(seed: number, squash = 0.75, detail = 3): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv');
  const planes = Array.from({ length: 15 }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / 15, a = i * 2.39996 + noise(seed, i, 1) * 1.6, r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r, 0.62 + 0.36 * noise(seed * 1.7, i * 3.1, 4)] as const;
  });
  const p = g.attributes.position as THREE.BufferAttribute, ex = new Float32Array(p.count * 2), c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let t = 9, t2 = 9;
    for (const [a, b, d, h] of planes) { const q = x * a + y * b + z * d; if (q > 0.05) { const v = h / q; if (v < t) { t2 = t; t = v; } else if (v < t2) t2 = v; } }
    const edge = smooth(0.09, 0, t2 - t), k = t + (noise(x * 5 + seed, y * 5, z * 5) - 0.5) * 0.035;
    p.setXYZ(i, x * k, y * k * squash, z * k);
    ex[i * 2] = 0.72 + 0.4 * smooth(-0.6, 0.5, y) + edge * 0.12;
    const v = 0.62 + edge * 0.16;
    c.set([v, v * 0.98, v * 0.95], i * 3);
  }
  g.setAttribute('extra', new THREE.BufferAttribute(ex, 2));
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.computeVertexNormals();
  return g;
}
/** A block of stone: bevelled, its top dished and its corners knocked about. */
function block(w: number, h: number, d: number, seed: number, wear = 0.02, seg = 3): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, Math.max(2, Math.round(w * seg)), Math.max(2, Math.round(h * seg)), Math.max(2, Math.round(d * seg)));
  const p = g.attributes.position as THREE.BufferAttribute;
  const b = Math.min(0.045, Math.min(w, h, d) * 0.18);
  const ex = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ax = Math.abs(x) > w / 2 - 1e-4, ay = Math.abs(y) > h / 2 - 1e-4, az = Math.abs(z) > d / 2 - 1e-4;
    const n = (+ax) + (+ay) + (+az);
    const chip = n >= 2 ? b * (1 + 2.6 * Math.max(0, noise(x * 3 + seed, y * 3, z * 3 + seed) - 0.55)) : 0;
    if (n >= 2) {
      if (ax) x -= Math.sign(x) * chip * 0.7;
      if (ay) y -= Math.sign(y) * chip * 0.7;
      if (az) z -= Math.sign(z) * chip * 0.7;
    }
    const m = (noise(x * 2.3 + seed * 3.1, y * 2.3 + 9, z * 2.3 + seed) - 0.5) * wear;
    if (ay && !ax && !az) y += m;
    if (ax && !ay && !az) x += m;
    if (az && !ax && !ay) z += m;
    p.setXYZ(i, x, y, z);
    // Paler on the worn edges, darker toward the foot.
    ex[i * 2] = n >= 2 ? 1.1 : 0.94;
    ex[i * 2 + 1] = 0;
  }
  g.setAttribute('extra', new THREE.BufferAttribute(ex, 2));
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  // Soften: average the flat normal toward the box's own so faces stay calm and edges catch light.
  flat.deleteAttribute('uv');
  g.dispose();
  return flat;
}
function paint(g: THREE.BufferGeometry, f: (x: number, y: number, z: number) => RGB): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.set(f(p.getX(i), p.getY(i), p.getZ(i)), i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(list.map((g) => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; }), false)!;
  m.computeBoundingSphere();
  return m;
}

export interface Candle {
  x: number;
  y: number;
  z: number;
  /** 1 = a torch or a cluster worth a real light. */
  big: number;
}
interface Sinker {
  node: THREE.Group;
  x: number;
  z: number;
  /** A side of the room (its outward direction), or a block standing inside it. */
  nx: number;
  nz: number;
  h: number;
  down: number;
}

/** The shapes, made once and shared by every look. */
export class ArenaShapes {
  readonly floor: THREE.BufferGeometry;
  readonly under: THREE.BufferGeometry;
  readonly sides: { geo: THREE.BufferGeometry; nx: number; nz: number; h: number }[] = [];
  readonly inner: { geo: THREE.BufferGeometry; x: number; z: number; h: number }[] = [];
  readonly outside: THREE.BufferGeometry;
  readonly props: THREE.BufferGeometry;
  readonly wax: THREE.BufferGeometry;
  readonly grave: THREE.BufferGeometry;
  readonly stone: THREE.BufferGeometry;
  readonly candles: Candle[] = [];

  constructor(readonly room: RoomData, graveAt: { x: number; z: number }) {
    seedN = 77;
    const W = room.width, H = room.height;
    const isWall = (x: number, z: number) => x < 0 || z < 0 || x >= W || z >= H || room.tiles[z * W + x] === TILE.WALL;
    /* Flagstones: rectangles of one to four tiles, none in line with the next. */
    const slabs: THREE.BufferGeometry[] = [];
    const used = new Uint8Array(W * H);
    const free = (x: number, z: number, w: number, d: number) => {
      for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) if (isWall(x + i, z + j) || used[(z + j) * W + x + i]) return false;
      return true;
    };
    for (let z = 0; z < H; z++)
      for (let x = 0; x < W; x++) {
        if (isWall(x, z) || used[z * W + x]) continue;
        const shapes = ([[2, 2], [2, 1], [1, 2], [2, 1], [1, 1]] as const).filter(([w, d]) => free(x, z, w, d));
        const [w, d] = shapes[Math.floor(rnd() * shapes.length)]!;
        for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) used[(z + j) * W + x + i] = 1;
        const s = rnd() * 50;
        const edge = Math.min(x, z, W - 1 - x - w + 1, H - 1 - z - d + 1);
        // Some stones by the walls are gone or cracked through.
        if (edge < 3 && rnd() < 0.1) continue;
        const split = w * d === 1 ? 1 : rnd() < 0.3 ? 2 : 1;
        for (let k = 0; k < split; k++) {
          const cut = split === 2 ? 0.35 + rnd() * 0.3 : 1;
          const lw = split === 2 && w >= d ? (k ? w * (1 - cut) : w * cut) : w, ld = split === 2 && w < d ? (k ? d * (1 - cut) : d * cut) : d;
          const ox = split === 2 && w >= d ? (k ? w * cut : 0) : 0, oz = split === 2 && w < d ? (k ? d * cut : 0) : 0;
          const g = block(lw - 0.045, 0.24, ld - 0.045, s + k, 0.022, 2.4);
          const v = 0.86 + rnd() * 0.24, warm = rnd() * 0.06;
          paint(g, () => [v + warm, v, v - warm]);
          g.rotateX((rnd() - 0.5) * 0.016);
          g.rotateZ((rnd() - 0.5) * 0.016);
          g.translate(x + ox + lw / 2, -0.125 - rnd() * 0.022, z + oz + ld / 2);
          slabs.push(g);
        }
      }
    this.floor = merge(slabs);
    const under = new THREE.PlaneGeometry(W, H, W * 2, H * 2);
    under.rotateX(-Math.PI / 2);
    under.translate(W / 2, -0.1, H / 2);
    paint(under, () => [0.3, 0.27, 0.24]);
    under.setAttribute('extra', new THREE.BufferAttribute(new Float32Array(under.attributes.position!.count * 2).fill(0.7).map((v, i) => (i % 2 ? 0 : v)), 2));
    this.under = merge([under]);

    /* Walls: courses of blocks, broken along the top, one mesh a side. */
    const wallRun = (len: number, thick: number, height: (t: number) => number, seed: number): THREE.BufferGeometry[] => {
      const out: THREE.BufferGeometry[] = [];
      let y = -0.1;
      for (let c = 0; y < 3.4; c++) {
        const ch = 0.34 + (c % 3 === 1 ? 0.1 : 0);
        let x = c % 2 ? -0.5 : 0;
        while (x < len) {
          const bw = 0.7 + rnd() * 0.75;
          const x0 = Math.max(0, x), x1 = Math.min(len, x + bw);
          x += bw;
          if (x1 - x0 < 0.12) continue;
          const mid = (x0 + x1) / 2;
          const top = height(mid / len) + (noise(mid * 1.7 + seed, 3, c) - 0.5) * 0.5;
          if (y + ch * 0.6 > top) continue;
          const g = block(x1 - x0 - 0.022, ch - 0.022, thick * (0.93 + rnd() * 0.1), seed + x + c * 7, 0.03, 2.2);
          const v = 0.78 + rnd() * 0.32 - (y < 0.2 ? 0.12 : 0);
          paint(g, () => [v, v, v]);
          if (y + ch * 1.7 > top) g.rotateY((rnd() - 0.5) * 0.12);
          g.translate(mid, y + ch / 2, (rnd() - 0.5) * 0.05);
          out.push(g);
        }
        y += ch;
      }
      return out;
    };
    const pier = (h: number, seed: number, w = 1.02): THREE.BufferGeometry[] => {
      const out: THREE.BufferGeometry[] = [];
      const add = (bw: number, bh: number, y: number, k: number) => {
        const g = block(bw, bh, bw, seed + y * 5, 0.02, 2.6);
        paint(g, () => [k, k, k]);
        g.translate(0, y + bh / 2, 0);
        out.push(g);
      };
      add(w * 1.22, 0.24, -0.1, 0.86);
      add(w * 1.08, 0.14, 0.14, 1.02);
      for (let y = 0.28; y < h - 0.4; y += 0.46) add(w * (0.88 + rnd() * 0.03), 0.445, y, 0.82 + rnd() * 0.2);
      const y = 0.28 + Math.ceil((h - 0.68) / 0.46) * 0.46;
      add(w * 1.06, 0.13, y, 1.04);
      add(w * 1.24, 0.2, y + 0.13, 0.96);
      return out;
    };
    const cone4 = (g: THREE.BufferGeometry[], fx: (g: THREE.BufferGeometry) => void) => g.forEach(fx);
    const side = (len: number, nx: number, nz: number, place: (g: THREE.BufferGeometry) => void, seed: number, tall: number) => {
      const hgt = (t: number) => tall * (0.74 + 0.34 * fbm(t * 5 + seed, 1, 1, 3)) + (Math.abs(t - 0.5) < 0.09 ? 0.5 : 0);
      const all = wallRun(len, 0.86, hgt, seed);
      const n = Math.round(len / 5);
      for (let i = 0; i <= n; i++) {
        if (rnd() < 0.12) continue;
        const h = tall * (0.95 + 0.4 * rnd());
        const p = pier(h, seed + i);
        cone4(p, (g) => g.translate((i / n) * len, 0, 0));
        all.push(...p);
      }
      cone4(all, place);
      const g = merge(all);
      g.computeBoundingBox();
      this.sides.push({ geo: g, nx, nz, h: g.boundingBox!.max.y });
    };
    side(W, 0, -1, (g) => g.translate(0, 0, 0.5), 3, 2.3);
    side(W, 0, 1, (g) => g.translate(0, 0, H - 0.5), 14, 2.1);
    side(H - 1, -1, 0, (g) => { g.rotateY(-Math.PI / 2); g.translate(0.5, 0, 0.5); }, 25, 2.3);
    side(H - 1, 1, 0, (g) => { g.rotateY(-Math.PI / 2); g.translate(W - 0.5, 0, 0.5); }, 36, 2.1);

    /* The two blocks inside the room: broken tombs. */
    for (let z = 1; z < H - 1; z++)
      for (let x = 1; x < W - 1; x++)
        if (isWall(x, z) && !isWall(x - 1, z)) {
          let w = 1;
          while (isWall(x + w, z)) w++;
          const parts: THREE.BufferGeometry[] = [];
          const add = (g: THREE.BufferGeometry, k: number) => { paint(g, () => [k, k, k]); parts.push(g); };
          let g = block(w + 0.06, 0.2, 1.04, 5 + x, 0.02, 3); g.translate(0, 0.02, 0); add(g, 0.85);
          g = block(w - 0.16, 0.62, 0.8, 8 + x, 0.03, 3); g.translate(0, 0.42, 0); add(g, 0.94);
          g = block(w * 0.62, 0.17, 1.0, 9 + x, 0.02, 3); g.translate(-w * 0.18, 0.82, 0); add(g, 1.05);
          g = block(w * 0.36, 0.17, 0.98, 11 + x, 0.03, 3); g.rotateZ(-0.3); g.translate(w * 0.34, 0.74, 0.04); add(g, 1.0);
          for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { g = block(0.09, 0.5, 0.05, i, 0.01, 4); g.translate(-w / 2 + 0.28 + (i * (w - 0.56)) / 3, 0.42, s * 0.42); add(g, 1.06); }
          const m = merge(parts);
          this.inner.push({ geo: m, x: x + w / 2, z: z + 0.5, h: 0.95 });
          this.candles.push({ x: x + w / 2 - w * 0.36, y: 0.92, z: z + 0.62, big: 0 }, { x: x + w / 2 - w * 0.28, y: 0.92, z: z + 0.36, big: 1 }, { x: x + w / 2 - w * 0.44, y: 0.92, z: z + 0.4, big: 0 });
        }

    /* What stands and lies about. */
    const rocks = [0, 1, 2, 3].map((i) => chip(3 + i * 5.3, 0.7 + i * 0.08, 2)), bigRocks = [0, 1, 2, 3].map((i) => chip(31 + i * 4.1, 0.9, 4));
    const props: THREE.BufferGeometry[] = [];
    const put = (g: THREE.BufferGeometry, x: number, y: number, z: number, s: number, tilt = 1) => {
      const q = g.clone();
      q.rotateX((rnd() - 0.5) * 2 * tilt); q.rotateZ((rnd() - 0.5) * 2 * tilt); q.rotateY(rnd() * 6.3);
      q.scale(s, s, s);
      q.translate(x, y, z);
      props.push(q);
    };
    for (let i = 0; i < 46; i++) {
      const s = Math.floor(rnd() * 4), t = rnd(), off = 1.05 + rnd() * rnd() * 1.1;
      const x = s === 0 ? off : s === 1 ? W - off : 1.2 + t * (W - 2.4), z = s === 2 ? off : s === 3 ? H - off : 1.2 + t * (H - 2.4);
      const k = 0.06 + rnd() * rnd() * 0.26;
      put(rocks[i % 4]!, x, k * 0.2, z, k);
      if (rnd() < 0.7) put(rocks[(i + 1) % 4]!, x + (rnd() - 0.5) * 0.6, 0.03, z + (rnd() - 0.5) * 0.6, k * 0.35);
    }
    for (const b of this.inner) for (let i = 0; i < 7; i++) put(rocks[i % 4]!, b.x + (rnd() - 0.5) * 2.6, 0.03, b.z + (rnd() > 0.5 ? 1 : -1) * (0.62 + rnd() * 0.3), 0.05 + rnd() * 0.1);
    // Roots that have broken in through the walls.
    const root = (x: number, z: number, a: number, len: number, seed: number) => {
      const pts: [number, number, number, number][] = [];
      let px = 0, pz = 0, an = 0;
      const n = 9;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        pts.push([px, (i % 3 === 1 ? 0.1 : 0.02) * (1 - t) + 0.28 * Math.max(0, 1 - t * 5), pz, 0.12 * (1 - t) + 0.012]);
        an += (noise(i * 1.3 + seed, 2, 5) - 0.5) * 1.5;
        px += Math.cos(an) * (len / n); pz += Math.sin(an) * (len / n);
      }
      const g = sculpt([{ f: rough(chain(pts), 0.05, 7), c: [0.42, 0.36, 0.3], k: 0 }], { cell: 0.055, min: [-0.2, -0.12, -len * 0.75], max: [len + 0.1, 0.5, len * 0.75], aoReach: 0.2 });
      g.rotateY(-a);
      g.translate(x, 0, z);
      props.push(g);
    };
    root(1, 5.2, 0.2, 2.6, 1); root(1, 4.6, -0.5, 1.7, 2); root(W - 1, 10.4, Math.PI + 0.3, 2.4, 3); root(W - 1, 11, Math.PI - 0.5, 1.5, 7); root(7, 1, 1.2, 2.2, 4); root(17.6, H - 1, -1.4, 2, 5); root(6.5, 1, 1.9, 1.4, 9);
    this.props = merge(props);

    /* The grave: a leaning stone with a ring cross, over a mound. */
    const gs: RGB = [0.74, 0.74, 0.72], dirt: RGB = [0.3, 0.25, 0.21];
    this.grave = sculpt([
      { f: rough(ellipsoid(0, -0.05, 0.62, 0.42, 0.2, 0.78), 0.09, 6), c: dirt },
      {
        // A round-headed slab with a cross cut into both faces.
        f: rough(at((x, y, z) => {
          const slab = Math.max(Math.abs(z) - 0.085, y < 0.78 ? Math.abs(x) - 0.31 : Math.hypot(x, y - 0.78) - 0.31, -0.2 - y);
          const cut = Math.max(Math.min(Math.max(Math.abs(x) - 0.04, Math.abs(y - 0.68) - 0.27), Math.max(Math.abs(y - 0.78) - 0.04, Math.abs(x) - 0.17)), 0.045 - Math.abs(z));
          return Math.max(slab, -cut);
        }, 0, 0.04, -0.12, 0.06, -0.09, 0.05), 0.02, 7),
        c: (_x, y) => mixRgb([0.42, 0.45, 0.38], gs, smooth(0.05, 0.6, y)), k: 0.02
      },
      { f: rough(box(0, 0.06, -0.12, 0.34, 0.12, 0.2, 0.03), 0.04, 6), c: gs, k: 0.02 }
    ], { cell: 0.028, min: [-0.6, -0.2, -0.5], max: [0.6, 1.35, 1.5] });
    /* A demon's name stone: a slab with a rune cut in it that glows until it is read. */
    this.stone = sculpt([
      { f: rough(at((x, y, z) => Math.max(box(0, 0.62, 0, 0.3, 0.72, 0.11, 0.04)(x, y, z), (Math.abs(x) * 0.9 + y - 1.42) * 0.7), 0, 0, 0, 0, -0.05, 0.03), 0.05, 5), c: [0.5, 0.48, 0.46],
        glow: (x, y, z) => (z > 0.02 ? smooth(0.03, 0.012, Math.min(Math.abs(Math.hypot(x, y - 0.95) - 0.13), Math.abs(x) + Math.max(0, Math.abs(y - 0.72) - 0.3), Math.abs(x - (y - 0.72) * 0.7) + Math.max(0, Math.abs(y - 0.62) - 0.12), Math.abs(x + (y - 0.72) * 0.7) + Math.max(0, Math.abs(y - 0.62) - 0.12))) : 0) },
      { f: rough(ellipsoid(0, 0, 0, 0.44, 0.12, 0.3), 0.08, 6), c: dirt, k: 0.04 }
    ], { cell: 0.03, min: [-0.55, -0.12, -0.4], max: [0.55, 1.5, 0.4] });

    /* Candles: clusters at the grave, the tombs and along the walls. */
    this.candles.push({ x: graveAt.x - 0.5, y: 0, z: graveAt.z - 0.05, big: 1 }, { x: graveAt.x - 0.62, y: 0, z: graveAt.z + 0.15, big: 0 }, { x: graveAt.x + 0.5, y: 0, z: graveAt.z + 0.1, big: 0 }, { x: graveAt.x + 0.42, y: 0, z: graveAt.z - 0.12, big: 0 });
    const cluster = (x: number, z: number, n: number) => { for (let i = 0; i < n; i++) this.candles.push({ x: x + (rnd() - 0.5) * 0.65, y: 0, z: z + (rnd() - 0.5) * 0.65, big: i ? 0 : 1 }); };
    cluster(1.55, 1.6, 5); cluster(12, 1.45, 5); cluster(W - 1.6, 1.6, 4); cluster(1.5, 9, 4); cluster(W - 1.5, 7.4, 4); cluster(1.6, H - 1.6, 4); cluster(13.2, H - 1.5, 4); cluster(W - 1.6, H - 1.6, 5);
    const waxG: THREE.BufferGeometry[] = [];
    for (const c of this.candles) {
      const h = 0.13 + rnd() * 0.2, r = 0.034 + rnd() * 0.022;
      const g = new THREE.CylinderGeometry(r * 0.94, r * 1.15, h, 9, 3).toNonIndexed();
      g.deleteAttribute('uv');
      paint(g, (_x, y) => { const k = 0.65 + (y / h + 0.5) * 0.4; return [k, k * 0.93, k * 0.78]; });
      const ex = new Float32Array(g.attributes.position!.count * 2);
      for (let i = 0; i < ex.length / 2; i++) { const t = g.attributes.position!.getY(i) / h + 0.5; ex[i * 2] = 0.8 + t * 0.3; ex[i * 2 + 1] = t * t; }
      g.setAttribute('extra', new THREE.BufferAttribute(ex, 2));
      g.translate(c.x, c.y + h / 2, c.z);
      waxG.push(g);
      const pool = sculpt([{ f: rough(ellipsoid(0, 0, 0, r * 2.1, 0.03, r * 2.1), 0.02, 12), c: [0.8, 0.74, 0.62] }], { cell: 0.03, min: [-0.14, -0.04, -0.14], max: [0.14, 0.05, 0.14] });
      pool.translate(c.x, c.y, c.z);
      waxG.push(pool);
      c.y += h + 0.045;
    }
    this.wax = merge(waxG);

    /* Beyond the walls: cliffs under the room, and drowned columns in the mist. */
    const out: THREE.BufferGeometry[] = [];
    // The room stands on old masonry that crumbles away into the mist.
    const footing = (len: number, place: (g: THREE.BufferGeometry) => void, seed: number) => {
      for (let c = 0; c < 7; c++) {
        const ch = 0.62, y = -0.16 - (c + 0.5) * ch;
        for (let x = (c % 2) * -0.8; x < len; ) {
          const bw = 1.1 + rnd() * 1.3, x0 = Math.max(0, x), x1 = Math.min(len, x + bw);
          x += bw;
          if (x1 - x0 < 0.2 || noise((x0 + seed) * 0.6, c * 0.9, 2) + (6 - c) * 0.09 < 0.42) continue;
          const g = block(x1 - x0 - 0.03, ch - 0.03, 1.1, seed + x + c, 0.05, 1.6), v = 0.7 + rnd() * 0.24;
          paint(g, () => [v, v, v]);
          g.translate((x0 + x1) / 2, y, -c * 0.07 + (rnd() - 0.5) * 0.12);
          place(g);
          out.push(g);
        }
      }
    };
    footing(W, (g) => g.translate(0, 0, H - 0.55), 1);
    footing(W, (g) => { g.scale(1, 1, 1); g.rotateY(Math.PI); g.translate(W, 0, 0.55); }, 2);
    footing(H, (g) => { g.rotateY(Math.PI / 2); g.translate(W - 0.55, 0, H); }, 3);
    footing(H, (g) => { g.rotateY(-Math.PI / 2); g.translate(0.55, 0, 0); }, 4);
    for (let i = 0; i < 34; i++) {
      const s = ((i + rnd() * 0.6) / 34) * 2 * (W + H), sc = 0.7 + rnd() * 1.3;
      const [x, z] = s < W ? [s, 0.3] : s < W + H ? [W - 0.3, s - W] : s < 2 * W + H ? [W - (s - W - H), H - 0.3] : [0.3, H - (s - 2 * W - H)];
      const q = bigRocks[i % 4]!.clone();
      q.rotateY(rnd() * 6); q.scale(sc, sc * 1.2, sc);
      q.translate(x, -2.9 - rnd() * 1.8, z);
      out.push(q);
    }
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * 6.283 + rnd() * 0.2, r = 1.18 + rnd() * 0.75;
      const x = W / 2 + Math.cos(a) * (W / 2 + 3) * r, z = H / 2 + Math.sin(a) * (H / 2 + 3) * r;
      const p = pier(3 + rnd() * 4.5, i, 1.1 + rnd() * 0.5);
      const lean = (rnd() - 0.5) * 0.3, y = -4.6 - rnd() * 2;
      for (const g of p) { g.rotateZ(lean); g.rotateX(lean * 0.6); g.translate(x, y, z); out.push(g); }
      if (rnd() < 0.6) { const q = bigRocks[i % 4]!.clone(); const sc = 1.2 + rnd() * 1.4; q.scale(sc, sc * 0.8, sc); q.translate(x + 1.4, y + 0.6, z + 0.9); out.push(q); }
    }
    this.outside = merge(out);
  }
}

/** One look's arena: the shared shapes under its materials. */
export class Arena3D {
  readonly root = new THREE.Group();
  private readonly sinkers: Sinker[] = [];
  readonly stoneMat: THREE.Material;

  constructor(shapes: ArenaShapes, s: Style, detail: THREE.Texture, grave: { x: number; z: number }) {
    const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = this.root, cast = true, line = 0) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.receiveShadow = true;
      mesh.castShadow = cast;
      parent.add(mesh);
      if (s.toon && line) parent.add(new THREE.Mesh(g, outline(s, line)));
      return mesh;
    };
    const wall = surface(s, { roughness: 0.92, detail, tint: s.wall, rim: 0.45 });
    const loose = surface(s, { roughness: 0.95, tint: s.stone, rim: 0.4 });
    add(shapes.floor, surface(s, { roughness: s.id === 'crypt' ? 0.5 : 0.86, detail, tint: s.stone, rim: 0 }), this.root, false);
    add(shapes.under, surface(s, { roughness: 1, tint: s.stone2, rim: 0 }), this.root, false);
    add(shapes.outside, surface(s, { roughness: 1, tint: s.wall, rim: 0.5 }), this.root, false, 1.4);
    add(shapes.props, loose, this.root, true, 1.3);
    add(shapes.wax, surface(s, { roughness: 0.5, tint: 0xf4e6c8, glow: new THREE.Color(s.flame.color).multiplyScalar(0.55 * s.flame.power).getHex(), rim: 0.2 }), this.root, false);
    this.stoneMat = surface(s, { roughness: 0.9, tint: s.stone, rim: 0.6, glow: 0x9fd0ff });
    const g = add(shapes.grave, surface(s, { roughness: 0.9, tint: s.stone, rim: 0.7 }), this.root, true, 1.6);
    g.position.set(grave.x, 0, grave.z);
    const o = this.root.children[this.root.children.length - 1]!;
    if (o !== g) o.position.copy(g.position);
    for (const w of shapes.sides) {
      const node = new THREE.Group();
      add(w.geo, wall, node, true, 1.6);
      this.root.add(node);
      this.sinkers.push({ node, x: 0, z: 0, nx: w.nx, nz: w.nz, h: w.h, down: 0 });
    }
    for (const w of shapes.inner) {
      const node = new THREE.Group();
      node.position.set(w.x, 0, w.z);
      add(w.geo, wall, node, true, 1.6);
      this.root.add(node);
    }
  }

  /** Walls on the camera's side drop to a low kerb, whichever way it faces. */
  update(viewX: number, viewZ: number, dt: number): void {
    for (const s of this.sinkers) {
      const want = s.nx * viewX + s.nz * viewZ > 0.25 ? 1 : 0;
      s.down += (want - s.down) * (dt > 0 ? 1 - Math.exp(-dt * 7) : 1);
      s.node.position.y = -s.down * (s.h - 0.42);
    }
  }
}
