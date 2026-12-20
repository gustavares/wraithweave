# The kit: pieces copied from Revenant

The arena, its look and the wall cut come from Revenant
(`gustavares/revenant`), copied at its commit `c63ce0e` (PR 11's branch). Only
what the mage game uses came over; Revenant's own game (its sim, its
corpses and their rising, links, editor, wiki) stayed there, and so did its
corpse model. The two copies now evolve apart.

| Here | From Revenant | Changes |
| --- | --- | --- |
| `sim/level.ts` | `src/sim/level.ts` | the level format, without the `corpse` entity |
| `sim/room.ts` | `src/sim/room.ts` | the proof of concept's room, its JSON import and the corpse list dropped |
| `sim/defs.ts` | `src/sim/defs.ts` | only the persistence modes |
| `client/grade.ts` | `src/client/grade.ts` | none but comments (the aura grade pass) |
| `client/halos.ts` | `src/client/halos.ts` | none but comments (additive glow sprites) |
| `client/level.ts` | `src/client/level.ts` | tiles, cliffs, walls; the lit-bodies argument removed |
| `client/cover.ts` | `src/client/cover.ts` | which walls sink: only the player's, the lit-corpse rule removed |
| `client/models.ts` | `src/client/models.ts` | none (model loading, inlined in the artifact build) |
| `public/models/{player,tiles}.glb` | `public/models/` | none (gravemind-forge models); Revenant's `corpse.glb` left out |
