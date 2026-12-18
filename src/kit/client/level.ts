/**
 * The room's static geometry from the forge tile kit: floor slabs (the
 * `floor_b` and mossy `floor_moss` variants on a hash of the cell, moss more
 * often next to walls), cliff faces wherever solid ground meets the chasm or
 * the room's outer edge (the room is an island over the abyss), and the walls.
 *
 * Floor and cliffs are `Scenery` (one draw call per piece, culled to the
 * view). Walls are their own InstancedMesh because they move: a wall standing
 * between the camera and the player sinks into the floor, so the player is
 * never hidden (docs/wiki/art/direction.md, readability rules), and so does a
 * wall in front of a body the light reaches, so its waking shows (cover.ts
 * decides which). What is left is the kit's `wall_cut` stub (a broken course
 * with a pale top, one more InstancedMesh holding only the sunk walls), so a
 * cut wall reads as cut.
 */
import * as THREE from 'three';
import { Scenery, instancedModel, type Model } from 'gravemind/client';
import { TILE, type RoomData } from '../sim/index.js';
import { sinks } from './cover.js';

/** Tiles that get a floor slab. */
const FLOORED: readonly number[] = [TILE.FLOOR, TILE.EXIT, TILE.GATE, TILE.GATE_OPEN, TILE.PROP];
/** Tiles that are open drops (the chasm, under the bridge). */
const DROP: readonly number[] = [TILE.GAP, TILE.BRIDGE_GAP, TILE.BRIDGE, TILE.VOID];

/** No lit bodies (the default). */
const NONE: readonly number[] = [];
/** A sinking wall's scale below which its `wall_cut` stub is drawn (the stub is 0.26 of the wall's 1.6; it stays hidden inside until then). */
const STUB_FROM = 0.3;
/** A sunk wall's scale. */
const SUNK = 0.02;

function cellHash(x: number, z: number): number {
  let h = Math.imul(x * 73856093 + 1, 0x9e3779b1) ^ Math.imul(z * 19349663 + 7, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export class Level {
  readonly root = new THREE.Group();
  private readonly scenery: Scenery;
  private readonly walls: THREE.InstancedMesh;
  private readonly stubs: THREE.InstancedMesh;
  /** Each wall's centre, its eased height (1 standing) and whether it is sinking this frame. */
  private readonly wallCells: { x: number; z: number; h: number; down: boolean }[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(room: Pick<RoomData, 'width' | 'height' | 'tiles'>, tiles: Model) {
    const at = (tx: number, tz: number) => (tx < 0 || tz < 0 || tx >= room.width || tz >= room.height ? TILE.VOID : room.tiles[tz * room.width + tx]!);
    this.scenery = new Scenery(tiles, { margin: 3 });
    for (let tz = 0; tz < room.height; tz++) {
      for (let tx = 0; tx < room.width; tx++) {
        const t = at(tx, tz);
        const x = tx + 0.5;
        const z = tz + 0.5;
        if (FLOORED.includes(t)) {
          // Moss creeps out from the walls: about one cell in five, one in two along a wall.
          const nearWall = at(tx + 1, tz) === TILE.WALL || at(tx - 1, tz) === TILE.WALL || at(tx, tz + 1) === TILE.WALL || at(tx, tz - 1) === TILE.WALL;
          const r = cellHash(tx, tz);
          const moss = nearWall ? 0.5 : 0.2;
          const piece = r < moss ? 'floor_moss' : r < moss + 0.22 ? 'floor_b' : 'floor';
          this.scenery.place(piece, x, z, Math.floor(cellHash(tz, tx) * 4) * (Math.PI / 2));
        }
        if (t === TILE.WALL) this.wallCells.push({ x, z, h: 1, down: false });
        if (DROP.includes(t)) continue;
        // A cliff face on every side that drops: yaw turns the piece's +Z toward the drop.
        const sides: [number, number, number][] = [
          [0, 1, 0],
          [1, 0, Math.PI / 2],
          [0, -1, Math.PI],
          [-1, 0, -Math.PI / 2]
        ];
        for (const [dx, dz, yaw] of sides) if (DROP.includes(at(tx + dx, tz + dz))) this.scenery.place('cliff', x, z, yaw);
      }
    }
    this.root.add(this.scenery.root);
    this.walls = instancedModel(tiles, this.wallCells.length, { piece: 'wall' });
    this.walls.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.stubs = instancedModel(tiles, this.wallCells.length, { piece: 'wall_cut' });
    this.stubs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.add(this.walls, this.stubs);
    this.layoutWalls(Infinity, Infinity, 0, NONE);
  }

  /**
   * Per frame: cull the scenery to the camera and sink the walls that stand
   * between the camera and the player (px, pz) or a body the light reaches
   * (`lit`: x, z pairs of the corpses in the light: stirring, waking, hunting or resting).
   * `cut`, when given, decides instead which walls sink (the level editor's
   * 3D view, whose camera turns; the game never passes it).
   */
  update(camera: THREE.Camera, px: number, pz: number, dt: number, lit: readonly number[] = NONE, cut?: (wx: number, wz: number) => boolean): void {
    this.scenery.cull(camera);
    this.layoutWalls(px, pz, dt, lit, cut);
  }

  /** Whether any wall is still easing toward its height (the editor's smoke waits for it). */
  get settling(): boolean {
    return this.wallCells.some((w) => Math.abs(w.h - (w.down ? SUNK : 1)) > 0.002);
  }

  /** The walls sinking this frame, as "x,z" tile coordinates (the debug hook's `sunk`). */
  sunkCells(): string[] {
    return this.wallCells.filter((w) => w.down).map((w) => `${w.x - 0.5},${w.z - 0.5}`);
  }

  private layoutWalls(px: number, pz: number, dt: number, lit: readonly number[], cut?: (wx: number, wz: number) => boolean): void {
    const k = dt > 0 ? 1 - Math.exp(-dt * 9) : 1;
    const { m, q, p, s } = this;
    let stubs = 0;
    for (let i = 0; i < this.wallCells.length; i++) {
      const w = this.wallCells[i]!;
      // A covering wall sinks below its stub (0.26 of 1.6 tall), which then shows.
      w.down = cut ? cut(w.x, w.z) : sinks(w.x, w.z, px, pz, lit);
      const target = w.down ? SUNK : 1;
      w.h += (target - w.h) * k;
      p.set(w.x, 0, w.z);
      s.set(1, w.h, 1);
      this.walls.setMatrixAt(i, m.compose(p, q, s));
      // The stub hides inside a full wall; only walls on their way down carry one.
      if (w.h < STUB_FROM) {
        s.set(1, 1, 1);
        this.stubs.setMatrixAt(stubs++, m.compose(p, q, s));
      }
    }
    this.walls.count = this.wallCells.length;
    this.walls.instanceMatrix.needsUpdate = true;
    this.stubs.count = stubs;
    this.stubs.visible = stubs > 0;
    this.stubs.instanceMatrix.needsUpdate = true;
  }

  /** Free the GPU side (the room is being rebuilt for another level). Shared model geometry stays. */
  dispose(): void {
    this.scenery.dispose();
    this.walls.dispose();
    (this.walls.material as THREE.Material).dispose();
    this.stubs.dispose();
    (this.stubs.material as THREE.Material).dispose();
    this.root.clear();
  }

  get drawn(): number {
    return this.scenery.drawn + this.walls.count + this.stubs.count;
  }
}
