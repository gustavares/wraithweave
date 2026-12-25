/**
 * The mage and the five enemy families, sculpted in code (sdf.ts) as a few
 * rigid parts each, with their motion written as functions. They stand where
 * bought or generated models would stand later: the looks need something with
 * a silhouette, folds and light on it to be judged by.
 *
 * Every figure faces +Z; its right hand is on local -X.
 */
import * as THREE from 'three';
import { at, box, chain, cloth, cone, ellipsoid, fbm, mixRgb, rgb, rough, sculpt, smooth, sphere, type Blob, type RGB } from './sdf.js';

export interface Part {
  name: string;
  geo: THREE.BufferGeometry;
  /** Where the part turns about. */
  pivot: RGB;
}
export interface Glow {
  /** The part it hangs on. */
  on: string;
  at: RGB;
  r: number;
  /** 'eye' | 'gem' | 'lamp': what colours it. */
  kind: 'eye' | 'gem' | 'lamp';
}
export interface FigureKit {
  parts: Part[];
  glows: Glow[];
  height: number;
}
/** What the motion reads: seconds, speed 0..1, a swing and a cast 0..1 (1 at its start), a per-body phase. */
export interface Pose {
  t: number;
  walk: number;
  swing: number;
  cast: number;
  seed: number;
}
export type Nodes = Record<string, THREE.Object3D>;

/** Shift a part's blobs so its pivot is the origin. */
const part = (name: string, pivot: RGB, blobs: Blob[], min: RGB, max: RGB, cell = 0.03): Part => ({
  name,
  pivot,
  geo: sculpt(blobs.map((b) => ({ ...b, f: (x, y, z) => b.f(x + pivot[0], y + pivot[1], z + pivot[2]), c: typeof b.c === 'function' ? ((c) => (x: number, y: number, z: number) => c(x + pivot[0], y + pivot[1], z + pivot[2]))(b.c) : b.c, ...(typeof b.glow === 'function' ? { glow: ((g) => (x: number, y: number, z: number) => g(x + pivot[0], y + pivot[1], z + pivot[2]))(b.glow) } : {}) })), {
    cell,
    min: [min[0] - pivot[0], min[1] - pivot[1], min[2] - pivot[2]],
    max: [max[0] - pivot[0], max[1] - pivot[1], max[2] - pivot[2]]
  })
});

/* -------------------------------------------------------------- mage */
export function mageKit(robe = 0x3b4a86, trim = 0xc9a55a, mantle = 0x24305e, fine = 0.027, sword = false): FigureKit {
  const R = rgb(robe), T = rgb(trim), M = rgb(mantle), skin = rgb(0x120e14), wood = rgb(0x5b4128), leather = rgb(0x4a3020);
  const robePaint = (_x: number, y: number, z: number): RGB => {
    if (y < 0.1) return y < 0.03 ? mixRgb(T, skin, 0.35) : T;
    // A stole down the front, and dust climbing from the hem.
    const base = mixRgb(R, rgb(0x6b5b4a), 0.35 * (1 - smooth(0.05, 0.55, y)));
    return z > 0.1 && Math.abs(_x) < 0.075 && y < 1.1 ? mixRgb(M, T, Math.abs(Math.abs(_x) - 0.055) < 0.014 ? 1 : 0) : base;
  };
  const body = part('body', [0, 0, 0], [
    { f: cloth([[0, 0.45], [0.3, 0.37], [0.75, 0.25], [1.0, 0.205], [1.25, 0.235], [1.44, 0.15]], 9, 0.05), c: robePaint },
    { f: cloth([[0.97, 0.225], [1.05, 0.225]], 1, 0), c: leather, k: 0.01 },
    { f: ellipsoid(0.13, 0.9, 0.17, 0.065, 0.08, 0.05), c: leather, k: 0.02 },
    // The mantle over the shoulders: two layers, the lower one cut in points.
    { f: (x, y, z) => cloth([[1.06 + 0.05 * Math.abs(Math.sin(Math.atan2(x, z) * 4)), 0.4], [1.3, 0.3], [1.46, 0.14]], 7, 0.03, 1)(x, y, z), c: (_x, y) => (y < 1.135 ? T : M), k: 0.02 },
    { f: cloth([[1.3, 0.24], [1.42, 0.2], [1.52, 0.13]], 5, 0.02, 2), c: mixRgb(M, R, 0.5), k: 0.03 },
    // The pointed hood, bent back at its tip.
    { f: ellipsoid(0, 1.57, -0.02, 0.185, 0.2, 0.2), c: R, k: 0.06 },
    { f: chain([[0, 1.66, -0.03, 0.16], [0, 1.86, -0.12, 0.1], [0.03, 2.03, -0.27, 0.055], [0.08, 2.08, -0.42, 0.022]]), c: (_x, y) => mixRgb(R, M, smooth(1.7, 2.05, y)), k: 0.08 },
    { f: ellipsoid(0, 1.53, 0.17, 0.115, 0.145, 0.14), c: skin, sub: true, k: 0.03 },
    { f: sphere(0, 1.54, 0.03, 0.115), c: skin },
    { f: at((x, y, z) => { const q = Math.hypot(x / 0.13, y / 0.16) - 1; return Math.hypot(q * 0.13, z) - 0.018; }, 0, 1.53, 0.135, 0, -0.18), c: T, k: 0.01 }
  ], [-0.55, -0.02, -0.55], [0.55, 2.15, 0.55], fine);
  const sleeve = (s: number, hand: RGB): Blob[] => [
    { f: chain([[s * 0.2, 1.33, 0, 0.1], [s * 0.3, 1.12, 0.1, 0.09], [hand[0], hand[1], hand[2] - 0.06, 0.105]]), c: R, k: 0.05 },
    { f: cone([hand[0], hand[1] - 0.05, hand[2] - 0.05], [hand[0], hand[1] - 0.17, hand[2] - 0.12], 0.09, 0.03), c: M, k: 0.06 },
    { f: (x, y, z) => Math.abs(Math.hypot(x - hand[0], (y - hand[1]) * 1.0) - 0.098) + Math.abs(z - hand[2]) * 0.7 - 0.03, c: T, k: 0.01 },
    { f: sphere(hand[0], hand[1], hand[2] + 0.02, 0.055), c: rgb(0x9a7a62), k: 0.02 }
  ];
  const hr: RGB = [-0.36, 1.02, 0.27], hl: RGB = [0.33, 1.0, 0.26];
  const steel = rgb(0xc4ccd6);
  const armR = sword ? part('armR', [-0.2, 1.33, 0], [
    ...sleeve(-1, hr),
    // A long blade held out ahead, point up.
    { f: at(box(0, 0, 0.66, 0.016, 0.078, 0.64, 0.01), hr[0], hr[1], hr[2] + 0.12, 0.12, -0.62), c: steel, glow: 0.25 },
    { f: at(cone([0, 0, 1.27], [0, 0, 1.52], 0.06, 0.004), hr[0], hr[1], hr[2] + 0.12, 0.12, -0.62), c: steel, k: 0.02, glow: 0.25 },
    { f: at(box(0, 0, 0.02, 0.03, 0.2, 0.03, 0.02), hr[0], hr[1], hr[2] + 0.12, 0.12, -0.62), c: T },
    { f: at(cone([0, 0, -0.24], [0, 0, 0], 0.03, 0.028), hr[0], hr[1], hr[2] + 0.12, 0.12, -0.62), c: leather }
  ], [-0.75, 0.55, -0.35], [0.05, 2.15, 1.75], fine) : part('armR', [-0.2, 1.33, 0], [
    ...sleeve(-1, hr),
    { f: rough(chain([[hr[0], 0.02, hr[2] + 0.03, 0.022], [hr[0] + 0.012, 0.9, hr[2] + 0.02, 0.026], [hr[0] - 0.01, 1.72, hr[2] + 0.03, 0.03]]), 0.02, 14, 2), c: wood },
    // Two horns of wood holding the light.
    { f: chain([[hr[0], 1.7, hr[2] + 0.03, 0.036], [hr[0] - 0.14, 1.82, hr[2] + 0.03, 0.034], [hr[0] - 0.13, 2.02, hr[2] + 0.03, 0.026], [hr[0] - 0.02, 2.13, hr[2] + 0.03, 0.012]]), c: wood, k: 0.03 },
    { f: chain([[hr[0], 1.7, hr[2] + 0.03, 0.036], [hr[0] + 0.12, 1.8, hr[2] + 0.03, 0.03], [hr[0] + 0.12, 1.95, hr[2] + 0.03, 0.014]]), c: wood, k: 0.03 },
    { f: cone([hr[0], 1.6, hr[2] + 0.03], [hr[0], 1.68, hr[2] + 0.03], 0.042, 0.042), c: T }
  ], [-0.6, 0, -0.15], [-0.02, 2.2, 0.48], fine);
  const armL = part('armL', [0.2, 1.33, 0], sleeve(1, hl), [0.05, 0.75, -0.15], [0.52, 1.5, 0.48], fine);
  const cape = part('cape', [0, 1.4, -0.14], [
    {
      f: (x, y, z) => {
        const low = smooth(1.42, 0.2, y);
        const w = 0.19 + low * 0.2, zc = -0.17 - low * 0.2 - 0.035 * Math.cos(x * 22 + 1) * low;
        const tat = 0.16 + 0.07 * Math.sin(x * 31) + 0.05 * Math.sin(x * 57 + 2);
        return Math.max(Math.abs(x) - w, Math.abs(z - zc) - 0.022, y - 1.42, tat - y) * 0.75;
      },
      c: (_x, y) => mixRgb(M, rgb(0x15182c), smooth(1.2, 0.2, y))
    }
  ], [-0.45, 0.05, -0.48], [0.45, 1.46, -0.05], fine);
  return {
    parts: [body, armR, armL, cape],
    glows: [
      { on: 'body', at: [-0.045, 1.56, 0.145], r: 0.019, kind: 'eye' },
      { on: 'body', at: [0.045, 1.56, 0.145], r: 0.019, kind: 'eye' },
      { on: 'armR', at: sword ? [hr[0] + 0.02, 1.1, hr[2] + 0.18] : [hr[0] - 0.01, 1.89, hr[2] + 0.03], r: 0.068, kind: 'gem' }
    ],
    height: 2.1
  };
}

/* ------------------------------------------------------------ spirit */
export function spiritKit(): FigureKit {
  const pale = rgb(0x9fb2c4), deep = rgb(0x2c3a4c);
  const paint = (_x: number, y: number): RGB => mixRgb(deep, pale, smooth(0.2, 1.4, y));
  const body = part('body', [0, 1.1, 0], [
    {
      f: (x, y, z) => {
        const tail = smooth(0.95, 0.1, y);
        const zz = z + tail * tail * 0.55;
        const a = Math.atan2(x, zz);
        const rag = 0.22 + 0.2 * Math.abs(Math.sin(a * 2.5 + 0.7)) + 0.12 * Math.sin(a * 5);
        return Math.max(cloth([[0.05, 0.1], [0.45, 0.2], [0.85, 0.24], [1.12, 0.27], [1.3, 0.17]], 8, 0.075, 2)(x, y, zz), (rag - y) * 0.7);
      },
      c: paint
    },
    { f: ellipsoid(0, 1.44, 0.03, 0.18, 0.22, 0.19), c: pale, k: 0.1 },
    { f: chain([[0, 1.55, -0.04, 0.12], [0, 1.62, -0.22, 0.06], [0, 1.58, -0.36, 0.015]]), c: pale, k: 0.09 },
    { f: ellipsoid(0, 1.4, 0.19, 0.105, 0.155, 0.13), c: rgb(0x05070a), sub: true, k: 0.03 },
    { f: ellipsoid(0, 1.41, 0.07, 0.1, 0.13, 0.07), c: rgb(0x0a0e14) }
  ], [-0.5, 0, -0.85], [0.5, 1.75, 0.45], 0.032);
  const arm = (s: number) =>
    part(s < 0 ? 'armR' : 'armL', [s * 0.2, 1.18, 0], [
      { f: chain([[s * 0.2, 1.18, 0, 0.085], [s * 0.36, 0.98, 0.14, 0.055], [s * 0.34, 0.86, 0.38, 0.06]]), c: paint, k: 0.04 },
      { f: cone([s * 0.34, 0.84, 0.32], [s * 0.36, 0.58, 0.2], 0.05, 0.012), c: deep, k: 0.06 },
      ...[-1, 0, 1].map((k): Blob => ({ f: chain([[s * 0.34 + k * 0.03, 0.87, 0.42, 0.018], [s * 0.34 + k * 0.055, 0.86, 0.52, 0.014], [s * 0.34 + k * 0.05, 0.79, 0.6, 0.006]]), c: pale, k: 0.02 }))
    ], [Math.min(s * 0.1, s * 0.5), 0.5, -0.12], [Math.max(s * 0.1, s * 0.5), 1.32, 0.66], 0.026);
  return {
    parts: [body, arm(-1), arm(1)],
    glows: [
      { on: 'body', at: [-0.045, 1.45, 0.15], r: 0.026, kind: 'eye' },
      { on: 'body', at: [0.045, 1.45, 0.15], r: 0.026, kind: 'eye' }
    ],
    height: 1.75
  };
}

/* ---------------------------------------------------------- sorcerer */
export function sorcererKit(): FigureKit {
  const R = rgb(0x2a1d3a), D = rgb(0x120c1a), bone = rgb(0xcabfa2), T = rgb(0x7a4a9a);
  const body = part('body', [0, 0, 0], [
    { f: cloth([[0, 0.5], [0.25, 0.36], [0.8, 0.21], [1.15, 0.19], [1.45, 0.24], [1.62, 0.13]], 11, 0.06, 1), c: (_x, y) => (y < 0.07 ? T : mixRgb(D, R, smooth(0, 0.9, y))) },
    { f: (x, y, z) => cloth([[1.18 - 0.2 * Math.abs(Math.sin(Math.atan2(x, z) * 2.5)), 0.38], [1.45, 0.3], [1.62, 0.13]], 9, 0.04)(x, y, z), c: (_x, y) => (y < 1.16 ? T : D), k: 0.02 },
    // A high collar standing behind the head.
    { f: (x, y, z) => Math.max(Math.abs(Math.hypot(x, z - 0.03) - (0.2 + (y - 1.5) * 0.32)) - 0.022, z - 0.02, 1.48 - y, y - 1.92 - 0.06 * Math.cos(x * 24)) * 0.75, c: (x, y, z) => (Math.hypot(x, z - 0.03) < 0.2 + (y - 1.5) * 0.32 ? T : D), k: 0.02 },
    { f: ellipsoid(0, 1.75, 0.02, 0.125, 0.165, 0.135), c: bone },
    { f: ellipsoid(-0.052, 1.76, 0.14, 0.032, 0.04, 0.04), c: D, sub: true, k: 0.01 },
    { f: ellipsoid(0.052, 1.76, 0.14, 0.032, 0.04, 0.04), c: D, sub: true, k: 0.01 },
    { f: cone([0, 1.62, 0.12], [0, 1.5, 0.16], 0.045, 0.012), c: bone, k: 0.04 },
    // Antlers for a crown.
    ...[-1, 1].flatMap((s): Blob[] => [
      { f: chain([[s * 0.08, 1.86, 0, 0.03], [s * 0.22, 2.0, -0.04, 0.026], [s * 0.26, 2.2, -0.02, 0.018], [s * 0.2, 2.38, 0.02, 0.007]]), c: bone, k: 0.02 },
      { f: chain([[s * 0.22, 2.0, -0.04, 0.022], [s * 0.38, 2.08, -0.02, 0.016], [s * 0.42, 2.22, 0.02, 0.006]]), c: bone, k: 0.02 },
      { f: chain([[s * 0.25, 2.14, -0.03, 0.018], [s * 0.36, 2.28, -0.03, 0.006]]), c: bone, k: 0.02 }
    ])
  ], [-0.6, -0.02, -0.6], [0.6, 2.42, 0.6], 0.03);
  const hr: RGB = [-0.42, 1.2, 0.25];
  const limb = (s: number, h: RGB): Blob[] => [
    { f: chain([[s * 0.2, 1.48, 0, 0.09], [s * 0.34, 1.28, 0.06, 0.075], [h[0], h[1], h[2] - 0.05, 0.085]]), c: R, k: 0.04 },
    { f: cone([h[0], h[1] - 0.05, h[2] - 0.05], [h[0] - s * 0.02, h[1] - 0.36, h[2] - 0.12], 0.085, 0.015), c: D, k: 0.06 },
    { f: sphere(h[0], h[1], h[2] + 0.02, 0.045), c: bone, k: 0.01 }
  ];
  const armR = part('armR', [-0.2, 1.48, 0], [
    ...limb(-1, hr),
    { f: rough(chain([[-0.42, 0.02, 0.29, 0.02], [-0.44, 1.1, 0.28, 0.025], [-0.42, 2.0, 0.29, 0.028]]), 0.02, 12, 2), c: rgb(0x2a201c) },
    // Ribs closing on the stone.
    ...[0, 1, 2, 3].map((i): Blob => {
      const a = (i / 4) * Math.PI * 2 + 0.4, c = Math.cos(a), s = Math.sin(a);
      return { f: chain([[-0.42, 1.98, 0.29, 0.022], [-0.42 + c * 0.12, 2.1, 0.29 + s * 0.12, 0.018], [-0.42 + c * 0.1, 2.26, 0.29 + s * 0.1, 0.013], [-0.42 + c * 0.02, 2.36, 0.29 + s * 0.02, 0.006]]), c: bone, k: 0.015 };
    })
  ], [-0.62, 0, -0.15], [-0.02, 2.4, 0.5], 0.027);
  const armL = part('armL', [0.2, 1.48, 0], limb(1, [0.42, 1.22, 0.24]), [0.04, 0.75, -0.15], [0.6, 1.62, 0.48], 0.03);
  return {
    parts: [body, armR, armL],
    glows: [
      { on: 'body', at: [-0.052, 1.76, 0.115], r: 0.02, kind: 'eye' },
      { on: 'body', at: [0.052, 1.76, 0.115], r: 0.02, kind: 'eye' },
      { on: 'armR', at: [-0.42, 2.17, 0.29], r: 0.07, kind: 'gem' }
    ],
    height: 2.4
  };
}

/* ------------------------------------------------------------- beast */
export function beastKit(): FigureKit {
  const fur = rgb(0x3f3733), dark = rgb(0x16120f), bone = rgb(0xb8ab90);
  const pelt = (x: number, y: number, z: number): RGB => mixRgb(fur, dark, 0.55 * smooth(0.55, 1, y) + 0.35 * fbm(x * 9, y * 9, z * 3, 2));
  const shag = (f: (x: number, y: number, z: number) => number, amp = 0.05) => (x: number, y: number, z: number) => f(x, y, z) + (fbm(x * 16, y * 16, z * 5, 2) - 0.38) * amp;
  const body = part('body', [0, 0.75, 0], [
    { f: shag(chain([[0, 0.72, -0.5, 0.15], [0, 0.76, -0.2, 0.16], [0, 0.78, 0.18, 0.245], [0, 0.84, 0.4, 0.19]])), c: pelt },
    { f: shag(ellipsoid(0, 0.98, 0.22, 0.15, 0.14, 0.26), 0.09), c: dark, k: 0.08 },
    ...[0, 1, 2, 3, 4, 5].map((i): Blob => ({ f: cone([0, 0.92 + (i < 3 ? 0.08 : 0) - i * 0.012, 0.36 - i * 0.15], [0, 1.16 - i * 0.045, 0.24 - i * 0.16], 0.035, 0.006), c: bone, k: 0.02 })),
    { f: shag(chain([[0, 0.76, -0.56, 0.07], [0, 0.72, -0.8, 0.055], [0, 0.56, -0.98, 0.012]]), 0.04), c: dark, k: 0.05 }
  ], [-0.36, 0.42, -1.05], [0.36, 1.25, 0.68], 0.032);
  const head = part('head', [0, 0.88, 0.46], [
    { f: shag(chain([[0, 0.88, 0.42, 0.15], [0, 1.0, 0.62, 0.13]]), 0.05), c: pelt },
    { f: ellipsoid(0, 1.02, 0.68, 0.125, 0.115, 0.15), c: fur, k: 0.05 },
    { f: chain([[0, 0.99, 0.74, 0.085], [0, 0.94, 0.96, 0.05]]), c: dark, k: 0.05 },
    { f: chain([[0, 0.9, 0.72, 0.055], [0, 0.83, 0.92, 0.032]]), c: dark, k: 0.02 },
    ...[-1, 1].flatMap((s): Blob[] => [
      { f: cone([s * 0.08, 1.1, 0.6], [s * 0.13, 1.3, 0.48], 0.045, 0.006), c: dark, k: 0.02 },
      { f: cone([s * 0.035, 0.925, 0.93], [s * 0.035, 0.865, 0.935], 0.012, 0.002), c: bone },
      { f: ellipsoid(s * 0.07, 1.06, 0.79, 0.03, 0.02, 0.03), c: dark, sub: true, k: 0.01 }
    ])
  ], [-0.26, 0.72, 0.24], [0.26, 1.34, 1.05], 0.026);
  const leg = (s: number, front: boolean): Part => {
    const z = front ? 0.27 : -0.46;
    return part(`leg${front ? 'F' : 'B'}${s < 0 ? 'R' : 'L'}`, [s * 0.14, 0.72, z], [
      { f: chain(front ? [[s * 0.14, 0.74, z, 0.11], [s * 0.16, 0.42, z - 0.05, 0.055], [s * 0.16, 0.1, z + 0.03, 0.04]] : [[s * 0.13, 0.72, z, 0.12], [s * 0.17, 0.46, z + 0.08, 0.065], [s * 0.17, 0.28, z - 0.1, 0.038], [s * 0.17, 0.08, z - 0.04, 0.04]]), c: pelt, k: 0.03 },
      { f: ellipsoid(s * 0.16, 0.05, z + (front ? 0.07 : 0), 0.055, 0.045, 0.09), c: dark, k: 0.03 }
    ], [s * 0.15 - 0.17, 0, z - 0.24], [s * 0.15 + 0.17, 0.88, z + 0.24], 0.03);
  };
  return {
    parts: [body, head, leg(-1, true), leg(1, true), leg(-1, false), leg(1, false)],
    glows: [
      { on: 'head', at: [-0.078, 1.06, 0.775], r: 0.019, kind: 'eye' },
      { on: 'head', at: [0.078, 1.06, 0.775], r: 0.019, kind: 'eye' }
    ],
    height: 1.3
  };
}

/* ------------------------------------------------------------- goose */
/** What the Goose spell makes of anybody: bigger than life, and cross. */
export function gooseKit(): FigureKit {
  const white = rgb(0xf4f1e6), shade = rgb(0xb9b6aa), orange = rgb(0xe8842a), dark = rgb(0x14110f);
  const down = (_x: number, y: number, z: number): RGB => mixRgb(white, shade, 0.7 * smooth(0.55, 0.3, y) + 0.3 * smooth(-0.1, -0.5, z));
  const body = part('body', [0, 0.5, 0], [
    { f: rough(ellipsoid(0, 0.52, -0.02, 0.25, 0.23, 0.38), 0.02, 14, 2), c: down },
    { f: cone([0, 0.56, -0.28], [0, 0.72, -0.62], 0.13, 0.02), c: down, k: 0.1 },
    { f: ellipsoid(0, 0.5, 0.2, 0.19, 0.2, 0.18), c: down, k: 0.1 }
  ], [-0.34, 0.2, -0.72], [0.34, 0.86, 0.46], 0.026);
  const head = part('head', [0, 0.6, 0.22], [
    { f: chain([[0, 0.58, 0.2, 0.12], [0, 0.82, 0.3, 0.075], [0, 1.08, 0.26, 0.062], [0, 1.24, 0.3, 0.07]]), c: white },
    { f: ellipsoid(0, 1.27, 0.35, 0.09, 0.085, 0.115), c: white, k: 0.05 },
    { f: cone([0, 1.27, 0.43], [0, 1.24, 0.62], 0.052, 0.018), c: orange, k: 0.015 },
    { f: cone([0, 1.215, 0.43], [0, 1.16, 0.57], 0.035, 0.012), c: orange, k: 0.01 },
    { f: sphere(-0.072, 1.3, 0.38, 0.02), c: dark },
    { f: sphere(0.072, 1.3, 0.38, 0.02), c: dark }
  ], [-0.18, 0.42, 0.06], [0.18, 1.42, 0.68], 0.02);
  const wing = (s: number): Part => part(s < 0 ? 'armR' : 'armL', [s * 0.2, 0.64, 0.08], [
    { f: ellipsoid(s * 0.27, 0.56, -0.06, 0.05, 0.16, 0.3), c: down },
    { f: cone([s * 0.27, 0.56, -0.28], [s * 0.26, 0.6, -0.52], 0.09, 0.015), c: shade, k: 0.06 }
  ], [Math.min(s * 0.14, s * 0.38), 0.32, -0.58], [Math.max(s * 0.14, s * 0.38), 0.78, 0.3], 0.026);
  const leg = (s: number): Part => part(s < 0 ? 'legR' : 'legL', [s * 0.1, 0.34, 0], [
    { f: chain([[s * 0.1, 0.36, 0, 0.04], [s * 0.11, 0.06, 0, 0.024]]), c: orange },
    { f: ellipsoid(s * 0.11, 0.03, 0.07, 0.075, 0.022, 0.11), c: orange, k: 0.02 }
  ], [s * 0.11 - 0.12, 0, -0.08], [s * 0.11 + 0.12, 0.42, 0.22], 0.02);
  return { parts: [body, head, wing(-1), wing(1), leg(-1), leg(1)], glows: [], height: 1.4 };
}

/* ------------------------------------------------------------- demon */
export function demonKit(): FigureKit {
  const hide = rgb(0x4a211d), char = rgb(0x1a0f0e), horn = rgb(0x2a241f), bone = rgb(0xb09a7c);
  const cracks = (x: number, y: number, z: number) => {
    const n = Math.abs(fbm(x * 4.2, y * 4.2, z * 4.2, 3) - 0.44);
    return smooth(0.022, 0.004, n) * smooth(0.6, 1.1, y);
  };
  const skin = (x: number, y: number, z: number): RGB => mixRgb(hide, char, smooth(0.35, 0.6, fbm(x * 5, y * 5, z * 5, 3)) * 0.8 + 0.3 * smooth(1.3, 0.5, y));
  const body = part('body', [0, 1.0, 0], [
    { f: ellipsoid(0, 0.95, -0.02, 0.25, 0.22, 0.2), c: skin, glow: cracks },
    { f: rough(ellipsoid(0, 1.42, 0.08, 0.4, 0.36, 0.29), 0.05, 5), c: skin, k: 0.16, glow: cracks },
    ...[-1, 1].flatMap((s): Blob[] => [
      { f: rough(sphere(s * 0.42, 1.6, 0.04, 0.2), 0.05, 6), c: skin, k: 0.12, glow: cracks },
      { f: ellipsoid(s * 0.17, 1.46, 0.31, 0.16, 0.12, 0.08), c: skin, k: 0.06, glow: cracks },
      // Horns sweeping out and up.
      { f: chain([[s * 0.1, 1.94, 0.3, 0.06], [s * 0.28, 2.04, 0.24, 0.052], [s * 0.4, 2.22, 0.24, 0.036], [s * 0.34, 2.46, 0.34, 0.008]]), c: (_x, y) => mixRgb(horn, bone, smooth(2.1, 2.42, y)), k: 0.03 },
      { f: cone([s * 0.45, 1.74, 0], [s * 0.56, 1.98, -0.08], 0.05, 0.006), c: horn, k: 0.03 },
      { f: cone([s * 0.32, 1.76, -0.12], [s * 0.36, 1.96, -0.22], 0.04, 0.006), c: horn, k: 0.03 },
      { f: ellipsoid(s * 0.062, 1.84, 0.48, 0.035, 0.022, 0.04), c: char, sub: true, k: 0.01 }
    ]),
    { f: chain([[0, 1.66, 0.14, 0.17], [0, 1.82, 0.32, 0.15]]), c: skin, k: 0.1, glow: cracks },
    { f: ellipsoid(0, 1.74, 0.42, 0.115, 0.09, 0.11), c: char, k: 0.05 },
    ...[0, 1, 2, 3].map((i): Blob => ({ f: cone([0, 1.78 - i * 0.2, -0.16 - (i === 0 ? -0.04 : 0.05)], [0, 1.92 - i * 0.2, -0.36], 0.045, 0.006), c: horn, k: 0.03 }))
  ], [-0.68, 0.68, -0.46], [0.68, 2.5, 0.66], 0.036);
  const arm = (s: number) =>
    part(s < 0 ? 'armR' : 'armL', [s * 0.5, 1.58, 0.04], [
      { f: rough(chain([[s * 0.5, 1.58, 0.04, 0.15], [s * 0.64, 1.16, 0.06, 0.12], [s * 0.62, 0.74, 0.26, 0.135]]), 0.04, 7), c: skin, k: 0.05, glow: cracks },
      { f: ellipsoid(s * 0.61, 0.6, 0.31, 0.11, 0.12, 0.12), c: char, k: 0.06 },
      ...[-1, 0, 1].map((k): Blob => ({ f: chain([[s * 0.61 + k * 0.065, 0.54, 0.36, 0.035], [s * 0.61 + k * 0.08, 0.4, 0.44, 0.025], [s * 0.61 + k * 0.075, 0.3, 0.42, 0.005]]), c: bone, k: 0.02 }))
    ], [s * 0.6 - 0.28, 0.26, -0.2], [s * 0.6 + 0.28, 1.8, 0.56], 0.034);
  const leg = (s: number) =>
    part(s < 0 ? 'legR' : 'legL', [s * 0.17, 0.92, 0], [
      { f: chain([[s * 0.17, 0.92, 0, 0.16], [s * 0.23, 0.55, 0.12, 0.115], [s * 0.23, 0.26, -0.08, 0.07], [s * 0.23, 0.08, 0.02, 0.07]]), c: skin, k: 0.05 },
      { f: ellipsoid(s * 0.23, 0.05, 0.08, 0.1, 0.055, 0.15), c: char, k: 0.04 }
    ], [s * 0.2 - 0.25, 0, -0.24], [s * 0.2 + 0.25, 1.1, 0.32], 0.036);
  return {
    parts: [body, arm(-1), arm(1), leg(-1), leg(1)],
    glows: [
      { on: 'body', at: [-0.06, 1.84, 0.455], r: 0.024, kind: 'eye' },
      { on: 'body', at: [0.06, 1.84, 0.455], r: 0.024, kind: 'eye' }
    ],
    height: 2.4
  };
}

/* ------------------------------------------------------------ hunter */
export function hunterKit(): FigureKit {
  const coat = rgb(0x54483a), dark = rgb(0x231d18), hat = rgb(0x2b241f), steel = rgb(0xb9bec4), scarf = rgb(0x7a2b22), skin = rgb(0xa98468);
  const body = part('body', [0, 0, 0], [
    { f: chain([[-0.12, 0.7, 0, 0.1], [-0.13, 0.05, 0.02, 0.075]]), c: dark },
    { f: chain([[0.12, 0.7, 0, 0.1], [0.13, 0.05, 0.02, 0.075]]), c: dark },
    { f: ellipsoid(-0.13, 0.05, 0.08, 0.075, 0.055, 0.13), c: dark, k: 0.03 },
    { f: ellipsoid(0.13, 0.05, 0.08, 0.075, 0.055, 0.13), c: dark, k: 0.03 },
    // A long coat, open at the front.
    { f: (x, y, z) => Math.max(cloth([[0.24, 0.4], [0.7, 0.27], [1.0, 0.21], [1.3, 0.26], [1.48, 0.14]], 7, 0.04, 1)(x, y, z), -Math.max(Math.abs(x) - (0.95 - y) * 0.2, -z, y - 0.95) * 0.7), c: (x, y, z) => mixRgb(coat, dark, y < 0.3 || (z > 0.12 && Math.abs(x) < 0.03) ? 0.8 : 0.25 * fbm(x * 8, y * 8, z * 8, 2)) },
    { f: cloth([[0.96, 0.235], [1.04, 0.235]], 1, 0), c: dark },
    { f: cloth([[1.18, 0.33], [1.36, 0.27], [1.5, 0.13]], 6, 0.03), c: mixRgb(coat, dark, 0.45), k: 0.02 },
    { f: ellipsoid(0, 1.48, 0.03, 0.17, 0.08, 0.16), c: scarf, k: 0.03 },
    { f: chain([[0.05, 1.46, -0.14, 0.05], [0.12, 1.25, -0.28, 0.045], [0.16, 1.0, -0.34, 0.02]]), c: scarf, k: 0.03 },
    { f: sphere(0, 1.6, 0.03, 0.115), c: skin, k: 0.02 },
    { f: (x, y, z) => { const r = Math.hypot(x, z); return Math.max(r - 0.4, Math.abs(y - 1.68 + r * r * 0.35 - 0.05 * Math.abs(x)) - 0.02) * 0.8; }, c: hat },
    { f: cone([0, 1.7, -0.01], [0, 1.88, -0.03], 0.155, 0.115), c: hat, k: 0.04 },
    { f: cloth([[1.71, 0.165], [1.745, 0.16]], 1, 0, 0, 1), c: scarf }
  ], [-0.5, -0.02, -0.5], [0.5, 2.05, 0.5], 0.028);
  const limb = (s: number, h: RGB): Blob[] => [
    { f: chain([[s * 0.22, 1.38, 0, 0.09], [s * 0.33, 1.14, 0.04, 0.072], [h[0], h[1], h[2], 0.06]]), c: coat, k: 0.04 },
    { f: sphere(h[0], h[1], h[2] + 0.05, 0.055), c: dark, k: 0.02 }
  ];
  const armR = part('armR', [-0.22, 1.38, 0], [
    ...limb(-1, [-0.36, 0.98, 0.24]),
    { f: box(-0.36, 1.0, 0.36, 0.09, 0.02, 0.018, 0.012), c: dark },
    { f: at(box(0, 0, 0.5, 0.012, 0.034, 0.5, 0.008), -0.36, 1.0, 0.36, 0, -0.25), c: steel }
  ], [-0.55, 0.84, -0.14], [-0.06, 1.5, 1.4], 0.024);
  const armL = part('armL', [0.22, 1.38, 0], [
    ...limb(1, [0.38, 1.06, 0.26]),
    // The lantern it hunts by.
    { f: box(0.38, 0.93, 0.33, 0.06, 0.012, 0.06), c: dark },
    { f: box(0.38, 0.69, 0.33, 0.07, 0.016, 0.07), c: dark },
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]): Blob => ({ f: cone([0.38 + a! * 0.052, 0.7, 0.33 + b! * 0.052], [0.38 + a! * 0.045, 0.93, 0.33 + b! * 0.045], 0.011, 0.011), c: dark })),
    { f: cone([0.38, 0.94, 0.33], [0.38, 1.02, 0.32], 0.02, 0.012), c: dark }
  ], [0.06, 0.64, -0.14], [0.55, 1.5, 0.45], 0.022);
  return {
    parts: [body, armR, armL],
    glows: [{ on: 'armL', at: [0.38, 0.8, 0.33], r: 0.045, kind: 'lamp' }],
    height: 1.95
  };
}

/* ------------------------------------------------------------ motion */
const S = Math.sin;
/** Pose a figure's parts. `kind` picks the gait. */
export function pose(kind: 'robe' | 'spirit' | 'beast' | 'demon' | 'hunter' | 'goose', n: Nodes, p: Pose): void {
  const w = p.walk, t = p.t + p.seed * 7;
  const step = t * 9;
  const b = n.body!;
  if (kind === 'goose') {
    // A waddle, the neck stretched out low at whoever it is after, wings up when it bites.
    const g = t * 17, flap = p.swing * 1.5 + w * 0.35 + Math.abs(S(t * 21)) * (0.25 * w + 0.9 * p.swing);
    n.legR!.rotation.x = S(g) * 0.75 * w; n.legL!.rotation.x = -S(g) * 0.75 * w;
    b.rotation.set(0.06 * w, 0, S(g) * 0.13 * w);
    b.position.y = b.userData.y + Math.abs(S(g)) * 0.04 * w;
    n.head!.rotation.set(0.2 + 0.4 * w + p.swing * 0.55 + S(t * 2.3) * 0.08, S(t * 1.3) * 0.35 * (1 - w), 0);
    n.armR!.rotation.set(0, 0, -flap); n.armL!.rotation.set(0, 0, flap);
    return;
  }
  if (kind === 'beast') {
    const g = t * 15;
    const leg = (name: string, ph: number) => (n[name]!.rotation.x = S(g + ph) * 0.85 * w);
    leg('legFR', 0); leg('legFL', 0.5); leg('legBR', 3.0); leg('legBL', 3.5);
    b.position.y = b.userData.y + Math.abs(S(g * 0.5)) * 0.1 * w + S(t * 3) * 0.008;
    b.rotation.x = S(g + 1) * 0.12 * w - p.swing * 0.25;
    n.head!.rotation.x = S(g + 2) * 0.1 * w + S(t * 1.7) * 0.05 * (1 - w) + p.swing * 0.5 + 0.12 * w;
    n.head!.position.y = n.head!.userData.y + b.position.y - b.userData.y;
    n.head!.rotation.y = S(t * 0.9) * 0.25 * (1 - w);
    return;
  }
  const armR = n.armR!, armL = n.armL!;
  if (kind === 'spirit') {
    const up = 0.22 + S(t * 1.8) * 0.07;
    for (const k of ['body', 'armR', 'armL']) n[k]!.position.y = n[k]!.userData.y + up;
    b.rotation.x = 0.1 + w * 0.3 + S(t * 1.8 + 1) * 0.04;
    b.rotation.z = S(t * 1.1) * 0.06;
    armR.rotation.x = S(t * 1.5) * 0.18 - p.swing * 1.1;
    armL.rotation.x = S(t * 1.5 + 1.4) * 0.18 - p.swing * 1.1;
    return;
  }
  if (kind === 'demon') {
    n.legR!.rotation.x = S(step * 0.75) * 0.6 * w;
    n.legL!.rotation.x = -S(step * 0.75) * 0.6 * w;
    const breathe = S(t * 1.6) * 0.018, sway = S(step * 0.75) * 0.09 * w;
    b.rotation.set(0.08 + p.swing * 0.3 + breathe, sway, 0);
    b.position.y = b.userData.y + Math.abs(S(step * 0.75)) * 0.05 * w + breathe;
    armR.rotation.x = -S(step * 0.75) * 0.45 * w - p.swing * 1.7 + breathe * 2;
    armL.rotation.x = S(step * 0.75) * 0.45 * w - p.swing * 1.2 + breathe * 2;
    armR.rotation.z = 0.08; armL.rotation.z = -0.08;
    return;
  }
  // Robes and coats: a sway at the hem, a bob, arms that cast and strike.
  const bob = Math.abs(S(step)) * 0.045 * w + S(t * 2) * 0.006;
  for (const k of Object.keys(n)) n[k]!.position.y = n[k]!.userData.y + bob;
  b.rotation.set(0.1 * w - p.cast * 0.1 + p.swing * 0.15, p.swing * 0.5 + S(step) * 0.07 * w, S(step) * 0.035 * w);
  if (kind === 'hunter') {
    armR.rotation.set(-p.swing * 1.9 + 0.35 - S(step) * 0.2 * w, 0, 0.1 + p.swing * 0.4);
    armL.rotation.set(S(step) * 0.2 * w - 0.15 + S(t * 1.6) * 0.03, 0, -0.1);
    return;
  }
  armR.rotation.set(-p.swing * 1.5 - p.cast * 0.45 + S(step) * 0.08 * w, -p.swing * 0.9, 0);
  armL.rotation.set(-p.cast * 1.35 - S(step) * 0.35 * w + S(t * 1.8) * 0.05, 0, p.cast * 0.35);
  if (n.cape) n.cape.rotation.set(0.05 + 0.55 * w + S(t * 2.4) * 0.05 + S(step * 1.4) * 0.07 * w, 0, S(t * 1.7) * 0.03);
}
