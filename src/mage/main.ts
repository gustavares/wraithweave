/**
 * The mage test: the spell core of the mage game, played in a training arena.
 * The game runs its own pure sim (src/mage/sim) on an InlineHost; the camera
 * turns in quarter turns (Z / C, or the right stick's click).
 *
 * Two pages run this file. index.html is the game: it opens on Ash and emotion
 * and its panel switches to Ink and colour or to the plain drawing from before
 * the looks (Gus, 2026-12-22: start with one, able to switch later).
 * looks.html is the study page: every look on buttons, and a demo mage that
 * fights until you touch a key.
 */
import * as THREE from 'three';
import { FrameCap, InlineHost, createRenderView, hashSeed } from 'gravemind/core';
import { GameRenderer, PerfMeter, setupViewport } from 'gravemind/client';
import type { RenderView } from 'gravemind/core';
import { createGrade } from '../kit/client/grade.js';
import { Halos } from '../kit/client/halos.js';
import { Level as RoomView } from '../kit/client/level.js';
import { loadModels } from '../kit/client/models.js';
import { ARENA_ROOM, ARENA_SPOTS } from './sim/arena.js';
import {
  DEFAULT_LOADOUT,
  EMOTION_COLOR,
  ENEMY_SETS,
  FIELD_EMOTIONS,
  MA,
  MAGE,
  MAGE_ARCHETYPES,
  MAGE_HASH,
  MAGE_VERSION,
  TEAM,
  TEAM_COLOR,
  UNIT,
  UNIT_ARCHES,
  type EnemySet,
  type Emotion
} from './sim/config.js';
import { SIX_LOADOUT, type CarriedWeapon, type SixId } from './sim/six.js';
import { MageFactory, type MageCommand, type MageHud, type MageWorld } from './sim/game.js';
import { Hud } from './client/hud.js';
import { MageInput } from './client/input.js';
import { Marks } from './client/marks.js';
import { FieldShapes } from './client/shapes.js';
import { ArenaShapes } from '../looks/arena3d.js';
import { Demo } from '../looks/demo.js';
import { Finish } from '../looks/pipeline.js';
import { LookShow, buildKits, type Kits } from '../looks/show.js';
import { STYLES, type LookId } from '../looks/styles.js';
import { stoneTexture } from '../looks/surfaces.js';
import {
  BEAST_COLOR,
  DEMON_COLOR,
  HUNTER_COLOR,
  SORCERER_COLOR,
  SPIRIT_COLOR,
  beastGeometry,
  demonGeometry,
  heartGeometry,
  hunterGeometry,
  sorcererGeometry,
  spiritGeometry,
  spiritMaterial,
  stoneGeometry
} from './client/figures.js';

const params = new URLSearchParams(location.search);
const container = document.getElementById('game')!;
/** looks.html: the study page, with its demo and every look. */
const study = document.body.dataset.page === 'looks';

/* ------------------------------------------------------------- loadout */
const LOADOUT_KEY = 'wraithweave.loadout.v1';
function storedLoadout(): Emotion[] {
  try {
    const v = JSON.parse(localStorage.getItem(LOADOUT_KEY) ?? 'null') as Emotion[] | null;
    if (Array.isArray(v) && v.length === 3 && new Set(v).size === 3 && v.every((e) => FIELD_EMOTIONS.includes(e))) return v;
  } catch {
    /* storage off: the default */
  }
  return [...DEFAULT_LOADOUT];
}
let loadout = storedLoadout();
/** Areas that spread over uneven ground, or (?shapes=0) plain circles, for tests. */
const areaShapes = params.get('shapes') !== '0';
let casterFields = study ? params.get('caster') === '1' : params.get('caster') !== '0';
/** Which enemies stand in the arena (?enemies=beasts|unquiet|demons|sorcerers|hunters|mix). */
let enemies: EnemySet = (ENEMY_SETS as readonly string[]).includes(params.get('enemies') ?? '') ? (params.get('enemies') as EnemySet) : params.get('six') === '0' ? (study ? 'mix' : 'training') : 'row';
/** The six test spells (sim/six.ts): on unless ?six=0, starting with ?weapon=staff|sword. */
let six = params.get('six') !== '0';
let weapon: CarriedWeapon = params.get('weapon') === 'sword' ? 'sword' : 'staff';
if (six) loadout = [...SIX_LOADOUT[weapon]];

/* ----------------------------------------------------------------- sim */
const seed = Number(params.get('seed') ?? hashSeed('mage', Date.now()));
const host = new InlineHost<MageWorld>(MageFactory, seed);
let seq = 0;
function send(type: string, data: unknown): void {
  host.send({ seq: ++seq, clientTick: host.tick, type, data } as MageCommand);
}
function startRun(): void {
  send('loadout', { fields: loadout });
  send('casterFields', { on: casterFields });
  send('shapes', { on: areaShapes });
  if (enemies !== 'training') send('spawn', { set: enemies });
  sendSix();
}
function sendSix(): void {
  send('six', { on: six });
  if (six) send('weapon', { weapon });
}
startRun();

/* ------------------------------------------------------------ renderer */
const dpr = Math.min(2, window.devicePixelRatio || 1);
const grade = createGrade({ scale: Number(params.get('scale') ?? 1), samples: Number(params.get('msaa') ?? (dpr < 2 ? 4 : 0)) });
const gradeOn = params.get('grade') !== '0';
const areas = new FieldShapes();
const marks = new Marks(areas);
const renderer = new GameRenderer({
  container,
  archetypes: MAGE_ARCHETYPES,
  camera: { viewHeight: Number(params.get('vh') ?? 15), minZoom: 0.6, maxZoom: 1.8 },
  background: 0x05070a,
  fog: false,
  post: null,
  onCustomEvent: (type, data) => onFx(type, data)
});
await renderer.ready;

// What belongs to the game's own drawing, so it can be put away while a look shows.
const ownLights: THREE.Object3D[] = [];
renderer.scene.traverse((o) => {
  if ((o as THREE.Light).isLight) ownLights.push(o);
});
// Revenant's warm light rig (src/main.ts): one directional, one hemisphere, one ambient.
renderer.scene.traverse((o) => {
  const l = o as THREE.Light;
  if ((o as THREE.DirectionalLight).isDirectionalLight) {
    l.color.set('#fff0dc');
    l.intensity = 2.3;
    o.position.set(-6, 20, 12);
  } else if ((o as THREE.HemisphereLight).isHemisphereLight) {
    l.color.set('#b9d4ff');
    (l as THREE.HemisphereLight).groundColor.set('#3a2a1a');
    l.intensity = 1.1;
  } else if ((o as THREE.AmbientLight).isAmbientLight) {
    l.color.set('#5a6070');
    l.intensity = 1.0;
  }
});

const model = await loadModels(['player', 'tiles'] as const);
const reg = renderer.registry;

/** Who is walking (the hero clip), by id: the view carries no velocity, so compare positions. */
const lastPos = new Map<number, { x: number; z: number; moving: boolean }>();
function moving(v: RenderView, i: number): boolean {
  return lastPos.get(v.id[i]!)?.moving ?? false;
}

// The mage and the ally: Revenant's cursed one (placeholders for a mage).
reg.registerHero('mage', { model: model.player, maxInstances: 1, animation: { clip: (v, i) => (moving(v, i) ? 'walk' : 'idle') } });
reg.registerHero('ally', { model: model.player, maxInstances: 1, animation: { clip: (v, i) => (moving(v, i) ? 'walk' : 'idle') } });
// Training dummies as Unquiet spirits and the enemy caster as a dark sorcerer
// (two of the five enemy families, Gus 2026-12-18): code-made placeholders
// (client/figures.ts) until forge makes real models.
/** Bodies the six spells have changed (the HUD says which): a goose is drawn by marks.ts, the tiny are half as big. */
const odd = new Map<number, MageHud['odd'][number]>();
const popOnHit = (v: RenderView, i: number, out: { scale: number }) => {
  const o = odd.get(v.id[i]!);
  if (o) out.scale *= o.goose || o.unseen ? 0 : o.small ? 0.5 : 1;
  if (v.state[i]! & UNIT.HIT) out.scale *= 1.08;
};
const STONE = new THREE.Color(0x9aa0a8);
/** Grey when it is a statue. */
const orStone = (color: number) => (v: RenderView, i: number, out: THREE.Color): boolean => {
  if (odd.get(v.id[i]!)?.stone) out.copy(STONE);
  else out.set(color);
  return true;
};
reg.register('dummy', {
  geometry: spiritGeometry(),
  material: spiritMaterial(),
  forward: '+Z',
  yOffset: 0.3,
  bob: 0.08,
  bobStyle: 'hover',
  maxInstances: 24,
  // One colour: the sim gives the dummies no emotion (the Unquiet's rule).
  tint: orStone(SPIRIT_COLOR),
  pose: popOnHit,
  hpBar: true
});
reg.register('caster', { geometry: sorcererGeometry(), color: SORCERER_COLOR, tint: orStone(SORCERER_COLOR), forward: '+Z', yOffset: 0, maxInstances: 12, pose: popOnHit, hpBar: true });
// The other families (Gus, 2026-12-18), code-made placeholders too.
const frenzyRed = new THREE.Color(EMOTION_COLOR[1]!);
const glowWhite = new THREE.Color(0xffffff);
/** Each Unquiet spirit's emotion, by id, from the HUD's foe list (the state byte holds the UNIT bits). */
const spiritEmo = new Map<number, number>();
reg.register('spirit', {
  geometry: spiritGeometry(),
  material: spiritMaterial(),
  forward: '+Z',
  yOffset: 0.3,
  bob: 0.08,
  bobStyle: 'hover',
  maxInstances: 24,
  tint: (v, i, out) => {
    out.set(EMOTION_COLOR[spiritEmo.get(v.id[i]!) ?? 0] ?? SPIRIT_COLOR).lerp(glowWhite, 0.25);
    if (odd.get(v.id[i]!)?.stone) out.copy(STONE);
    return true;
  },
  pose: popOnHit,
  hpBar: true
});
reg.register('beast', {
  geometry: beastGeometry(),
  color: BEAST_COLOR,
  forward: '+Z',
  maxInstances: 24,
  tint: (v, i, out) => {
    out.set(BEAST_COLOR);
    if (v.state[i]! & UNIT.MARK) out.lerp(frenzyRed, 0.55);
    if (odd.get(v.id[i]!)?.stone) out.copy(STONE);
    return true;
  },
  pose: popOnHit,
  hpBar: true
});
reg.register('demon', { geometry: demonGeometry(), color: DEMON_COLOR, tint: orStone(DEMON_COLOR), forward: '+Z', maxInstances: 12, pose: popOnHit, hpBar: true });
reg.register('boss', { geometry: demonGeometry(), color: DEMON_COLOR, forward: '+Z', scale: 1.5, maxInstances: 2, pose: popOnHit, hpBar: true });
reg.register('hunter', { geometry: hunterGeometry(), color: HUNTER_COLOR, tint: orStone(HUNTER_COLOR), forward: '+Z', maxInstances: 12, pose: popOnHit, hpBar: true });
reg.register('stone', {
  geometry: stoneGeometry(),
  color: 0x6f6a62,
  maxInstances: 4,
  // A stone read goes dark.
  tint: (v, i, out) => {
    out.set(v.state[i] ? 0x3a3733 : 0x8a8478);
    return true;
  }
});
reg.register('heart', {
  geometry: heartGeometry(),
  color: 0xc8303a,
  emissive: true,
  yOffset: 0.5,
  maxInstances: 2,
  bob: 0.06,
  bobStyle: 'hover',
  hpBar: true,
  // Hidden until the mage comes near (the sim's MARK bit); it beats.
  pose: (v, i, out, elapsed) => {
    out.scale *= v.state[i]! & UNIT.MARK ? 1 + 0.12 * Math.max(0, Math.sin(elapsed * 7)) : 0;
  }
});
// The grave: a placeholder headstone.
reg.register('grave', { geometry: new THREE.BoxGeometry(0.75, 1.05, 0.28), color: 0x6f6a62, maxInstances: 2 });
// Spells: placeholder shapes in their emotion's colour (low nibble of the state byte; ghost when plain).
const emoTint = (v: RenderView, i: number, out: THREE.Color) => {
  out.set(EMOTION_COLOR[v.state[i]! & 0x0f] ?? 0xffffff);
  return true;
};
reg.register('bolt', { geometry: new THREE.SphereGeometry(0.16, 12, 8), emissive: true, yOffset: 0.9, maxInstances: 64, tint: emoTint, faceYaw: false });
reg.register('orb', { geometry: new THREE.IcosahedronGeometry(0.34, 1), emissive: true, yOffset: 0.9, maxInstances: 32, tint: emoTint, bob: 0.06, bobStyle: 'hover' });
reg.register('weapon', { geometry: new THREE.OctahedronGeometry(0.4, 0), emissive: true, yOffset: 0.9, maxInstances: 8, tint: emoTint, forward: '+Z' });
// The sword's slash: a thin crescent across its path (its radius is half its width).
{
  const half = MAGE.six.slash.half;
  const g = new THREE.RingGeometry(half * 1.35, half * 1.6, 24, 1, Math.PI / 2 - 0.75, 1.5);
  g.translate(0, -half * 1.35, 0);
  g.rotateX(-Math.PI / 2);
  g.rotateY(Math.PI);
  reg.register('slash', { geometry: g, emissive: true, yOffset: 0.9, maxInstances: 16, tint: emoTint, forward: '+Z' });
}
reg.register('wall', {
  geometry: new THREE.BoxGeometry(MAGE.wallThick, 1.3, MAGE.wallLength),
  forward: '+Z',
  maxInstances: 16,
  tint: (v, i, out) => {
    const e = v.state[i]! & 0x0f;
    out.set(e ? EMOTION_COLOR[e]! : TEAM_COLOR[v.team[i]!]!).multiplyScalar(0.55);
    return true;
  },
  pose: (v, i, out) => {
    // Rise in over a moment, sink over the last half second.
    const left = v.hp[i]!;
    const age = v.maxHp[i]! - left;
    out.scale *= Math.min(1, age / 0.15, left / 0.5);
  }
});

const halos = new Halos(256, { mark: true });
renderer.scene.add(halos.mesh, marks.root);
const roomView = new RoomView(ARENA_ROOM, model.tiles);
grade.setRoom(ARENA_ROOM);
renderer.scene.add(roomView.root);

const viewport = setupViewport({ onResize: (w, h, d) => renderer.resize(w, h, d), onVisibility: (v) => (v ? host.resume() : host.pause()) });
void viewport;
/* --------------------------------------------------------------- looks */
const finish = new Finish(Number(params.get('msaa') ?? (dpr < 2 ? 4 : 2)));
const emptyView = createRenderView(1);
let kits: Kits | null = null;
let shapes: ArenaShapes | null = null;
let stone: THREE.Texture | null = null;
const shows = new Map<LookId, LookShow>();
const LOOK_KEY = 'wraithweave.look.v1';
let look: LookId = 'today';
let show: LookShow | null = null;
function setLook(id: LookId): void {
  look = id;
  if (id !== 'today' && !shows.has(id)) {
    kits ??= buildKits();
    shapes ??= new ArenaShapes(ARENA_ROOM, ARENA_SPOTS.grave);
    stone ??= stoneTexture();
    const s = new LookShow(STYLES[id], shapes, kits, stone, ARENA_SPOTS.grave, areas, params.has('lights') ? Number(params.get('lights')) : undefined);
    shows.set(id, s);
    renderer.scene.add(s.root);
  }
  show = shows.get(id) ?? null;
  const own = id === 'today';
  for (const l of ownLights) l.visible = own;
  for (const [k, s] of shows) s.root.visible = k === id;
  renderer.registry.root.visible = halos.mesh.visible = marks.root.visible = roomView.root.visible = own;
  renderer.scene.background = new THREE.Color(own ? 0x05070a : STYLES[id].void);
  const three = renderer.three as THREE.WebGLRenderer;
  three.shadowMap.enabled = !own;
  three.shadowMap.type = THREE.PCFShadowMap;
  if (!own) finish.setStyle(STYLES[id]);
  renderer.setPost(own ? (gradeOn ? grade.pass : null) : finish);
  show?.clear();
  document.body.dataset.look = id;
  for (const b of document.querySelectorAll<HTMLElement>('#looks button')) b.classList.toggle('on', b.dataset.look === id);
}
await renderer.warmUp();
function storedLook(): string | null {
  try {
    return study ? null : localStorage.getItem(LOOK_KEY);
  } catch {
    return null;
  }
}
const first = (params.get('look') ?? storedLook() ?? 'ash') as LookId;
setLook(first === 'today' || Object.hasOwn(STYLES, first) ? first : 'ash');
document.getElementById('loading')?.remove();
const meter = new PerfMeter({ renderer });

/* ----------------------------------------------------------------- HUD */
const hud = new Hud(document.getElementById('hud')!, {
  setLoadout: (f) => {
    loadout = f;
    try {
      localStorage.setItem(LOADOUT_KEY, JSON.stringify(f));
    } catch {
      /* storage off */
    }
    send('loadout', { fields: f });
  },
  setCasterFields: (on) => {
    casterFields = on;
    send('casterFields', { on });
  },
  look,
  setLook: (id) => {
    setLook(id);
    try {
      localStorage.setItem(LOOK_KEY, id);
    } catch {
      /* storage off */
    }
  },
  setSix: (on) => {
    six = on;
    loadout = on ? [...SIX_LOADOUT[weapon]] : storedLoadout();
    if (!on) send('loadout', { fields: loadout });
    sendSix();
  },
  setWeapon,
  setEnemies: (set) => {
    enemies = set;
    send('spawn', { set });
  },
  restart
});

function setWeapon(w: CarriedWeapon): void {
  if (!six) return;
  weapon = w;
  loadout = [...SIX_LOADOUT[w]];
  send('weapon', { weapon: w });
}

function restart(): void {
  host.restart(seed + host.tick + 1);
  startRun();
  lastPos.clear();
  show?.clear();
  const s = host.world.store;
  const m = s.slot(host.world.state.mage);
  renderer.rig.snapTo(s.x[m]!, s.z[m]!);
}

/* --------------------------------------------------------------- input */
const rig = renderer.rig;
const camRight = new THREE.Vector3();
const camUp = new THREE.Vector3();
const camBack = new THREE.Vector3();
let mageX = ARENA_ROOM.playerStart.x;
let mageZ = ARENA_ROOM.playerStart.z;
let allyX = 0;
let allyZ = 0;
const input = new MageInput({
  surface: renderer.inputSurface,
  toWorld: (x, y, out) => renderer.screenToWorld(x, y, out),
  basis: () => {
    renderer.camera.updateMatrixWorld();
    renderer.camera.matrixWorld.extractBasis(camRight, camUp, camBack);
    const rl = Math.hypot(camRight.x, camRight.z) || 1;
    const fl = Math.hypot(camBack.x, camBack.z) || 1;
    return { rx: camRight.x / rl, rz: camRight.z / rl, fx: -camBack.x / fl, fz: -camBack.z / fl };
  },
  mage: () => ({ x: mageX, z: mageZ }),
  allies: () => [{ x: allyX, z: allyZ }],
  send,
  rotate: (dir) => rig.rotateBy((dir * Math.PI) / 2),
  zoom: (f) => rig.zoomBy(f),
  restart,
  toggleHelp: () => hud.toggleHelp(),
  swapWeapon: () => setWeapon(weapon === 'staff' ? 'sword' : 'staff'),
  recover: () => (host.state as MageHud | undefined)?.recover ?? 0
});

/* ------------------------------------------------------------------ fx */
let lastView: RenderView | null = null;
function onFx(type: string, data: unknown): void {
  if (type === 'spell') hud.named((data as { id: SixId }).id);
  if (show) {
    show.event(type, data);
    return;
  }
  marks.event(type, data);
  const d = data as { from?: number; to?: number; emo?: number };
  if (lastView && (type === 'hand' || type === 'steal') && d.from !== undefined && d.to !== undefined)
    marks.link(lastView, d.from, d.to, type === 'hand' ? EMOTION_COLOR[d.emo ?? 0]! : EMOTION_COLOR[5]!);
}

/* --------------------------------------------------------------- walls */
// Walls between the camera and the mage sink (Revenant's rule, src/kit/client/cover.ts),
// judged along the camera's real view so it holds at every quarter turn.
let viewX = Math.SQRT1_2;
let viewZ = Math.SQRT1_2;
function covers(wx: number, wz: number): boolean {
  const rx = wx - mageX;
  const rz = wz - mageZ;
  const depth = rx * viewX + rz * viewZ;
  const side = Math.abs(rx * viewZ - rz * viewX);
  return depth > -0.2 && depth < 3.2 && side < 1.6;
}

/* ---------------------------------------------------------------- demo */
// The page opens on the six spells; the demo is on its button (or ?demo=1), and fights with the rules from before them.
const demo = new Demo(send, study && (params.get('demo') === '1' || (!six && params.get('demo') !== '0')));
const playButton = document.getElementById('play');
const stopDemo = (): void => {
  if (!demo.on) return;
  demo.on = false;
  document.body.classList.remove('demo');
  // The demo brings its own fields; you get yours.
  send('loadout', { fields: loadout });
  sendSix();
  if (playButton) playButton.textContent = 'Watch the demo';
};
if (demo.on) document.body.classList.add('demo');
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' && e.key !== 'Enter' && !(e.target as HTMLElement | null)?.closest?.('#looks')) stopDemo();
});
renderer.inputSurface.addEventListener('pointerdown', stopDemo);
for (const b of document.querySelectorAll<HTMLElement>('#looks button[data-look]')) b.addEventListener('click', () => {
  setLook(b.dataset.look as LookId);
  b.blur();
});
playButton?.addEventListener('click', () => {
  if (demo.on) stopDemo();
  else {
    demo.on = true;
    send('six', { on: false });
    document.body.classList.add('demo');
    playButton.textContent = 'Play it yourself';
  }
  playButton.blur();
});
document.getElementById('turn')?.addEventListener('click', () => rig.rotateBy(Math.PI / 2));

/* ---------------------------------------------------------------- pace */
// Frames running late: draw the scene a little smaller, and back up when there is room.
let late = 0;
const auto = params.get('scale') === null;
if (!auto) finish.setScale(Number(params.get('scale')));
function pace(dt: number): void {
  if (!auto) return;
  late = late * 0.97 + dt * 0.03;
  if (elapsed < 2) return;
  if (late > 1 / 42 && finish.scale > 0.55) { finish.setScale(Math.max(0.55, finish.scale - 0.15)); late = 1 / 58; }
}

/* ---------------------------------------------------------------- loop */
const cap = new FrameCap({ maxFps: 60 });
const glow = new THREE.Color();
const auraR = Number(params.get('aura') ?? 8);
let elapsed = 0;
let fpsAcc = 0;
let fpsN = 0;
rig.snapTo(mageX, mageZ);

/** `dry` runs the fight without drawing it (tests skip ahead with it). */
const debug = { fake: null as RenderView | null, makeView: createRenderView, dry: false, setLook, look: () => look, renderer, finish, demo, rig, triangles: 0, frames: 0, drawCalls: 0, hud: undefined as MageHud | undefined, fps: 0, mage: { x: 0, z: 0 }, yaw: 0, host, send };
(window as unknown as { __mage: typeof debug }).__mage = debug;

function frame(now: number): void {
  const step = cap.tick(now);
  if (step < 0) {
    requestAnimationFrame(frame);
    return;
  }
  meter.frameStart(now);
  const dt = Math.min(0.1, step);
  elapsed += dt;
  if (!demo.on) input.update(dt);
  demo.update(host.tick, { x: mageX, z: mageZ }, host.state as MageHud | undefined, lastView);
  const view = debug.fake ?? host.frame(dt);
  lastView = view;
  const events = host.drainEvents();
  const h = host.state as MageHud | undefined;
  hud.setPad(input.device === 'pad');
  hud.update(h);
  if (h) for (const f of h.foes) if (f.family === 'unquiet') spiritEmo.set(f.id, f.emo);
  odd.clear();
  if (h) for (const o of h.odd) odd.set(o.id, o);
  if (show) {
    for (const e of events) if (e.kind === 'burst') show.burst(e.x, e.z, e.color, e.count);
    renderer.consumeEvents(events.filter((e) => e.kind !== 'burst'));
  } else renderer.consumeEvents(events);

  halos.begin(renderer.camera);
  for (let i = 0; i < view.count; i++) {
    const a = view.arch[i]!;
    const x = view.x[i]!;
    const z = view.z[i]!;
    if (a === MA.mage) {
      mageX = x;
      mageZ = z;
    } else if (a === MA.ally) {
      allyX = x;
      allyZ = z;
    }
    if (UNIT_ARCHES.includes(a)) {
      const id = view.id[i]!;
      const p = lastPos.get(id);
      const mv = !!p && Math.hypot(x - p.x, z - p.z) > 0.4 * dt;
      lastPos.set(id, { x, z, moving: mv });
      if (view.state[i]! & UNIT.ARMED) halos.add(x, 1.2, z, 0.9, glow.set(0xffffff), 0.5);
      // The spirits' own faint light, and the sorcerer's staff head (on its right hand, by its yaw).
      if (a === MA.dummy) halos.add(x, 1.4, z, 1.5, glow.set(SPIRIT_COLOR), 0.35);
      else if (a === MA.spirit) halos.add(x, 1.4, z, 1.6, glow.set(EMOTION_COLOR[spiritEmo.get(view.id[i]!) ?? 0]!), 0.45);
      else if (a === MA.heart && view.state[i]! & UNIT.MARK) halos.add(x, 0.8, z, 1.3, glow.set(0xff4a4a), 0.7);
      else if (a === MA.caster) {
        const yaw = view.yaw[i]!;
        halos.add(x - Math.cos(yaw) * 0.46 + Math.sin(yaw) * 0.2, 2.36, z + Math.sin(yaw) * 0.46 + Math.cos(yaw) * 0.2, 0.8, glow.set(0x9a6bff), 0.7);
      }
    } else if (a === MA.bolt || a === MA.orb || a === MA.weapon || a === MA.slash) {
      halos.add(x, 0.9, z, a === MA.orb ? 1.6 : 1.1, glow.set(EMOTION_COLOR[view.state[i]! & 0x0f]!), 0.9);
    } else if (a === MA.field) {
      halos.add(x, 0.2, z, 1.2, glow.set(EMOTION_COLOR[view.state[i]! & 0x0f]!), view.team[i] === TEAM.neutral ? 0.35 : 0.5);
    }
  }
  halos.flush();
  if (debug.fake) rig.snapTo(12, 8);
  else rig.follow(mageX, mageZ, dt);
  // The camera's ground direction toward the viewer, for the wall cut.
  {
    const c = renderer.camera.position;
    const dx = c.x - rig.target.x;
    const dz = c.z - rig.target.z;
    const l = Math.hypot(dx, dz) || 1;
    viewX = dx / l;
    viewZ = dz / l;
  }
  grade.set(mageX, mageZ, auraR);
  roomView.update(renderer.camera, mageX, mageZ, dt, covers);
  marks.aim.on = input.aim.on;
  marks.aim.x = input.aim.x;
  marks.aim.z = input.aim.z;
  marks.aim.drop = input.dropping >= 0 ? (loadout[input.dropping] ?? -1) : -1;
  marks.aim.at = input.dropAt ?? undefined;
  areas.begin();
  marks.update(view, dt, elapsed, { x: mageX, z: mageZ }, areaShapes, h);
  if (show) {
    const aim = demo.on ? demo.aim : marks.aim;
    show.update(view, h, dt, elapsed, { mageX, mageZ, viewX, viewZ, camX: rig.target.x, camZ: rig.target.z, aim });
    finish.zoomHeight = rig.visibleHeight;
    finish.final.uniforms.uFocus!.value.set(mageX, 0, mageZ);
    pace(dt);
  } else if (demo.on) Object.assign(marks.aim, demo.aim);
  if (debug.dry) rig.update(dt);
  else renderer.render(show ? emptyView : view, dt, elapsed);
  meter.frameEnd();

  debug.frames++;
  debug.drawCalls = renderer.drawCalls;
  debug.triangles = renderer.triangles;
  debug.hud = h;
  debug.mage.x = mageX;
  debug.mage.z = mageZ;
  debug.yaw = rig.targetYaw;
  fpsAcc += dt;
  fpsN++;
  if (fpsAcc >= 0.5) {
    debug.fps = Math.round(fpsN / fpsAcc);
    fpsAcc = 0;
    fpsN = 0;
    const perf = document.getElementById('perf');
    if (perf) perf.textContent = `${debug.fps} frames a second${show && finish.scale < 1 ? `, scene drawn at ${Math.round(finish.scale * 100)}%` : ''}`;
    hud.stats(`${debug.fps} fps · ${renderer.drawCalls} draws · scene at ${Math.round((show ? finish.scale : 1) * 100)}%\nmage ${MAGE_VERSION} · config ${MAGE_HASH.toString(16)}`);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
