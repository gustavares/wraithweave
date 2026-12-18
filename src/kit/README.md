# The kit: pieces copied from Revenant

The arena, its look and the wall cut come from Revenant
(`gustavares/revenant`), copied at its commit `c63ce0e` (PR 11's branch). Only
what the mage game uses came over; Revenant's own game (its sim, risen,
links, editor, wiki) stayed there. The two copies now evolve apart.

| Here | From Revenant | Changes |
| --- | --- | --- |
| `sim/level.ts` | `src/sim/level.ts` | none (the level format) |
| `sim/room.ts` | `src/sim/room.ts` | the proof of concept's room and its JSON import dropped |
| `sim/defs.ts` | `src/sim/defs.ts` | only `STAGE` and the persistence modes |
| `client/grade.ts` | `src/client/grade.ts` | none (the aura grade pass) |
| `client/halos.ts` | `src/client/halos.ts` | none (additive glow sprites) |
| `client/level.ts` | `src/client/level.ts` | none (tiles, cliffs, walls) |
| `client/cover.ts` | `src/client/cover.ts` | none (which walls sink) |
| `client/models.ts` | `src/client/models.ts` | none (model loading, inlined in the artifact build) |
| `public/models/{player,corpse,tiles}.glb` | `public/models/` | none (gravemind-forge models) |
