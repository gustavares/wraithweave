/**
 * The mage test's controls: keyboard and mouse, and a gamepad (the standard
 * mapping), both turned into the sim's commands. The layouts are the ones
 * proposed on the "Mage game so far" page (Dec 17); fields drop where you
 * aim (Gus, 2026-12-17).
 *
 * Keyboard + mouse: WASD / arrows move, the mouse aims; LMB Bolt, RMB Orb,
 * Q Wall, E Zone, R Arm, Space dodge, F staff hit, G throw (or hand to the
 * ally under the cursor), 1/2/3 drop your fields at the cursor, Z / C turn
 * the camera a quarter, the wheel zooms, Backspace restarts.
 *
 * Gamepad: left stick moves, right stick aims; RT Bolt, LT Orb, RB Wall, LB
 * Zone, A dodge, X staff hit, Y Arm, B throw / hand; the D-pad (left, up,
 * right) drops fields: a tap 4 m out along the aim, holding slides it out to
 * 6 m, releasing drops it; clicking the right stick turns the camera.
 *
 * Touch (client/touch.ts drives it): a floating stick moves; each cast
 * button aims by dragging from it (a tap aims at the nearest enemy), and the
 * aim lives relative to the mage, as the gamepad's does.
 *
 * Directions are read on screen and turned into the world by the camera's
 * own axes, so they stay right whatever way the camera faces.
 */
import type { Vec2 } from 'gravemind/core';
import { MAGE } from '../sim/config.js';
import type { CastShape } from '../sim/game.js';

export interface InputDeps {
  surface: HTMLElement;
  toWorld(clientX: number, clientY: number, out: Vec2): Vec2;
  /** The camera's right and forward (away from the viewer) directions on the ground. */
  basis(): { rx: number; rz: number; fx: number; fz: number };
  mage(): Vec2;
  /** Teammates' positions (to hand a weapon with the gamepad: the nearest along the aim). */
  allies(): Vec2[];
  /** Enemies' positions (a touch tap aims at the nearest). */
  enemies(): Vec2[];
  send(type: string, data: unknown): void;
  rotate(dir: 1 | -1): void;
  zoom(factor: number): void;
  restart(): void;
  toggleHelp(): void;
  /** Seconds of recovery left (from the HUD): held casts repeat once it is 0. */
  recover(): number;
}

const CAST_KEYS: Record<string, CastShape> = { KeyQ: 'wall', KeyE: 'zone', KeyR: 'arm' };
const SLOT_KEYS: Record<string, number> = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 };
/** Standard gamepad mapping indices. */
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;
const PAD_SLOTS: [number, number][] = [
  [PAD.LEFT, 0],
  [PAD.UP, 1],
  [PAD.RIGHT, 2]
];
const DEAD = 0.22;
/** Holding a D-pad direction slides the drop from padTapRange to fieldRange over this long. */
const SLIDE = 0.6;
/** How often the gamepad is sampled between frames (ms), so a quick tap is not lost. */
const PAD_SAMPLE_MS = 8;
/** A touch tap aims at the nearest enemy this close, else along the last aim. */
const TAP_REACH = 12;

export type InputDevice = 'mouse' | 'pad' | 'touch';

export class MageInput {
  /** Where you aim (world), and whether there is an aim yet. */
  readonly aim = { x: 0, z: 0, on: false };
  /** The slot a held D-pad direction is about to drop, or -1. */
  dropping = -1;
  device: InputDevice = 'mouse';
  private readonly keys = new Set<string>();
  private pointer = { x: 0, y: 0, in: false };
  private held = { bolt: false, orb: false };
  private lastCast = 0;
  private moveX = 0;
  private moveZ = 0;
  /** The touch stick, on screen (right, up), length <= 1. */
  private readonly steer = { x: 0, y: 0 };
  private time = 0;
  private padPrev: boolean[] = [];
  /**
   * Buttons seen down by a sample since the last update. The Gamepad API has
   * no button events, and a frame can take longer than a quick tap (a slow
   * phone, a stall): sampling between frames keeps such a tap from being lost.
   */
  private padLatch: boolean[] = [];
  /** Gamepad aim, relative to the mage (kept when the stick lets go). */
  private padAim = { dx: 1, dz: 0, dist: 5 };
  private dropHold: { button: number; slot: number; t: number } | null = null;
  private readonly scratch = { x: 0, z: 0 };

  constructor(private readonly deps: InputDeps) {
    const s = deps.surface;
    s.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.pointer = { x: e.clientX, y: e.clientY, in: true };
      this.device = 'mouse';
    });
    s.addEventListener('pointerleave', () => (this.pointer.in = false));
    s.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.pointer = { x: e.clientX, y: e.clientY, in: true };
      this.device = 'mouse';
      this.pointAim();
      if (e.button === 0) {
        this.held.bolt = true;
        this.cast('bolt');
      } else if (e.button === 2) {
        this.held.orb = true;
        this.cast('orb');
      }
      e.preventDefault();
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 0) this.held.bolt = false;
      if (e.button === 2) this.held.orb = false;
    });
    s.addEventListener('contextmenu', (e) => e.preventDefault());
    s.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        deps.zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1);
      },
      { passive: false }
    );
    window.addEventListener('keydown', (e) => this.keyDown(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.held.bolt = this.held.orb = false;
    });
    setInterval(() => this.samplePad(), PAD_SAMPLE_MS);
  }

  private static firstPad(): Gamepad | null {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  /** Latch every button that is down now, until the next update reads it. */
  private samplePad(): void {
    const gp = MageInput.firstPad();
    if (!gp) return;
    gp.buttons.forEach((x, i) => {
      if (x.pressed || x.value > 0.5) this.padLatch[i] = true;
    });
  }

  private typing(e: KeyboardEvent): boolean {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
  }

  private keyDown(e: KeyboardEvent): void {
    if (this.typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const code = e.code;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(code)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(code);
    if (this.device === 'pad' && !code.startsWith('Arrow') && !'KeyW KeyA KeyS KeyD'.includes(code)) this.device = 'mouse';
    this.pointAim();
    const shape = CAST_KEYS[code];
    if (shape) return this.cast(shape);
    const slot = SLOT_KEYS[code];
    if (slot !== undefined) return this.deps.send('drop', { slot, x: this.aim.x, z: this.aim.z });
    switch (code) {
      case 'Space':
        return this.deps.send('dodge', { x: this.moveX, z: this.moveZ });
      case 'KeyF':
        return this.deps.send('staff', {});
      case 'KeyG':
        return this.deps.send('throw', { x: this.aim.x, z: this.aim.z });
      case 'KeyZ':
        return this.deps.rotate(1);
      case 'KeyC':
        return this.deps.rotate(-1);
      case 'Equal':
      case 'NumpadAdd':
        return this.deps.zoom(1.15);
      case 'Minus':
      case 'NumpadSubtract':
        return this.deps.zoom(1 / 1.15);
      case 'Backspace':
        return this.deps.restart();
      case 'KeyH':
        return this.deps.toggleHelp();
    }
  }

  private cast(shape: CastShape): void {
    if (!this.aim.on) return;
    this.deps.send('cast', { shape, x: this.aim.x, z: this.aim.z });
    this.lastCast = this.time;
  }

  /** The mouse's aim, read again (the camera moves under a still cursor). */
  private pointAim(): void {
    if (this.device !== 'mouse' || !this.pointer.in) return;
    const p = this.deps.toWorld(this.pointer.x, this.pointer.y, this.scratch);
    if (Number.isFinite(p.x) && Number.isFinite(p.z)) {
      this.aim.x = p.x;
      this.aim.z = p.z;
      this.aim.on = true;
    }
  }

  update(dt: number): void {
    this.time += dt;
    const b = this.deps.basis();
    // Keyboard steering, on screen: right and up.
    let sx = 0;
    let sy = 0;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) sx += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) sx -= 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) sy += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) sy -= 1;
    sx += this.steer.x;
    sy += this.steer.y;
    const pad = this.pollPad(dt, b);
    if (pad) {
      sx += pad.sx;
      sy += pad.sy;
    }
    let mx = sx * b.rx + sy * b.fx;
    let mz = sx * b.rz + sy * b.fz;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    if (Math.abs(mx - this.moveX) > 1e-3 || Math.abs(mz - this.moveZ) > 1e-3) {
      this.moveX = mx;
      this.moveZ = mz;
      this.deps.send('move', { x: mx, z: mz });
    }
    if (this.device === 'mouse') this.pointAim();
    else if (!pad) this.relAim();
    if (this.aim.on) this.deps.send('aim', { x: this.aim.x, z: this.aim.z });
    // Held casts repeat as soon as recovery allows.
    const ready = this.deps.recover() <= 0 && this.time - this.lastCast > 0.08;
    if (ready && (this.held.bolt || (pad?.rt ?? false))) this.cast('bolt');
    else if (ready && (this.held.orb || (pad?.lt ?? false))) this.cast('orb');
  }

  /** Throw the Arm weapon at the aim, or hand it to the teammate nearest the aim line (within ~25 degrees). */
  private throwAlongAim(): void {
    const m = this.deps.mage();
    let target = { x: this.aim.x, z: this.aim.z };
    let best = Math.cos(0.45);
    for (const a of this.deps.allies()) {
      const dx = a.x - m.x;
      const dz = a.z - m.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.5 || d > 9) continue;
      const c = (dx * this.padAim.dx + dz * this.padAim.dz) / d;
      if (c > best) {
        best = c;
        target = { x: a.x, z: a.z };
      }
    }
    this.deps.send('throw', target);
  }

  /** The aim from the stored direction and reach, relative to the mage (gamepad and touch). */
  private relAim(): void {
    const m = this.deps.mage();
    this.aim.x = m.x + this.padAim.dx * this.padAim.dist;
    this.aim.z = m.z + this.padAim.dz * this.padAim.dist;
    this.aim.on = true;
  }

  /* ------------------------------------------------------------- touch */

  /** The touch stick: a direction on screen (right, up), length 0..1. */
  touchSteer(x: number, y: number): void {
    this.device = 'touch';
    this.steer.x = x;
    this.steer.y = y;
  }

  /**
   * Aim along a drag on screen (px, y down) from a touch button; `k` (0..1,
   * how far the drag went) picks the reach between `near` and `far` metres.
   */
  touchAim(dx: number, dy: number, k: number, near: number, far: number): void {
    this.device = 'touch';
    const b = this.deps.basis();
    const wx = dx * b.rx - dy * b.fx;
    const wz = dx * b.rz - dy * b.fz;
    const l = Math.hypot(wx, wz);
    if (l < 1e-6) return;
    this.padAim.dx = wx / l;
    this.padAim.dz = wz / l;
    this.padAim.dist = near + (far - near) * Math.max(0, Math.min(1, k));
    this.relAim();
  }

  /** A touch tap's aim: the nearest enemy within reach, else the last direction and reach. */
  touchAutoAim(): void {
    this.device = 'touch';
    const m = this.deps.mage();
    let best = TAP_REACH;
    for (const e of this.deps.enemies()) {
      const dx = e.x - m.x;
      const dz = e.z - m.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.3 || d >= best) continue;
      best = d;
      this.padAim.dx = dx / d;
      this.padAim.dz = dz / d;
      this.padAim.dist = Math.max(1.5, d);
    }
    this.relAim();
  }

  /** Cast at the current aim (call touchAim or touchAutoAim first). */
  touchCast(shape: CastShape): void {
    this.relAim();
    this.cast(shape);
  }

  /** Hold a Bolt or Orb button: it repeats as recovery allows, like a held click. */
  touchHold(shape: 'bolt' | 'orb', on: boolean): void {
    this.held[shape] = on;
  }

  /** Show where a field would drop (the aim ring takes the field's colour), or -1. */
  touchDropping(slot: number): void {
    this.dropping = slot;
  }

  /**
   * Drop a field: dragged, at the aim (touchAim with near..fieldRange); a tap,
   * padTapRange out along the aim, as the gamepad's D-pad tap.
   */
  touchDrop(slot: number, tap: boolean): void {
    this.dropping = -1;
    const m = this.deps.mage();
    const dist = tap ? MAGE.padTapRange : Math.min(MAGE.fieldRange, this.padAim.dist);
    this.deps.send('drop', { slot, x: m.x + this.padAim.dx * dist, z: m.z + this.padAim.dz * dist });
  }

  touchDodge(): void {
    this.deps.send('dodge', { x: this.moveX, z: this.moveZ });
  }

  touchStaff(): void {
    this.deps.send('staff', {});
  }

  /** Throw at the aim, or hand to the teammate along it. */
  touchThrow(): void {
    this.relAim();
    this.throwAlongAim();
  }

  private pollPad(dt: number, b: { rx: number; rz: number; fx: number; fz: number }): { sx: number; sy: number; rt: boolean; lt: boolean } | null {
    const gp = MageInput.firstPad();
    if (!gp) {
      this.padLatch = [];
      return null;
    }
    const ax = (i: number) => {
      const v = gp.axes[i] ?? 0;
      return Math.abs(v) < DEAD ? 0 : v;
    };
    // A button tapped and let go since the last update counts as down for this
    // one update (so it is pressed now and released on the next).
    const down = gp.buttons.map((x, i) => x.pressed || x.value > 0.5 || !!this.padLatch[i]);
    this.padLatch = [];
    const pressed = (i: number) => !!down[i] && !this.padPrev[i];
    const released = (i: number) => !down[i] && !!this.padPrev[i];
    const lx = ax(0);
    const ly = ax(1);
    const rx = ax(2);
    const ry = ax(3);
    const any = lx || ly || rx || ry || down.some((d) => d);
    if (any) this.device = 'pad';
    if (this.device !== 'pad') {
      this.padPrev = down;
      return null;
    }
    // Right stick: aim direction (screen up is away from the camera), its push the distance.
    const mag = Math.min(1, Math.hypot(rx, ry));
    if (mag > 0) {
      const wx = rx * b.rx - ry * b.fx;
      const wz = rx * b.rz - ry * b.fz;
      const l = Math.hypot(wx, wz) || 1;
      this.padAim.dx = wx / l;
      this.padAim.dz = wz / l;
      this.padAim.dist = 3 + 5 * mag;
    }
    const m = this.deps.mage();
    const at = (dist: number) => ({ x: m.x + this.padAim.dx * dist, z: m.z + this.padAim.dz * dist });
    const aimAt = at(this.padAim.dist);
    this.aim.x = aimAt.x;
    this.aim.z = aimAt.z;
    this.aim.on = true;
    if (pressed(PAD.RB)) this.cast('wall');
    if (pressed(PAD.LB)) this.cast('zone');
    if (pressed(PAD.Y)) this.cast('arm');
    // Dodge along the left stick (in the camera's frame), or toward the aim when it rests.
    if (pressed(PAD.A)) this.deps.send('dodge', { x: lx * b.rx - ly * b.fx, z: lx * b.rz - ly * b.fz });
    if (pressed(PAD.X)) this.deps.send('staff', {});
    if (pressed(PAD.B)) this.throwAlongAim();
    if (pressed(PAD.R3)) this.deps.rotate(1);
    if (pressed(PAD.BACK)) this.deps.restart();
    if (pressed(PAD.START)) this.deps.toggleHelp();
    // D-pad: tap = 4 m out along the aim, hold to slide to 6 m, release drops.
    for (const [btn, slot] of PAD_SLOTS) {
      if (pressed(btn) && !this.dropHold) this.dropHold = { button: btn, slot, t: 0 };
    }
    this.dropping = -1;
    if (this.dropHold) {
      this.dropHold.t += dt;
      const k = Math.min(1, this.dropHold.t / SLIDE);
      const dist = MAGE.padTapRange + (MAGE.fieldRange - MAGE.padTapRange) * k;
      const p = at(dist);
      this.aim.x = p.x;
      this.aim.z = p.z;
      this.dropping = this.dropHold.slot;
      if (released(this.dropHold.button)) {
        this.deps.send('drop', { slot: this.dropHold.slot, x: p.x, z: p.z });
        this.dropHold = null;
        this.dropping = -1;
      }
    }
    this.padPrev = down;
    return { sx: lx, sy: -ly, rt: !!down[PAD.RT], lt: !!down[PAD.LT] };
  }
}
