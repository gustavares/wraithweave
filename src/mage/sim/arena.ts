/**
 * The mage test's arena: a walled room in Revenant's level format (src/kit;
 * so the client draws it with the tile kit, cliffs and wall cut, and the grade
 * pass knows its walls), with the training cast placed in it.
 *
 * Pure data: no Three, no DOM, no module-level mutable state.
 */
import { Tilemap } from 'gravemind/core';
import { TILE, buildRoomData, parseLevel, type Level, type RoomData } from '../../kit/sim/index.js';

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
  caster: { x: 20.5, z: 8.5 },
  grave: { x: 9.5, z: 11.5 }
} as const;

/** The arena's solid tiles for movement and spells (walls and the void beyond the room). */
export function arenaTilemap(room: RoomData = ARENA_ROOM): Tilemap {
  const map = new Tilemap(room.width, room.height, { solid: [TILE.VOID, TILE.WALL, TILE.GAP] });
  for (let i = 0; i < room.width * room.height; i++) map.data[i] = room.tiles[i]!;
  return map;
}
