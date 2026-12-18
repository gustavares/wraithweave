/**
 * Glow without bloom: soft additive sprites on living things (blossoms, the
 * curse mark, runes, the exit), plus motes drifting inside the aura, the
 * engine's own glow advice (docs/wiki/art/rendering.md, step 4). One
 * InstancedMesh of camera-facing quads with a radial-gradient texture and a
 * stock MeshBasicMaterial (additive, no depth write): one draw call.
 *
 * Every frame the game `add`s the halos it wants; `flush` uploads them.
 *
 * A `mark` set (a second instance, one more draw call) also marks the pixels
 * it covers for the grade pass: its sprites subtract their coverage from the
 * scene target's alpha, which every other material leaves at 1. The grade
 * keeps marked pixels as glints in the dead world (corpse embers, gate runes,
 * the exit), so what warns or guides stays readable outside the aura while
 * every other glow greys out with the rest.
 *
 * A set can also draw its own sprite (`texture`, an RGBA image) blended over
 * the scene (`blend: 'over'`) instead of added to it: the life cap's numbered
 * badges and the dark rims of resting lives (src/client/lives.ts) are such
 * sets, one draw call each.
 */
import * as THREE from 'three';

export class Halos {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private readonly max: number;
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly facing = new THREE.Quaternion();
  private readonly motes: { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number }[] = [];

  constructor(max = 640, opts: { mark?: boolean; texture?: THREE.Texture; blend?: 'add' | 'over' } = {}) {
    this.max = max;
    const mark = opts.mark ?? false;
    const over = opts.blend === 'over';
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x + 0.5) / size - 0.5;
        const dy = (y + 0.5) / size - 0.5;
        const r = Math.min(1, Math.sqrt(dx * dx + dy * dy) * 2);
        // A bright core and a long soft falloff.
        const v = Math.pow(1 - r, 2.2) * 0.75 + Math.pow(Math.max(0, 1 - r * 3), 2) * 0.25;
        const i = (y * size + x) * 4;
        if (mark) {
          // White, with the (linear) falloff in alpha: the colour adds as before
          // (rgb * alpha) and the alpha is what the mark subtracts.
          data[i] = data[i + 1] = data[i + 2] = 255;
          data[i + 3] = Math.round(255 * Math.pow(v, 2.2));
        } else {
          data[i] = data[i + 1] = data[i + 2] = Math.round(255 * v);
          data[i + 3] = 255;
        }
      }
    }
    const radial = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    radial.colorSpace = THREE.SRGBColorSpace;
    radial.magFilter = THREE.LinearFilter;
    radial.minFilter = THREE.LinearFilter;
    radial.needsUpdate = true;
    const tex = opts.texture ?? radial;
    if (opts.texture) radial.dispose();
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false
    });
    if (over) {
      // The sprite's own colour over the scene (normal alpha blending); marked, its alpha also subtracts its coverage.
      mat.blending = THREE.CustomBlending;
      mat.blendEquation = THREE.AddEquation;
      mat.blendSrc = THREE.SrcAlphaFactor;
      mat.blendDst = THREE.OneMinusSrcAlphaFactor;
      if (mark) {
        mat.blendEquationAlpha = THREE.ReverseSubtractEquation;
        mat.blendSrcAlpha = THREE.OneFactor;
        mat.blendDstAlpha = THREE.OneFactor;
      } else {
        mat.blendEquationAlpha = THREE.AddEquation;
        mat.blendSrcAlpha = THREE.ZeroFactor;
        mat.blendDstAlpha = THREE.OneFactor;
      }
    } else if (mark) {
      // Colour: additive, like the plain halos. Alpha: target alpha minus coverage.
      mat.blending = THREE.CustomBlending;
      mat.blendEquation = THREE.AddEquation;
      mat.blendSrc = THREE.SrcAlphaFactor;
      mat.blendDst = THREE.OneFactor;
      mat.blendEquationAlpha = THREE.ReverseSubtractEquation;
      mat.blendSrcAlpha = THREE.OneFactor;
      mat.blendDstAlpha = THREE.OneFactor;
    }
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.c.setRGB(1, 1, 1));
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.count = 0;
  }

  /** Start a frame: halos face `camera` (fixed iso rotation, so one quaternion serves all). */
  begin(camera: THREE.Camera): void {
    this.n = 0;
    camera.getWorldQuaternion(this.facing);
  }

  /** One glow at (x, y, z), `size` units across, colour (linear, 0..1+; additive: brightness is strength). */
  add(x: number, y: number, z: number, size: number, color: THREE.Color, strength = 1): void {
    if (this.n >= this.max || strength <= 0.003 || size <= 0) return;
    this.p.set(x, y, z);
    this.s.set(size, size, size);
    this.mesh.setMatrixAt(this.n, this.m.compose(this.p, this.facing, this.s));
    this.mesh.setColorAt(this.n, this.c.copy(color).multiplyScalar(strength));
    this.n++;
  }

  /**
   * Motes: a few specks of light drifting up inside the aura (Ori's floating
   * motes). Spawned around (ax, az) within radius r; purely cosmetic, so
   * Math.random is fine here (client side).
   */
  motesUpdate(ax: number, az: number, r: number, dt: number, color: THREE.Color): void {
    const want = Math.round(14 + r * r * 1.6);
    while (this.motes.length < want) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * r;
      const life = 2 + Math.random() * 3;
      this.motes.push({
        x: ax + Math.cos(a) * d,
        y: 0.1 + Math.random() * 1.2,
        z: az + Math.sin(a) * d,
        vx: (Math.random() - 0.5) * 0.25,
        vy: 0.12 + Math.random() * 0.25,
        vz: (Math.random() - 0.5) * 0.25,
        life,
        max: life,
        size: 0.08 + Math.random() * 0.12
      });
    }
    if (this.motes.length > want) this.motes.length = want;
    for (let i = this.motes.length - 1; i >= 0; i--) {
      const m = this.motes[i]!;
      m.life -= dt;
      const dx = m.x - ax;
      const dz = m.z - az;
      // Motes that age out or fall outside the aura are respawned inside it.
      if (m.life <= 0 || dx * dx + dz * dz > r * r * 1.1) {
        this.motes.splice(i, 1);
        continue;
      }
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;
      const k = m.life / m.max;
      const fade = Math.min(1, (1 - k) * 4) * Math.min(1, k * 3);
      this.add(m.x, m.y, m.z, m.size * 3, color, 0.55 * fade);
    }
  }

  flush(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceColor!.clearUpdateRanges();
    if (this.n > 0) {
      this.mesh.instanceMatrix.addUpdateRange(0, this.n * 16);
      this.mesh.instanceColor!.addUpdateRange(0, this.n * 3);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
