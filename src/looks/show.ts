/**
 * One look of the running fight: reads the same RenderView, HUD and events the
 * game's own drawing reads, and draws them with the rebuilt arena, the
 * sculpted figures and the effects of fx.ts. It decides nothing about the game.
 */
import { shapeGrown } from '../mage/sim/shapes.js';
import { FieldShapes, groundRadius, shapeCut, spotIn, viewAge, type DropAim } from '../mage/client/shapes.js';
import * as THREE from 'three';
import type { RenderView } from 'gravemind/core';
import { EMOTION_COLOR, FIELD, MA, MAGE, TEAM, UNIT, UNIT_ARCHES } from '../mage/sim/config.js';
import type { MageHud } from '../mage/sim/game.js';
import { Arena3D, type ArenaShapes } from './arena3d.js';
import { Crowd, type Kind } from './bodies.js';
import { DC, EMO_DEEP, EMO_HOT, EMO_MAIN, Fx, SP, TEAM_C } from './fx.js';
import { beastKit, demonKit, gooseKit, hunterKit, mageKit, sorcererKit, spiritKit, type FigureKit } from './figures.js';
import type { Style } from './styles.js';

export interface Kits { mage: FigureKit; ally: FigureKit; spirit: FigureKit; sorcerer: FigureKit; beast: FigureKit; demon: FigureKit; hunter: FigureKit; goose: FigureKit; swordMage: FigureKit }
export const buildKits = (): Kits => ({ mage: mageKit(), ally: mageKit(0x3c6a58, 0xb8b09a, 0x22423a), spirit: spiritKit(), sorcerer: sorcererKit(), beast: beastKit(), demon: demonKit(), hunter: hunterKit(), goose: gooseKit(), swordMage: mageKit(undefined, undefined, undefined, undefined, true) });

interface Seen { x: number; z: number; walk: number; swing: number; cast: number; flash: number; hitAt: number; yaw: number; frame: number }
interface Shot { x: number; z: number; arch: number; emo: number; team: number; dx: number; dz: number; frame: number; trail: number }
export interface Aim { on: boolean; x: number; z: number; drop: number; at?: DropAim }

const BLACK = new THREE.Color(0), WHITE = new THREE.Color(1, 1, 1), C = new THREE.Color(), SMOKE = new THREE.Color(0x4a4a52), EMBER = new THREE.Color(0xff6a24), GOLD = new THREE.Color(0xffd070), LAMP = new THREE.Color(0xffb45a), HP: THREE.Color[] = [0x58c6ff, 0xe8463a, 0xd8cfbf, 0xe0c98a].map((h) => new THREE.Color(h));
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 31.7) * 43758.5453; return s - Math.floor(s); };
/** The emotion a burst's colour stands for (the sim sends bursts as a colour). */
const emoOf = (color: number) => EMOTION_COLOR.indexOf(color);

export class LookShow {
  readonly root = new THREE.Group();
  readonly fx: Fx;
  private readonly arena: Arena3D;
  private readonly crowds: { crowd: Crowd; archs: readonly number[]; scale: number }[] = [];
  private readonly sun: THREE.DirectionalLight;
  private readonly seen = new Map<number, Seen>();
  private readonly shots = new Map<number, Shot>();
  private readonly ground = new Map<number, { emo: number; x: number; z: number; r: number; age: number; frame: number; spots: [number, number][] }>();
  private readonly nameStone: THREE.InstancedMesh | null;
  private n = 0;
  private last: { view: RenderView | null } = { view: null };
  private mageEmo = 0;
  private readonly geese: Crowd;
  private readonly swordMage: Crowd;
  private readonly odd = new Map<number, MageHud['odd'][number]>();
  /** Where each body is this frame, to draw the links between them. */
  private readonly spot = new Map<number, [number, number, number]>();

  constructor(readonly style: Style, readonly shapes: ArenaShapes, kits: Kits, detail: THREE.Texture, graveAt: { x: number; z: number }, private readonly areas: FieldShapes, lights?: number) {
    this.fx = new Fx(style, lights ?? (style.id === 'crypt' ? 14 : 10), areas);
    this.arena = new Arena3D(shapes, style, detail, graveAt);
    const c = (kit: FigureKit, kind: Kind, archs: readonly number[], max: number, o = {}, scale = 1) => {
      const crowd = new Crowd(kit, kind, style, max, { lift: style.lift, ...o });
      this.crowds.push({ crowd, archs, scale });
      this.root.add(crowd.root);
    };
    c(kits.mage, 'robe', [MA.mage], 2, { rim: 1.5 });
    c(kits.ally, 'robe', [MA.ally], 4, { rim: 1.3 });
    c(kits.spirit, 'spirit', [MA.dummy, MA.spirit], 24, { rim: 2.6, sat: Math.max(1, style.sat), lift: style.lift * (style.id === 'ash' ? 1.9 : 1.3), opacity: style.toon ? 1 : 0.9 });
    c(kits.sorcerer, 'robe', [MA.caster], 12, { rim: 1.5 });
    c(kits.beast, 'beast', [MA.beast], 24, { rim: 1.4, roughness: 0.95 });
    c(kits.demon, 'demon', [MA.demon, MA.boss], 12, { rim: 1.1, glow: style.toon ? 0xff7a30 : 0xff5a1a });
    c(kits.hunter, 'hunter', [MA.hunter], 12, { rim: 1.3 });
    c(kits.goose, 'goose', [], 24, { rim: 0.5, sat: Math.max(1, style.sat), lift: style.lift * 0.36 });
    this.geese = this.crowds[this.crowds.length - 1]!.crowd;
    c(kits.swordMage, 'robe', [], 2, { rim: 1.5, glow: 0x8fb4e8 });
    this.swordMage = this.crowds[this.crowds.length - 1]!.crowd;
    this.sun = new THREE.DirectionalLight(style.sun.color, style.sun.power);
    this.sun.castShadow = true;
    const sh = this.sun.shadow;
    sh.mapSize.set(2048, 2048);
    sh.camera.left = sh.camera.bottom = -15;
    sh.camera.right = sh.camera.top = 15;
    sh.camera.near = 1; sh.camera.far = 60;
    sh.bias = -0.0006; sh.normalBias = 0.03; sh.radius = 3;
    this.root.add(this.sun, this.sun.target, new THREE.HemisphereLight(style.sky.up, style.sky.down, style.sky.power), this.arena.root, this.fx.root);
    this.nameStone = null;
    if (shapes.stone) {
      const g = shapes.stone;
      const m = new THREE.InstancedMesh(withFlash(g, 6), this.arena.stoneMat, 6);
      m.setColorAt(0, WHITE);
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      m.count = 0;
      this.nameStone = m;
      this.root.add(m);
    }
  }

  clear(): void {
    this.seen.clear(); this.shots.clear(); this.ground.clear(); this.fx.clear();
  }

  /* ------------------------------------------------------------- events */
  /** A hit, a burst or a fall, in one emotion's own way. */
  impact(x: number, y: number, z: number, emo: number, k: number): void {
    const f = this.fx, r = f.rnd, main = EMO_MAIN[emo]!, hot = EMO_HOT[emo]!;
    f.bit({ k: SP.glint, x, y, z, c: hot, p: 3.6, s0: 0.5 * k, s1: 1.5 * k, life: 0.14, rot: r() * 6 });
    f.bit({ k: SP.dot, x, y, z, c: main, p: 1.9, s0: 0.9 * k, s1: 1.9 * k, life: 0.22 });
    f.flash(x, 1, z, main, 15 * k, 5.5 + k * 2, 0.3);
    const n = Math.round(9 * k);
    for (let i = 0; i < n; i++) { const a = r() * 6.283, s = (3 + r() * 6) * (0.7 + 0.3 * k); f.bit({ k: SP.spark, x, y, z, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: 1 + r() * 4.5, g: 11, drag: 2, c: i % 3 ? main : hot, p: 4, s0: 0.05, s1: 0.015, st: 0.055, life: 0.25 + r() * 0.35 }); }
    if (emo !== 6 && emo !== 4) for (let i = 0; i < 4 * k; i++) { const a = r() * 6.283; f.bit({ k: SP.smoke, x: x + Math.cos(a) * 0.2, y: y * 0.7, z: z + Math.sin(a) * 0.2, vx: Math.cos(a) * 1.4, vz: Math.sin(a) * 1.4, vy: 0.6 + r() * 0.8, drag: 2.6, c: emo === 2 ? EMO_DEEP[2]! : C.copy(SMOKE).lerp(main, 0.16).clone(), p: 0.5, a: emo === 2 ? 0.72 : 0.34, s0: 0.28 * k, s1: 0.85 * k, life: 0.7 + r() * 0.5, rot: r() * 6, vr: r() - 0.5, back: true }); }
    this.motes(emo, x, y, z, Math.round(7 * k), 0.4 * k);
  }

  /** The loose stuff each emotion sheds. */
  motes(emo: number, x: number, y: number, z: number, n: number, spread: number): void {
    const f = this.fx, r = f.rnd;
    for (let i = 0; i < n; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * spread, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (emo === 1) f.bit({ k: SP.dot, x: px, y, z: pz, vx: (r() - 0.5) * 0.9, vz: (r() - 0.5) * 0.9, vy: 0.9 + r() * 1.8, drag: 0.4, c: i % 2 ? EMBER : EMO_HOT[1]!, p: 3.2, s0: 0.07, s1: 0.02, life: 0.7 + r() * 0.9 });
      else if (emo === 2) f.bit({ k: SP.smoke, x: px, y, z: pz, vy: 0.35 + r() * 0.5, c: C.copy(EMO_DEEP[2]!).lerp(EMO_MAIN[2]!, 0.12).clone(), p: 1, a: 0.5, s0: 0.15, s1: 0.5, life: 0.9 + r() * 0.8, rot: r() * 6, tx: x, tz: z, spin: 1.6, pull: 0.5, back: true });
      else if (emo === 3) f.bit({ k: SP.drop, x: px, y: y + 1.3 + r(), z: pz, vy: -7, c: EMO_HOT[3]!, p: 0.7, s0: 0.018, s1: 0.018, st: 0.045, life: 0.2 + r() * 0.12 });
      else if (emo === 4) f.bit({ k: r() < 0.3 ? SP.glint : SP.dot, x: px, y, z: pz, vy: 0.5 + r() * 0.9, vx: (r() - 0.5) * 0.3, vz: (r() - 0.5) * 0.3, c: GOLD, p: 2.6, s0: 0.085, s1: 0.03, life: 1.1 + r() * 0.9, vr: 1 });
      else if (emo === 5) f.bit({ k: SP.leaf, x: px, y, z: pz, vy: 0.5 + r() * 0.8, c: r() < 0.4 ? EMO_HOT[5]! : EMO_MAIN[5]!, p: 1.1, a: 0.85, s0: 0.1, s1: 0.05, life: 1 + r() * 0.7, rot: r() * 6, vr: 5 * (r() - 0.5), tx: x, tz: z, spin: 2.2, pull: 0.3 });
      else if (emo === 6) f.bit({ k: SP.ring, x: px, y, z: pz, vy: 0.45, c: EMO_MAIN[6]!, p: 0.9, s0: 0.05, s1: 0.22, life: 1.1 + r() * 0.5 });
      else f.bit({ k: SP.dot, x: px, y, z: pz, vy: 0.6 + r() * 0.7, c: EMO_MAIN[0]!, p: 1.7, s0: 0.07, s1: 0.02, life: 0.7 + r() * 0.5 });
    }
  }

  burst(x: number, z: number, color: number, count: number, y = 0.7): void {
    const e = emoOf(color), f = this.fx, r = f.rnd;
    if (e >= 0) {
      if (count >= 24) { this.impact(x, y, z, e, 1.3); f.mark(DC.shock, x, z, 1.9, EMO_MAIN[e]!, 2, 0.2, 0.5); }
      else this.motes(e, x, y, z, Math.max(3, count >> 1), 0.5);
      return;
    }
    // No emotion: something falls or breaks. Dust, chips and a pale breath.
    f.mark(DC.shock, x, z, 2, WHITE, 0.9, 0.2, 0.55);
    f.mark(DC.scorch, x, z, 1.2, BLACK, 0, 0.55, 5);
    for (let i = 0; i < Math.min(16, count); i++) {
      const a = r() * 6.283, s = 1.5 + r() * 3.4;
      f.bit({ k: SP.shard, x, y: 0.8, z, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: 2 + r() * 4, g: 13, c: C.setScalar(0.12 + r() * 0.14).clone(), p: 1, a: 1, s0: 0.12, s1: 0.06, life: 0.8 + r() * 0.5, rot: r() * 6, vr: (r() - 0.5) * 16 });
      if (i % 2) f.bit({ k: SP.smoke, x, y: 0.5, z, vx: Math.cos(a) * s * 0.7, vz: Math.sin(a) * s * 0.7, vy: 0.7, drag: 2.4, c: SMOKE, p: 0.8, a: 0.5, s0: 0.4, s1: 1.2, life: 1 + r() * 0.6, rot: r() * 6, back: true });
      if (i % 4 === 0) f.bit({ k: SP.dot, x, y: 1, z, vy: 1.6 + r(), vx: (r() - 0.5) * 0.7, vz: (r() - 0.5) * 0.7, c: EMO_MAIN[0]!, p: 1.8, s0: 0.16, s1: 0.03, life: 1.3 });
    }
  }

  private where(id: number): [number, number, number] | null {
    const v = this.last.view;
    if (v) for (let i = 0; i < v.count; i++) if (v.id[i] === id) return [v.x[i]!, 1.1, v.z[i]!];
    return null;
  }

  event(type: string, data: unknown): void {
    const d = data as Record<string, number>, f = this.fx, e = d.emo ?? 0;
    if (type === 'cast') {
      this.mageEmo = e;
      for (const s of this.seen.values()) if (s === this.mageSeen) s.cast = 1;
    } else if (type === 'ring' && d.uneven) {
      // An uneven zone's own ground pulses (the field shader); no circle goes over it.
      f.flash(d.x!, 0.8, d.z!, EMO_MAIN[e]!, 8, d.r! + 4, 0.35);
    } else if (type === 'ring') {
      f.mark(DC.shock, d.x!, d.z!, d.r! * 1.02, EMO_MAIN[e]!, 1.9, 0.4, 0.5);
      f.mark(DC.shock, d.x!, d.z!, d.r! * 0.72, EMO_HOT[e]!, 0.8, 0.1, 0.3);
      f.flash(d.x!, 0.8, d.z!, EMO_MAIN[e]!, 11, d.r! + 4, 0.35);
      if (d.r! < 3) f.mark(DC.scorch, d.x!, d.z!, d.r! * 0.72, EMO_MAIN[e]!, 1.7, 0.6, 5);
    } else if (type === 'swing') {
      const c = d.armed || e ? EMO_MAIN[e]! : C.set(0xdfe6f0).clone();
      f.mark(DC.slash, d.x!, d.z!, d.reach! * 1.06, c, d.armed ? 4.5 : 1.8, 0.25, 0.26, d.yaw!, 0.85, MAGE.staffArc);
      let best: Seen | null = null, bd = 1;
      for (const s of this.seen.values()) { const q = Math.hypot(s.x - d.x!, s.z - d.z!); if (q < bd) { bd = q; best = s; } }
      if (best) best.swing = 1;
      if (d.armed) f.flash(d.x! + Math.sin(d.yaw!) * d.reach! * 0.6, 1, d.z! + Math.cos(d.yaw!) * d.reach! * 0.6, c, 12, 5, 0.2);
    } else if (type === 'spell') {
      const c = EMO_MAIN[data && (data as { id: string }).id === 'statues' ? 3 : (data as { id: string }).id === 'behind' || (data as { id: string }).id === 'chop' ? 2 : 5]!;
      f.mark(DC.shock, d.x!, d.z!, 2, c, 1, 0.15, 0.45);
      f.flash(d.x!, 1, d.z!, c, 12, 7, 0.35);
    } else if (type === 'crash') {
      // A statue hits the floor and the stone comes off it.
      f.mark(DC.shock, d.x!, d.z!, 1.7, WHITE, 1.3, 0.3, 0.45);
      f.mark(DC.scorch, d.x!, d.z!, 1, BLACK, 0, 0.5, 4);
      for (let i = 0; i < 16; i++) {
        const a = f.rnd() * 6.283, s = 1.5 + f.rnd() * 4;
        f.bit({ k: SP.shard, x: d.x!, y: 0.4, z: d.z!, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: 2 + f.rnd() * 4, g: 14, c: C.setScalar(0.3 + f.rnd() * 0.25).clone(), p: 1, a: 1, s0: 0.17, s1: 0.09, life: 0.8 + f.rnd() * 0.5, rot: f.rnd() * 6, vr: (f.rnd() - 0.5) * 16 });
        if (i % 2) f.bit({ k: SP.smoke, x: d.x!, y: 0.3, z: d.z!, vx: Math.cos(a) * s * 0.6, vz: Math.sin(a) * s * 0.6, vy: 0.6, drag: 2.4, c: SMOKE, p: 0.9, a: 0.5, s0: 0.4, s1: 1.1, life: 0.9, rot: f.rnd() * 6, back: true });
      }
    } else if (type === 'echo') {
      f.mark(DC.shock, d.x!, d.z!, 1.5, EMO_MAIN[5]!, 1, 0.1, 0.35);
    } else if (type === 'chain') {
      f.beam([d.x!, 0.95, d.z!], [d.tx!, 0.95, d.tz!], EMO_MAIN[e]!);
      this.impact(d.tx!, 0.95, d.tz!, e, 0.7);
    } else if (type === 'hand' || type === 'steal') {
      const a = this.where(d.from!), b = this.where(d.to!);
      if (a && b) f.beam(a, b, EMO_MAIN[type === 'hand' ? e : 5]!, 0.5, 0.26);
    }
  }
  private mageSeen: Seen | null = null;

  /* -------------------------------------------------------------- frame */
  update(view: RenderView, hud: MageHud | undefined, dt: number, elapsed: number, o: { mageX: number; mageZ: number; viewX: number; viewZ: number; camX: number; camZ: number; aim: Aim }): void {
    this.last.view = view;
    this.n++;
    const f = this.fx, st = this.style, t = elapsed, toon = st.toon;
    f.fx = o.camX; f.fz = o.camZ;
    f.begin(t);
    for (const c of this.crowds) c.crowd.begin();
    let stones = 0;
    const spirit = new Map<number, number>();
    if (hud) for (const q of hud.foes) if (q.family === 'unquiet') spirit.set(q.id, q.emo);
    this.odd.clear();
    this.spot.clear();
    if (hud) for (const q of hud.odd) this.odd.set(q.id, q);

    /* What lies on the ground first: units look up what they stand in. */
    for (let i = 0; i < view.count; i++) {
      const a = view.arch[i]!;
      if (a === MA.field || a === MA.zone) this.drawGround(view, i, dt);
    }
    for (const [id, g] of this.ground) if (g.frame !== this.n) this.ground.delete(id);

    for (let i = 0; i < view.count; i++) {
      const a = view.arch[i]!, x = view.x[i]!, z = view.z[i]!, id = view.id[i]!, bits = view.state[i]!;
      if (a === MA.heart) {
        if (!(bits & UNIT.MARK)) continue;
        const beat = 1 + 0.16 * Math.max(0, Math.sin(t * 7));
        for (let k = 0; k < 5; k++) { E.set(k * 1.3, k * 2.1, k); M4.compose(P.set(x + (hash(k) - 0.5) * 0.22, 0.55 + (hash(k + 9) - 0.5) * 0.2, z + (hash(k + 5) - 0.5) * 0.22), Q.setFromEuler(E), S.setScalar(0.34 * beat)); f.crystal(M4, EMO_MAIN[1]!, 0.9); }
        f.sprite(SP.dot, x, 0.75, z, 1.1 * beat, EMO_MAIN[1]!, 0.9);
        f.light(x, 0.9, z, EMO_MAIN[1]!, 7 * beat, 5, 2);
        this.hpBar(view, i, x, 1.4, z);
      } else if (UNIT_ARCHES.includes(a)) this.drawUnit(view, i, dt, t, spirit.get(id) ?? 0, hud);
      else if (a === MA.stone && this.nameStone) {
        M4.makeRotationY(0.5).setPosition(x, 0, z);
        this.nameStone.setMatrixAt(stones++, M4);
        if (!bits) { f.light(x, 1, z, EMO_MAIN[0]!, 2.4, 4, 0.7); }
      } else if (a === MA.bolt || a === MA.orb || a === MA.weapon) this.drawShot(view, i, t);
      else if (a === MA.wall) this.drawWall(view, i, dt);
      else if (a === MA.slash) this.drawSlash(view, i);
    }
    if (hud) for (const l of hud.links) this.drawLink(l, t);
    if (this.nameStone) { this.nameStone.count = stones; this.nameStone.instanceMatrix.needsUpdate = true; }
    // A shot that is gone has landed.
    for (const [id, s] of this.shots)
      if (s.frame !== this.n) {
        this.shots.delete(id);
        this.impact(s.x + s.dx * 0.1, 0.9, s.z + s.dz * 0.1, s.emo, s.arch === MA.orb ? 1.35 : s.arch === MA.weapon ? 1.2 : s.arch === MA.slash ? 0.4 : 0.75);
      }
    for (const [id, s] of this.seen) if (s.frame !== this.n) this.seen.delete(id);

    /* Aim. */
    if (o.aim.on) {
      f.decal(DC.reticle, o.aim.x, 0.075, o.aim.z, 0.42, WHITE, toon ? 1 : 0.9, 0.5);
      if (o.aim.drop >= 0) {
        this.hint(this.areas.aim(o.mageX, o.mageZ, o.aim.at?.x ?? o.aim.x, o.aim.at?.z ?? o.aim.z, hud?.shapes ?? true, o.aim.at?.px, o.aim.at?.pz), o.aim.drop, dt);
      }
    }

    /* Candles. */
    const flame = C.set(st.flame.color), k = st.flame.power;
    const fl = flame.clone();
    for (let i = 0; i < this.shapes.candles.length; i++) {
      const c = this.shapes.candles[i]!, flick = 0.86 + 0.14 * Math.sin(t * 11 + i * 2.1) * Math.sin(t * 7.3 + i);
      f.sprite(SP.flame, c.x, c.y + 0.055, c.z, 0.085, fl, (toon ? 1 : 2.6) * Math.max(0.45, k) * flick, toon ? 1 : 0, 0, hash(i));
      if (!toon) f.sprite(SP.dot, c.x, c.y + 0.05, c.z, 0.4, fl, 0.16 * k * flick);
      if (c.big && k > 0.2) { f.decal(DC.pool, c.x, 0.045, c.z, 1.5, fl, 0.05 * k * flick, 0); f.light(c.x, c.y + 0.45, c.z, fl, (st.id === 'crypt' ? 7.5 : 4.6) * k * flick, 8, 0.6); }
    }
    f.update(dt);
    f.end();
    for (const c of this.crowds) c.crowd.end();
    this.arena.update(o.viewX, o.viewZ, dt);
    this.sun.target.position.set(o.camX, 0, o.camZ);
    this.sun.position.set(o.camX + st.sun.at[0] * 1.6, st.sun.at[1] * 1.6, o.camZ + st.sun.at[2] * 1.6);
  }

  private hpBar(v: RenderView, i: number, x: number, y: number, z: number, size = 0.46): void {
    const hp = v.hp[i]!, max = v.maxHp[i]!;
    if (max <= 0 || hp >= max || hp <= 0) return;
    this.fx.sprite(SP.bar, x, y, z, size, HP[v.team[i]!]!, 1, 0.9, 0, hp / max);
  }

  private drawUnit(v: RenderView, i: number, dt: number, t: number, emo: number, hud: MageHud | undefined): void {
    const f = this.fx, a = v.arch[i]!, x = v.x[i]!, z = v.z[i]!, id = v.id[i]!, bits = v.state[i]!, team = v.team[i]!, r = f.rnd;
    let s = this.seen.get(id);
    if (!s) this.seen.set(id, (s = { x, z, walk: 0, swing: 0, cast: 0, flash: 0, hitAt: -9, yaw: v.yaw[i]!, frame: 0 }));
    const sp = dt > 0 ? Math.hypot(x - s.x, z - s.z) / dt : 0;
    s.walk += (Math.min(1, sp / 2.4) - s.walk) * Math.min(1, dt * 12);
    s.swing = Math.max(0, s.swing - dt * 4); s.cast = Math.max(0, s.cast - dt * 3.2);
    // Once a hit: a body bitten every tick must not stay white.
    s.flash = Math.max(0, s.flash - dt * 7);
    if (bits & UNIT.HIT && t - s.hitAt > 0.4) { s.flash = 1; s.hitAt = t; }
    s.x = x; s.z = z; s.frame = this.n;
    let dy = v.yaw[i]! - s.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    s.yaw += dy * Math.min(1, dt * 14);
    if (a === MA.mage) this.mageSeen = s;
    const odd = this.odd.get(id), stone = !!odd && odd.stone > 0 && !odd.goose, goose = !!odd?.goose;
    const own = this.crowds.find((c) => c.archs.includes(a))!;
    const crowd = goose ? { ...own, crowd: this.geese } : a === MA.mage && hud?.six.on && hud.six.weapon === 'sword' ? { ...own, crowd: this.swordMage } : own;
    const scale = (a === MA.boss ? 1.5 : 1) * (odd?.small ? 0.5 : 1) * (goose ? 1.25 : 1);
    this.spot.set(id, [x, 0.55 + crowd.crowd.kit.height * scale * 0.25, z]);
    if (odd?.unseen) {
      // Unseen: no body. You still see where you are, by your eyes and a little smoke.
      const ex = Math.sin(s.yaw), ez = Math.cos(s.yaw);
      for (const k of [-1, 1]) f.sprite(SP.dot, x + ex * 0.15 + ez * 0.05 * k, 1.56, z + ez * 0.15 - ex * 0.05 * k, 0.07, EMO_HOT[2]!, 3);
      if (r() < dt * 26) this.motes(2, x, 0.3 + r(), z, 1, 0.4);
      f.decal(DC.unit, x, 0.055, z, 0.64, TEAM_C[team]!, 0.8 + 0.3 * Math.sin(t * 6), 0.4, 0, 2);
      f.light(x, 1, z, EMO_MAIN[2]!, 3, 4, 2);
      return;
    }
    const isSpirit = !goose && !stone && (a === MA.spirit || a === MA.dummy);
    const main = EMO_MAIN[emo]!;
    const tint = isSpirit ? C.copy(main).lerp(WHITE, 0.35).clone() : null;
    const gemC = a === MA.caster ? EMO_MAIN[2]! : a === MA.mage ? EMO_MAIN[this.mageEmo]! : EMO_MAIN[0]!;
    const eye = isSpirit ? EMO_HOT[emo]! : a === MA.mage || a === MA.ally ? EMO_HOT[0]! : a === MA.beast ? (bits & UNIT.MARK ? EMBER : GOLD) : EMBER;
    if (bits & UNIT.DODGING) {
      // Dodging leaves a wake instead of a body.
      f.bit({ k: SP.smoke, x, y: 0.9, z, c: EMO_MAIN[this.mageEmo]!, p: 0.5, a: 0.12, s0: 0.6, s1: 0.2, life: 0.3, rot: r() * 6 });
      f.bit({ k: SP.dot, x: x + (r() - 0.5) * 0.5, y: 0.3 + r() * 1.3, z: z + (r() - 0.5) * 0.5, c: EMO_MAIN[this.mageEmo]!, p: 2, s0: 0.1, s1: 0.02, life: 0.45 });
    }
    if (stone) {
      // Held in the middle of whatever it was doing; tipped, it goes over on its side.
      const q = odd.tip, over = q * q * 1.5;
      crowd.crowd.add(x, 0, z, s.yaw, scale, { t: hash(id) * 9, walk: 0.35, swing: 0.45, cast: 0, seed: hash(id) }, -1, null, undefined, q > 0 ? { yaw: odd.tipYaw, a: over } : undefined);
      f.decal(DC.shadow, x, 0.04, z, 0.85, BLACK, 0, 0.7);
      f.decal(DC.unit, x, 0.055, z, 0.66, EMO_MAIN[3]!, 0.9, 0.4, 0, 3);
      if (r() < dt * 5) this.motes(3, x, 0.8, z, 1, 0.4);
      if (q > 0) f.bit({ k: SP.smoke, x, y: 0.15, z, vy: 0.4, c: SMOKE, p: 0.7, a: 0.35, s0: 0.25, s1: 0.7, life: 0.5, rot: r() * 6, back: true });
      this.hpBar(v, i, x, (crowd.crowd.kit.height + 0.22) * scale, z);
      return;
    }
    crowd.crowd.add(x, 0, z, s.yaw, scale, { t, walk: s.walk, swing: s.swing, cast: s.cast, seed: hash(id) }, Math.min(1, s.flash) * 0.6, goose ? null : tint, (g, gx, gy, gz) => {
      if (g.kind === 'eye') f.sprite(SP.dot, gx, gy, gz, g.r * 3.1 * scale, eye, this.style.toon ? 1.6 : 4);
      else if (g.kind === 'gem') {
        const k = (1 + s!.cast * 1.6) * (crowd.crowd === this.swordMage ? 0.45 : 1);
        f.sprite(SP.dot, gx, gy, gz, 0.13 * k, EMO_HOT[0]!.clone().lerp(gemC, 0.35), 5); f.sprite(SP.dot, gx, gy, gz, (this.style.toon ? 0.26 : 0.4) * k, gemC, (this.style.toon ? 0.35 : 0.6) * k);
        f.light(gx, gy, gz, gemC, (a === MA.mage ? 5 : 3.4) * k, 5.5, a === MA.mage ? 3 : 1.2);
      } else { f.sprite(SP.flame, gx, gy, gz, 0.1, LAMP, 2.6, 0, 0, 0.3); f.sprite(SP.dot, gx, gy, gz, 0.42, LAMP, 0.5); f.light(gx, gy, gz, LAMP, 4, 5, 1.4); }
    });
    const rad = (a === MA.boss ? 1.05 : a === MA.beast ? 0.72 : 0.6) * (odd?.small ? 0.6 : 1);
    if (goose && s.swing > 0.8) f.bit({ k: SP.leaf, x, y: 0.7, z, vx: (r() - 0.5) * 3, vz: (r() - 0.5) * 3, vy: 1.5 + r() * 1.5, g: 3, drag: 2, c: WHITE, p: 0.9, a: 0.95, s0: 0.12, s1: 0.08, life: 0.9, rot: r() * 6, vr: 6 * (r() - 0.5) });
    f.decal(DC.shadow, x, 0.04, z, rad * 1.35, BLACK, 0, isSpirit ? 0.35 : 0.62);
    f.decal(DC.unit, x, 0.055, z, rad * 1.06, TEAM_C[team]!, a === MA.mage ? 1.5 : 0.95, a === MA.mage ? 0.8 : 0.5, 0, team);
    const extra = (k: number, c: THREE.Color, p = 0.9) => f.decal(DC.unit, x, 0.06, z, rad * (1.06 + k), c, p, 0.3, 0, 2);
    if (bits & UNIT.MARK) { if (a === MA.beast) { if (r() < dt * 14) this.motes(1, x, 0.8, z, 1, 0.4); extra(0.22, EMO_MAIN[1]!); } else extra(0.22, WHITE); }
    if (bits & UNIT.SHIELD) { f.sprite(SP.ring, x, 1, z, 1.12 * scale, GOLD, 0.42 + 0.1 * Math.sin(t * 4), 0, 0, 0.8); extra(0.3, GOLD, 0.7); }
    if (bits & UNIT.SLOWED && r() < dt * 16) this.motes(3, x, 0.6, z, 1, 0.45);
    if (bits & UNIT.FLEEING && r() < dt * 14) this.motes(2, x, 1.2, z, 1, 0.35);
    if (isSpirit) { f.sprite(SP.dot, x, 1.25, z, 1.25, main, 0.22); f.light(x, 1.2, z, main, 3.2, 4.5, 0.9); if (r() < dt * 6) this.motes(emo, x, 0.8, z, 1, 0.4); }
    if (bits & UNIT.ARMED) this.blade(x, z, s.yaw, a === MA.mage ? (hud?.arm?.emo ?? 0) : (hud?.allyArm?.emo ?? 0), s.swing, t);
    this.hpBar(v, i, x, (crowd.crowd.kit.height + 0.22) * scale, z, odd?.small ? 0.26 : 0.46);
  }

  /** The Arm weapon: a blade of the field it was drawn from, held ready beside its owner. */
  private blade(x: number, z: number, yaw: number, emo: number, swing: number, t: number): void {
    const f = this.fx, c = EMO_MAIN[emo]!, a = yaw - 0.75 + swing * 2.2;
    const hx = x + Math.sin(a) * 0.55, hz = z + Math.cos(a) * 0.55;
    E.set(1.05 + swing * 0.4, a, 0, 'YXZ');
    M4.compose(P.set(hx, 0.95, hz), Q.setFromEuler(E), S.set(0.2, 1.35, 0.075));
    f.crystal(M4, c, 1.5);
    E.set(1.05 + swing * 0.4, a, 1.57, 'YXZ');
    M4.compose(P.set(hx - Math.cos(a) * 0.17, 0.95, hz + Math.sin(a) * 0.17), Q.setFromEuler(E), S.set(0.1, 0.34, 0.1));
    f.crystal(M4, c, 0.8);
    f.sprite(SP.dot, hx + Math.sin(a) * 0.55, 1.25, hz + Math.cos(a) * 0.55, 0.9, c, 0.42 + 0.08 * Math.sin(t * 9));
    f.light(hx, 1.2, hz, c, 6, 5, 1.6);
    if (f.rnd() < 0.25) this.motes(emo, hx + Math.sin(a) * 0.6, 1.2, hz + Math.cos(a) * 0.6, 1, 0.3);
  }

  /** Links: a live thread from each to the next. */
  private drawLink(ids: readonly number[], t: number): void {
    const f = this.fx, at = ids.map((id) => this.spot.get(id)).filter((p) => !!p) as [number, number, number][];
    const n = at.length > 2 ? at.length : at.length - 1;
    for (let k = 0; k < n; k++) {
      const a = at[k]!, b = at[(k + 1) % at.length]!, on = 0.75 + 0.25 * Math.sin(t * 5 + k * 2);
      f.sprite(SP.beam, a[0], a[1], a[2], 0.3, EMO_MAIN[5]!, 1.7 * on, 0, 0, k * 0.37 + 0.1, b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      f.sprite(SP.beam, a[0], a[1], a[2], 0.2, EMO_MAIN[3]!, 2.2 * on, 0, 0, k * 0.61 + 0.3, b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    for (const a of at) { f.sprite(SP.ring, a[0], a[1], a[2], 0.42, EMO_MAIN[5]!, 1.3, 0, 0, 0.6); f.decal(DC.unit, a[0], 0.062, a[2], 0.86, EMO_MAIN[5]!, 1.1, 0.3, 0, 2); }
  }

  /** The sword's cut in flight: a wide crescent, thin at its ends, bowed ahead in the middle. */
  private drawSlash(v: RenderView, i: number): void {
    const f = this.fx, r = f.rnd, x = v.x[i]!, z = v.z[i]!, id = v.id[i]!, emo = v.state[i]! & 0x0f, land = v.state[i]! >> 4, y = 0.85;
    let s = this.shots.get(id);
    const dx = Math.sin(v.yaw[i]!), dz = Math.cos(v.yaw[i]!);
    if (!s) this.shots.set(id, (s = { x, z, arch: MA.slash, emo, team: v.team[i]!, dx, dz, frame: 0, trail: 0 }));
    if (s.emo !== emo) { s.emo = emo; f.mark(DC.shock, x, z, 1.4, EMO_MAIN[emo]!, 2, 0.1, 0.35); }
    s.frame = this.n; s.x = x; s.z = z;
    const main = EMO_MAIN[land || emo]!, inner = EMO_MAIN[emo]!, hot = EMO_HOT[emo]!, half = MAGE.six.slash.half, N = 14, e = this.style.toon ? 0.8 : 1;
    const at = (u: number): [number, number] => { const w = u * half, b = 0.55 * (1 - u * u) - 0.35; return [x + dz * w + dx * b, z - dx * w + dz * b]; };
    for (let k = 0; k < N; k++) {
      const u0 = (k / N) * 2 - 1, u1 = ((k + 1.6) / N) * 2 - 1, [ax, az] = at(u0), [bx, bz] = at(Math.min(1, u1)), thick = 1 - ((u0 + 1 / N) * (u0 + 1 / N)) * 0.85;
      f.sprite(SP.beam, ax, y, az, 0.34 * thick, main, 2.6 * e, 0, 0, 0.5, bx - ax, 0, bz - az);
      f.sprite(SP.spark, ax, y, az, 0.13 * thick, hot, 5 * e, 0, 0, 0, bx - ax, 0, bz - az);
      f.sprite(SP.beam, ax - dx * 0.28, y - 0.06, az - dz * 0.28, 0.42 * thick, inner, 0.9 * e, 0, 0, 0.2, bx - ax, 0, bz - az);
      if (r() < 0.5) f.bit({ k: SP.dot, x: ax, y: y + (r() - 0.5) * 0.2, z: az, vx: dx * 1.5, vz: dz * 1.5, vy: r() * 0.5, c: main, p: 2, s0: 0.12, s1: 0.02, life: 0.2 + r() * 0.25 });
    }
    f.decal(DC.pool, x, 0.05, z, 2.1, main, 0.6, 0);
    f.light(x, y, z, main, 15, 6, 2.4);
  }

  private drawShot(v: RenderView, i: number, t: number): void {
    const f = this.fx, r = f.rnd, a = v.arch[i]!, x = v.x[i]!, z = v.z[i]!, id = v.id[i]!, emo = v.state[i]! & 0x0f, team = v.team[i]!, y = 0.95;
    let s = this.shots.get(id);
    if (!s) {
      this.shots.set(id, (s = { x, z, arch: a, emo, team, dx: Math.sin(v.yaw[i]!), dz: Math.cos(v.yaw[i]!), frame: 0, trail: 0 }));
      f.bit({ k: SP.glint, x, y, z, c: EMO_HOT[emo]!, p: 3, s0: 0.2, s1: 0.8, life: 0.12 });
      f.flash(x, y, z, EMO_MAIN[emo]!, 9, 4, 0.15);
    }
    const L = Math.hypot(x - s.x, z - s.z);
    if (L > 1e-4) { s.dx = (x - s.x) / L; s.dz = (z - s.z) / L; }
    // Crossing a field changes what it carries: it lights up as it does.
    if (s.emo !== emo) { s.emo = emo; f.bit({ k: SP.glint, x, y, z, c: EMO_HOT[emo]!, p: 4, s0: 0.3, s1: 1.1, life: 0.16 }); f.mark(DC.shock, x, z, 0.9, EMO_MAIN[emo]!, 2, 0.1, 0.35); this.motes(emo, x, y, z, 6, 0.4); }
    s.frame = this.n;
    const main = EMO_MAIN[emo]!, hot = EMO_HOT[emo]!;
    s.trail += L;
    const px = s.x, pz = s.z;
    while (s.trail > 0.2) {
      s.trail -= 0.2;
      const u = r(), qx = px + (x - px) * u, qz = pz + (z - pz) * u, j = a === MA.orb ? 0.22 : 0.09;
      f.bit({ k: SP.dot, x: qx + (r() - 0.5) * j, y: y + (r() - 0.5) * j, z: qz + (r() - 0.5) * j, vx: (r() - 0.5) * 0.5, vz: (r() - 0.5) * 0.5, vy: r() * 0.4, c: main, p: 2.1, s0: a === MA.orb ? 0.26 : 0.15, s1: 0.02, life: 0.22 + r() * 0.3 });
      if (r() < 0.3) this.motes(emo, qx, y - 0.1, qz, 1, 0.12);
    }
    s.x = x; s.z = z;
    const e = this.style.toon ? 0.75 : 1;
    if (a === MA.bolt) {
      const l = 1.25;
      f.sprite(SP.spark, x + s.dx * 0.28, y, z + s.dz * 0.28, 0.24, main, 4 * e, 0, 0, 0, -s.dx * l, 0, -s.dz * l);
      f.sprite(SP.spark, x + s.dx * 0.26, y, z + s.dz * 0.26, 0.1, hot, 7 * e, 0, 0, 0, -s.dx * l * 0.55, 0, -s.dz * l * 0.55);
      f.sprite(SP.dot, x, y, z, 0.62, main, 1.1);
      f.light(x, y, z, main, 11, 5, 2);
    } else if (a === MA.orb) {
      const pulse = 1 + 0.07 * Math.sin(t * 17 + id);
      f.sprite(SP.dot, x, y, z, 1.25 * pulse, main, 1.4);
      f.sprite(SP.dot, x, y, z, 0.5 * pulse, hot, 5.5 * e);
      f.sprite(SP.ring, x, y, z, 0.47 * pulse, main, 2.4 * e, 0, 0, 0.55);
      for (let k = 0; k < 3; k++) { const q = t * 7 + (k * 6.283) / 3, h = Math.sin(t * 5 + k * 2) * 0.3; f.sprite(SP.dot, x + Math.cos(q) * 0.48, y + h, z + Math.sin(q) * 0.48, 0.14, hot, 4 * e); }
      f.light(x, y, z, main, 17, 6.5, 2.4);
    } else {
      E.set(1.57, t * 14, 0, 'YXZ');
      M4.compose(P.set(x, y, z), Q.setFromEuler(E), S.set(0.22, 1.2, 0.09));
      f.crystal(M4, main, 1.6);
      f.sprite(SP.dot, x, y, z, 1.1, main, 0.8);
      f.light(x, y, z, main, 10, 5.5, 2);
    }
    f.decal(DC.pool, x, 0.05, z, a === MA.orb ? 1.5 : 1, main, 0.5, 0);
    // Whose it is: a thorn-shaped tick under theirs.
    if (team !== TEAM.players) f.decal(DC.unit, x, 0.06, z, 0.34, TEAM_C[team]!, 1.6, 0.4, 0, team);
  }

  private drawGround(v: RenderView, i: number, dt: number): void {
    const f = this.fx, r = f.rnd, a = v.arch[i]!, x = v.x[i]!, z = v.z[i]!, id = v.id[i]!, st = v.state[i]!, team = v.team[i]!, emo = st & 0x0f;
    const zone = a === MA.zone, puddle = zone && (st & 0x80) !== 0;
    const grave = !zone && team === TEAM.neutral && v.maxHp[i]! <= 1;
    const R = groundRadius(v, i);
    const d = this.areas.get(v, i), age = viewAge(v, i);
    let g = this.ground.get(id);
    if (!g) {
      this.ground.set(id, (g = { emo, x, z, r: R, age: grave ? 9 : 0, frame: 0, spots: [] }));
      if (!grave) { if (!d) f.mark(DC.shock, x, z, R * 1.05, EMO_MAIN[emo]!, 2.4, 0.2, 0.45); f.flash(x, 0.8, z, EMO_MAIN[emo]!, 16, R + 3.5, 0.4); this.motes(emo, x, 0.2, z, 14, R * (d ? 0.5 : 0.9)); }
    }
    g.age += dt; g.frame = this.n;
    const left = v.hp[i]!;
    const fade = grave ? 1 : Math.min(1, left / (zone ? 0.5 : 0.9));
    f.field(x, z, R, emo, team, fade, hash(id), zone && !puddle ? 1 : 0, d && !grave ? age : g.age, d, d ? shapeCut(d.shape, age) : 0);
    // An Echo chamber rings, again and again, from its middle.
    if (!zone && st & FIELD.ECHO && this.n % 40 === 0) { const ex = d ? d.cx : x, ez = d ? d.cz : z; f.mark(DC.shock, ex, ez, R * 0.95, EMO_MAIN[5]!, 0.28, 0, 1.3); }
    const area = (R * R) / 4, n = dt * area * fade;
    const at = (): [number, number] => { if (d) return spotIn(d, age, r); const q = r() * 6.283, w = Math.sqrt(r()) * R * 0.92; return [x + Math.cos(q) * w, z + Math.sin(q) * w]; };
    const few = (rate: number) => { const q = rate * n; return Math.floor(q) + (r() < q % 1 ? 1 : 0); };
    if (emo === 1) {
      for (let k = few(15); k > 0; k--) { const [px, pz] = at(); this.motes(1, px, 0.08, pz, 1, 0.05); }
      for (let k = few(9); k > 0; k--) { const [px, pz] = at(); f.bit({ k: SP.flame, x: px, y: 0.24, z: pz, vy: 0.25, c: EMO_MAIN[1]!, p: 1.7, s0: 0.12 + r() * 0.08, s1: 0.34 + r() * 0.16, life: 0.45 + r() * 0.3 }); }
    } else if (emo === 2) {
      for (let k = few(11); k > 0; k--) { const q = r() * 6.283, [px, pz] = d ? at() : [x + Math.cos(q) * R * 0.95, z + Math.sin(q) * R * 0.95]; f.bit({ k: SP.smoke, x: px, y: 0.12, z: pz, vy: 0.22 + r() * 0.35, c: C.copy(EMO_DEEP[2]!).lerp(EMO_MAIN[2]!, 0.16).clone(), p: 1.1, a: 0.42, s0: 0.25, s1: 0.6, life: 1.7, rot: r() * 6, tx: x, tz: z, spin: d ? 0 : 1.5, pull: d ? 0 : 0.75, back: true }); }
    } else if (emo === 3) for (let k = few(34); k > 0; k--) { const [px, pz] = at(); this.motes(3, px, 0.1, pz, 1, 0.05); }
    else if (emo === 4) {
      for (let k = few(9); k > 0; k--) { const [px, pz] = at(); this.motes(4, px, 0.12, pz, 1, 0.05); }
      // Shafts of light standing in it.
      for (let k = 0; k < 5; k++) { const q = k * 1.257 + g.age * 0.12, w = R * (0.35 + 0.4 * hash(k + id)), [sx, sz] = d ? (g.spots[k] ??= spotIn(d, 1e3, r)) : [x + Math.cos(q) * w, z + Math.sin(q) * w]; f.sprite(SP.drop, sx, 0.02, sz, 0.3, GOLD, (0.13 + 0.05 * Math.sin(g.age * 1.6 + k * 2)) * fade, 0, 0, 0, 0, 2.1 + hash(k) * 0.7, 0); }
    } else if (emo === 5) for (let k = few(9); k > 0; k--) { const [px, pz] = at(); this.motes(5, px, 0.1, pz, 1, 0.05); }
    else if (emo === 6) for (let k = few(4); k > 0; k--) { const [px, pz] = at(); this.motes(6, px, 0.15, pz, 1, 0.05); }
    else for (let k = few(12); k > 0; k--) { const [px, pz] = at(); this.motes(0, px, 0.1, pz, 1, 0.05); }
    // Whose it is, in its own colour: bright wisps rise from yours, dark smoke from theirs.
    if (team === TEAM.players) for (let k = few(5); k > 0; k--) { const [px, pz] = at(); f.bit({ k: SP.dot, x: px, y: 0.1, z: pz, vy: 0.35 + r() * 0.5, vx: (r() - 0.5) * 0.4, vz: (r() - 0.5) * 0.4, c: EMO_HOT[emo]!, p: 2.2, s0: 0.09, s1: 0.03, life: 1 + r() * 0.8 }); }
    else if (team !== TEAM.neutral) for (let k = few(5); k > 0; k--) { const [px, pz] = at(); f.bit({ k: SP.smoke, x: px, y: 0.15, z: pz, vy: 0.3 + r() * 0.4, vx: (r() - 0.5) * 0.3, vz: (r() - 0.5) * 0.3, c: C.copy(EMO_DEEP[emo]!).multiplyScalar(0.35).clone(), p: 1, a: 0.5, s0: 0.2, s1: 0.6, life: 1.4 + r() * 0.6, rot: r() * 6, back: true }); }
    // It is lit from the middle of its ground, on the way there while it spreads.
    const go = d ? shapeGrown(age) : 0, lx = d ? x + (d.cx - x) * go : x, lz = d ? z + (d.cz - z) * go : z;
    f.light(lx, 0.9, lz, EMO_MAIN[emo]!, (emo === 2 || emo === 4 ? 2 : 3) * (team === TEAM.enemies ? 0.5 : 1) * fade * Math.min(1, area), R + 3.2, 1.1);
  }

  /**
   * A drop held: something stirs where it will start, and drifts the way it is
   * pushed. Where it ends up is not yours to know.
   */
  private hint(at: { x: number; z: number; yaw: number; push: number }, emo: number, dt: number): void {
    const f = this.fx, r = f.rnd, c = EMO_MAIN[emo]!, beat = 0.8 + 0.2 * Math.sin(this.n * 0.13);
    f.decal(DC.pool, at.x, 0.05, at.z, 1.1, c, 0.7 * beat, 0);
    f.light(at.x, 0.6, at.z, c, 4 * beat, 3.5, 1.5);
    const n = dt * (26 + 44 * at.push);
    for (let k = Math.floor(n) + (r() < n % 1 ? 1 : 0); k > 0; k--) {
      const q = r() * 6.283, w = Math.sqrt(r()) * 0.45, x = at.x + Math.cos(q) * w, z = at.z + Math.sin(q) * w;
      const h = at.push > 0 ? at.yaw + (r() + r() - 1) * 0.6 : q, v = at.push > 0 ? (1.2 + 5 * at.push) * (0.5 + 0.7 * r()) : 0.5 + r() * 0.7;
      f.bit({ k: SP.dot, x, y: 0.1 + r() * 0.15, z, vx: Math.sin(h) * v, vz: Math.cos(h) * v, vy: 0.15 + r() * 0.4, drag: 1.6, c: r() < 0.3 ? EMO_HOT[emo]! : c, p: 2.4, s0: 0.1, s1: 0.02, st: at.push > 0 ? 0.05 : 0, life: 0.5 + r() * 0.6 });
    }
  }

  /** A wall spell: a row of standing shards, each emotion's own cut. */
  private drawWall(v: RenderView, i: number, dt: number): void {
    const f = this.fx, r = f.rnd, x = v.x[i]!, z = v.z[i]!, id = v.id[i]!, emo = v.state[i]! & 0x0f, team = v.team[i]!, yaw = v.yaw[i]!;
    const left = v.hp[i]!, age = v.maxHp[i]! - left, main = EMO_MAIN[emo]!;
    // The wall runs along its own local z.
    const lx = Math.sin(yaw), lz = Math.cos(yaw);
    const n = emo === 6 ? 7 : emo === 2 || emo === 5 ? 13 : 11, H = emo === 2 ? 1.75 : emo === 4 ? 1.9 : emo === 6 ? 1.3 : emo === 1 ? 1.25 : 1.5;
    for (let k = 0; k < n; k++) {
      const u = (k + 0.5) / n - 0.5, h1 = hash(id * 3.1 + k), h2 = hash(id + k * 7.7), d = u * (MAGE.wallLength - 0.3), side = (h2 - 0.5) * (emo === 6 || emo === 4 ? 0.06 : 0.3);
      const rise = Math.max(0, Math.min(1, (age - Math.abs(u) * 0.16) / 0.16)), over = rise < 1 ? rise * (1.6 - 0.6 * rise) : 1, sink = Math.min(1, left / 0.4);
      const g = over * sink;
      if (g <= 0.02) continue;
      const lean = emo === 6 || emo === 4 ? 0 : (h1 - 0.5) * (emo === 5 ? 1.1 : emo === 2 ? 0.75 : 0.5);
      const w = (MAGE.wallLength / n) * (emo === 2 ? 0.75 : emo === 5 ? 0.8 : 1.12), hh = H * (emo === 6 ? 1 : 0.62 + 0.5 * h2);
      E.set((h2 - 0.5) * (emo === 6 || emo === 4 ? 0 : 0.35) + lean, yaw, 0, 'YXZ');
      M4.compose(P.set(x + lx * d + lz * side, -0.05 - (1 - g) * 0.3, z + lz * d - lx * side), Q.setFromEuler(E), S.set(w, hh * g, w * (0.8 + 0.4 * h1)));
      f.crystal(M4, main, emo === 2 ? 0.5 : 0.85, Math.max(0, 0.5 - age * 3));
    }
    for (let k = 0; k < 3; k++) { const d = (k - 1) * MAGE.wallLength * 0.34; f.decal(DC.shadow, x + lx * d, 0.035, z + lz * d, 1.1, BLACK, 0, 0.5); f.decal(DC.pool, x + lx * d, 0.05, z + lz * d, 1.7, main, 0.5, 0); f.sprite(SP.dot, x + lx * d, 0.6, z + lz * d, 1.3, main, 0.12); }
    // Whose wall: a mark at each end.
    for (const e of [-1, 1]) f.decal(DC.unit, x + (lx * e * MAGE.wallLength) / 2, 0.06, z + (lz * e * MAGE.wallLength) / 2, 0.4, TEAM_C[team]!, 1.6, 0.6, 0, team);
    const q = dt * (emo === 1 ? 26 : 13);
    for (let k = Math.floor(q) + (r() < q % 1 ? 1 : 0); k > 0; k--) { const d = (r() - 0.5) * MAGE.wallLength; this.motes(emo, x + lx * d, 0.3 + r() * 0.8, z + lz * d, 1, 0.15); if (emo === 1) f.bit({ k: SP.flame, x: x + lx * d, y: 0.7, z: z + lz * d, vy: 0.9, c: main, p: 2, s0: 0.3, s1: 0.5, life: 0.5 }); }
    f.light(x + lx, 1.1, z + lz, main, 9 * Math.min(1, left), 5.5, 1.3);
    f.light(x - lx, 1.1, z - lz, main, 9 * Math.min(1, left), 5.5, 1.3);
  }
}

function withFlash(g: THREE.BufferGeometry, max: number): THREE.BufferGeometry {
  const q = new THREE.BufferGeometry();
  q.index = g.index;
  for (const k of Object.keys(g.attributes)) q.setAttribute(k, g.attributes[k]!);
  q.setAttribute('iFlash', new THREE.InstancedBufferAttribute(new Float32Array(max), 1));
  return q;
}
