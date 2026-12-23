# Looks

The game (`index.html`) opens on **Ash and emotion**; its panel's Look list
switches to **Ink and colour** or to **Plain**, the drawing from before the
looks, which is by far the fastest. The choice is kept in the browser. Gus,
2026-12-22: in doubt between Ash and Ink, so start with one and be able to
switch later.

`looks.html` is the study page: every look on buttons (Candlelit crypt too)
over a demo mage. Both pages run `src/mage/main.ts`.

- `npm run dev`, then `/` or `/looks.html`; `npm run build:looks` writes
  `dist/looks/` with the models inlined.
- `?look=today|ash|crypt|ink`, `?scale=`, `?msaa=0|4`, `?lights=n`; on the
  study page also `?demo=0`.
- `src/looks/styles.ts` holds each look as numbers. The figures, arena, rocks
  and stone texture are made in code (`sdf.ts`, `figures.ts`, `arena3d.ts`,
  `surfaces.ts`): no outside models or textures, so no licences to track.
- **Keep both looks open:** paint every surface in full colour and let the look
  drain it (`sat` in `styles.ts`). Nothing may be made for one look only.
- A look draws through the engine's `PostPass` with no engine change, but uses
  shadows and 10 pooled point lights, past the phone budget in
  `gravemind-engine/docs/mobile-budget.md` (this is a PC and console game).
- Fields: the emotion is the colour and moving pattern of the fill; the team is
  the colour and shape of the edge (players smooth, enemies thorned, neutral
  dashed). The bright part of the edge is the time left.

Fields and zones have uneven outlines. Each reaches the field shader as a layer
of two textures made from the rules' own grid (`src/mage/client/shapes.ts`):
how far it is to the edge, and how far round the edge for thorns, dashes and
the life left. So the drawn edge is where the effect ends; the low wall of
light and Plain's outline are traced from the same grid.
