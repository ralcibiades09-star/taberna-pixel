export const MAX_PLAYERS = 8;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * Escala de arte del mundo.
 * Cada tile se dibuja con una textura de TILE_SIZE píxeles y ocupa
 * TILE_UNITS unidades de mundo (la misma cuadrícula lógica de siempre).
 */
export const TILE_SIZE = 32;
export const TEX_SCALE = 2;
/** Los sprites RPG (enemigos, jefes, cofres, props) conservan su resolución original: 4 px por unidad. */
export const RPG_TEX_SCALE = 4;
export const TILE_UNITS = TILE_SIZE / TEX_SCALE; // 16 unidades de mundo
export const TAVERN = {
  w: 640,
  h: 384,
  bounds: { minX: 28, maxX: 612, minY: 78, maxY: 366 },
  spawns: [
    { x: 320, y: 238 }, { x: 288, y: 218 }, { x: 352, y: 218 }, { x: 304, y: 258 },
    { x: 336, y: 258 }, { x: 272, y: 242 }, { x: 368, y: 242 }, { x: 320, y: 200 },
  ],
};

export const ADVENTURE = { w: 8192, h: 6144, tilesW: 512, tilesH: 384, bounds: { minX: 48, maxX: 8144, minY: 48, maxY: 6096 }, spawn: { x: 1480, y: 4720 } };

export const DIRS = ['down', 'left', 'right', 'up'];

export const EMOTE_IDS = ['heart', 'laugh', 'fire', 'crown', 'surprise', 'music'];

export const PET_LEVEL_BONUS = 0.018; // +1.8% de velocidad por nivel, tope 22%

export const RACE = {
  track: 100,
  baseSpeed: 2.4,
  tapBoost: 1.25,
  tapCooldown: 105,
  maxDuration: 26000,
  countdown: 3200,
  rewards: [60, 35, 22, 14, 10, 8, 6, 5],
};

export const DUEL = {
  readyMs: 1400,
  minWait: 1300,
  maxWait: 3400,
  maxReaction: 3600,
  roundEndMs: 2400,
  rewards: { win: 45, lose: 12 },
};

export const BOARD = {
  connect4: { min: 2, max: 2, turnMs: 20000, base: 30, name: 'Conecta 4 Rápido' },
  rps: { min: 2, max: 2, roundMs: 15000, base: 25, name: 'Piedra, Papel o Tijera' },
  blackjack: { min: 1, max: 6, base: 25, name: 'Blackjack del Tabernero' },
  impostor: { min: 3, max: 12, clueMs: 30000, voteMs: 25000, base: 30, name: 'El Impostor de la Taberna' },
  liarsDice: { min: 2, max: 6, roundMs: 30000, base: 35, name: 'Dados del Mentiroso' },
  pixelDrawing: { min: 3, max: 10, roundMs: 40000, drawMs: 25000, guessMs: 10000, base: 40, name: 'Dibuja y Adivina' },
  barrelRain: { min: 2, max: 8, roundMs: 30000, base: 30, name: 'Lluvia de Barriles' },
};

export const BOARD_GAMES = Object.keys(BOARD);

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function sanitizeText(value, max = 80) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}
