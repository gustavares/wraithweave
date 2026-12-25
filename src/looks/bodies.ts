/** Figures drawn many at a time: one instanced mesh a part, posed through one shared skeleton. */
import * as THREE from 'three';
import { pose, type FigureKit, type Glow, type Nodes, type Pose } from './figures.js';
import type { Style } from './styles.js';
import { outline, surface, type SurfaceOptions } from './surfaces.js';

const M = new THREE.Matrix4(), R = new THREE.Matrix4(), W = new THREE.Matrix4(), V = new THREE.Vector3(), WHITE = new THREE.Color(1, 1, 1);
export type Kind = 'robe' | 'spirit' | 'beast' | 'demon' | 'hunter' | 'goose';

export class Crowd {
  readonly root = new THREE.Group();
  private readonly nodes: Nodes = {};
  private readonly meshes: { node: THREE.Object3D; mesh: THREE.InstancedMesh; line: THREE.InstancedMesh | null; flash: THREE.InstancedBufferAttribute }[] = [];
  private n = 0;

  constructor(readonly kit: FigureKit, readonly kind: Kind, style: Style, readonly max: number, o: SurfaceOptions = {}) {
    const mat = surface(style, { roughness: 0.78, ...o });
    const line = style.toon ? outline(style, 1.7) : null;
    for (const p of kit.parts) {
      const node = new THREE.Object3D();
      node.position.set(p.pivot[0], p.pivot[1], p.pivot[2]);
      node.userData.y = p.pivot[1];
      this.nodes[p.name] = node;
      const g = new THREE.BufferGeometry();
      g.index = p.geo.index;
      for (const k of Object.keys(p.geo.attributes)) g.setAttribute(k, p.geo.attributes[k]!);
      const flash = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
      g.setAttribute('iFlash', flash);
      const mesh = new THREE.InstancedMesh(g, mat, max);
      mesh.setColorAt(0, WHITE);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      let ln: THREE.InstancedMesh | null = null;
      if (line) {
        ln = new THREE.InstancedMesh(g, line, max);
        ln.instanceMatrix = mesh.instanceMatrix;
        ln.frustumCulled = false;
        this.root.add(ln);
      }
      this.root.add(mesh);
      this.meshes.push({ node, mesh, line: ln, flash });
    }
  }

  begin(): void {
    this.n = 0;
  }

  /** Stand one figure; `lights` hears where its eyes and gems are. A `flash` below 0 draws it in stone. */
  add(x: number, y: number, z: number, yaw: number, scale: number, p: Pose, flash: number, tint: THREE.Color | null, lights?: (g: Glow, x: number, y: number, z: number) => void, tilt?: { yaw: number; a: number }): void {
    if (this.n >= this.max) return;
    const i = this.n++;
    pose(this.kind, this.nodes, p);
    // A flinch: squashed for the instant of a hit.
    M.makeRotationY(yaw).scale(V.set(scale * (1 + Math.max(0, flash) * 0.07), scale * (1 - Math.max(0, flash) * 0.05), scale * (1 + Math.max(0, flash) * 0.07)));
    // Going over: turned about where it stands, toward `yaw`.
    if (tilt) M.premultiply(R.makeRotationAxis(V.set(Math.cos(tilt.yaw), 0, -Math.sin(tilt.yaw)), tilt.a));
    M.setPosition(x, y, z);
    for (const m of this.meshes) {
      m.node.updateMatrix();
      W.multiplyMatrices(M, m.node.matrix);
      m.mesh.setMatrixAt(i, W);
      m.mesh.setColorAt(i, tint ?? WHITE);
      m.flash.setX(i, flash);
    }
    if (lights)
      for (const g of this.kit.glows) {
        const n = this.nodes[g.on]!;
        const piv = this.kit.parts.find((q) => q.name === g.on)!.pivot;
        V.set(g.at[0] - piv[0], g.at[1] - piv[1], g.at[2] - piv[2]).applyMatrix4(n.matrix).applyMatrix4(M);
        lights(g, V.x, V.y, V.z);
      }
  }

  end(): void {
    for (const m of this.meshes) {
      m.mesh.count = this.n;
      m.mesh.visible = this.n > 0;
      m.mesh.instanceMatrix.needsUpdate = true;
      m.mesh.instanceColor!.needsUpdate = true;
      m.flash.needsUpdate = true;
      if (m.line) { m.line.count = this.n; m.line.visible = this.n > 0; }
    }
  }
}
