# CLAUDE.md — Wraithweave

The mage game: mages weave the emotions of the dead (Rage, Fear, Grief,
Hope, Envy, Calm) into spells. PC and console; co-op dungeons (up to 5) and
PvP. Gus's project. It reuses Revenant's look and movement
(`gustavares/revenant`) but is a separate game in its own repo.

Today the repo holds the mage test: the spell core in a training arena
(`docs/mage/README.md`), moved here from Revenant's PR 11.

## Layout
- `src/mage/sim/` — the pure sim (gravemind rules: no Three, no DOM, no
  `Math.random`, no module-level mutable state). Every number lives in
  `MAGE` (`src/mage/sim/config.ts`).
- `src/mage/client/` and `src/mage/main.ts` — the page (`index.html`).
- `src/looks/` — how the game is drawn: Ash and emotion (the default) and Ink
  and colour, switchable in the panel; `docs/looks/README.md`. `looks.html` is
  the study page with every look.
- `src/kit/` — pieces copied from Revenant (level format, room builder,
  grade pass, glow sprites, room view and wall cut, model loading); its
  README lists them. They evolve here on their own now.
- `public/models/` — gravemind-forge models (player, tiles). The enemies are
  code-made placeholders (`src/mage/client/figures.ts`) until forge makes real
  ones. No zombies or corpses: they belong to Gus's other game.
- `test/` — vitest over the pure sim.
- `docs/mage/` — the mage test's notes and smoke screenshots.

## Commands
- Needs `../gravemind-engine` checked out next to this repo: the engine is
  imported from its source (tsconfig `paths`, Vite aliases), as in Revenant.
  tsconfig also maps `three` to this repo's `@types/three`, so the engine
  checkout needs no `npm install` of its own to typecheck.
- `npm run check` — typecheck + tests. Run before every commit.
- `npm run dev` / `build` / `preview` — Vite, port 5190; `build` writes
  `dist/game/`.
- `npm run build:artifact` — `dist/artifact/` with the models inlined, for a
  claude.ai artifact (artifacts do not serve `.glb`).
- `npm run build:looks` — `dist/looks/`, the study page for an artifact.
- `npm run smoke` — after `build`: the page in headless Chromium
  (SwiftShader), keyboard, mouse and a stubbed gamepad, screenshots to
  `dist/smoke/`. Needs a Playwright Chromium (`/opt/pw-browsers` or
  `PW_CHROMIUM`).
- On Windows: `.gitattributes` keeps LF line endings, so files read by
  tests match on every machine.

## Rules
- Commits are authored as Gus: "Gustavo Tavares"
  <4625862+gustavares@users.noreply.github.com>. Never add Co-Authored-By
  or any other AI attribution, in commits or PR descriptions.
- Follow gravemind's rules in game code (`../gravemind-engine/CLAUDE.md`):
  pure sim, seeded randomness, no module-level mutable state, stock or Node
  materials only. Engine-shaped code belongs in gravemind.
