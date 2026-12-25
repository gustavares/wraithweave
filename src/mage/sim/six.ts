/**
 * Six spells to test one rule (not decided; Gus, 2026-12-25: "Build the six"):
 * cast through an area and the spell turns into a different one, instead of
 * the same bolt with an effect on it. Three with the staff, three with the
 * sword. Everything else casts the way it did before.
 *
 * Pure data and lookups; what each does is in game.ts, its numbers in
 * MAGE.six (config.ts). `state.six` turns the rule on: a world starts without
 * it, the page asks for it.
 */
import { EMO, type Emotion } from './config.js';

export type CarriedWeapon = 'staff' | 'sword';
export type SixId = 'goose' | 'echo' | 'behind' | 'statues' | 'linked' | 'chop';

export interface SixSpell {
  id: SixId;
  name: string;
  weapon: CarriedWeapon;
  /** What you cast, and the areas it goes through, in order. */
  cast: 'bolt' | 'zone' | 'dodge';
  areas: readonly Emotion[];
  does: string;
}

export const SIX: readonly SixSpell[] = [
  { id: 'goose', name: 'Goose', weapon: 'staff', cast: 'bolt', areas: [EMO.envy, EMO.rage], does: 'The enemy turns into a furious goose. It bites whoever is nearest, you too.' },
  { id: 'echo', name: 'Echo chamber', weapon: 'staff', cast: 'zone', areas: [EMO.envy], does: 'Stand in it and every spell comes out twice. The second goes in a random direction.' },
  { id: 'behind', name: 'Behind you', weapon: 'staff', cast: 'dodge', areas: [EMO.fear], does: 'You vanish and step out behind the nearest enemy, unseen until you attack.' },
  { id: 'statues', name: 'Row of statues', weapon: 'sword', cast: 'bolt', areas: [EMO.grief], does: 'Everyone in its path turns to stone. Push one over and it takes the next with it.' },
  { id: 'linked', name: 'Misery loves company', weapon: 'sword', cast: 'bolt', areas: [EMO.grief, EMO.envy], does: 'Everyone in its path is linked. Whatever happens to one happens to them all.' },
  { id: 'chop', name: 'Pocket size', weapon: 'sword', cast: 'bolt', areas: [EMO.envy, EMO.fear], does: 'Chops the enemy into three tiny ones. They are quick, but one hit sends them flying.' }
];

/** The areas each weapon's three spells need: only the middle one differs. */
export const SIX_LOADOUT: Record<CarriedWeapon, readonly [Emotion, Emotion, Emotion]> = {
  staff: [EMO.envy, EMO.rage, EMO.fear],
  sword: [EMO.envy, EMO.grief, EMO.fear]
};

export const sixSpell = (id: SixId): SixSpell => SIX.find((s) => s.id === id)!;

/** Which of the six this cast is, if any. `land` is the second area (none: one area). */
export function sixOf(weapon: CarriedWeapon, cast: SixSpell['cast'], emo: Emotion, land: Emotion = EMO.none): SixId | null {
  for (const s of SIX) if (s.weapon === weapon && s.cast === cast && s.areas[0] === emo && (s.areas[1] ?? EMO.none) === land) return s.id;
  return null;
}
