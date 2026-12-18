/**
 * The few shared constants of Revenant's `src/sim/defs.ts` that the copied
 * level format, room builder and wall cut use. Revenant's archetypes and its
 * CONFIG stay in Revenant.
 *
 * Pure data: no Three, no DOM, no module-level mutable state.
 */

/**
 * Revenant's `state` byte of its revivables (corpses, trees, roots, shrubs).
 * The wall cut (`client/cover.ts`) reads it; in Wraithweave nothing sets it
 * yet, so every piece counts as resting.
 */
export const STAGE = { DEAD: 0, STIR: 1, WAKE: 2, ALIVE: 3, DECAY: 4, FROZEN: 5 } as const;

/** Revenant's persistence rules, which its level format can name in `rules`. */
export type Persistence = 'permanent' | 'inside' | 'byKind' | 'held';
export const PERSISTENCE_MODES: readonly Persistence[] = ['permanent', 'inside', 'byKind', 'held'];
