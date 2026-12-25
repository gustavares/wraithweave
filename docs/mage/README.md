# Mage test

A first playable version of the mage game's spell core. It started inside
Revenant (its PR 11) and moved here with the Revenant pieces it uses
(`src/kit/`). Single player in a small arena: three training dummies, a
teammate dummy (for ally effects and handing weapons), an enemy caster that
fires plain bolts and drops its own fields under you (a training aid; the
panel's checkbox turns the fields off), and a grave as a neutral, permanent
world field.

## Play it

- `npm run dev`, then open `http://localhost:5190/`.
- Or `npm run build` and serve `dist/game/`.
- `npm run build:artifact` writes `dist/artifact/`, the page with its models
  inlined (claude.ai artifacts do not serve `.glb` files).

URL switches: `?enemies=beasts|unquiet|demons|sorcerers|hunters|mix|row|pack` (start
with a family set; the panel's Enemies list does the same), `?seed=`,
`?caster=0` (the training enemy drops no fields), `?aura=8`
(the colour radius around you), `?grade=0`, `?scale=`, `?msaa=`, `?vh=`
(view height). `window.__mage` is the debug hook.

## Six spells to try (not decided)

Gus, 2026-12-25: "Build the six". They test one rule: cast through an area and
the spell turns into a different one, instead of the same bolt with an effect.
The rule is not locked; he decides after playing. The page opens with it on
(`?six=0`, or the card's checkbox, for the rules from before), on five dummies
close together (`?enemies=pack` for a fight), with the staff
(`?weapon=sword`). X, or D-pad down, swaps the weapon, and each weapon brings
the three emotions its spells need: Envy, Rage and Fear, or Envy, Grief and
Fear.

| Spell | Weapon | How | What happens |
|---|---|---|---|
| Goose | staff | Bolt through Envy, then Rage | a goose for 6 s, biting whoever is nearest |
| Echo chamber | staff | Zone on Envy | casts inside come out twice, the second a random way |
| Behind you | staff | dodge standing in Fear | out behind the nearest enemy, unseen for 3 s or until you attack |
| Row of statues | sword | Bolt through Grief | stone for 5 s; any push topples one, and it topples the next |
| Misery loves company | sword | Bolt through Grief, then Envy | linked for 9 s: hits, pushes, stone, geese and slows are shared |
| Pocket size | sword | Bolt through Envy, then Fear | three tiny ones for 10 s; whoever is left joins up again |

The sword's Bolt is a slash: 3 m wide, 10 m far, through everyone. Its close
hit is a cut. Orb, Wall, Zone and Arm are the staff's for now. With the rule on:

- Two areas of one emotion in a row count as one, so standing in an Echo
  chamber does not spoil the next spell.
- The enemy families keep their rules: witch hunters are not changed, a demon
  only by its counter emotion.
- `src/mage/sim/six.ts` lists them, their numbers are in `MAGE.six`, and
  `test/six.test.ts` plays each one. A world starts with the rule off.
- The plain look does not draw the sword in the mage's hand.

## Controls

| Action | Keyboard and mouse | Gamepad |
|---|---|---|
| Move | WASD / arrows | left stick |
| Aim | mouse | right stick (push = distance, 3–8 m) |
| Bolt | left click (hold repeats) | RT |
| Orb | right click | LT |
| Wall / Zone / Arm | Q / E / R | RB / LB / Y |
| Dodge | Space (along your movement) | A (along the left stick) |
| Staff hit (or swing the Arm weapon) | F | X |
| Throw or hand the weapon | G (aim at the ally to hand it) | B (nearest ally along the aim) |
| Drop field 1 / 2 / 3 | 1 / 2 / 3 at the cursor (6 m at most): tap and it spreads, hold and drag to push it | D-pad ◀ ▲ ▶ along the aim (4 m, or as far as the right stick is pushed): tap and it spreads, hold and tilt the right stick to push it |
| Swap staff and sword | X | D-pad ▼ |
| Turn the camera 90° | Z / C | right stick click |
| Zoom | wheel, = / − | — |
| Restart | Backspace | Back |
| Controls card | H | Start |

Movement follows the camera, so it stays right at every quarter turn.

## What is in it

All from the decisions on the "Mage game so far" page:

- **Fields:** Rage, Fear, Grief, Hope, Envy, Calm. You bring 3 (the panel's
  picker, kept in `localStorage` `wraithweave.loadout.v1`). Team-owned (yours
  bright, an enemy's dark, both in the spell's own colour), about 8 s each, 3 at most (a new one replaces the
  oldest), dropped where you aim. The grave is a neutral permanent field.
- **They spread on their own** (Gus, 2026-12-23): you pick where a field starts
  and which way to push it, not where it ends up. It bursts where it lands and
  runs over uneven ground like fire for about 1.4 s, ever slower, over about as
  much ground as the old circle. A tap spreads all round. Held and dragged
  (0.8 m or more), it is pushed that way, hardest at 5 m, but it veers, bends
  and goes more or less far each time: at full push it covers a spot 3 m ahead
  about three times in four and one 4 m ahead about half the time. Walls stop
  it, it flows round rocks and through doorways. The aim shows only where it
  starts and the way it is pushed. A zone cast on a pushed field spreads the
  same way; Fear pushes out across the nearest edge. Every rule asks the same
  ground (`inField`, `src/mage/sim/shapes.ts`), and the client makes the same
  grid to draw. `?shapes=0` goes back to circles for tests.
  Tried and turned down the same day: a fixed shape per emotion, random
  outlines, and a strip exactly where you dragged it. This arena has no
  doorway: that case is only in `test/shapes.test.ts`. Letting spells reshape
  a field is a later idea.
- **Standing effects,** ally side and enemy side, for every field.
- **Two-field order:** a Bolt or Orb carries the first field it crosses
  and lands as the second.
- **Plain casts:** no field means ghost energy with a basic effect and a
  faster recovery.
- **Seven finishers:** Bolt, Orb, Wall, Zone and Arm take the field under
  your aim (Bolt and Orb the fields they cross); dodge and staff hit take
  the field you stand in.
- **Arm:** a weapon from the field, the grave or empty ground (ghost blade);
  replaces the staff for about 5 hits or 10 s, one at a time, ends with a
  strong hit, can be thrown (strong hit) or handed to the ally.

## Who stands in the arena

The panel's **Enemies** list picks who stands in the arena: the training
cast, one of the five enemy families (locked 2026-12-18), or a mix of all
five. A family set fights back, and its enemies fall for good; when a set is
wiped out it comes back after 4 s. **Spawn them again** resets it at once.
The side panel lists who is left and what each one is.

The training cast: three training dummies drawn as ghost-blue Unquiet wisps
(no emotion, they never die) and the training caster drawn as a dark
sorcerer (it fires plain bolts and drops its fields on you).

The five families, each with one rule against fields
(`src/mage/sim/game.ts`, "family rules"; numbers in `MAGE.beast`,
`MAGE.unquiet`, `MAGE.demon`, `MAGE.boss`, `MAGE.sorcerer`, `MAGE.hunter`;
who stands where in `ENEMY_SPOTS`, `src/mage/sim/arena.ts`):

- **Beasts** (a pack of four hounds): no emotions, so every field works on
  them at face value. Fear scatters the whole pack near the one it reaches,
  each beast running its own way. Rage sends one into a frenzy (red tint):
  faster, harder bites, and it goes for whatever is nearest, its own pack
  included. They run at you and bite.
- **The Unquiet** (three spirits, Rage, Fear and Hope, tinted in their
  emotion): a spell or field of their own emotion feeds them (heals); its
  opposite hurts 2.5 times over (and drains them while they stand in it).
  When one falls it leaves a neutral field of its emotion that anyone can
  cast through for 8 s. They float at 5 m and shoot bolts carrying their
  emotion.
- **Demons** (Vharok and Imzel, and the demon lord Koshar the Deathless):
  everything but their one counter field does nothing to them, effects
  included. Walk up to a demon's name stone to learn its name: the side
  panel then shows its counter, and the counter hurts it 1.5 times more.
  The demon lord takes nothing at all while its heart beats: the heart is
  hidden in the arena (it shows when you come within 5 m) and any hit
  breaks it. Demons walk up and claw; the lord smashes all around it.
- **Dark sorcerers** (two, each with three fields): keep 7 m away, lay their
  own fields under their target and cast bolts through them. Envy takes
  their fields: drop your Envy field on one, or send a spell carrying Envy
  through it, and it is yours. A staff hit on an enemy spell sends it back
  at its caster as its opposite (the Loom reversal; works on any enemy bolt
  or orb).
- **Witch hunters** (three): a side of their own that fights everyone,
  other families included. They erase every field within 3 m of them (the
  grave's stays), take a quarter of anything that carries an emotion and
  none of its effects, and take plain casts, the ghost blade and plain staff
  hits in full. They walk up and cut.

All of them are code-made placeholders (`src/mage/client/figures.ts`) until
forge makes real models. The mage and the ally still use Revenant's hero
model.

## Choices made here (not decided)

These are first guesses, all in `MAGE` (`src/mage/sim/config.ts`), for the
playtest to settle: the grave is a Grief field; a field-crossed cast
recovers 1.6x slower than a plain one; a Zone cast on a field turns it into
a bigger, longer field; friendly fire is off; dummies never die (they reset);
the mage is downed for 1.5 s and stands back up at the start.

For the enemy families (added 2026-12-19, all mine to change):

- **Opposites:** Rage and Calm, Fear and Envy, Grief and Hope (`OPPOSITE`
  in `config.ts`). The Unquiet are hurt by their opposite; the Loom reversal
  turns a spell into its opposite.
- **The Loom reversal:** a staff hit (not an Arm weapon) that reaches an
  enemy bolt or orb sends it back at its caster as yours, carrying the
  opposite emotion and landing as the opposite.
- **The Unquiet:** a matching hit heals them by its damage; the opposite
  does 2.5x; standing in a matching field heals 6/s, in the opposite field
  drains 8/s (any field, world ones too); the field they drop is neutral.
- **Demons:** counters Vharok = Hope, Imzel = Calm, Koshar = Grief (the
  grave is Grief). Nothing else gets through (`MAGE.demon.chip` is 0).
  Names are learned at a stone (walk within 1.3 m). The heart breaks to any
  hit, and the lord is then a demon like the others.
- **Envy and sorcerers' fields:** an Envy field takes any other side's field
  whose centre lies inside it; a bolt or orb carrying Envy (first or second
  field) takes the fields it passes through. A taken field keeps its time
  and can't be taken back.
- **Witch hunters:** they erase fields within 3 m of their centre and resist
  emotions to 25%. Everyone picks the nearest body of another side, so
  hunters and the enemy side fight each other.
- **Behaviour:** no pathfinding; everyone walks straight at their target.
  Numbers (hp, speed, damage, timing) are first guesses.

## Code

- `src/mage/sim/` — the pure sim on gravemind's `World` (no Three, no DOM,
  no `Math.random`): `config.ts` (archetypes, emotions, colours, every
  number), `arena.ts` (the arena in Revenant's level format, `src/kit/`), `game.ts`
  (commands, fields, finishers, the ally, the training caster, the enemy families and their rules, the HUD).
  Tests: `test/mage.test.ts`.
- `src/mage/client/` — `input.ts` (both layouts), `hud.ts`, `marks.ts`
  (field discs, rings, reticle, swings and chains: placeholder visuals),
  `figures.ts` (the enemies' code-made placeholder figures).
- `src/mage/main.ts` — the page: Revenant's renderer setup, tiles, grade
  pass, glow sprites and models (from `src/kit/`), the camera's quarter
  turns, and walls that sink along the camera's real view.
- `src/kit/` — the pieces copied from Revenant; its README lists them.
- `npm run smoke` (after `npm run build`) — the page in headless Chromium,
  with a stubbed gamepad. Screenshots go to `dist/smoke/`.
