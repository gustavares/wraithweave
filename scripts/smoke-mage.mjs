/**
 * npm run smoke:mage — after `npm run build`: the mage test (mage.html) in
 * headless Chromium (SwiftShader), served under a sub-path.
 *
 * Checks: the page starts with zero console errors and draw calls <= 50; the
 * keyboard and mouse layout (WASD moves, 1 drops a field at the cursor, a
 * left click casts a Bolt through it, Q / E / R / Space / F cast Wall, Zone,
 * Arm, dodge and staff, Z and C turn the camera a quarter each way); then a
 * stubbed standard-mapping gamepad (navigator.getGamepads replaced before the
 * page loads: no real pad here): the left stick moves, a D-pad tap drops a
 * field, RT casts a Bolt, RB a Wall, A dodges, the right stick's click turns
 * the camera. Screenshots go to dist/smoke/mage*.png.
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dist = join(root, 'dist/game');
const out = join(root, 'dist/smoke');
const SUB = '/sub/mage/';
if (!existsSync(join(dist, 'mage.html'))) {
  console.error('smoke:mage: dist/game/mage.html is missing; run `npm run build` first');
  process.exit(1);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.json': 'application/json', '.png': 'image/png' };
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (!url.pathname.startsWith(SUB)) return res.writeHead(404).end('outside the sub-path');
  let path = normalize(join(dist, decodeURIComponent(url.pathname.slice(SUB.length))));
  if (!path.startsWith(dist)) return res.writeHead(403).end();
  if (existsSync(path) && statSync(path).isDirectory()) path = join(path, 'index.html');
  if (!existsSync(path)) return res.writeHead(404).end('not found');
  res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
  res.end(readFileSync(path));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

function chromiumPath() {
  if (process.env.PW_CHROMIUM) return process.env.PW_CHROMIUM;
  const base = '/opt/pw-browsers';
  if (!existsSync(base)) return undefined;
  const builds = readdirSync(base)
    .filter((d) => /^chromium-\d+$/.test(d))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  for (const b of builds) {
    const exe = join(base, b, 'chrome-linux/chrome');
    if (existsSync(exe)) return exe;
  }
  return undefined;
}

let failures = 0;
const check = (name, ok, info = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? `  (${info})` : ''}`);
  if (!ok) failures++;
};
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: chromiumPath(),
  headless: false,
  args: ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
});
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // A fake standard gamepad, idle and disconnected until the script plugs it in.
  await context.addInitScript(() => {
    const pad = { id: 'smoke pad', index: 0, connected: false, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
    window.__pad = pad;
    navigator.getGamepads = () => [pad.connected ? pad : null, null, null, null];
  });
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  // ?caster=0: the enemy keeps its bolts but drops no fields on the mage, so counts stay ours.
  await page.goto(`http://127.0.0.1:${port}${SUB}mage.html?seed=7&caster=0`);
  await page.waitForFunction(() => (window.__mage?.frames ?? 0) > 20, null, { timeout: 90_000 });
  const mage = () => page.evaluate(() => JSON.parse(JSON.stringify({ frames: window.__mage.frames, drawCalls: window.__mage.drawCalls, yaw: window.__mage.yaw, mage: window.__mage.mage, hud: window.__mage.hud })));
  const count = (h, prefix) => Object.entries(h?.counts ?? {}).filter(([k]) => k.startsWith(prefix)).reduce((a, [, n]) => a + n, 0);
  const waitHud = (fn, arg, ms = 15_000) =>
    page.waitForFunction(fn, arg, { timeout: ms, polling: 100 }).then(
      () => true,
      () => false
    );

  let s = await mage();
  check('page starts', s.frames > 20 && !!s.hud, `frames ${s.frames}`);
  check('draw calls <= 50', s.drawCalls > 0 && s.drawCalls <= 50, `${s.drawCalls}`);
  check('loadout is three fields', s.hud?.loadout?.length === 3, JSON.stringify(s.hud?.loadout));
  await page.screenshot({ path: join(out, 'mage-start.png') });

  // Keyboard: walk right on screen for a moment.
  const start = { ...s.mage };
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(700);
  await page.keyboard.up('KeyD');
  s = await mage();
  check('D walks the mage', Math.hypot(s.mage.x - start.x, s.mage.z - start.z) > 0.3, `moved ${Math.hypot(s.mage.x - start.x, s.mage.z - start.z).toFixed(2)} m`);

  // Aim a little to the right of the mage (the camera follows it to the middle), drop a field, cast a Bolt through it.
  await page.mouse.move(640 + 160, 400);
  await page.waitForTimeout(200);
  await page.keyboard.press('Digit1');
  check('1 drops a field at the cursor', await waitHud(() => (window.__mage.hud?.fields?.length ?? 0) >= 1), JSON.stringify((await mage()).hud?.fields));
  await page.waitForTimeout(300);
  await page.mouse.down({ button: 'left' });
  await page.mouse.up({ button: 'left' });
  check('left click casts a Bolt', await waitHud(() => Object.keys(window.__mage.hud?.counts ?? {}).some((k) => k.startsWith('bolt:'))));
  await page.waitForTimeout(700);
  s = await mage();
  check('the Bolt crossed the field', Object.keys(s.hud.counts).some((k) => k.startsWith('bolt:') && !k.startsWith('bolt:plain')) || s.hud.log.some((l) => /Bolt: (?!plain)/.test(l)), JSON.stringify(s.hud.log));
  await page.screenshot({ path: join(out, 'mage-bolt.png') });

  for (const [key, shape] of [['KeyQ', 'wall'], ['KeyE', 'zone'], ['KeyR', 'arm'], ['Space', 'dodge'], ['KeyF', 'staff']]) {
    await page.waitForFunction(() => (window.__mage.hud?.recover ?? 1) <= 0 && (window.__mage.hud?.dodge ?? 1) <= 0, null, { timeout: 10_000 }).catch(() => {});
    await page.keyboard.press(key);
    check(`${key} casts ${shape}`, await waitHud((p) => Object.keys(window.__mage.hud?.counts ?? {}).some((k) => k.startsWith(p)), `${shape}:`));
  }
  await page.screenshot({ path: join(out, 'mage-casts.png') });

  const yaw0 = (await mage()).yaw;
  await page.keyboard.press('KeyZ');
  await page.waitForTimeout(600);
  const yaw1 = (await mage()).yaw;
  check('Z turns the camera a quarter', Math.abs(Math.abs(yaw1 - yaw0) - Math.PI / 2) < 0.01, `${yaw0.toFixed(2)} -> ${yaw1.toFixed(2)}`);
  // Walk "right on screen" again: the camera's frame turned, so the world direction must differ.
  const before = (await mage()).mage;
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(500);
  await page.keyboard.up('KeyD');
  const after = (await mage()).mage;
  const d1 = { x: after.x - before.x, z: after.z - before.z };
  const d0 = { x: s.mage.x - start.x, z: s.mage.z - start.z };
  const cos = (d0.x * d1.x + d0.z * d1.z) / (Math.hypot(d0.x, d0.z) * Math.hypot(d1.x, d1.z) || 1);
  check('D follows the turned camera', Math.abs(cos) < 0.35, `cos ${cos.toFixed(2)}`);
  await page.screenshot({ path: join(out, 'mage-turned.png') });
  await page.keyboard.press('KeyC');
  await page.waitForTimeout(600);
  check('C turns it back', Math.abs((await mage()).yaw - yaw0) < 0.01);

  // Gamepad (stubbed).
  const pad = (fn) => page.evaluate(fn);
  const btn = (i, on) => page.evaluate(([i, on]) => Object.assign(window.__pad.buttons[i], { pressed: on, value: on ? 1 : 0 }), [i, on]);
  await pad(() => (window.__pad.connected = true));
  const p0 = (await mage()).mage;
  await pad(() => (window.__pad.axes[0] = 1));
  await page.waitForTimeout(600);
  await pad(() => (window.__pad.axes[0] = 0));
  const p1 = (await mage()).mage;
  check('left stick moves', Math.hypot(p1.x - p0.x, p1.z - p0.z) > 0.3, `${Math.hypot(p1.x - p0.x, p1.z - p0.z).toFixed(2)} m`);
  await page.waitForTimeout(200);
  const fields0 = (await mage()).hud.fields.length;
  const drops0 = (await mage()).hud.fields.map((f) => f.left);
  await btn(14, true);
  await page.waitForTimeout(150);
  await btn(14, false);
  check('D-pad tap drops a field', await waitHud((n) => window.__mage.hud.fields.length !== n || window.__mage.hud.fields.some((f) => f.left > 7.5), fields0), JSON.stringify(drops0));
  await page.waitForFunction(() => (window.__mage.hud?.recover ?? 1) <= 0, null, { timeout: 10_000 }).catch(() => {});
  const bolts = count((await mage()).hud, 'bolt:');
  await btn(7, true);
  await page.waitForTimeout(120);
  await btn(7, false);
  check('RT casts a Bolt', await waitHud((n) => Object.entries(window.__mage.hud.counts).filter(([k]) => k.startsWith('bolt:')).reduce((a, [, v]) => a + v, 0) > n, bolts));
  await page.waitForFunction(() => (window.__mage.hud?.recover ?? 1) <= 0, null, { timeout: 10_000 }).catch(() => {});
  const walls = count((await mage()).hud, 'wall:');
  await btn(5, true);
  await page.waitForTimeout(120);
  await btn(5, false);
  check('RB casts a Wall', await waitHud((n) => Object.entries(window.__mage.hud.counts).filter(([k]) => k.startsWith('wall:')).reduce((a, [, v]) => a + v, 0) > n, walls));
  await page.waitForFunction(() => (window.__mage.hud?.dodge ?? 1) <= 0, null, { timeout: 10_000 }).catch(() => {});
  const dodges = count((await mage()).hud, 'dodge:');
  await btn(0, true);
  await page.waitForTimeout(120);
  await btn(0, false);
  check('A dodges', await waitHud((n) => Object.entries(window.__mage.hud.counts).filter(([k]) => k.startsWith('dodge:')).reduce((a, [, v]) => a + v, 0) > n, dodges));
  const y0 = (await mage()).yaw;
  await btn(11, true);
  await page.waitForTimeout(120);
  await btn(11, false);
  await page.waitForTimeout(600);
  check('right stick click turns the camera', Math.abs(Math.abs((await mage()).yaw - y0) - Math.PI / 2) < 0.01);
  await page.screenshot({ path: join(out, 'mage-pad.png') });

  s = await mage();
  check('draw calls <= 50 after casting', s.drawCalls <= 50, `${s.drawCalls}`);
  check('zero console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  console.error(e);
  failures++;
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `smoke:mage: ${failures} failed` : 'smoke:mage: all ok');
process.exit(failures ? 1 : 0);
