/**
 * The mage test's HUD (DOM): hp and shield, the three fields you brought and
 * the ones on the ground, recovery and dodge, the Arm weapon, what you stand
 * in, the last casts, the loadout picker (3 of 6, Gus 2026-12-17) and the
 * controls card.
 */
import { EMOTION_COLOR, EMOTION_LABEL, FIELD_EMOTIONS, MAGE, type Emotion } from '../sim/config.js';
import type { MageHud } from '../sim/game.js';
import type { InputDevice } from './input.js';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

export interface HudDeps {
  setLoadout(fields: Emotion[]): void;
  setCasterFields(on: boolean): void;
  restart(): void;
}

export class Hud {
  private readonly hp: HTMLElement;
  private readonly hpFill: HTMLElement;
  private readonly shieldFill: HTMLElement;
  private readonly slots: HTMLElement;
  private readonly ground: HTMLElement;
  private readonly recover: HTMLElement;
  private readonly dodge: HTMLElement;
  private readonly arm: HTMLElement;
  private readonly status: HTMLElement;
  private readonly log: HTMLElement;
  private readonly picker: HTMLElement;
  private readonly help: HTMLElement;
  private readonly casterBox: HTMLInputElement;
  private last: MageHud | undefined;
  private device: InputDevice = 'mouse';
  private picks: Emotion[] = [];

  constructor(root: HTMLElement, deps: HudDeps) {
    root.innerHTML = `
      <div id="mbars">
        <div class="bar"><div class="fill" id="mhp"></div><div class="fill shield" id="mshield"></div><span id="mhpText"></span></div>
        <div class="row"><div class="mini"><div class="fill" id="mrec"></div><span>cast</span></div><div class="mini"><div class="fill" id="mdodge"></div><span>dodge</span></div></div>
        <div id="mslots"></div>
        <div id="mground"></div>
        <div id="marm"></div>
      </div>
      <div id="mside">
        <div id="mstatus"></div>
        <div id="mlog"></div>
      </div>
      <div id="mpanel">
        <h1 id="mmenu">Mage test</h1>
        <button id="mpick">Pick 3 fields</button>
        <label class="check"><input type="checkbox" id="mcaster" checked /> Enemy drops its fields on you</label>
        <button id="mrestart">Restart (Backspace)</button>
        <button id="mhelpBtn">Controls (H)</button>
        <div id="mstats"></div>
      </div>
      <div id="mpicker" hidden>
        <h2>Bring 3 of the 6 fields</h2>
        <div class="grid"></div>
        <button id="mpickOk">Use these</button>
      </div>
      <div id="mhelp" hidden></div>`;
    const $ = (id: string) => root.querySelector<HTMLElement>(`#${id}`)!;
    this.hp = $('mhpText');
    this.hpFill = $('mhp');
    this.shieldFill = $('mshield');
    this.slots = $('mslots');
    this.ground = $('mground');
    this.recover = $('mrec');
    this.dodge = $('mdodge');
    this.arm = $('marm');
    this.status = $('mstatus');
    this.log = $('mlog');
    this.picker = $('mpicker');
    this.help = $('mhelp');
    this.casterBox = $('mcaster') as HTMLInputElement;
    this.casterBox.addEventListener('change', () => deps.setCasterFields(this.casterBox.checked));
    $('mrestart').addEventListener('click', () => deps.restart());
    $('mhelpBtn').addEventListener('click', () => this.toggleHelp());
    // On a phone the panel folds to its title; a tap opens it.
    $('mmenu').addEventListener('click', () => $('mpanel').classList.toggle('open'));
    this.help.addEventListener('click', () => {
      if (this.device === 'touch') this.help.hidden = true;
    });
    $('mpick').addEventListener('click', () => this.openPicker());
    $('mpickOk').addEventListener('click', () => {
      if (this.picks.length !== 3) return;
      deps.setLoadout([...this.picks]);
      this.picker.hidden = true;
    });
    this.renderHelp();
  }

  /** Name the controls of the last device used: keys, gamepad buttons or touch. */
  setDevice(d: InputDevice): void {
    if (d === this.device) return;
    this.device = d;
    this.renderHelp();
    this.last = undefined;
  }

  showHelp(): void {
    this.help.hidden = false;
  }

  toggleHelp(): void {
    this.help.hidden = !this.help.hidden;
  }

  stats(text: string): void {
    document.getElementById('mstats')!.textContent = text;
  }

  openPicker(current?: Emotion[]): void {
    this.picks = [...(current ?? this.last?.loadout ?? [])];
    const grid = this.picker.querySelector('.grid')!;
    grid.innerHTML = '';
    for (const e of FIELD_EMOTIONS) {
      const b = document.createElement('button');
      b.textContent = EMOTION_LABEL[e];
      b.style.setProperty('--c', hex(EMOTION_COLOR[e]!));
      b.className = this.picks.includes(e) ? 'on' : '';
      b.addEventListener('click', () => {
        const i = this.picks.indexOf(e);
        if (i >= 0) this.picks.splice(i, 1);
        else if (this.picks.length < 3) this.picks.push(e);
        else {
          this.picks.shift();
          this.picks.push(e);
        }
        for (const [k, el] of [...grid.children].entries()) el.className = this.picks.includes(FIELD_EMOTIONS[k]!) ? 'on' : '';
      });
      grid.append(b);
    }
    this.picker.hidden = false;
  }

  private renderHelp(): void {
    const kb = [
      ['WASD / arrows', 'move'],
      ['mouse', 'aim'],
      ['left click', 'Bolt (hold to repeat)'],
      ['right click', 'Orb'],
      ['Q / E / R', 'Wall / Zone / Arm'],
      ['Space', 'dodge'],
      ['F', 'staff hit (or swing the Arm weapon)'],
      ['G', 'throw the weapon (aim at the ally to hand it)'],
      ['1 / 2 / 3', 'drop a field at the cursor (6 m at most)'],
      ['Z / C', 'turn the camera'],
      ['wheel, = / −', 'zoom'],
      ['Backspace', 'restart']
    ];
    const pad = [
      ['left stick', 'move'],
      ['right stick', 'aim'],
      ['RT / LT', 'Bolt / Orb'],
      ['RB / LB', 'Wall / Zone'],
      ['A', 'dodge'],
      ['X', 'staff hit (or swing the Arm weapon)'],
      ['Y', 'Arm'],
      ['B', 'throw the weapon (aim at the ally to hand it)'],
      ['D-pad ◀ ▲ ▶', 'fields: tap 4 m, hold slides to 6 m, release drops'],
      ['right stick click', 'turn the camera'],
      ['Back', 'restart'],
      ['Start', 'this card']
    ];
    const touch = [
      ['left thumb', 'touch the arena anywhere: a stick to move'],
      ['Bolt / Orb', 'cast at once, hold to repeat'],
      ['Wall / Zone / Arm', 'cast when you let go'],
      ['drag from a button', 'aim it (a tap aims at the nearest enemy)'],
      ['field buttons', 'tap drops 4 m along the aim, drag places it (6 m at most)'],
      ['Dodge / Staff', 'at once (dodge goes along the stick)'],
      ['Throw', 'throw the weapon (drag at the ally to hand it)'],
      ['⟲ ⟳ / − +', 'turn the camera / zoom'],
      ['title, top right', 'menu: fields, restart, this card']
    ];
    const list = this.device === 'pad' ? pad : this.device === 'touch' ? touch : kb;
    const title = this.device === 'pad' ? 'Gamepad' : this.device === 'touch' ? 'Touch' : 'Keyboard and mouse';
    const rows = list.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('');
    this.help.innerHTML = `<h2>${title}</h2><table>${rows}</table>
      <p>Drop a field, then cast through it: the first field a Bolt or Orb crosses is what it carries, the second how it lands.
      Wall, Zone and Arm take the field under your aim; dodge and staff hit take the field you stand in. With no field, a cast is plain ghost energy and recovers faster.</p>`;
  }

  update(h: MageHud | undefined): void {
    if (!h || h === this.last) return;
    this.last = h;
    const pct = (v: number, max: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
    this.hpFill.style.width = pct(h.hp, h.maxHp);
    this.shieldFill.style.width = pct(h.shield, h.maxHp);
    this.hp.textContent = h.downed ? 'down' : `${Math.ceil(h.hp)}${h.shield >= 1 ? ` +${Math.round(h.shield)}` : ''}`;
    this.recover.style.width = h.recover > 0 ? pct(h.recoverMax - h.recover, h.recoverMax) : '100%';
    this.dodge.style.width = pct(MAGE.dodgeCooldown - h.dodge, MAGE.dodgeCooldown);
    const keys = this.device === 'pad' ? ['◀', '▲', '▶'] : this.device === 'touch' ? ['', '', ''] : ['1', '2', '3'];
    const live = new Map<Emotion, number>();
    for (const f of h.fields) live.set(f.emo, (live.get(f.emo) ?? 0) + 1);
    this.slots.innerHTML = h.loadout
      .map((e, i) => `<div class="slot" style="--c:${hex(EMOTION_COLOR[e]!)}">${keys[i] ? `<b>${keys[i]}</b>` : ''}${EMOTION_LABEL[e]}${live.get(e) ? `<i>${live.get(e)}</i>` : ''}</div>`)
      .join('');
    this.ground.innerHTML =
      `<span class="dim">on the ground (${h.fields.length}/${MAGE.fieldCap}):</span> ` +
      (h.fields.length ? h.fields.map((f) => `<span style="color:${hex(EMOTION_COLOR[f.emo]!)}">${EMOTION_LABEL[f.emo]} ${f.left.toFixed(1)}s</span>`).join(' · ') : '<span class="dim">none</span>');
    const arm = h.arm ? `Arm: <b style="color:${hex(EMOTION_COLOR[h.arm.emo]!)}">${h.arm.name}</b> ${h.arm.hits} hits · ${h.arm.t.toFixed(1)}s` : '<span class="dim">staff (no Arm weapon)</span>';
    const ally = h.allyArm ? ` · ally holds ${h.allyArm.name}` : '';
    this.arm.innerHTML = arm + ally;
    this.status.innerHTML =
      (h.standing.length ? `<div>standing in: ${h.standing.join(', ')}</div>` : '<div class="dim">standing in no field</div>') +
      (h.buffs.length ? `<div>${h.buffs.join(' · ')}</div>` : '');
    this.log.innerHTML = h.log.map((l, i) => `<div style="opacity:${1 - i * 0.13}">${l}</div>`).join('');
    if (this.casterBox.checked !== h.casterFields) this.casterBox.checked = h.casterFields;
  }
}
