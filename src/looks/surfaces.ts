/**
 * Surfaces: Three's stock lit materials with the vertex colour, baked ambient
 * shadow and glow of sdf.ts, a rim of light round the edges, and a hit flash.
 * In the drawn look the same surfaces take flat bands of light and an outline.
 */
import * as THREE from 'three';
import type { Style } from './styles.js';

export interface SurfaceOptions {
  roughness?: number;
  rim?: number;
  /** Colour of the baked glow (cracks, runes). */
  glow?: number;
  tint?: number;
  /** Brightens the surface's own colour: figures stand out from the floor by it. */
  lift?: number;
  /** How much of its colour it keeps, over the look's own: things that carry an emotion keep it all. */
  sat?: number;
  /** Detail texture laid over the ground plane. */
  detail?: THREE.Texture;
  opacity?: number;
}
export type Surface = THREE.MeshStandardMaterial & { userData: { u: Record<'uRim' | 'uGlow' | 'uTint' | 'uFlash' | 'uFlashC', THREE.IUniform> } };

let bands: THREE.DataTexture | null = null;
function ramp(): THREE.DataTexture {
  if (bands) return bands;
  const d = new Uint8Array([70, 70, 158, 255]);
  bands = new THREE.DataTexture(d, 4, 1, THREE.RedFormat);
  bands.minFilter = bands.magFilter = THREE.NearestFilter;
  bands.needsUpdate = true;
  return bands;
}

export function surface(s: Style, o: SurfaceOptions = {}): Surface {
  const base = { vertexColors: true, transparent: (o.opacity ?? 1) < 1, opacity: o.opacity ?? 1 };
  const m = (s.toon ? new THREE.MeshToonMaterial({ ...base, gradientMap: ramp() }) : new THREE.MeshStandardMaterial({ ...base, roughness: o.roughness ?? 0.82, metalness: 0 })) as unknown as Surface;
  const u = {
    uRim: { value: new THREE.Color(s.rim.color).multiplyScalar(s.rim.power * (o.rim ?? 1)) },
    uGlow: { value: new THREE.Color(o.glow ?? 0) },
    uTint: { value: new THREE.Color(o.tint ?? 0xffffff).multiplyScalar(o.lift ?? 1) },
    uFlash: { value: 0 },
    uFlashC: { value: new THREE.Color(0xffffff) }
  };
  m.userData.u = u;
  const fixed = { uSat: { value: o.sat ?? s.sat }, uBright: { value: s.bright }, uSharp: { value: s.rim.sharp }, uAoK: { value: s.toon ? 0.55 : 1 }, uDetail: { value: o.detail ?? null } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, fixed);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 extra; varying vec2 vExtra; varying vec3 vWp; varying vec3 vWn; varying float vFl; uniform float uFlash;\n#ifdef USE_INSTANCING\nattribute float iFlash;\n#endif')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vExtra = extra;
        #ifdef USE_INSTANCING
          vWp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; vWn = mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal; vFl = iFlash;
        #else
          vWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vWn = mat3(modelMatrix) * objectNormal; vFl = uFlash;
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vExtra; varying vec3 vWp; varying vec3 vWn; varying float vFl; uniform vec3 uRim, uGlow, uTint, uFlashC; uniform float uSat, uBright, uSharp, uAoK;
        ${o.detail ? 'uniform sampler2D uDetail;' : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= uTint;
        ${o.detail ? `
        vec3 dn = abs(normalize(vWn));
        vec4 det = dn.y > .6 ? texture2D(uDetail, vWp.xz * .22) : (dn.x > dn.z ? texture2D(uDetail, vWp.zy * .3) : texture2D(uDetail, vWp.xy * .3));
        vec4 big = texture2D(uDetail, vWp.xz * .043 + .31);
        diffuseColor.rgb *= ${s.toon ? 'mix(1., .78 + big.b * .5, .8) * (det.a < .35 ? .82 : 1.)' : '(.52 + det.b * .72) * (.62 + big.b * .78) * mix(.45, 1., det.a)'};` : ''}
        { float g = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)); diffuseColor.rgb = max(mix(vec3(g), diffuseColor.rgb, uSat), 0.) * uBright; }
        // Turned to stone: one pale grey all over, veined by height.
        if (vFl < -.5) { float ve = sin(vWp.y * 9. + sin(vWp.x * 5. + vWp.z * 4.) * 2.4); diffuseColor.rgb = vec3(1.05, 1.1, 1.18) * (.86 + .14 * ve); diffuseColor.a = 1.; }
        diffuseColor.rgb *= mix(1., clamp(vExtra.x, 0., 1.1), uAoK);`)
      .replace('#include <opaque_fragment>', `
        { vec3 vv = normalize(vViewPosition); float f = pow(1. - clamp(abs(dot(normalize(vNormal), vv)), 0., 1.), uSharp);
          float up = smoothstep(-.35, .7, normalize(vWn).y * .55 + dot(normalize(vWn), normalize(vec3(-.6, .2, -.6))) * .7);
          ${s.toon ? 'f = smoothstep(.42, .5, f);' : ''}
          outgoingLight += uRim * f * up * mix(.4, 1., vExtra.x); }
        outgoingLight += uGlow * vExtra.y * step(-.5, vFl);
        outgoingLight = mix(outgoingLight, uFlashC, max(vFl, 0.));
        #include <opaque_fragment>`);
    if (o.detail && !s.toon) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 wn = normalize(vWn); vec2 dv = (dn.y > .6 ? texture2D(uDetail, vWp.xz * .22).rg : (dn.x > dn.z ? texture2D(uDetail, vWp.zy * .3).rg : texture2D(uDetail, vWp.xy * .3).rg)) * 2. - 1.;
          vec3 b = dn.y > .6 ? vec3(dv.x, 0., dv.y) : (dn.x > dn.z ? vec3(0., dv.y, dv.x) : vec3(dv.x, dv.y, 0.));
          normal = normalize((viewMatrix * vec4(normalize(wn - b * .85), 0.)).xyz); }`);
    }
  };
  m.customProgramCacheKey = () => `looks-${s.toon ? 1 : 0}-${o.detail ? 1 : 0}`;
  return m;
}

/** The drawn look's outline: the same shape, a little larger, seen from inside. */
export function outline(s: Style, px = 1.6): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { c: { value: new THREE.Color(s.outline) }, px: { value: px } },
    vertexShader: `uniform float px; void main(){ vec4 q = vec4(position,1.); vec3 n = normal;
      #ifdef USE_INSTANCING
        q = instanceMatrix*q; n = mat3(instanceMatrix)*n;
      #endif
      vec4 p = projectionMatrix*modelViewMatrix*q; vec3 vn = normalize(normalMatrix*n); p.xy += normalize(vn.xy+1e-5)*px*vec2(projectionMatrix[0][0],projectionMatrix[1][1])*.0125*p.w; p.z += .00002; gl_Position = p; }`,
    fragmentShader: `uniform vec3 c; void main(){ gl_FragColor = vec4(c,1.); }`,
    toneMapped: false
  });
}

/** Tileable worn stone: slope in red and green, tone in blue, cracks (low) in alpha. */
export function stoneTexture(size = 512): THREE.DataTexture {
  const P = 8;
  const hash = (x: number, y: number, s: number) => {
    let h = Math.imul(((x % s) + s) % s, 374761393) ^ Math.imul((((y % s) + s) % s) + s * 131, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const vn = (x: number, y: number, s: number) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return (hash(ix, iy, s) * (1 - u) + hash(ix + 1, iy, s) * u) * (1 - v) + (hash(ix, iy + 1, s) * (1 - u) + hash(ix + 1, iy + 1, s) * u) * v;
  };
  const fb = (x: number, y: number, s: number, oct: number) => {
    let a = 0.5, t = 0;
    for (let i = 0; i < oct; i++) { t += a * vn(x, y, s); x *= 2; y *= 2; s *= 2; a *= 0.55; }
    return t;
  };
  const hgt = new Float32Array(size * size), crack = new Float32Array(size * size), tone = new Float32Array(size * size);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = (i / size) * P, y = (j / size) * P;
      const wx = x + fb(x, y, P, 3) * 0.9, wy = y + fb(x + 3, y + 5, P, 3) * 0.9;
      // Cracks: where the two nearest cell centres are equally far.
      let d1 = 9, d2 = 9;
      const cx = Math.floor(wx * 0.5), cy = Math.floor(wy * 0.5);
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const px = cx + a + hash(cx + a, cy + b, P / 2), py = cy + b + hash(cx + a + 17, cy + b + 9, P / 2);
          const d = Math.hypot(px - wx * 0.5, py - wy * 0.5);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
      const broken = fb(x + 1, y + 2, P, 2) > 0.45 ? 1 : 0;
      const c = 1 - Math.max(0, 1 - (d2 - d1) / 0.035) * broken;
      const n = fb(x * 2, y * 2, P * 2, 5), pits = Math.max(0, fb(x * 4 + 1, y * 4, P * 4, 3) - 0.62) * 3;
      const p = j * size + i;
      hgt[p] = n * 0.9 - pits - (1 - c) * 0.5;
      crack[p] = c * (1 - pits * 0.6);
      tone[p] = fb(x, y, P, 5);
    }
  const out = new Uint8Array(size * size * 4);
  const H = (i: number, j: number) => hgt[(((j % size) + size) % size) * size + (((i % size) + size) % size)]!;
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const p = j * size + i;
      const gx = (H(i + 1, j) - H(i - 1, j)) * 3.2, gy = (H(i, j + 1) - H(i, j - 1)) * 3.2;
      out[p * 4] = 127.5 + Math.max(-1, Math.min(1, gx)) * 127;
      out[p * 4 + 1] = 127.5 + Math.max(-1, Math.min(1, gy)) * 127;
      out[p * 4 + 2] = Math.max(0, Math.min(1, tone[p]!)) * 255;
      out[p * 4 + 3] = Math.max(0, Math.min(1, crack[p]!)) * 255;
    }
  const t = new THREE.DataTexture(out, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
