/**
 * Which walls sink. A wall standing between the camera and the player sinks
 * into the floor, so the player is never hidden.
 *
 * Pure (no Three, no DOM): `Level` in level.ts animates what this decides.
 * The mage page passes its own rule (`cut`) that follows the camera's quarter
 * turns; this one is the fixed view's.
 */

/** Unit direction of the camera's ground-plane view (from the default rig offset (20, 28, 20)). */
const VIEW = Math.SQRT1_2;

/** Whether a wall whose centre is (wx, wz) covers what stands at (x, z): in front of it along the view, close to its screen column. */
export function covers(wx: number, wz: number, x: number, z: number): boolean {
  const depth = (wx - x + (wz - z)) * VIEW;
  const side = Math.abs(wx - x - (wz - z)) * VIEW;
  return depth > -0.2 && depth < 3.2 && side < 1.6;
}
