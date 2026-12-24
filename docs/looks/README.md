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
- Fields have no outline (Gus, 2026-12-23: it "looks like HUD"). The emotion is
  what it does to the floor: Rage scorches it, Grief soaks it, Envy creeps over
  it, Fear, Hope and Calm lie on it as mist and light. Each thins out unevenly
  across its edge, and goes patch by patch when its time is up (the seconds
  are in the side panel). Its spell's colour is the only colour in it: no team
  blue or red (Gus, 2026-12-24). An enemy's area is the same colour gone dark,
  with black turning over in it and smoke rising; yours is bright, with sparks.

The field shader reads the rules' own grid (`src/mage/client/shapes.ts`), one
layer of a texture a field: when the spread gets to each spot. The rules' edge
runs through the middle of the ragged one, so what you see is about half a
metre soft, never a different place.
