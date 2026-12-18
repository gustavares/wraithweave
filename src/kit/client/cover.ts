/**
 * Which walls sink. A wall standing between the camera and the player sinks
 * into the floor, so the player is never hidden; so does a wall in front of a
 * body the light reaches (a corpse stirring, waking, hunting, or resting after
 * the life cap put it out), so its waking shows where it lies instead of behind
 * a wall (Gus, 2026-11-24, after renders of the kit's rooms 3 and 9:
 * docs/wiki/tech/playtest-data.md). A frozen risen or a lying corpse out of the
 * light keeps its walls.
 *
 * Pure (no Three, no DOM): `Level` in level.ts animates what this decides,
 * and test/cover.test.ts holds it to the kit rooms' hidden corpses.
 */
import { STAGE } from '../sim/index.js';

/** Unit direction of the camera's ground-plane view (from the default rig offset (20, 28, 20)). */
const VIEW = Math.SQRT1_2;

/** Whether a wall whose centre is (wx, wz) covers what stands at (x, z): in front of it along the view, close to its screen column. */
export function covers(wx: number, wz: number, x: number, z: number): boolean {
  const depth = (wx - x + (wz - z)) * VIEW;
  const side = Math.abs(wx - x - (wz - z)) * VIEW;
  return depth > -0.2 && depth < 3.2 && side < 1.6;
}

/**
 * Whether a corpse is in the light: stirring, waking, or risen and hunting (a
 * risen hunts only while lit), or `resting` (the HUD's list: the cap put it out
 * where the light is, and it lies there until the light leaves).
 */
export function litBody(stage: number, resting = false): boolean {
  return resting || stage === STAGE.STIR || stage === STAGE.WAKE || stage === STAGE.ALIVE;
}

/** Whether the wall whose centre is (wx, wz) sinks: it covers the player at (px, pz) or a lit body (`lit` holds x, z pairs). */
export function sinks(wx: number, wz: number, px: number, pz: number, lit: readonly number[]): boolean {
  if (covers(wx, wz, px, pz)) return true;
  for (let i = 0; i + 1 < lit.length; i += 2) if (covers(wx, wz, lit[i]!, lit[i + 1]!)) return true;
  return false;
}
