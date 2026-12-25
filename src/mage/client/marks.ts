/**
 * The mage test's ground marks, all placeholders in stock materials: field
 * discs (emotion colour) with rings (team colour), zones, rings under the
 * units, short-lived fx (bursts' rings, swing arcs, chains), the aim
 * reticle and the field-drop range. Instanced: a handful of draw calls.
 */
import * as THREE from 'three';
import type { RenderView } from 'gravemind/core';
import type { MageHud } from '../sim/game.js';
import { gooseGeometry } from './figures.js';
import { shapeCut, trace, viewAge, type DrawnShape, type DropAim, type FieldShapes } from './shapes.js';
import { EMOTION_COLOR, MA, MAGE, TEAM, TEAM_COLOR, UNIT, UNIT_ARCHES } from '../sim/config.js';

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const tmpC = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

function flat(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function additive(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
}

/** An instanced flat shape, written from scratch every frame. */
class Layer {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  constructor(geo: THREE.BufferGeometry, max: number, order: number) {
    this.mesh = new THREE.InstancedMesh(geo, additive(), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, tmpC.set(0));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.count = 0;
  }
  begin(): void {
    this.n = 0;
  }
  add(x: number, y: number, z: number, scale: number, color: number, strength: number, yaw = 0): void {
    if (this.n >= this.mesh.instanceMatrix.count || strength <= 0.001) return;
    tmpQ.setFromAxisAngle(UP, yaw);
    tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS.set(scale, 1, scale));
    this.mesh.setMatrixAt(this.n, tmpM);
    this.mesh.setColorAt(this.n, tmpC.set(color).multiplyScalar(strength));
    this.n++;
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

interface Fx {
  kind: 'ring' | 'arc';
  x: number;
  z: number;
  r: number;
  yaw: number;
  color: number;
  t: number;
  life: number;
}

/** Traced ground: filled shapes and their outlines, rebuilt every frame in one mesh. */
class Ground {
  readonly mesh: THREE.Mesh;
  private readonly pos = new Float32Array(60000 * 3);
  private readonly col = new Float32Array(60000 * 3);
  private n = 0;
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const m = additive();
    m.vertexColors = true;
    m.side = THREE.DoubleSide;
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }
  begin(): void {
    this.n = 0;
  }
  private put(x: number, y: number, z: number): void {
    if (this.n >= this.pos.length) return;
    this.pos[this.n] = x;
    this.pos[this.n + 1] = y;
    this.pos[this.n + 2] = z;
    this.col[this.n] = tmpC.r;
    this.col[this.n + 1] = tmpC.g;
    this.col[this.n + 2] = tmpC.b;
    this.n += 3;
  }
  fill(d: DrawnShape, cut: number, y: number, color: number, strength: number): void {
    const t = trace(d, cut);
    tmpC.set(color).multiplyScalar(strength);
    for (let i = 0; i < t.triN; i += 2) this.put(t.tris[i]!, y, t.tris[i + 1]!);
  }
  end(): void {
    const g = this.mesh.geometry;
    g.setDrawRange(0, this.n / 3);
    this.mesh.visible = this.n > 0;
    for (const k of ['position', 'color'] as const) {
      const a = g.attributes[k] as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n);
      a.needsUpdate = true;
    }
  }
}

export class Marks {
  private readonly ground = new Ground();
  readonly root = new THREE.Group();
  private readonly discs = new Layer(flat(new THREE.CircleGeometry(1, 48)), 48, 1);
  private readonly rings = new Layer(flat(new THREE.RingGeometry(0.92, 1, 64)), 128, 2);
  private readonly arcs: Layer;
  private readonly chains: THREE.LineSegments;
  private readonly chainPos: Float32Array;
  private readonly chainCol: Float32Array;
  private readonly geese = new THREE.InstancedMesh(gooseGeometry(), new THREE.MeshStandardMaterial({ color: 0xf4f1e6, roughness: 0.8 }), 24);
  private readonly fx: Fx[] = [];
  private readonly lines: { ax: number; az: number; bx: number; bz: number; color: number; t: number; once?: boolean }[] = [];
  /** The aim reticle and the preview of where a field would drop. */
  aim: { x: number; z: number; on: boolean; drop: number; at?: DropAim } = { x: 0, z: 0, on: false, drop: -1 };

  constructor(private readonly areas: FieldShapes) {
    // A swing's arc (centred on +Z after flat(), so yaw turns it to the swing's heading): the staff's arc wide, from 0.4 to 1 of the reach (scaled per swing).
    const arc = flat(new THREE.RingGeometry(0.4, 1, 24, 1, -Math.PI / 2 - MAGE.staffArc, MAGE.staffArc * 2));
    this.arcs = new Layer(arc, 16, 3);
    const max = 32;
    this.chainPos = new Float32Array(max * 6);
    this.chainCol = new Float32Array(max * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.chainPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.chainCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.chains = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.chains.frustumCulled = false;
    this.chains.renderOrder = 4;
    this.root.add(this.ground.mesh, this.discs.mesh, this.rings.mesh, this.arcs.mesh, this.chains, this.geese);
    this.geese.frustumCulled = false;
    this.geese.count = 0;
  }

  /** A field's ground with no line round it: only its own colour, thinning out over its last half metre; an enemy's is dark. */
  private soft(d: DrawnShape, cut: number, color: number, theirs: boolean, strength: number): void {
    const c = theirs ? ((color >> 1) & 0x7f7f7f) - ((color >> 3) & 0x1f1f1f) : color;
    const k = theirs ? 3.2 : 1;
    this.ground.fill(d, cut * 1.06, 0.03, c, 0.06 * strength * k);
    this.ground.fill(d, cut, 0.031, c, 0.07 * strength * k);
    this.ground.fill(d, cut * 0.93, 0.032, c, 0.1 * strength * k);
    this.ground.fill(d, cut * 0.85, 0.033, c, 0.1 * strength * k);
  }

  /** A custom fx event from the sim. */
  event(type: string, data: unknown): void {
    const d = data as Record<string, number>;
    if (type === 'ring' && !d.uneven) this.fx.push({ kind: 'ring', x: d.x!, z: d.z!, r: d.r!, yaw: 0, color: EMOTION_COLOR[d.emo ?? 0]!, t: 0, life: 0.45 });
    else if (type === 'swing') this.fx.push({ kind: 'arc', x: d.x!, z: d.z!, r: d.reach!, yaw: d.yaw!, color: EMOTION_COLOR[d.emo ?? 0]!, t: 0, life: 0.18 });
    else if (type === 'chain') this.lines.push({ ax: d.x!, az: d.z!, bx: d.tx!, bz: d.tz!, color: EMOTION_COLOR[d.emo ?? 0]!, t: 0 });
  }

  /** Lines between two units (a handed weapon, a stolen buff), resolved from the view by id. */
  link(view: RenderView, from: number, to: number, color: number): void {
    let a = -1;
    let b = -1;
    for (let i = 0; i < view.count; i++) {
      if (view.id[i] === from) a = i;
      if (view.id[i] === to) b = i;
    }
    if (a >= 0 && b >= 0) this.lines.push({ ax: view.x[a]!, az: view.z[a]!, bx: view.x[b]!, bz: view.z[b]!, color, t: 0 });
  }

  update(view: RenderView, dt: number, elapsed: number, mage: { x: number; z: number }, shaped: boolean, hud?: MageHud): void {
    this.ground.begin();
    this.discs.begin();
    this.rings.begin();
    this.arcs.begin();
    for (let i = 0; i < view.count; i++) {
      const a = view.arch[i]!;
      const x = view.x[i]!;
      const z = view.z[i]!;
      const team = view.team[i]!;
      if (a === MA.field) {
        const st = view.state[i]!;
        const emo = st & 0x0f;
        const big = (st & 0x10) !== 0;
        // The grave's field never ages (hp 1 of 1); a fallen Unquiet's neutral field does.
        const grave = team === TEAM.neutral && view.maxHp[i]! <= 1;
        const r = grave ? MAGE.graveRadius : big ? MAGE.bigFieldRadius : MAGE.fieldRadius;
        const life = view.maxHp[i]! > 0 ? view.hp[i]! / view.maxHp[i]! : 1;
        // Fade over the last second and a half of its life.
        const left = view.hp[i]!;
        const fade = grave ? 1 : Math.min(1, left / 1.5);
        const breathe = 0.85 + 0.15 * Math.sin(elapsed * 2.4 + x);
        const d = this.areas.get(view, i);
        if (d) {
          this.soft(d, shapeCut(d.shape, viewAge(view, i)), EMOTION_COLOR[emo]!, team === TEAM.enemies, fade * breathe);
          continue;
        }
        this.discs.add(x, 0.03, z, r, EMOTION_COLOR[emo]!, 0.22 * fade * breathe);
        this.rings.add(x, 0.05, z, r, TEAM_COLOR[team]!, 0.9 * fade);
        // The inner ring shrinks with the life left: a timer you can read on the ground.
        if (!grave) this.rings.add(x, 0.05, z, r * 0.25 + r * 0.6 * life, EMOTION_COLOR[emo]!, 0.45 * fade);
      } else if (a === MA.zone) {
        const st = view.state[i]!;
        const emo = st & 0x0f;
        const puddle = (st & 0x80) !== 0;
        const r = puddle ? MAGE.landGriefRadius : MAGE.zoneRadius;
        const fade = Math.min(1, view.hp[i]! / 0.6);
        const pulse = 0.7 + 0.3 * Math.sin(elapsed * 9);
        const d = this.areas.get(view, i);
        if (d) {
          this.soft(d, shapeCut(d.shape, viewAge(view, i)), EMOTION_COLOR[emo]!, team === TEAM.enemies, 0.8 * fade * pulse);
          continue;
        }
        this.discs.add(x, 0.035, z, r, EMOTION_COLOR[emo]!, 0.18 * fade * pulse);
        this.rings.add(x, 0.055, z, r, puddle ? EMOTION_COLOR[MAGE.graveEmotion]! : TEAM_COLOR[team]!, 0.7 * fade);
      } else if (UNIT_ARCHES.includes(a)) {
        const st = view.state[i]!;
        // A demon lord's heart shows only once revealed (the MARK bit).
        if (a === MA.heart && !(st & UNIT.MARK)) continue;
        const r = a === MA.mage || a === MA.ally ? 0.62 : a === MA.boss ? 1.05 : a === MA.heart ? 0.45 : 0.7;
        this.rings.add(x, 0.06, z, r, TEAM_COLOR[team]!, a === MA.mage ? 1 : 0.6);
        // The family's mark: a beast's frenzy in Rage red, a named demon in white, a found heart.
        if (st & UNIT.MARK) this.rings.add(x, 0.065, z, r + 0.07, a === MA.beast ? EMOTION_COLOR[1]! : 0xffffff, 0.8);
        if (st & UNIT.SHIELD) this.rings.add(x, 0.07, z, r + 0.14, 0xffd86b, 0.7);
        if (st & UNIT.SLOWED) this.rings.add(x, 0.07, z, r + 0.28, EMOTION_COLOR[3]!, 0.6);
        if (st & UNIT.FLEEING) this.rings.add(x, 0.07, z, r + 0.42, EMOTION_COLOR[2]!, 0.6);
      }
    }
    // What the six spells have done to a body (the rest of it is in the registry's poses).
    let geese = 0;
    const spot = new Map<number, [number, number]>();
    if (hud?.odd.length || hud?.links.length) {
      const odd = new Map(hud.odd.map((o) => [o.id, o]));
      for (let i = 0; i < view.count; i++) {
        const id = view.id[i]!;
        const x = view.x[i]!;
        const z = view.z[i]!;
        spot.set(id, [x, z]);
        const o = odd.get(id);
        if (!o) continue;
        if (o.goose && geese < 24) {
          const k = o.small ? 0.6 : 1.25;
          tmpQ.setFromAxisAngle(UP, view.yaw[i]! + Math.sin(elapsed * 17 + id) * 0.12);
          this.geese.setMatrixAt(geese++, tmpM.compose(tmpP.set(x, Math.abs(Math.sin(elapsed * 17 + id)) * 0.05, z), tmpQ, tmpS.setScalar(k)));
        } else if (o.stone) this.rings.add(x, 0.08, z, 0.9 + o.tip * 0.5, EMOTION_COLOR[3]!, 0.9);
        else if (o.unseen) this.rings.add(x, 0.08, z, 0.5 + 0.1 * Math.sin(elapsed * 6), EMOTION_COLOR[2]!, 0.8);
      }
      for (const l of hud.links) for (const id of l) if (spot.has(id)) this.rings.add(spot.get(id)![0], 0.08, spot.get(id)![1], 0.95, EMOTION_COLOR[5]!, 0.9);
      for (const l of hud.links)
        for (let k = 0; k + 1 < l.length + (l.length > 2 ? 1 : 0); k++) {
          const a = spot.get(l[k]!);
          const b = spot.get(l[(k + 1) % l.length]!);
          // Drawn afresh each frame.
          if (a && b) this.lines.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], color: EMOTION_COLOR[5]!, t: 0.1, once: true });
        }
    }
    this.geese.count = geese;
    this.geese.instanceMatrix.needsUpdate = true;
    // Field-drop range and the reticle.
    if (this.aim.on) {
      this.rings.add(mage.x, 0.04, mage.z, MAGE.fieldRange, 0xffffff, 0.08);
      this.rings.add(this.aim.x, 0.08, this.aim.z, 0.35, 0xffffff, 0.8);
      if (this.aim.drop >= 0) {
        // Where it starts and the way it is pushed; where it ends up is not yours to know.
        const at = this.areas.aim(mage.x, mage.z, this.aim.at?.x ?? this.aim.x, this.aim.at?.z ?? this.aim.z, shaped, this.aim.at?.px, this.aim.at?.pz);
        const color = EMOTION_COLOR[this.aim.drop]!;
        this.discs.add(at.x, 0.06, at.z, 0.5, color, 0.5);
        for (let k = 0; at.push > 0 && k < 5; k++) {
          const u = (k / 5 + elapsed * 0.9) % 1;
          const h = at.yaw + Math.sin(k * 2.4 + elapsed) * 0.3;
          const l = u * (1 + 4 * at.push);
          this.discs.add(at.x + Math.sin(h) * l, 0.06, at.z + Math.cos(h) * l, 0.16, color, 0.6 * (1 - u));
        }
      }
    }
    for (let k = this.fx.length - 1; k >= 0; k--) {
      const f = this.fx[k]!;
      f.t += dt;
      const u = f.t / f.life;
      if (u >= 1) {
        this.fx.splice(k, 1);
        continue;
      }
      if (f.kind === 'ring') this.rings.add(f.x, 0.09, f.z, f.r * (0.4 + 0.6 * u), f.color, 1 - u);
      else this.arcs.add(f.x, 0.1, f.z, f.r, f.color, (1 - u) * 0.9, f.yaw);
    }
    this.ground.end();
    this.discs.end();
    this.rings.end();
    this.arcs.end();
    // Chains and links: a short bright line.
    let n = 0;
    for (let k = this.lines.length - 1; k >= 0; k--) {
      const l = this.lines[k]!;
      l.t += dt;
      if (l.t > 0.35 || n >= this.chainPos.length / 6) {
        this.lines.splice(k, 1);
        continue;
      }
      const s = 1 - l.t / 0.35;
      tmpC.set(l.color).multiplyScalar(s);
      this.chainPos.set([l.ax, 0.9, l.az, l.bx, 0.9, l.bz], n * 6);
      this.chainCol.set([tmpC.r, tmpC.g, tmpC.b, tmpC.r, tmpC.g, tmpC.b], n * 6);
      n++;
      if (l.once) this.lines.splice(k, 1);
    }
    const g = this.chains.geometry;
    g.setDrawRange(0, n * 2);
    g.attributes.position!.needsUpdate = true;
    g.attributes.color!.needsUpdate = true;
  }
}
