/**
 * Touch controls for the mage test, for playtests on a phone (landscape is
 * the layout meant; portrait works but is tight).
 *
 * - A floating stick moves: touch anywhere on the arena outside the buttons.
 * - Bolt and Orb cast the moment they are pressed and repeat while held.
 * - Wall, Zone, Arm and Throw cast when let go.
 * - The three field buttons drop when let go: a tap drops 4 m out along the
 *   aim (the gamepad's D-pad tap), a drag places it (6 m at most).
 * - Every cast and field button aims by dragging away from it, and a tap
 *   aims at the nearest enemy (or along the last aim when none is near).
 * - Dodge (along the stick) and Staff act at once.
 * - Turn the camera a quarter and zoom with the small buttons at the top.
 *
 * Only the DOM lives here; MageInput turns all of it into the sim's commands.
 */
import { EMOTION_COLOR, EMOTION_LABEL, MAGE, type Emotion } from '../sim/config.js';
import type { CastShape } from '../sim/game.js';
import type { MageInput } from './input.js';

export interface TouchDeps {
  input: MageInput;
  surface: HTMLElement;
  rotate(dir: 1 | -1): void;
  zoom(factor: number): void;
}

/** Stick radius (px): a full push at this distance. */
const STICK_R = 56;
const STICK_DEAD = 0.12;
/** A button drag this long (px) aims; shorter is a tap. */
const SLOP = 14;
/** A button drag this long (px) reaches the far end of its range. */
const DRAG_R = 90;

type Action =
  | { kind: 'hold'; shape: 'bolt' | 'orb' }
  | { kind: 'release'; shape: Exclude<CastShape, 'bolt' | 'orb'> }
  | { kind: 'throw' }
  | { kind: 'drop'; slot: number }
  | { kind: 'now'; act: 'dodge' | 'staff' };

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** Whether this device should start with the touch controls on (`?touch=1|0` forces it). */
export function wantsTouch(params: URLSearchParams): boolean {
  const f = params.get('touch');
  if (f === '1') return true;
  if (f === '0') return false;
  return typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
}

export class TouchControls {
  readonly root: HTMLElement;
  private readonly fieldBtns: HTMLElement[] = [];
  private readonly ring: HTMLElement;
  private readonly knob: HTMLElement;
  private stickId: number | null = null;
  private stickX = 0;
  private stickY = 0;
  private loadoutKey = '';
  on = false;

  constructor(
    hudRoot: HTMLElement,
    private readonly deps: TouchDeps
  ) {
    const root = document.createElement('div');
    root.id = 'mtouch';
    root.hidden = true;
    root.innerHTML = `
      <div class="tstick" hidden></div><div class="tknob" hidden></div>
      <div id="tcam">
        <button data-cam="1" aria-label="turn camera left">⟲</button>
        <button data-cam="-1" aria-label="turn camera right">⟳</button>
        <button data-zoom="out" aria-label="zoom out">−</button>
        <button data-zoom="in" aria-label="zoom in">+</button>
      </div>
      <div id="tcluster"></div>
      <div id="tfields"></div>`;
    hudRoot.append(root);
    this.root = root;
    this.ring = root.querySelector('.tstick')!;
    this.knob = root.querySelector('.tknob')!;

    const cluster = root.querySelector<HTMLElement>('#tcluster')!;
    const buttons: [string, string, Action][] = [
      ['bolt', 'Bolt', { kind: 'hold', shape: 'bolt' }],
      ['orb', 'Orb', { kind: 'hold', shape: 'orb' }],
      ['wall', 'Wall', { kind: 'release', shape: 'wall' }],
      ['zone', 'Zone', { kind: 'release', shape: 'zone' }],
      ['arm', 'Arm', { kind: 'release', shape: 'arm' }],
      ['throw', 'Throw', { kind: 'throw' }],
      ['staff', 'Staff', { kind: 'now', act: 'staff' }],
      ['dodge', 'Dodge', { kind: 'now', act: 'dodge' }]
    ];
    for (const [cls, label, action] of buttons) {
      const b = document.createElement('div');
      b.className = `tbtn t-${cls}`;
      b.textContent = label;
      this.wire(b, action);
      cluster.append(b);
    }
    const fields = root.querySelector<HTMLElement>('#tfields')!;
    for (let slot = 0; slot < 3; slot++) {
      const b = document.createElement('div');
      b.className = 'tbtn tfield';
      this.wire(b, { kind: 'drop', slot });
      fields.append(b);
      this.fieldBtns.push(b);
    }
    for (const b of root.querySelectorAll<HTMLButtonElement>('#tcam button')) {
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (b.dataset.cam) deps.rotate(Number(b.dataset.cam) as 1 | -1);
        else deps.zoom(b.dataset.zoom === 'in' ? 1.15 : 1 / 1.15);
      });
    }

    // The move stick: a touch on the arena itself (the buttons sit above it).
    deps.surface.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || this.stickId !== null) return;
      if (!this.on) this.setOn(true);
      this.stickId = e.pointerId;
      this.stickX = e.clientX;
      this.stickY = e.clientY;
      this.place(this.ring, e.clientX, e.clientY);
      this.place(this.knob, e.clientX, e.clientY);
      this.ring.hidden = this.knob.hidden = false;
      e.preventDefault();
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickId) return;
      const dx = e.clientX - this.stickX;
      const dy = e.clientY - this.stickY;
      const len = Math.hypot(dx, dy);
      const k = Math.min(1, len / STICK_R);
      const ux = len > 0 ? dx / len : 0;
      const uy = len > 0 ? dy / len : 0;
      this.place(this.knob, this.stickX + ux * k * STICK_R, this.stickY + uy * k * STICK_R);
      const mag = k < STICK_DEAD ? 0 : k;
      deps.input.touchSteer(ux * mag, -uy * mag);
    });
    const stickUp = (e: PointerEvent) => {
      if (e.pointerId !== this.stickId) return;
      this.stickId = null;
      this.ring.hidden = this.knob.hidden = true;
      deps.input.touchSteer(0, 0);
    };
    window.addEventListener('pointerup', stickUp);
    window.addEventListener('pointercancel', stickUp);
  }

  setOn(on: boolean): void {
    this.on = on;
    if (on) this.deps.input.device = 'touch';
    this.root.hidden = !on;
    document.body.classList.toggle('touch', on);
  }

  /** The field buttons follow the loadout you picked. */
  update(loadout: readonly Emotion[] | undefined): void {
    if (!loadout) return;
    const key = loadout.join(',');
    if (key === this.loadoutKey) return;
    this.loadoutKey = key;
    this.fieldBtns.forEach((b, i) => {
      const e = loadout[i];
      b.textContent = e === undefined ? '' : EMOTION_LABEL[e];
      b.style.setProperty('--c', e === undefined ? '#555' : hex(EMOTION_COLOR[e]!));
    });
  }

  private place(el: HTMLElement, x: number, y: number): void {
    el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
  }

  /** A button: press, optionally drag to aim, let go. */
  private wire(el: HTMLElement, action: Action): void {
    const input = this.deps.input;
    let id: number | null = null;
    let ox = 0;
    let oy = 0;
    let dragged = false;
    const [near, far] = action.kind === 'drop' ? [1.5, MAGE.fieldRange] : [2, 9];
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (id !== null) return;
      id = e.pointerId;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* the window listeners below still see it */
      }
      ox = e.clientX;
      oy = e.clientY;
      dragged = false;
      el.classList.add('down');
      if (!this.on) this.setOn(true);
      switch (action.kind) {
        case 'hold':
          input.touchAutoAim();
          input.touchCast(action.shape);
          input.touchHold(action.shape, true);
          break;
        case 'now':
          if (action.act === 'dodge') input.touchDodge();
          else input.touchStaff();
          break;
        case 'drop':
          input.touchDropping(action.slot);
          break;
        default:
          break;
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id || action.kind === 'now') return;
      const dx = e.clientX - ox;
      const dy = e.clientY - oy;
      const len = Math.hypot(dx, dy);
      if (!dragged && len < SLOP) return;
      dragged = true;
      input.touchAim(dx, dy, (len - SLOP) / (DRAG_R - SLOP), near, far);
    });
    const up = (e: PointerEvent, cancel: boolean) => {
      if (e.pointerId !== id) return;
      id = null;
      el.classList.remove('down');
      switch (action.kind) {
        case 'hold':
          input.touchHold(action.shape, false);
          break;
        case 'release':
          if (cancel) break;
          if (!dragged) input.touchAutoAim();
          input.touchCast(action.shape);
          break;
        case 'throw':
          if (cancel) break;
          if (!dragged) input.touchAutoAim();
          input.touchThrow();
          break;
        case 'drop':
          if (cancel) {
            input.touchDropping(-1);
            break;
          }
          if (!dragged) input.touchAutoAim();
          input.touchDrop(action.slot, !dragged);
          break;
        default:
          break;
      }
    };
    el.addEventListener('pointerup', (e) => up(e, false));
    el.addEventListener('pointercancel', (e) => up(e, true));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}
