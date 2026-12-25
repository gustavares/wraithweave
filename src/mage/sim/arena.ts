/**
 * The mage test's arena: a walled room in Revenant's level format (src/kit;
 * so the client draws it with the tile kit, cliffs and wall cut, and the grade
 * pass knows its walls), with the training cast placed in it.
 *
 * Pure data: no Three, no DOM, no module-level mutable state.
 */
import { Tilemap } from 'gravemind/core';
import { TILE, buildRoomData, parseLevel, type Level, type RoomData } from '../../kit/sim/index.js';
import { EMO, type Emotion, type EnemySet, type Family } from './config.js';

const TERRAIN = [
  '########################',
  '#......................#',
  '#......................#',
  '#......................#',
  '#........##............#',
  '#......................#',
  '#......................#',
  '#......................#',
  '#......................#',
  '#......................#',
  '#......................#',
  '#...............##.....#',
  '#......................#',
  '#......................#',
  '#......................#',
  '########################'
];

function arenaLevel(): Level {
  // parseLevel throws with every problem listed if the arena is ever malformed.
  return parseLevel(
    JSON.stringify({
      version: 1,
      name: 'mage-arena',
      terrain: TERRAIN,
      entities: [{ id: 'start', type: 'start', at: [4, 8] }],
      links: []
    })
  );
}

export const ARENA_LEVEL: Level = arenaLevel();
export const ARENA_ROOM: RoomData = buildRoomData(ARENA_LEVEL);

/** Where the training cast stands (world units, tile centres). */
export const ARENA_SPOTS = {
  mage: { x: 4.5, z: 8.5 },
  ally: { x: 9.5, z: 6.5 },
  dummies: [
    { x: 15.5, z: 6.5 },
    { x: 16.5, z: 9.5 },
    { x: 14.5, z: 12.5 }
  ],
  /** The set 'row': close enough for one slash to catch several. */
  row: [
    { x: 12.5, z: 7.2 },
    { x: 14.3, z: 8.1 },
    { x: 16.1, z: 9 },
    { x: 13.4, z: 10.8 },
    { x: 15.6, z: 11.8 }
  ],
  caster: { x: 20.5, z: 8.5 },
  grave: { x: 9.5, z: 11.5 }
} as const;

/** One enemy of a family set: where it stands and what it carries. */
export interface FoeSpot {
  family: Exclude<Family, 'heart'>;
  x: number;
  z: number;
  /** The Unquiet's emotion, or a demon's counter field. */
  emo?: Emotion;
  /** A demon's name (placeholders, mine), learned at its name stone. */
  name?: string;
  stone?: { x: number; z: number };
  /** A boss's hidden heart. */
  heart?: { x: number; z: number };
  /** A dark sorcerer's three fields. */
  fields?: readonly [Emotion, Emotion, Emotion];
}

/**
 * The family sets the arena spawns (all mine to tune: who, where, which
 * emotions, the demons' names and counters). The training cast is
 * ARENA_SPOTS. The stones and the heart sit away from the fight, toward the
 * mage's side, so finding them is a walk.
 */
export const ENEMY_SPOTS: Record<Exclude<EnemySet, 'training' | 'row'>, readonly FoeSpot[]> = {
  beasts: [
    { family: 'beast', x: 17.5, z: 6.5 },
    { family: 'beast', x: 18.5, z: 8.5 },
    { family: 'beast', x: 17.5, z: 9.5 },
    { family: 'beast', x: 19.5, z: 7.5 }
  ],
  unquiet: [
    { family: 'unquiet', x: 17.5, z: 5.5, emo: EMO.rage },
    { family: 'unquiet', x: 19.5, z: 8.5, emo: EMO.fear },
    { family: 'unquiet', x: 17.5, z: 12.5, emo: EMO.hope }
  ],
  demons: [
    { family: 'demon', x: 18.5, z: 5.5, emo: EMO.hope, name: 'Vharok', stone: { x: 2.5, z: 2.5 } },
    { family: 'demon', x: 18.5, z: 12.5, emo: EMO.calm, name: 'Imzel', stone: { x: 2.5, z: 13.5 } },
    { family: 'boss', x: 20.5, z: 8.5, emo: EMO.grief, name: 'Koshar the Deathless', stone: { x: 13.5, z: 14.5 }, heart: { x: 9.5, z: 2.5 } }
  ],
  sorcerers: [
    { family: 'sorcerer', x: 19.5, z: 5.5, fields: [EMO.rage, EMO.grief, EMO.fear] },
    { family: 'sorcerer', x: 19.5, z: 11.5, fields: [EMO.calm, EMO.envy, EMO.hope] }
  ],
  hunters: [
    { family: 'hunter', x: 19.5, z: 6.5 },
    { family: 'hunter', x: 20.5, z: 8.5 },
    { family: 'hunter', x: 19.5, z: 10.5 }
  ],
  mix: [
    { family: 'beast', x: 17.5, z: 4.5 },
    { family: 'beast', x: 18.5, z: 5.5 },
    { family: 'unquiet', x: 15.5, z: 13.5, emo: EMO.rage },
    { family: 'unquiet', x: 20.5, z: 12.5, emo: EMO.grief },
    { family: 'demon', x: 20.5, z: 8.5, emo: EMO.hope, name: 'Vharok', stone: { x: 2.5, z: 2.5 } },
    { family: 'sorcerer', x: 21.5, z: 3.5, fields: [EMO.rage, EMO.fear, EMO.calm] },
    { family: 'hunter', x: 12.5, z: 13.5 }
  ],
  // For the six test spells: enough bodies to cut through, none that shrugs spells off.
  pack: [
    { family: 'beast', x: 17.5, z: 6.5 },
    { family: 'beast', x: 18.5, z: 8.5 },
    { family: 'beast', x: 17.5, z: 10.5 },
    { family: 'unquiet', x: 20.5, z: 5.5, emo: EMO.calm },
    { family: 'sorcerer', x: 21.5, z: 9.5, fields: [EMO.calm, EMO.hope, EMO.grief] }
  ]
};

/** The arena's solid tiles for movement and spells (walls and the void beyond the room). */
export function arenaTilemap(room: RoomData = ARENA_ROOM): Tilemap {
  const map = new Tilemap(room.width, room.height, { solid: [TILE.VOID, TILE.WALL, TILE.GAP] });
  for (let i = 0; i < room.width * room.height; i++) map.data[i] = room.tiles[i]!;
  return map;
}
