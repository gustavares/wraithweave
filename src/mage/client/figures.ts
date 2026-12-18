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
