# Looks

A study of how wraithweave could look, in the running mage test. Nothing here
changes the game: `index.html` is as it was. `looks.html` plays the same sim
with the same controls and switches between four drawings while it runs:
Today, Ash and emotion, Candlelit crypt, Ink and colour. Waiting for Gus to
pick one before it goes into the game.

- `npm run dev`, then `/looks.html`; `npm run build:looks` writes `dist/looks/`
  with the models inlined.
- `?look=today|ash|crypt|ink`, `?demo=0`, `?scale=`, `?msaa=0|4`, `?lights=n`,
  `?seed=`, `?enemies=`.
- `src/looks/styles.ts` holds each look as numbers. The figures, arena, rocks
  and stone texture are made in code (`sdf.ts`, `figures.ts`, `arena3d.ts`,
  `surfaces.ts`): no outside models or textures, so no licences to track.
- A look draws through the engine's `PostPass` with no engine change, but it
  uses shadows and up to 14 pooled point lights, past the phone budget in
  `gravemind-engine/docs/mobile-budget.md` (PC and console game).
- Fields: the emotion is the colour and moving pattern of the fill; the team is
  the colour and shape of the edge (players smooth, enemies thorned, neutral
  dashed). The bright part of the edge is the time left.
