/**
 * The shared constants of Revenant's `src/sim/defs.ts` that the copied level
 * format and room builder use. Revenant's archetypes and its
 * CONFIG stay in Revenant.
 *
 * Pure data: no Three, no DOM, no module-level mutable state.
 */

/** Revenant's persistence rules, which its level format can name in `rules`. */
export type Persistence = 'permanent' | 'inside' | 'byKind' | 'held';
export const PERSISTENCE_MODES: readonly Persistence[] = ['permanent', 'inside', 'byKind', 'held'];
