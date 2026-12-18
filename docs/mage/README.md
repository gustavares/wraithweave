# Mage test

A first playable version of the mage game's spell core. It started inside
Revenant (its PR 11) and moved here with the Revenant pieces it uses
(`src/kit/`). Single player in a small arena: three training dummies, a
teammate dummy (for ally effects and handing weapons), an enemy caster that
fires plain bolts and drops its own fields under you (a training aid; the
panel's checkbox turns the fields off), and a grave as a neutral, permanent
world field.

## Play it

- `npm run dev`, then open `http://localhost:5190/`.
- Or `npm run build` and serve `dist/game/`.
- `npm run build:artifact` writes `dist/artifact/`, the page with its models
  inlined (claude.ai artifacts do not serve `.glb` files).

URL switches: `?seed=`, `?caster=0` (the enemy drops no fields), `?aura=8`
(the colour radius around you), `?grade=0`, `?scale=`, `?msaa=`, `?vh=`
(view height). `window.__mage` is the debug hook.

## Controls

| Action | Keyboard and mouse | Gamepad |
|---|---|---|
| Move | WASD / arrows | left stick |
| Aim | mouse | right stick (push = distance, 3–8 m) |
| Bolt | left click (hold repeats) | RT |
| Orb | right click | LT |
| Wall / Zone / Arm | Q / E / R | RB / LB / Y |
| Dodge | Space (along your movement) | A (along the left stick) |
| Staff hit (or swing the Arm weapon) | F | X |
| Throw or hand the weapon | G (aim at the ally to hand it) | B (nearest ally along the aim) |
| Drop field 1 / 2 / 3 | 1 / 2 / 3 at the cursor (6 m at most) | D-pad ◀ ▲ ▶: tap 4 m, hold slides to 6 m, release drops |
| Turn the camera 90° | Z / C | right stick click |
| Zoom | wheel, = / − | — |
| Restart | Backspace | Back |
| Controls card | H | Start |

Movement follows the camera, so it stays right at every quarter turn.

## What is in it

All from the decisions on the "Mage game so far" page:

- **Fields:** Rage, Fear, Grief, Hope, Envy, Calm. You bring 3 (the panel's
  picker, kept in `localStorage` `wraithweave.loadout.v1`). Team-owned in
  your team's colour, about 8 s each, 3 at most (a new one replaces the
  oldest), dropped where you aim. The grave is a neutral permanent field.
- **Standing effects,** ally side and enemy side, for every field.
- **Two-field order:** a Bolt or Orb carries the first field it crosses
  and lands as the second.
- **Plain casts:** no field means ghost energy with a basic effect and a
  faster recovery.
- **Seven finishers:** Bolt, Orb, Wall, Zone and Arm take the field under
  your aim (Bolt and Orb the fields they cross); dodge and staff hit take
  the field you stand in.
- **Arm:** a weapon from the field, the grave or empty ground (ghost blade);
  replaces the staff for about 5 hits or 10 s, one at a time, ends with a
  strong hit, can be thrown (strong hit) or handed to the ally.

## Choices made here (not decided)

These are first guesses, all in `MAGE` (`src/mage/sim/config.ts`), for the
playtest to settle: the grave is a Grief field; a field-crossed cast
recovers 1.6x slower than a plain one; a Zone cast on a field turns it into
a bigger, longer field; friendly fire is off; dummies never die (they reset);
the mage is downed for 1.5 s and stands back up at the start.

## Code

- `src/mage/sim/` — the pure sim on gravemind's `World` (no Three, no DOM,
  no `Math.random`): `config.ts` (archetypes, emotions, colours, every
  number), `arena.ts` (the arena in Revenant's level format, `src/kit/`), `game.ts`
  (commands, fields, finishers, the ally and the enemy caster, the HUD).
  Tests: `test/mage.test.ts`.
- `src/mage/client/` — `input.ts` (both layouts), `hud.ts`, `marks.ts`
  (field discs, rings, reticle, swings and chains: placeholder visuals).
- `src/mage/main.ts` — the page: Revenant's renderer setup, tiles, grade
  pass, glow sprites and models (from `src/kit/`), the camera's quarter
  turns, and walls that sink along the camera's real view.
- `src/kit/` — the pieces copied from Revenant; its README lists them.
- `npm run smoke` (after `npm run build`) — the page in headless Chromium,
  with a stubbed gamepad. Screenshots go to `dist/smoke/`; the ones in
  `docs/mage/smoke/` are from the run in Revenant's PR 11.
