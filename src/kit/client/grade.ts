/**
 * The aura grade: one full-screen pass (gravemind's ScreenPass) that splits
 * the frame into the dead world (Limbo) outside the aura and the living world
 * (Ori) inside it, per pixel, by the ground-plane distance from the player
 * (docs/wiki/art/rendering.md, "The recipe for the proof of concept").
 *
 * The scene is drawn in its living colours with stock materials; this shader
 * is the only place the dead look exists. Per pixel:
 * - world position from depth (orthographic); the chasm's empty pixels are
 *   put on a plane below the floor for their height, and measured where their
 *   ray crosses the floor's plane for their distance;
 * - a mask that is exactly 1 inside the gameplay radius, with a soft noisy
 *   fall-off that lives only outside it on the floor; things standing on the
 *   floor (and cliff faces under it) get a crisp edge instead, so they never
 *   look half-transparent, and wall blocks come alive whole: a wall map of
 *   the room (`setRoom`) tells wall pixels apart, and each block takes the
 *   life of its nearest point to the player. A thin bright band marks the
 *   radius on the floor only (the gameplay circle);
 * - outside (Limbo): luminance; the floor a pale, hazy ground that paler still
 *   with distance; anything standing on it crushed to near-black
 *   silhouettes; the chasm sinking into black mist; the pixels marked by
 *   halos.ts's marked set (spirits, staff heads, gate runes, the exit) survive as
 *   glints with most of their hue;
 * - inside (Ori): the original colour, more saturated, warm light (the floor
 *   warmest), a pool of light on the ground around the player, and the
 *   chasm's cliffs sinking into the same mist as outside;
 * - grain (stronger outside), a vignette and a dither, everywhere;
 * - `drain` (0..1) takes the living colour away everywhere, down to the dead
 *   world inside the aura too: the caught beat drains it over its second.
 */
import * as THREE from 'three';
import { ScreenPass } from 'gravemind/client';
import { TILE } from '../sim/index.js';

/** One texel per tile (r = 255 on walls), read with nearest filtering. */
function wallTexture(data: Uint8Array, w: number, h: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/** Floor of the abyss the chasm's empty pixels are projected onto (world y). */
const ABYSS_Y = -3.2;

const FRAGMENT = /* glsl */ `
uniform vec3 uAura;        // player x, z, aura radius
uniform vec3 uBandColor;   // the "life spreading" band at the radius (linear)
uniform float uAbyssY;
uniform float uDebug;      // 1: show height (green up, red down) and empty pixels (blue)
uniform float uDrain;      // 0..1: how much of the living colour is drained (the caught beat)
uniform sampler2D uWalls;  // the room's wall cells (r = 1), one texel per tile, row z
uniform vec2 uWallSize;    // the room's width and height in tiles

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
vec3 toSrgb(vec3 c) {
  c = max(c, 0.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 toLinear(vec3 c) {
  c = max(c, 0.0);
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

/** World height under a pixel; the empty void counts as a deep drop. */
float heightAt(vec2 uv) {
  float d = sceneDepth(uv);
  return d >= 0.99999 ? -10.0 : worldFromDepth(uv, d).y;
}
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float wallCell(vec2 c) {
  if (c.x < 0.0 || c.y < 0.0 || c.x >= uWallSize.x || c.y >= uWallSize.y) return 0.0;
  return texture2D(uWalls, (c + 0.5) / uWallSize).r;
}
/**
 * For a pixel standing above the floor at p (world x, z): the distance from the
 * player to the nearest point of the wall block it belongs to (a face pixel sits
 * on the block's edge, so the four cells around p, a hair either side, are
 * tried), or a large number when it is no wall.
 */
float wallDist(vec2 p) {
  float best = 1e3;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i == 0 || i == 2 ? -0.045 : 0.045, i < 2 ? -0.045 : 0.045);
    vec2 cell = floor(p + o);
    if (wallCell(cell) > 0.5) best = min(best, distance(clamp(uAura.xy, cell, cell + 1.0), uAura.xy));
  }
  return best;
}

vec4 post(vec2 uv) {
  vec4 tex = texture2D(tColor, uv);
  vec3 c = tex.rgb;
  float depth = sceneDepth(uv);
  vec3 w;
  // Where the distance to the player is measured: the pixel's own point, or for
  // the empty void the floor plane's (so the void never lights up past the circle).
  vec2 wd;
  float empty = step(0.99999, depth);
  if (empty > 0.5) {
    // Nothing drawn (the chasm, beyond the room): the ray's point on the abyss floor.
    vec3 a = worldFromDepth(uv, 0.0);
    vec3 b = worldFromDepth(uv, 1.0);
    float dy = max(a.y - b.y, 1e-4);
    w = mix(a, b, clamp((a.y - uAbyssY) / dy, 0.0, 1.0));
    wd = mix(a, b, clamp(a.y / dy, 0.0, 1.0)).xz;
  } else {
    w = worldFromDepth(uv, depth);
    wd = w.xz;
  }
  float R = uAura.z;
  float d = distance(wd, uAura.xy);
  float out_ = d - R;

  float h = w.y;
  float above = smoothstep(0.012, 0.1, h) * (1.0 - empty);
  // Off the floor's plane: things standing on it, and the cliff faces under it.
  float stand = smoothstep(0.012, 0.1, abs(h)) * (1.0 - empty);

  // Mask: exactly 1 inside the radius; outside, on the floor, a noisy fall-off
  // (tendrils of colour). Standing things and cliffs get a crisp edge (a soft
  // fade on a volume reads as a translucent ghost of it), and a wall block
  // lives whole, by its nearest point to the player.
  float n = vnoise(w.xz * 1.4 + vec2(uTime * 0.21, -uTime * 0.17)) * 0.65 + vnoise(w.xz * 3.7 - uTime * 0.3) * 0.35;
  float life = 1.0 - smoothstep(0.0, mix(0.18 + 0.85 * n * n, 0.06, stand), out_);
  float wallD = above > 0.0 ? wallDist(w.xz) : 1e3;
  if (wallD < 1e2) life = mix(life, 1.0 - smoothstep(0.0, 0.45, wallD - R), above);
  life *= 1.0 - empty * 0.35;
  life *= 1.0 - uDrain;

  // The dead world (Limbo). The floor (y = 0) is the pale, hazy ground; anything
  // standing on it is crushed to a near-black silhouette, keeping only its
  // brightest glints (marked halos), so what matters stays readable.
  float L = lum(c);
  float crushed = pow(smoothstep(0.0, 0.7, L), 1.5);
  float sil = 0.002 + crushed * 0.05 + smoothstep(0.5, 0.95, L) * 0.35;
  float ground = 0.12 + L * 0.85;
  vec3 dead = vec3(mix(ground, sil, above));
  // Distance haze toward a pale sky grey from the aura's edge outwards: the
  // floor pales, the silhouettes stay dark (Limbo keeps its figures bold).
  float far = smoothstep(0.5, 12.0, out_);
  dead = mix(dead, vec3(0.4, 0.4, 0.385), far * mix(0.7, 0.1, above));
  // Height haze: below the floor (the chasm, the abyss around the room) sinks into black mist.
  float low = smoothstep(0.03, 0.95, -h);
  float mist = 0.002 + 0.01 * vnoise(w.xz * 0.5 + uTime * 0.05);
  float sink = clamp(low * 1.15, 0.0, 1.0);
  dead = mix(dead, vec3(mist), sink);
  // Glints: pixels under a marked halo (the scene target's alpha below 1:
  // spirits, staff heads, gate runes, the exit; see halos.ts) stay bright dots
  // with most of their hue, as bright as the glow is, so the dead world still
  // shows who is out there and what a gate is doing. Every other glow greys out.
  float M = max(c.r, max(c.g, c.b));
  float glint = smoothstep(0.01, 0.2, 1.0 - tex.a) * (1.0 - empty);
  vec3 hue = c / max(M, 1e-3);
  dead = mix(dead, mix(vec3(1.0), hue, 0.65) * (0.2 + 0.85 * smoothstep(0.1, 0.9, M)), glint);

  // The living world (Ori): saturated, warm light (the cool stone turns to warm
  // grey, the floor warmest, sun on old stone and moss), faint teal in the
  // shadows of the floor, and a pool of light on the ground around the cursed
  // one that fades toward the edge (only a trace of it on walls and props, so
  // they stay solid). Down the cliffs it sinks into the same mist as outside,
  // so the chasm never shows a coloured curtain.
  vec3 alive = mix(vec3(L), c, 1.32);
  float onFloor = 1.0 - smoothstep(0.05, 0.3, abs(h));
  alive *= mix(vec3(1.12, 1.04, 0.86), vec3(1.13, 1.06, 0.87), onFloor * (1.0 - empty));
  alive += vec3(0.002, 0.01, 0.012) * (1.0 - smoothstep(0.0, 0.25, L)) * (1.0 - stand);
  float pool = 1.0 - smoothstep(0.0, R * 1.05, d);
  alive *= 1.0 + pool * pool * vec3(0.75, 0.68, 0.42) * mix(1.0, 0.3, stand);
  alive = mix(alive, vec3(mist) * vec3(0.9, 1.1, 1.2), sink);
  alive = max(alive, 0.0);

  vec3 col = mix(dead, alive, life);

  // Ledges outlined: floor pixels with a drop right next to them get a thin pale lip,
  // so the chasm's edge is always clear (isometric views hide height).
  if (empty < 0.5 && abs(h) < 0.08) {
    vec2 px = 2.0 / uResolution;
    float drop = min(min(heightAt(uv + vec2(px.x, 0.0)), heightAt(uv - vec2(px.x, 0.0))), min(heightAt(uv + vec2(0.0, px.y)), heightAt(uv - vec2(0.0, px.y))));
    float ledge = 1.0 - smoothstep(-0.6, -0.25, drop);
    col = mix(col, vec3(mix(0.42, 0.0, life)) + col * mix(0.4, 1.6, life), ledge * 0.7);
  }

  // The band: brightest exactly at the radius, a faint noisy glow just outside.
  // It is the gameplay circle on the floor (the sim measures on the ground), so
  // it lives on the floor only: a line up a wall or down a cliff would draw the
  // aura as a glass cylinder.
  float band = exp(-pow(out_ / 0.05, 2.0)) * 0.45 + exp(-max(out_, 0.0) / 0.22) * step(0.0, out_) * n * 0.12;
  col += uBandColor * band * onFloor * (1.0 - empty) * (1.0 - uDrain);

  if (uDebug > 0.5) return vec4(clamp(-h / 3.0, 0.0, 1.0), clamp(h / 2.0, 0.0, 1.0), empty, 1.0);

  // Vignette (stronger in the dead world), grain (multiplicative: dark tones stay clean), dither.
  vec2 q = uv - 0.5;
  q.x *= uResolution.x / uResolution.y;
  float vig = 1.0 - smoothstep(0.25, 1.05, length(q));
  col *= mix(0.42, 1.0, vig);
  float g = hash12(gl_FragCoord.xy + fract(uTime * 7.31) * 113.0) - 0.5;
  col *= 1.0 + g * mix(0.32, 0.1, life);
  vec3 s = toSrgb(col);
  s += (hash12(gl_FragCoord.yx * 1.37 + 17.0) - 0.5) / 255.0;
  return vec4(toLinear(s), 1.0);
}
`;

export interface Grade {
  readonly pass: ScreenPass;
  /** The room's wall cells, so wall blocks come alive whole (call per level). */
  setRoom(room: { width: number; height: number; tiles: ArrayLike<number> }): void;
  /** Aura centre (world x, z) and radius, every frame. */
  set(x: number, z: number, r: number): void;
  /** How much of the living colour is drained: 0 none, 1 all (the dead world everywhere, the band gone). */
  drain(k: number): void;
  /** Debug view: height (green up, red down) and empty pixels (blue) instead of the grade. */
  debug(on: boolean): void;
}

export function createGrade(opts: { scale?: number; samples?: number; debug?: boolean } = {}): Grade {
  const aura = new THREE.Vector3(0, 0, 3.5);
  const wallSize = new THREE.Vector2(1, 1);
  let walls = wallTexture(new Uint8Array(4), 1, 1);
  const pass = new ScreenPass({
    scale: opts.scale ?? 1,
    samples: opts.samples ?? 0,
    uniforms: {
      uAura: { value: aura },
      uBandColor: { value: new THREE.Color('#e4ffcc').convertSRGBToLinear() },
      uAbyssY: { value: ABYSS_Y },
      uDebug: { value: opts.debug ? 1 : 0 },
      uDrain: { value: 0 },
      uWalls: { value: walls },
      uWallSize: { value: wallSize }
    },
    fragment: FRAGMENT
  });
  return {
    pass,
    setRoom(room) {
      const data = new Uint8Array(room.width * room.height * 4);
      for (let i = 0; i < room.width * room.height; i++) if (room.tiles[i] === TILE.WALL) data[i * 4] = 255;
      walls.dispose();
      walls = wallTexture(data, room.width, room.height);
      pass.uniforms.uWalls!.value = walls;
      wallSize.set(room.width, room.height);
    },
    set(x, z, r) {
      aura.set(x, z, r);
    },
    drain(k) {
      pass.uniforms.uDrain!.value = Math.min(1, Math.max(0, k));
    },
    debug(on) {
      pass.uniforms.uDebug!.value = on ? 1 : 0;
    }
  };
}
