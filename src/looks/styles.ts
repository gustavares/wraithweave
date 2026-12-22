/**
 * The looks, as numbers: the same scene, figures and effects under a different
 * light, palette and finish. `today` is the game as it stands and uses none of
 * this. Colours are sRGB hex.
 */
export type LookId = 'today' | 'ash' | 'crypt' | 'ink';

export interface Style {
  id: LookId;
  name: string;
  /** Flat bands of light and drawn outlines instead of soft shading. */
  toon: boolean;
  /** How much of the surfaces' own colour stays (0 = grey world). */
  sat: number;
  /** Albedo scale. */
  bright: number;
  sun: { color: number; power: number; at: [number, number, number] };
  sky: { up: number; down: number; power: number };
  rim: { color: number; power: number; sharp: number };
  void: number;
  /** Mist: colour, thickness by the floor, thickness with depth below it, how much it takes from nearby light. */
  mist: { color: number; floor: number; deep: number; glow: number };
  bloom: { power: number; threshold: number };
  ao: number;
  exposure: number;
  contrast: number;
  /** Tints of the darks and the brights. */
  shade: number;
  tone: number;
  vignette: number;
  grain: number;
  /** Spell and field light on the world. */
  spell: number;
  /** Candles and torches. */
  flame: { color: number; power: number };
  stone: number;
  stone2: number;
  wall: number;
  moss: number;
  outline: number;
  /** How far figures are lifted from the floor. */
  lift: number;
}

export const STYLES: Record<Exclude<LookId, 'today'>, Style> = {
  // The Limbo mood kept and finished: a grey, misty world where only the emotions have colour.
  ash: {
    id: 'ash', name: 'Ash and emotion', toon: false, sat: 0.06, bright: 0.92,
    sun: { color: 0xe4ebf2, power: 2.3, at: [-5, 13, 10] },
    sky: { up: 0x9aa6b2, down: 0x2a2d31, power: 1.15 },
    rim: { color: 0xdfe9f2, power: 0.75, sharp: 2.6 },
    void: 0x5d656c,
    mist: { color: 0x9aa4ab, floor: 0.2, deep: 0.55, glow: 0.34 },
    bloom: { power: 0.62, threshold: 0.95 }, ao: 1.15, exposure: 0.92, contrast: 1.16, shade: 0x0b0e12, tone: 0xf3f5f4, vignette: 0.72, grain: 0.028, spell: 1.0,
    flame: { color: 0xdfe6ee, power: 0.35 }, stone: 0x8b8d8e, stone2: 0x6f7274, wall: 0x54575a, moss: 0x4d5250, outline: 0, lift: 2.1
  },
  // A dark crypt lit by candles: warm pools, cold moon, worn stone.
  crypt: {
    id: 'crypt', name: 'Candlelit crypt', toon: false, sat: 1, bright: 0.86,
    sun: { color: 0x9ab6ec, power: 1.9, at: [-6, 14, 9] },
    sky: { up: 0x6a80b0, down: 0x3a2c26, power: 1.7 },
    rim: { color: 0x8fb4ff, power: 1.0, sharp: 2.4 },
    void: 0x0b111d,
    mist: { color: 0x24344f, floor: 0.12, deep: 0.6, glow: 0.4 },
    bloom: { power: 0.62, threshold: 0.95 }, ao: 1.25, exposure: 1.22, contrast: 1.1, shade: 0x05070f, tone: 0xfff1dc, vignette: 0.6, grain: 0.018, spell: 1.05,
    flame: { color: 0xff9a45, power: 1 }, stone: 0x7a7068, stone2: 0x5d5650, wall: 0x59524c, moss: 0x3e4a2c, outline: 0, lift: 1.9
  },
  // Drawn: flat bands of light, ink outlines, a strong two-colour palette.
  ink: {
    id: 'ink', name: 'Ink and colour', toon: true, sat: 1.3, bright: 1.05,
    sun: { color: 0xffe2bd, power: 2.9, at: [-7, 13, 7] },
    sky: { up: 0x7a6ad8, down: 0x4a2a6e, power: 1.5 },
    rim: { color: 0xffd9a0, power: 1.0, sharp: 3.4 },
    void: 0x1d1238,
    mist: { color: 0x3a2468, floor: 0.0, deep: 0.75, glow: 0.15 },
    bloom: { power: 0.32, threshold: 1.0 }, ao: 0.45, exposure: 1.0, contrast: 1.08, shade: 0x1a0f3a, tone: 0xfff6e2, vignette: 0.4, grain: 0, spell: 0.9,
    flame: { color: 0xffb04a, power: 0.8 }, stone: 0x5c5672, stone2: 0x3c3860, wall: 0x43386c, moss: 0x2f8a78, outline: 0x140a26, lift: 1.5
  }
};
