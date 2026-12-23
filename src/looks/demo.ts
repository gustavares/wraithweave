/**
 * A demo mage: the same script each time (ticks, not clocks), so two looks can
 * be drawn over the same fight. It goes through the ordinary commands.
 */
import type { RenderView } from 'gravemind/core';
import { UNIT_ARCHES, TEAM, MA } from '../mage/sim/config.js';
import type { MageHud } from '../mage/sim/game.js';

const LOOP = 1080;
/** Where it walks to over a loop: tick, x, z. */
const PATH: readonly [number, number, number][] = [[0, 9, 8.4], [200, 11, 7], [420, 13.5, 8.6], [640, 12, 10.6], [860, 9.5, 9.6], [1080, 9, 8.4]];
const FIELDS: readonly (readonly [number, number, number])[] = [[1, 3, 4], [5, 2, 3], [4, 1, 6]];

export class Demo {
  readonly aim = { on: true, x: 14, z: 8, drop: -1 };
  private at = -1;
  private round = -1;
  constructor(private readonly send: (type: string, data: unknown) => void, public on: boolean) {}

  update(tick: number, me: { x: number; z: number }, hud: MageHud | undefined, view: RenderView | null): void {
    if (!this.on) return;
    const from = this.at;
    this.at = tick;
    if (from < 0 || tick <= from) return;
    const loop = Math.floor(tick / LOOP);
    if (loop !== this.round) { this.round = loop; this.send('loadout', { fields: [...FIELDS[loop % FIELDS.length]!] }); }
    // Aim at the nearest foe.
    let best = 1e9;
    if (view)
      for (let i = 0; i < view.count; i++) {
        const a = view.arch[i]!;
        if (!UNIT_ARCHES.includes(a) || a === MA.heart || view.team[i] === TEAM.players) continue;
        const d = Math.hypot(view.x[i]! - me.x, view.z[i]! - me.z);
        if (d < best) { best = d; this.aim.x = view.x[i]!; this.aim.z = view.z[i]!; }
      }
    const dx = this.aim.x - me.x, dz = this.aim.z - me.z, l = Math.hypot(dx, dz) || 1, fx = dx / l, fz = dz / l;
    this.send('aim', { x: this.aim.x, z: this.aim.z });
    const t = tick % LOOP;
    const k = PATH.findIndex((p) => p[0] > t);
    const go = PATH[k < 0 ? 0 : k]!;
    let mx = go[1] - me.x, mz = go[2] - me.z;
    if (best < 1.9) { mx -= fx * 2; mz -= fz * 2; }
    const m = Math.hypot(mx, mz);
    this.send('move', m > 0.35 ? { x: (mx / m) * 0.8, z: (mz / m) * 0.8 } : { x: 0, z: 0 });
    const hit = (n: number) => { for (let q = from + 1; q <= tick; q++) if (q % LOOP === n) return true; return false; };
    const every = (n: number, o: number) => { for (let q = from + 1; q <= tick; q++) if (q % n === o) return true; return false; };
    const near = Math.min(3.4, l * 0.55);
    if (hit(30)) this.send('drop', { slot: 0, x: me.x + fx * near, z: me.z + fz * near });
    if (hit(210)) this.send('drop', { slot: 1, x: me.x + fx * 4.4 - fz * 1.6, z: me.z + fz * 4.4 + fx * 1.6 });
    if (hit(400)) this.send('drop', { slot: 2, x: me.x - fz * 1.8, z: me.z + fx * 1.8 });
    // Pulled across the way to the foe: a line to shoot through.
    if (hit(620)) this.send('drop', { slot: 0, x: me.x + fx * near - fz * 3.4, z: me.z + fz * near + fx * 3.4, px: fz * 6.8, pz: -fx * 6.8 });
    if (hit(800)) this.send('drop', { slot: 1, x: me.x + fx * near, z: me.z + fz * near });
    if (hit(150) || hit(470) || hit(700)) this.send('cast', { shape: 'orb', x: this.aim.x, z: this.aim.z });
    else if (hit(300) || hit(900)) this.send('cast', { shape: 'wall', x: me.x + fx * near, z: me.z + fz * near });
    else if (hit(560)) this.send('cast', { shape: 'arm', x: me.x + fx * near, z: me.z + fz * near });
    else if (hit(980)) this.send('cast', { shape: 'zone', x: this.aim.x, z: this.aim.z });
    else if (hud && hud.arm && best < 2.4 && every(34, 0)) this.send('staff', {});
    else if (hit(690)) this.send('throw', { x: this.aim.x, z: this.aim.z });
    else if (best < 1.4 && every(70, 0)) this.send('dodge', {});
    else if (every(32, 5)) this.send('cast', { shape: 'bolt', x: this.aim.x, z: this.aim.z });
  }
}
