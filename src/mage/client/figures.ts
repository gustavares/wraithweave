/**
 * Code-made placeholder figures for the enemy families (Gus, 2026-12-18):
 * the training dummies as Unquiet spirits and the enemy caster as a dark
 * sorcerer. Plain Three geometry and stock materials, no model files, until
 * forge makes real ones. Each geometry stands on y = 0 (register them with
 * `yOffset` for the lift) and is round about +Y, so it reads the same from
 * every quarter turn.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Lathe profile points (radius, height) from bottom to top. */
function lathe(points: readonly [number, number][], segments: number): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)),
    segments
  );
}

/** Plain geometries share one attribute set, so they merge into one draw. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const plain = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of plain) for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  const merged = mergeGeometries(plain, false);
  if (!merged) throw new Error('figures: geometries do not merge');
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * An Unquiet spirit: a wisp with a round head, a body that thins into a
 * trailing tail and no legs. About 1.5 tall; lift it so the tail floats.
 */
export function spiritGeometry(): THREE.BufferGeometry {
  const body = lathe(
    [
      [0, 0],
      [0.04, 0.12],
      [0.09, 0.34],
      [0.17, 0.6],
      [0.27, 0.86],
      [0.3, 0.98],
      [0.2, 1.06],
      [0.24, 1.14],
      [0.25, 1.26],
      [0.2, 1.38],
      [0.1, 1.46],
      [0, 1.49]
    ],
    16
  );
  // The tail curls back behind the spirit, as if it trails in a wind.
  const pos = body.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < 0.8) pos.setZ(i, pos.getZ(i) - (0.8 - y) ** 2 * 0.7);
  }
  body.computeVertexNormals();
  // Two thin arms hanging down at the sides, tips toward the ground.
  const arm = (side: number) => {
    const g = new THREE.ConeGeometry(0.07, 0.62, 6);
    g.rotateZ(Math.PI + side * 0.3);
    g.translate(side * 0.4, 0.68, 0.04);
    return g;
  };
  return merge([body, arm(1), arm(-1)]);
}

/** A goose (the Goose spell), for the plain drawing: white all over, so its shape does the work. */
export function gooseGeometry(): THREE.BufferGeometry {
  const ball = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const g = new THREE.SphereGeometry(1, 12, 8);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return g;
  };
  const neck = new THREE.CylinderGeometry(0.06, 0.1, 0.72, 8);
  neck.translate(0, 0.96, 0.28);
  const beak = new THREE.ConeGeometry(0.06, 0.24, 6);
  beak.rotateX(Math.PI / 2);
  beak.translate(0, 1.28, 0.54);
  const tail = new THREE.ConeGeometry(0.13, 0.4, 6);
  tail.rotateX(-Math.PI / 2.6);
  tail.translate(0, 0.66, -0.45);
  const leg = (s: number) => {
    const g = new THREE.CylinderGeometry(0.03, 0.03, 0.36, 5);
    g.translate(s * 0.1, 0.18, 0);
    return g;
  };
  return merge([ball(0, 0.54, 0, 0.27, 0.25, 0.42), ball(0, 1.29, 0.34, 0.1, 0.1, 0.13), neck, beak, tail, leg(1), leg(-1)]);
}

/** The spirits' look: pale, see-through and faintly lit. The instance tint sets the colour. */
export function spiritMaterial(): THREE.Material {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x6f8fa8,
    emissiveIntensity: 0.7,
    roughness: 0.6,
    transparent: true,
    opacity: 0.62,
    depthWrite: false
  });
}

/** The spirits' default colour while they carry no emotion: a cold ghost blue. */
export const SPIRIT_COLOR = 0xc9e6ff;

/**
 * A dark sorcerer: a long robe that flares at the hem, caped shoulders, a
 * tall pointed hood, and a staff at the right hand, taller than the sorcerer.
 * About 2.1 tall; it stands on the ground. Faces +Z (the staff on its right).
 */
export function sorcererGeometry(): THREE.BufferGeometry {
  // Robe and hood in one profile: a flared hem, a narrow waist, broad caped
  // shoulders, then a tall pointed hood.
  const robe = lathe(
    [
      [0, 0],
      [0.52, 0],
      [0.47, 0.1],
      [0.32, 0.6],
      [0.26, 0.95],
      [0.34, 1.26],
      [0.33, 1.36],
      [0.26, 1.44],
      [0.25, 1.6],
      [0.17, 1.8],
      [0.09, 1.96],
      [0, 2.08]
    ],
    12
  );
  // The hood's tip bends back, and the hood reaches forward over the face.
  const pos = robe.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > 1.44) pos.setZ(i, pos.getZ(i) + 0.06 - (y - 1.44) ** 2 * 0.9);
  }
  robe.computeVertexNormals();
  // Sleeves reaching forward, joined at the hands.
  const sleeves = new THREE.CylinderGeometry(0.1, 0.16, 0.46, 6);
  sleeves.rotateX(1.25);
  sleeves.translate(0, 1.08, 0.3);
  // A staff at the right hand (local -X when facing +Z), taller than the sorcerer.
  const staff = new THREE.CylinderGeometry(0.035, 0.035, 2.3, 5);
  staff.translate(-0.46, 1.15, 0.2);
  const head = new THREE.OctahedronGeometry(0.12, 0);
  head.translate(-0.46, 2.36, 0.2);
  return merge([robe, sleeves, staff, head]);
}

/** The sorcerer's robe: near black with a violet cast, so the silhouette reads in the grey world. */
export const SORCERER_COLOR = 0x2f2440;

/* ------------------------------------------------- the other families */

/**
 * A beast: a low, long-legged hound of the dead world, head forward (+Z),
 * pricked ears. About 1 tall and 1.3 long; it stands on the ground.
 */
export function beastGeometry(): THREE.BufferGeometry {
  const body = new THREE.CapsuleGeometry(0.24, 0.62, 4, 8);
  body.rotateX(Math.PI / 2);
  body.translate(0, 0.66, -0.05);
  const neck = new THREE.CylinderGeometry(0.11, 0.17, 0.36, 6);
  neck.rotateX(-0.7);
  neck.translate(0, 0.82, 0.42);
  const head = new THREE.ConeGeometry(0.15, 0.5, 6);
  head.rotateX(Math.PI / 2);
  head.translate(0, 0.92, 0.72);
  const ear = (side: number) => {
    const g = new THREE.ConeGeometry(0.05, 0.2, 4);
    g.translate(side * 0.08, 1.06, 0.56);
    return g;
  };
  const leg = (side: number, front: boolean) => {
    const g = new THREE.CylinderGeometry(0.045, 0.06, 0.62, 5);
    g.translate(side * 0.15, 0.31, front ? 0.3 : -0.42);
    return g;
  };
  const tail = new THREE.ConeGeometry(0.06, 0.5, 5);
  tail.rotateX(-2.2);
  tail.translate(0, 0.74, -0.62);
  return merge([body, neck, head, ear(1), ear(-1), leg(1, true), leg(-1, true), leg(1, false), leg(-1, false), tail]);
}

export const BEAST_COLOR = 0x3e3632;

/**
 * A demon: a hunched, heavy body with broad shoulders, two horns curving
 * up from the head, and long arms hanging to the knees. About 2.2 tall.
 * A demon lord is the same figure registered bigger.
 */
export function demonGeometry(): THREE.BufferGeometry {
  const body = lathe(
    [
      [0, 0],
      [0.3, 0],
      [0.34, 0.5],
      [0.36, 0.9],
      [0.5, 1.4],
      [0.56, 1.62],
      [0.4, 1.78],
      [0.2, 1.84],
      [0.24, 1.98],
      [0.2, 2.1],
      [0, 2.16]
    ],
    10
  );
  // The head and shoulders lean forward.
  const pos = body.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > 1.2) pos.setZ(i, pos.getZ(i) + (y - 1.2) * 0.25);
  }
  body.computeVertexNormals();
  const horn = (side: number) => {
    const g = new THREE.ConeGeometry(0.07, 0.5, 6);
    g.rotateZ(-side * 0.55);
    g.translate(side * 0.24, 2.3, 0.24);
    return g;
  };
  const arm = (side: number) => {
    const g = new THREE.CylinderGeometry(0.1, 0.14, 1.1, 6);
    g.rotateZ(side * 0.12);
    g.translate(side * 0.6, 1.0, 0.14);
    return g;
  };
  return merge([body, horn(1), horn(-1), arm(1), arm(-1)]);
}

export const DEMON_COLOR = 0x5a201c;

/**
 * A witch hunter: a long coat, a wide-brimmed hat with a tall crown, and a
 * straight blade at the right hand (local -X when facing +Z). About 1.95 tall.
 */
export function hunterGeometry(): THREE.BufferGeometry {
  const coat = lathe(
    [
      [0, 0],
      [0.4, 0],
      [0.36, 0.2],
      [0.27, 0.8],
      [0.24, 1.1],
      [0.3, 1.4],
      [0.28, 1.5],
      [0.12, 1.56],
      [0.15, 1.66],
      [0, 1.72]
    ],
    10
  );
  const brim = new THREE.CylinderGeometry(0.42, 0.42, 0.03, 12);
  brim.translate(0, 1.72, 0);
  const crown = new THREE.CylinderGeometry(0.14, 0.17, 0.24, 8);
  crown.translate(0, 1.85, 0);
  const blade = new THREE.BoxGeometry(0.05, 0.05, 0.95);
  blade.translate(-0.34, 0.95, 0.44);
  return merge([coat, brim, crown, blade]);
}

export const HUNTER_COLOR = 0x9a8f78;

/** A demon's name stone: an upright slab with a pointed top, about 1.3 tall. */
export function stoneGeometry(): THREE.BufferGeometry {
  const slab = new THREE.BoxGeometry(0.6, 1.05, 0.22);
  slab.translate(0, 0.525, 0);
  const top = new THREE.ConeGeometry(0.43, 0.3, 4);
  top.rotateY(Math.PI / 4);
  top.scale(1, 1, 0.37);
  top.translate(0, 1.2, 0);
  return merge([slab, top]);
}

/** A demon lord's hidden heart: two lobes and a point, about 0.5 tall, on y = 0. */
export function heartGeometry(): THREE.BufferGeometry {
  const lobe = (side: number) => {
    const g = new THREE.SphereGeometry(0.14, 10, 8);
    g.translate(side * 0.11, 0.36, 0);
    return g;
  };
  const point = new THREE.ConeGeometry(0.235, 0.34, 10);
  point.rotateX(Math.PI);
  point.translate(0, 0.17, 0);
  return merge([lobe(1), lobe(-1), point]);
}
