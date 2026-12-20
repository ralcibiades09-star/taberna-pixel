import { sampleContinent } from "../game/world/continentMap.js";
/**
 * Datos compartidos del modo aventura: zonas, enemigos, jefes, equipo,
 * cofres y progresión. El cliente los usa para simular y el servidor para
 * validar límites y sincronizar la sala cooperativa.
 */

export const RPG_MAX_LEVEL = 60;
export const RPG_WORLD = { w: 8192, h: 6144, tilesW: 512, tilesH: 384 };
export const ADVENTURE_BOUNDS = { minX: 48, maxX: 8144, minY: 48, maxY: 6096 };

export const RPG_RARITIES = {
  comun: { id: 'comun', name: 'Común', color: '#b7b0a4', glow: '#8d8578', mult: 1 },
  hierro: { id: 'hierro', name: 'Hierro', color: '#a9bcc4', glow: '#6f8b96', mult: 1.18 },
  oro: { id: 'oro', name: 'Oro', color: '#f0c75e', glow: '#d19a32', mult: 1.38 },
  epico: { id: 'epico', name: 'Épico', color: '#c58cff', glow: '#8f52cc', mult: 1.62 },
  legendario: { id: 'legendario', name: 'Legendario', color: '#ff9a5c', glow: '#e46a2e', mult: 1.9 },
};

export const RPG_ZONES = [
  {
    "id": "pradera",
    "zone": 1,
    "name": "Pradera Verde y Aldea Central",
    "short": "Pradera",
    "kicker": "Región 1 · Nv. 1–2 · Zona Inicial",
    "level": [
      1,
      2
    ],
    "color": "#6f9a4e",
    "accent": "#a8c46b",
    "rect": {
      "x": 0,
      "y": 3840,
      "w": 2880,
      "h": 2304
    },
    "spawn": {"x":1480,"y":4720},
    "bossSpawn": {"x":2420,"y":4580},
    "bossId": "golem",
    "enemies": [
      "slime",
      "mushroom",
      "tinyZombie",
      "bunnyHopper",
      "firefly"
    ],
    "subzones": [],
    "description": "Aldea inicial, cultivos, ríos cristalinos y caminos hacia el reino."
  },
  {
    "id": "bosque",
    "zone": 2,
    "name": "Bosque Encantado",
    "short": "Bosque",
    "kicker": "Región 2 · Nv. 3–4 · Espesura",
    "level": [
      3,
      4
    ],
    "color": "#4d7c3f",
    "accent": "#e2a45a",
    "rect": {
      "x": 0,
      "y": 1792,
      "w": 2560,
      "h": 2048
    },
    "spawn": {"x":1520,"y":3680},
    "bossSpawn": {"x":1520,"y":2350},
    "bossId": "nightborne",
    "enemies": [
      "bombGoblin",
      "orc",
      "pumpkin",
      "thornBeast",
      "mossWalker"
    ],
    "subzones": [],
    "description": "Árboles gigantes, niebla mágica, aldeas élficas y ruinas cubiertas de musgo."
  },
  {
    "id": "ruinas",
    "zone": 3,
    "name": "Ruinas Antiguas",
    "short": "Ruinas",
    "kicker": "Región 3 · Nv. 5–6 · Civilización Perdida",
    "level": [
      5,
      6
    ],
    "color": "#686272",
    "accent": "#b896d4",
    "rect": {
      "x": 2880,
      "y": 3680,
      "w": 2560,
      "h": 2464
    },
    "spawn": {"x":3250,"y":4680},
    "bossSpawn": {"x":4680,"y":4340},
    "bossId": "necromancer",
    "enemies": [
      "skeleton",
      "flyingEye",
      "doc",
      "cursedKnight",
      "shadowStalker"
    ],
    "subzones": [],
    "description": "Templos de piedra, puentes antiguos, catacumbas y guardianes eternos."
  },
  {
    "id": "tundra",
    "zone": 4,
    "name": "Tundra Helada",
    "short": "Tundra",
    "kicker": "Región 4 · Nv. 7–8 · Alta Montaña",
    "level": [
      7,
      8
    ],
    "color": "#8fc4d8",
    "accent": "#d6f2ff",
    "rect": {
      "x": 0,
      "y": 0,
      "w": 2880,
      "h": 1792
    },
    "spawn": {"x":1620,"y":1620},
    "bossSpawn": {"x":1360,"y":620},
    "bossId": "frost",
    "enemies": [
      "iceBeast",
      "fallenKnight",
      "frostWyrm",
      "blizzardSpirit"
    ],
    "subzones": [],
    "description": "Cordilleras heladas, glaciares, lagos congelados y ventiscas."
  },
  {
    "id": "abismo",
    "zone": 5,
    "name": "Abismo del Segador",
    "short": "Abismo",
    "kicker": "Región 5 · Nv. 9–10 · Tierras Malditas",
    "level": [
      9,
      10
    ],
    "color": "#4a2c5e",
    "accent": "#d06ce0",
    "rect": {
      "x": 2560,
      "y": 0,
      "w": 2048,
      "h": 2048
    },
    "spawn": {"x":2850,"y":1450},
    "bossSpawn": {"x":3780,"y":900},
    "bossId": "bringer",
    "enemies": [
      "specter",
      "fallenKnight",
      "voidWalker",
      "abyssMaw",
      "soulHarvester"
    ],
    "subzones": [],
    "description": "Tierras malditas, torres demoníacas, ríos oscuros y arenas del vacío."
  },
  {
    "id": "cienaga",
    "zone": 6,
    "name": "Ciénaga del Sauce Llorón",
    "short": "Ciénaga",
    "kicker": "Región 6 · Nv. 11–12 · Pantano Profundo",
    "level": [
      11,
      12
    ],
    "color": "#2f5233",
    "accent": "#7ab868",
    "rect": {
      "x": 5440,
      "y": 2560,
      "w": 2752,
      "h": 3584
    },
    "spawn": {"x":5720,"y":4520},
    "bossSpawn": {"x":7180,"y":4260},
    "bossId": "bogWitch",
    "enemies": [
      "bogSlime",
      "mosquitoSwarm",
      "rotWorm",
      "willowWisp"
    ],
    "subzones": [],
    "description": "Pantanos profundos, aguas venenosas, cabañas de brujas y ruinas sumergidas."
  },
  {
    "id": "volcan",
    "zone": 7,
    "name": "Volcán Infernal",
    "short": "Volcán",
    "kicker": "Región 7 · Nv. 13–14 · Tierra de Magma",
    "level": [
      13,
      14
    ],
    "color": "#9e2a1b",
    "accent": "#ff6a3a",
    "rect": {
      "x": 4608,
      "y": 0,
      "w": 2048,
      "h": 2560
    },
    "spawn": {"x":4880,"y":1420},
    "bossSpawn": {"x":5720,"y":820},
    "bossId": "magmaLord",
    "enemies": [
      "lavaElemental",
      "ashGolem",
      "emberBat",
      "pyroclast"
    ],
    "subzones": [],
    "description": "Ríos de magma, lagos de lava, puentes de piedra y templos de fuego."
  },
  {
    "id": "celestial",
    "zone": 8,
    "name": "Reino Celestial",
    "short": "Celestial",
    "kicker": "Región 8 · Nv. 15–16 · Cumbre Final",
    "level": [
      15,
      16
    ],
    "color": "#e8d5a8",
    "accent": "#fff8d8",
    "rect": {
      "x": 6656,
      "y": 0,
      "w": 1536,
      "h": 2560
    },
    "spawn": {"x":7120,"y":2450},
    "bossSpawn": {"x":7420,"y":680},
    "bossId": "archon",
    "enemies": [
      "lightSentinel",
      "cherub",
      "starGuardian",
      "hallowKnight"
    ],
    "subzones": [],
    "description": "Islas flotantes, cascadas celestiales, jardines mágicos y el trono final."
  }
];
export const WORLD_GATES = [
  { id: "gate_bosque", name: "Portón del Bosque Encantado", x: 1120, y: 3840, w: 180, h: 48, reqText: "Salida A: Sube a Nivel 2 o derrota 3 enemigos en Pradera.", check: (r) => (r?.level || 1) >= 2 || (r?.stats?.kills || 0) >= 3 },
  { id: "gate_ruinas", name: "Fortaleza de las Ruinas Antiguas", x: 2880, y: 4680, w: 48, h: 180, reqText: "Salida B: Derrota al Mecha-Stone Golem en la Fortaleza del Guardián.", check: (r) => !!r?.trophies?.golem },
  { id: "gate_tundra", name: "Paso de Montaña – Ruta Bloqueada", x: 1440, y: 1792, w: 180, h: 48, reqText: "Salida C: Necesitas la Llave del Guardián (derrota al NightBorne en el Bosque).", check: (r) => !!r?.trophies?.nightborne },
  { id: "gate_abismo", name: "Umbral del Abismo", x: 2560, y: 1020, w: 48, h: 180, reqText: "Derrota al Frost Guardian en la Tundra Helada.", check: (r) => !!r?.trophies?.frost },
  { id: "gate_cienaga", name: "Puente de la Ciénaga Profunda", x: 5440, y: 4480, w: 48, h: 180, reqText: "Derrota al Necromancer en las Ruinas Antiguas.", check: (r) => !!r?.trophies?.necromancer },
  { id: "gate_volcan", name: "Desfiladero del Volcán Infernal", x: 4608, y: 1480, w: 48, h: 180, reqText: "Derrota al Bringer of Death en el Abismo.", check: (r) => !!r?.trophies?.bringer },
  { id: "gate_celestial", name: "Escalera al Reino Celestial", x: 7120, y: 2560, w: 180, h: 48, reqText: "Derrota a la Bruja del Lodo y al Señor del Magma.", check: (r) => !!r?.trophies?.bogWitch && !!r?.trophies?.magmaLord }
];

export const ZONE_BY_ID = Object.fromEntries(RPG_ZONES.map((z) => [z.id, z]));

export function zoneAt(x, y) { return sampleContinent(x, y).zone; }

/** Enemigos normales. HP y daño según la tabla de dificultad del encargo. */
export const RPG_ENEMIES = {
  slime: {
    id: 'slime', name: 'Slime', zone: 1, hp: 114, dmg: 8, speed: 34, xp: 19,
    radius: 7, aggro: 150, range: 20, cooldown: 1.45, coins: [2, 5], kind: 'melee',
    materials: ['hierro'], color: '#7dc45a', boss: false, renderScale: 1.5,
  },
  mushroom: {
    id: 'mushroom', name: 'Hongo', zone: 1, hp: 114, dmg: 8, speed: 22, xp: 20,
    radius: 8, aggro: 145, range: 22, cooldown: 1.6, coins: [2, 5], kind: 'melee',
    materials: ['hierro'], color: '#c47a55', boss: false, renderScale: 1.5,
  },
  tinyZombie: {
    id: 'tinyZombie', name: 'Zombi Diminuto', zone: 1, hp: 86, dmg: 6, speed: 28, xp: 14,
    radius: 6, aggro: 130, range: 18, cooldown: 1.4, coins: [1, 4], kind: 'melee',
    materials: ['hueso'], color: '#8b9a72', boss: false, renderScale: 1.5,
  },
  bombGoblin: {
    id: 'bombGoblin', name: 'Duende Bomba', zone: 2, hp: 247, dmg: 16, speed: 44, xp: 36,
    radius: 8, aggro: 190, range: 92, cooldown: 2.2, coins: [4, 9], kind: 'ranged',
    projectile: 'bomb', materials: ['hierro', 'oro'], color: '#7c9a4c', boss: false, renderScale: 1.6,
  },
  orc: {
    id: 'orc', name: 'Orco', zone: 2, hp: 247, dmg: 16, speed: 40, xp: 39,
    radius: 9, aggro: 185, range: 24, cooldown: 1.35, coins: [5, 10], kind: 'melee',
    materials: ['hierro', 'hueso'], color: '#6f8a54', boss: false, renderScale: 1.6,
  },
  pumpkin: {
    id: 'pumpkin', name: 'Calabaza Errante', zone: 2, hp: 171, dmg: 12, speed: 30, xp: 24,
    radius: 7, aggro: 150, range: 20, cooldown: 1.5, coins: [3, 7], kind: 'melee',
    materials: ['esencia'], color: '#d08032', boss: false, renderScale: 1.5,
  },
  skeleton: {
    id: 'skeleton', name: 'Esqueleto con Escudo', zone: 3, hp: 456, dmg: 26, speed: 36, xp: 65,
    radius: 9, aggro: 200, range: 24, cooldown: 1.35, coins: [8, 15], kind: 'melee',
    defense: 4, materials: ['hueso', 'hierro'], color: '#d9d0b0', boss: false, renderScale: 1.7,
  },
  flyingEye: {
    id: 'flyingEye', name: 'Ojo Volador', zone: 3, hp: 456, dmg: 26, speed: 44, xp: 68,
    radius: 8, aggro: 220, range: 110, cooldown: 2.3, coins: [8, 15], kind: 'ranged',
    projectile: 'dark', materials: ['esencia', 'hueso'], color: '#c07870', boss: false, renderScale: 1.6,
  },
  doc: {
    id: 'doc', name: 'Doctor Errante', zone: 3, hp: 342, dmg: 20, speed: 32, xp: 46,
    radius: 7, aggro: 170, range: 20, cooldown: 1.6, coins: [6, 12], kind: 'melee',
    materials: ['esencia'], color: '#b7a58c', boss: false, renderScale: 1.6,
  },
  iceBeast: {
    id: 'iceBeast', name: 'Bestia de Hielo', zone: 4, hp: 760, dmg: 40, speed: 42, xp: 111,
    radius: 10, aggro: 220, range: 28, cooldown: 1.4, coins: [14, 24], kind: 'melee',
    materials: ['hielo', 'hierro'], color: '#9ad5ea', boss: false, renderScale: 1.8,
  },
  fallenKnight: {
    id: 'fallenKnight', name: 'Caballero Caído', zone: 4, hp: 760, dmg: 40, speed: 36, xp: 116,
    radius: 9, aggro: 210, range: 25, cooldown: 1.25, coins: [15, 26], kind: 'melee',
    defense: 6, materials: ['hielo', 'oro'], color: '#8ea4b8', boss: false, renderScale: 1.8,
  },
  specter: {
    id: 'specter', name: 'Espectro de Élite', zone: 5, hp: 1235, dmg: 58, speed: 46, xp: 178,
    radius: 9, aggro: 240, range: 115, cooldown: 2.1, coins: [25, 40], kind: 'ranged',
    projectile: 'dark', materials: ['abisal', 'esencia'], color: '#a86fc8', boss: false, renderScale: 2.0,
  },
  // Zona 1 - Nuevos enemigos
  bunnyHopper: {
    id: 'bunnyHopper', name: 'Conejo Saltarín', zone: 1, hp: 67, dmg: 5, speed: 50, xp: 11,
    radius: 5, aggro: 120, range: 16, cooldown: 1.2, coins: [1, 3], kind: 'melee',
    materials: ['hierro'], color: '#c8b8a0', boss: false, renderScale: 1.4,
  },
  firefly: {
    id: 'firefly', name: 'Luciérnaga Brillante', zone: 1, hp: 48, dmg: 4, speed: 60, xp: 8,
    radius: 4, aggro: 100, range: 80, cooldown: 1.8, coins: [1, 2], kind: 'ranged',
    projectile: 'light', materials: ['esencia'], color: '#fff8a0', boss: false, renderScale: 1.2,
  },
  // Zona 2 - Nuevos enemigos
  thornBeast: {
    id: 'thornBeast', name: 'Bestia Espinosa', zone: 2, hp: 285, dmg: 18, speed: 32, xp: 43,
    radius: 8, aggro: 170, range: 22, cooldown: 1.5, coins: [5, 10], kind: 'melee',
    defense: 2, materials: ['esencia', 'hueso'], color: '#6b8e5a', boss: false, renderScale: 1.7,
  },
  mossWalker: {
    id: 'mossWalker', name: 'Caminante de Musgo', zone: 2, hp: 266, dmg: 15, speed: 28, xp: 38,
    radius: 9, aggro: 160, range: 100, cooldown: 2.0, coins: [4, 8], kind: 'ranged',
    projectile: 'nature', materials: ['esencia', 'hierro'], color: '#5d8a4e', boss: false, renderScale: 1.6,
  },
  // Zona 3 - Nuevos enemigos
  cursedKnight: {
    id: 'cursedKnight', name: 'Caballero Maldito', zone: 3, hp: 608, dmg: 32, speed: 34, xp: 84,
    radius: 10, aggro: 210, range: 26, cooldown: 1.3, coins: [12, 20], kind: 'melee',
    defense: 8, materials: ['hueso', 'oro'], color: '#8b7a9a', boss: false, renderScale: 1.8,
  },
  shadowStalker: {
    id: 'shadowStalker', name: 'Acechador Sombrío', zone: 3, hp: 380, dmg: 28, speed: 50, xp: 74,
    radius: 8, aggro: 230, range: 120, cooldown: 2.2, coins: [10, 18], kind: 'ranged',
    projectile: 'shadow', materials: ['esencia', 'abisal'], color: '#4a3a5e', boss: false, renderScale: 1.7,
  },
  // Zona 4 - Nuevos enemigos
  frostWyrm: {
    id: 'frostWyrm', name: 'Vermis de Escarcha', zone: 4, hp: 950, dmg: 48, speed: 38, xp: 135,
    radius: 12, aggro: 250, range: 30, cooldown: 1.5, coins: [20, 32], kind: 'melee',
    materials: ['hielo', 'oro'], color: '#a8d0e8', boss: false, renderScale: 2.0,
  },
  blizzardSpirit: {
    id: 'blizzardSpirit', name: 'Espíritu de Ventisca', zone: 4, hp: 665, dmg: 42, speed: 48, xp: 124,
    radius: 9, aggro: 240, range: 130, cooldown: 2.3, coins: [18, 28], kind: 'ranged',
    projectile: 'ice', materials: ['hielo', 'esencia'], color: '#c8e8f8', boss: false, renderScale: 1.8,
  },
  // Zona 5 - Nuevos enemigos
  voidWalker: {
    id: 'voidWalker', name: 'Caminante del Vacío', zone: 5, hp: 1368, dmg: 62, speed: 42, xp: 203,
    radius: 10, aggro: 260, range: 120, cooldown: 2.0, coins: [30, 48], kind: 'ranged',
    projectile: 'void', materials: ['abisal', 'esencia'], color: '#6a2a7e', boss: false, renderScale: 2.1,
  },
  abyssMaw: {
    id: 'abyssMaw', name: 'Fauces Abisales', zone: 5, hp: 1710, dmg: 70, speed: 30, xp: 243,
    radius: 14, aggro: 220, range: 35, cooldown: 1.8, coins: [35, 55], kind: 'melee',
    defense: 10, materials: ['abisal', 'hueso'], color: '#3a1a4e', boss: false, renderScale: 2.3,
  },
  soulHarvester: {
    id: 'soulHarvester', name: 'Cosechador de Almas', zone: 5, hp: 1045, dmg: 65, speed: 52, xp: 216,
    radius: 9, aggro: 280, range: 140, cooldown: 2.5, coins: [28, 44], kind: 'ranged',
    projectile: 'soul', materials: ['abisal', 'oro'], color: '#8a3aae', boss: false, renderScale: 2.0,
  },
  // Zona 6 - Ciénaga
  bogSlime: {
    id: 'bogSlime', name: 'Slime Cienagoso', zone: 6, hp: 1615, dmg: 75, speed: 28, xp: 270,
    radius: 12, aggro: 200, range: 28, cooldown: 1.6, coins: [40, 60], kind: 'melee',
    materials: ['abisal', 'esencia'], color: '#4a6b3a', boss: false, renderScale: 2.2,
  },
  mosquitoSwarm: {
    id: 'mosquitoSwarm', name: 'Enjambre Mosquito', zone: 6, hp: 760, dmg: 55, speed: 70, xp: 189,
    radius: 7, aggro: 300, range: 150, cooldown: 2.8, coins: [25, 40], kind: 'ranged',
    projectile: 'poison', materials: ['esencia'], color: '#2a3a2a', boss: false, renderScale: 1.5,
  },
  rotWorm: {
    id: 'rotWorm', name: 'Gusano Putrefacto', zone: 6, hp: 1482, dmg: 68, speed: 32, xp: 243,
    radius: 11, aggro: 220, range: 30, cooldown: 1.7, coins: [38, 58], kind: 'melee',
    defense: 5, materials: ['hueso', 'abisal'], color: '#5a6b4a', boss: false, renderScale: 2.1,
  },
  willowWisp: {
    id: 'willowWisp', name: 'Fatuo del Sauce', zone: 6, hp: 988, dmg: 60, speed: 55, xp: 216,
    radius: 8, aggro: 280, range: 160, cooldown: 2.4, coins: [32, 50], kind: 'ranged',
    projectile: 'willow', materials: ['esencia', 'oro'], color: '#8aa87a', boss: false, renderScale: 1.8,
  },
  // Zona 7 - Volcán
  lavaElemental: {
    id: 'lavaElemental', name: 'Elemental de Lava', zone: 7, hp: 2090, dmg: 85, speed: 30, xp: 338,
    radius: 13, aggro: 250, range: 32, cooldown: 1.5, coins: [50, 75], kind: 'melee',
    materials: ['hierro', 'oro'], color: '#ff5a2a', boss: false, renderScale: 2.4,
  },
  ashGolem: {
    id: 'ashGolem', name: 'Gólem de Ceniza', zone: 7, hp: 2470, dmg: 78, speed: 22, xp: 378,
    radius: 15, aggro: 200, range: 28, cooldown: 1.8, coins: [55, 82], kind: 'melee',
    defense: 12, materials: ['hierro', 'hueso'], color: '#4a3a3a', boss: false, renderScale: 2.5,
  },
  emberBat: {
    id: 'emberBat', name: 'Murciélago de Brasa', zone: 7, hp: 912, dmg: 65, speed: 65, xp: 243,
    radius: 7, aggro: 320, range: 180, cooldown: 2.6, coins: [30, 48], kind: 'ranged',
    projectile: 'fire', materials: ['esencia', 'oro'], color: '#ff8a3a', boss: false, renderScale: 1.6,
  },
  pyroclast: {
    id: 'pyroclast', name: 'Piroclasto Vivo', zone: 7, hp: 1235, dmg: 72, speed: 40, xp: 284,
    radius: 10, aggro: 260, range: 140, cooldown: 2.2, coins: [38, 58], kind: 'ranged',
    projectile: 'lava', materials: ['oro', 'esencia'], color: '#ffaa2a', boss: false, renderScale: 1.9,
  },
  // Zona 8 - Celestial
  lightSentinel: {
    id: 'lightSentinel', name: 'Centinela de Luz', zone: 8, hp: 2660, dmg: 95, speed: 35, xp: 432,
    radius: 12, aggro: 220, range: 30, cooldown: 1.4, coins: [60, 90], kind: 'melee',
    defense: 8, materials: ['oro', 'esencia'], color: '#fff8c8', boss: false, renderScale: 2.3,
  },
  cherub: {
    id: 'cherub', name: 'Querubín Guardián', zone: 8, hp: 1330, dmg: 82, speed: 58, xp: 324,
    radius: 8, aggro: 280, range: 160, cooldown: 2.5, coins: [40, 62], kind: 'ranged',
    projectile: 'holy', materials: ['esencia', 'oro'], color: '#ffe8a8', boss: false, renderScale: 1.7,
  },
  starGuardian: {
    id: 'starGuardian', name: 'Guardián Estelar', zone: 8, hp: 1900, dmg: 90, speed: 42, xp: 378,
    radius: 10, aggro: 250, range: 150, cooldown: 2.3, coins: [50, 75], kind: 'ranged',
    projectile: 'star', materials: ['oro', 'esencia'], color: '#e8d8a8', boss: false, renderScale: 2.0,
  },
  hallowKnight: {
    id: 'hallowKnight', name: 'Caballero Sagrado', zone: 8, hp: 2280, dmg: 88, speed: 38, xp: 405,
    radius: 11, aggro: 240, range: 32, cooldown: 1.6, coins: [55, 82], kind: 'melee',
    defense: 10, materials: ['hierro', 'oro'], color: '#f8e8b8', boss: false, renderScale: 2.2,
  },
};

/** Jefes escalados con sus ataques telegrafiados. */
export const RPG_BOSSES = {
  golem: {
    id: 'golem', name: 'Mecha-Stone Golem', zone: 1, hp: 855, dmg: 18, speed: 24,
    radius: 22, coins: 108, chestTier: 2, xp: 216, color: '#9ca5b0', accent: '#69d8e8',
    attacks: ['slam', 'rocks'], enrage: 0.35, renderScale: 2.2,
    lore: 'Una estatua de guerra que despertó con el primer terremoto.',
  },
  nightborne: {
    id: 'nightborne', name: 'NightBorne Warrior', zone: 2, hp: 1710, dmg: 30, speed: 34,
    radius: 20, coins: 243, chestTier: 3, xp: 432, color: '#9c76c8', accent: '#c58cff',
    attacks: ['charge', 'darkBurst'], enrage: 0.35, renderScale: 2.3,
    lore: 'Un campeón sin rostro que carga contra la luz.',
  },
  necromancer: {
    id: 'necromancer', name: 'Necromancer', zone: 3, hp: 3040, dmg: 44, speed: 26,
    radius: 20, coins: 473, chestTier: 3, xp: 756, color: '#7d5a97', accent: '#ce4a5a',
    attacks: ['darkRay', 'summon'], enrage: 0.3, renderScale: 2.4,
    lore: 'Habla con los muertos y les pide que se levanten otra vez.',
  },
  frost: {
    id: 'frost', name: 'Frost Guardian', zone: 4, hp: 5320, dmg: 62, speed: 28,
    radius: 24, coins: 878, chestTier: 4, xp: 1215, color: '#8fd6ee', accent: '#d6f5ff',
    attacks: ['iceWave', 'slam'], enrage: 0.32, renderScale: 2.5,
    lore: 'El centinela de hielo que congela a quien huye de la tundra.',
  },
  bringer: {
    id: 'bringer', name: 'Bringer of Death', zone: 5, hp: 9120, dmg: 85, speed: 32,
    radius: 25, coins: 1620, chestTier: 4, xp: 2160, color: '#5a2e6e', accent: '#e05aef',
    attacks: ['scythe', 'abyssHands', 'teleport'], enrage: 0.25, final: true, renderScale: 2.6,
    lore: 'El segador que recoge las almas que el abismo dejó atrás.',
  },
  // Nuevos jefes para zonas 6-8
  bogWitch: {
    id: 'bogWitch', name: 'Bruja del Lodo', zone: 6, hp: 13680, dmg: 105, speed: 26,
    radius: 26, coins: 2700, chestTier: 5, xp: 3240, color: '#2a4a2a', accent: '#6a9a5a',
    attacks: ['bogBurst', 'summonSwarm', 'willowBind'], enrage: 0.3, renderScale: 2.6,
    lore: 'El sauce llorón es su trono, la ciénaga su reino.',
  },
  magmaLord: {
    id: 'magmaLord', name: 'Señor del Magma', zone: 7, hp: 18240, dmg: 125, speed: 28,
    radius: 28, coins: 3780, chestTier: 5, xp: 4320, color: '#aa2a1a', accent: '#ff6a3a',
    attacks: ['magmaWave', 'meteorRain', 'lavaSurge'], enrage: 0.28, renderScale: 2.6,
    lore: 'El volcán late con su corazón de fuego.',
  },
  archon: {
    id: 'archon', name: 'El Arcón Eterno', zone: 8, hp: 22800, dmg: 140, speed: 30,
    radius: 30, coins: 5400, chestTier: 5, xp: 5400, color: '#f8e8c8', accent: '#fff8d8',
    attacks: ['divineRay', 'starfall', 'holyNova', 'judgment'], enrage: 0.25, final: true, renderScale: 2.6,
    lore: 'La luz más pura juzga a quienes se atreven a ascender.',
  },
};

export const RARITY_ORDER = ['comun', 'hierro', 'oro', 'epico', 'legendario'];

export const RPG_GEAR = {
  'espada-oxidada': {
    id: 'espada-oxidada', name: 'Espada Oxidada', type: 'weapon', rarity: 'comun',
    icon: 'rpg/icons/sword-basic.png', atk: 5, value: 20,
    blurb: 'Corta hierba y alguna que otra telaraña. Un comienzo honesto.',
  },
  'espada-hierro': {
    id: 'espada-hierro', name: 'Espada de Hierro', type: 'weapon', rarity: 'hierro',
    icon: 'rpg/icons/sword-basic.png', atk: 9, value: 60,
    blurb: 'Forjada en la taberna, templada con paciencia.',
  },
  'espada-flamigera': {
    id: 'espada-flamigera', name: 'Espada Flamígera', type: 'weapon', rarity: 'oro',
    icon: 'rpg/icons/sword-enchanted.png', atk: 14, value: 180, effect: 'burn', effectText: 'Quema 4 s',
    blurb: 'La hoja recuerda el fuego y lo devuelve en cada tajo.',
  },
  'hoja-vampirica': {
    id: 'hoja-vampirica', name: 'Hoja Vampírica', type: 'weapon', rarity: 'epico',
    icon: 'rpg/icons/sword-vampiric.png', atk: 18, value: 320, effect: 'lifesteal', effectText: 'Roba 12% de vida',
    blurb: 'Bebe un sorbo de cada enemigo. Tú no preguntas de dónde sale.',
  },
  'martillo-sismico': {
    id: 'martillo-sismico', name: 'Martillo Sísmico', type: 'weapon', rarity: 'epico',
    icon: 'rpg/icons/hammer.png', atk: 22, value: 360, effect: 'stun', effectText: 'Aturde en área',
    blurb: 'Cada golpe hace temblar el suelo y las rodillas ajenas.',
  },
  'baston-escarcha': {
    id: 'baston-escarcha', name: 'Bastón de Escarcha', type: 'weapon', rarity: 'legendario',
    icon: 'rpg/icons/staff-frost.png', atk: 26, value: 520, effect: 'slow', effectText: 'Ralentiza 40%',
    blurb: 'El invierno cabe en la punta de este bastón.',
  },
  'guadana-abisal': {
    id: 'guadana-abisal', name: 'Guadaña del Abismo', type: 'weapon', rarity: 'legendario',
    icon: 'rpg/icons/staff-gem.png', atk: 34, value: 900, effect: 'drain', effectText: 'Roba 8% y quema',
    blurb: 'El Bringer la perdió al caer. Aún susurra nombres.',
  },
  'tunica-viajera': {
    id: 'tunica-viajera', name: 'Túnica Viajera', type: 'armor', rarity: 'comun',
    icon: 'rpg/icons/armor-leather.png', def: 2, value: 18,
    blurb: 'Abriga lo justo y no pesa nada.',
  },
  'cota-hierro': {
    id: 'cota-hierro', name: 'Cota de Hierro', type: 'armor', rarity: 'hierro',
    icon: 'rpg/icons/armor-iron.png', def: 5, value: 70,
    blurb: 'Ruido al andar, pero los golpes duelen menos.',
  },
  'placas-oro': {
    id: 'placas-oro', name: 'Placas Doradas', type: 'armor', rarity: 'oro',
    icon: 'rpg/icons/armor-plate.png', def: 8, hp: 38, value: 200,
    blurb: 'Brillan tanto que los enemigos apuntan peor.',
  },
  'armadura-espinas': {
    id: 'armadura-espinas', name: 'Armadura de Espinas', type: 'armor', rarity: 'epico',
    icon: 'rpg/icons/armor-thorns.png', def: 12, value: 380, effect: 'reflect', effectText: 'Devuelve 20% del daño',
    blurb: 'Quien te golpea se lleva su propia medicina.',
  },
  'manto-abisal': {
    id: 'manto-abisal', name: 'Manto Abisal', type: 'armor', rarity: 'legendario',
    icon: 'rpg/icons/armor-plate.png', def: 16, hp: 95, value: 760,
    blurb: 'Tejido con sombras que no se atreven a tocarte.',
  },
  'botas-cuero': {
    id: 'botas-cuero', name: 'Botas de Cuero', type: 'boots', rarity: 'comun',
    icon: 'rpg/icons/boots.png', speed: 0.05, value: 15,
    blurb: 'Cómodas para caminar y para salir corriendo.',
  },
  'botas-viento': {
    id: 'botas-viento', name: 'Botas del Viento', type: 'boots', rarity: 'legendario',
    icon: 'rpg/icons/boots-steel.png', speed: 0.25, dashCd: 0.35, value: 620,
    effect: 'wind', effectText: '+25% velocidad y dash más rápido',
    blurb: 'Cada paso deja una hoja suspendida en el aire.',
  },
  'capucha-viajera': {
    id: 'capucha-viajera', name: 'Capucha Viajera', type: 'helmet', rarity: 'comun',
    icon: 'rpg/icons/helmet-hood.png', def: 1, value: 16,
    blurb: 'Tela remendada que huele a camino y a fogata.',
  },
  'casco-hierro': {
    id: 'casco-hierro', name: 'Casco de Hierro', type: 'helmet', rarity: 'hierro',
    icon: 'rpg/icons/helmet-iron.png', def: 3, hp: 10, value: 58,
    blurb: 'Pesa, suena al caminar y te ha salvado más de una vez.',
  },
  'yelmo-dorado': {
    id: 'yelmo-dorado', name: 'Yelmo Dorado', type: 'helmet', rarity: 'oro',
    icon: 'rpg/icons/helmet-gold.png', def: 5, hp: 23, value: 175,
    blurb: 'La visera refleja el sol y asusta a los cuervos.',
  },
  'corona-espinas': {
    id: 'corona-espinas', name: 'Corona de Espinas', type: 'helmet', rarity: 'epico',
    icon: 'rpg/icons/helmet-thorns.png', def: 6, crit: 0.04, value: 340,
    effect: 'thornCrown', effectText: '+4% crítico',
    blurb: 'Duele llevarla. Duele más quitársela a quien la perdió.',
  },
  'yelmo-abisal': {
    id: 'yelmo-abisal', name: 'Yelmo Abisal', type: 'helmet', rarity: 'legendario',
    icon: 'rpg/icons/helmet-abyss.png', def: 9, hp: 53, value: 720,
    effect: 'abyss', effectText: 'Susurra antes de los golpes',
    blurb: 'Forjado con sombra prensada. Nunca se empaña.',
  },
  'anillo-hierro': {
    id: 'anillo-hierro', name: 'Anillo de Hierro', type: 'ring', rarity: 'hierro',
    icon: 'rpg/icons/ring.png', atk: 3, value: 55,
    blurb: 'Un aro sencillo con una piedra que no brilla.',
  },
  'anillo-vida': {
    id: 'anillo-vida', name: 'Anillo de Vida', type: 'ring', rarity: 'oro',
    icon: 'rpg/icons/ring-gold.png', hp: 57, value: 160,
    blurb: 'Late como un segundo corazón.',
  },
  'anillo-critico': {
    id: 'anillo-critico', name: 'Anillo Crítico', type: 'ring', rarity: 'epico',
    icon: 'rpg/icons/ring-gold.png', crit: 0.1, atk: 3, value: 300,
    blurb: 'El filo encuentra los puntos blandos.',
  },
  'anillo-legendario': {
    id: 'anillo-legendario', name: 'Anillo del Segador', type: 'ring', rarity: 'legendario',
    icon: 'rpg/icons/ring-gold.png', atk: 5, hp: 38, crit: 0.08, value: 700,
    blurb: 'El último anillo que llevó el Bringer.',
  },
};

export const GEAR_BY_TYPE = {
  weapon: Object.values(RPG_GEAR).filter((g) => g.type === 'weapon'),
  armor: Object.values(RPG_GEAR).filter((g) => g.type === 'armor'),
  helmet: Object.values(RPG_GEAR).filter((g) => g.type === 'helmet'),
  boots: Object.values(RPG_GEAR).filter((g) => g.type === 'boots'),
  ring: Object.values(RPG_GEAR).filter((g) => g.type === 'ring'),
};

export const RPG_GEAR_SLOTS = ['weapon', 'armor', 'helmet', 'boots', 'ring'];
export const RPG_INVENTORY_SIZE = 40;
export const RPG_HOTBAR_SLOTS = 4;

export const DEFAULT_RPG = {
  level: 1,
  xp: 0,
  potions: 3,
  materials: { hierro: 0, oro: 0, esencia: 0, hueso: 0, hielo: 0, abisal: 0 },
  gear: {
    weapon: 'espada-oxidada',
    armor: 'tunica-viajera',
    helmet: 'capucha-viajera',
    boots: 'botas-cuero',
    ring: 'anillo-hierro',
  },
  bag: [],
  hotbar: [null, null, null, null],
  forge: { weapon: 0, armor: 0 },
  trophies: { golem: false, nightborne: false, necromancer: false, frost: false, bringer: false },
  stats: { kills: 0, bosses: 0, chests: 0, damage: 0 },
};

export function xpNeeded(level) {
  return Math.round(55 * Math.pow(level, 1.52));
}


export const RPG_CLASSES = {
  knight: { id: "knight", name: "Caballero", icon: "⚔️", desc: "Guerrero resistente (+15% PV, +15% Defensa).", hpMult: 1.15, atkMult: 1.0, defMult: 1.15, speedBonus: 0, critBonus: 0.03 },
  archer: { id: "archer", name: "Arquero", icon: "🏹", desc: "Tirador ágil (+14% Velocidad, +12% Crítico).", hpMult: 1.0, atkMult: 1.08, defMult: 0.95, speedBonus: 0.14, critBonus: 0.12 },
  mage: { id: "mage", name: "Mago Arcano", icon: "🔮", desc: "Maestro elemental (+24% Ataque mágico).", hpMult: 0.95, atkMult: 1.24, defMult: 0.9, speedBonus: 0.05, critBonus: 0.08 },
};
export const RPG_COMPANIONS = {
  none: { id: "none", name: "Solo con mascota", icon: "🐾", desc: "Exploras únicamente con tu mascota." },
  squire: { id: "squire", name: "Escudero Leo", icon: "🛡️", char: "soldier", dmgMult: 0.45, range: 45, cd: 1.4, desc: "Ataca cuerpo a cuerpo a enemigos cercanos." },
  ranger: { id: "ranger", name: "Arquera Lyra", icon: "🏹", char: "menta", dmgMult: 0.4, range: 135, cd: 1.6, desc: "Dispara flechas a distancia." },
  acolyte: { id: "acolyte", name: "Mago Orión", icon: "✨", char: "noche", dmgMult: 0.5, range: 125, cd: 1.8, desc: "Lanza rayos y te cura al vencer." },
};
export const RPG_TALENTS = [
  { id: "might", name: "Fuerza Bruta", icon: "⚔️", max: 10, reqLevel: 1, desc: "+6% de ataque por rango." },
  { id: "vitality", name: "Corazón de Hierro", icon: "❤️", max: 10, reqLevel: 1, desc: "+35 PV máximos por rango." },
  { id: "agility", name: "Paso Veloz", icon: "👟", max: 8, reqLevel: 2, desc: "+4% velocidad por rango." },
  { id: "precision", name: "Ojo Crítico", icon: "🎯", max: 8, reqLevel: 3, desc: "+3.5% crítico por rango." },
  { id: "fortune", name: "Cazatesoros", icon: "💰", max: 8, reqLevel: 4, desc: "+12% monedas en cofres por rango." },
  { id: "arcana", name: "Maestría Habilidad", icon: "🔮", max: 6, reqLevel: 5, desc: "+12% daño de habilidad (F) por rango." },
];
export function talentPointsAvailable(rpg) {
  const r = rpg || DEFAULT_RPG;
  const lvl = Math.max(1, Number(r.level) || 1);
  const spent = Object.values(r.talents || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  return Math.max(0, lvl - spent);
}

export function playerStats(rpg) {
  const r = rpg || DEFAULT_RPG;
  const level = Math.max(1, Math.min(RPG_MAX_LEVEL, Number(r.level) || 1));
  let maxHp = 100 + level * 24;
  let atk = 9 + level * 3.4;
  let def = 2 + level * 1.35;
  let crit = 0.12;
  let speed = 1;
  let lifesteal = 0;
  let reflect = 0;
  let dashCd = 1.8;
  const gearMap = r.gear || DEFAULT_RPG.gear;
  const weapon = gearMap.weapon ? RPG_GEAR[gearMap.weapon] || null : null;
  const armor = gearMap.armor ? RPG_GEAR[gearMap.armor] || null : null;
  const helmet = gearMap.helmet ? RPG_GEAR[gearMap.helmet] || null : null;
  const boots = gearMap.boots ? RPG_GEAR[gearMap.boots] || null : null;
  const ring = gearMap.ring ? RPG_GEAR[gearMap.ring] || null : null;
  const wForge = Math.max(0, Math.min(5, Number(r.forge?.weapon) || 0));
  const aForge = Math.max(0, Math.min(5, Number(r.forge?.armor) || 0));
  atk += (weapon?.atk || 0) * (1 + wForge * 0.1);
  def += (armor?.def || 0) * (1 + aForge * 0.1);
  def += helmet?.def || 0;
  maxHp += (armor?.hp || 0) + (helmet?.hp || 0);
  crit += helmet?.crit || 0;
  speed += boots?.speed || 0;
  dashCd *= 1 - (boots?.dashCd || 0);
  if (weapon?.effect === 'lifesteal') lifesteal += 0.12;
  if (weapon?.effect === 'drain') { lifesteal += 0.08; }
  if (armor?.effect === 'reflect') reflect += 0.2;
  if (ring) {
    atk += ring.atk || 0;
    maxHp += ring.hp || 0;
    crit += ring.crit || 0;
  }
  const cls = RPG_CLASSES[r.rpgClass] || RPG_CLASSES.knight;
  const tal = r.talents || {};
  maxHp = maxHp * cls.hpMult + (tal.vitality || 0) * 35;
  atk = atk * cls.atkMult * (1 + (tal.might || 0) * 0.06);
  def = def * cls.defMult;
  speed += cls.speedBonus + (tal.agility || 0) * 0.04;
  crit += cls.critBonus + (tal.precision || 0) * 0.035;
  dashCd *= Math.max(0.45, 1 - (tal.agility || 0) * 0.03);
  return {
    level, maxHp: Math.round(maxHp), atk: Math.round(atk * 10) / 10,
    def: Math.round(def * 10) / 10, crit: Math.min(0.65, crit),
    speed: Math.round(speed * 100) / 100, lifesteal, reflect, dashCd,
    goldMult: 1 + (tal.fortune || 0) * 0.12, skillMult: 1 + (tal.arcana || 0) * 0.12,
    rpgClass: cls.id, companion: r.companion || "none",
    weapon, armor, helmet, boots, ring,
  };
}

export function gearValue(gear, factor = 0.5) {
  if (!gear) return 0;
  return Math.max(1, Math.round((gear.value || 20) * factor));
}

export function gearScore(rpg) {
  const s = playerStats(rpg);
  return Math.round(s.atk * 3 + s.def * 2 + s.maxHp * 0.2);
}

export const CHEST_TIERS = [
  {
    tier: 1, name: 'Cofre de Madera', color: '#9a6b45', accent: '#d6a34a',
    coins: [28, 48], materials: [1, 2], rarities: ['comun', 'hierro'], potions: [0, 1],
    blurb: 'Cruje al abrirse. Huele a bosque y a monedas viejas.',
  },
  {
    tier: 2, name: 'Cofre de Hierro', color: '#84939b', accent: '#c7d5da',
    coins: [70, 115], materials: [2, 3], rarities: ['hierro', 'oro'], potions: [1, 1],
    blurb: 'Reforzado con remaches. Algún herrero lo cerró con prisa.',
  },
  {
    tier: 3, name: 'Cofre de Oro', color: '#c79a42', accent: '#f2ce6b',
    coins: [180, 280], materials: [3, 5], rarities: ['oro', 'epico'], potions: [1, 2],
    blurb: 'La madera oscura está forrada de láminas doradas.',
  },
  {
    tier: 4, name: 'Cofre Mítico', color: '#7d47a3', accent: '#e28bff',
    coins: [420, 640], materials: [5, 8], rarities: ['epico', 'legendario'], potions: [2, 3],
    blurb: 'Late. El abismo guardó algo dentro y todavía respira.',
  },
];

export const MATERIALS = {
  hierro: { id: 'hierro', name: 'Hierro', icon: 'rpg/icons/ore.png', color: '#a9bcc4' },
  oro: { id: 'oro', name: 'Oro', icon: 'rpg/icons/gold-ore.png', color: '#f0c75e' },
  esencia: { id: 'esencia', name: 'Esencia', icon: 'rpg/icons/gem.png', color: '#c58cff' },
  hueso: { id: 'hueso', name: 'Hueso', icon: 'rpg/icons/bone.png', color: '#e0d8be' },
  hielo: { id: 'hielo', name: 'Hielo eterno', icon: 'rpg/icons/ice.png', color: '#a6e4ff' },
  abisal: { id: 'abisal', name: 'Esquirla abisal', icon: 'rpg/icons/gem.png', color: '#e05aef' },
};

export function materialName(id) {
  return MATERIALS[id]?.name || id;
}

export function rarityName(id) {
  return RPG_RARITIES[id]?.name || 'Común';
}

export function gearById(id) {
  return RPG_GEAR[id] || null;
}

export function forgeCost(rpg, slot) {
  const level = Math.max(0, Math.min(5, Number(rpg?.forge?.[slot]) || 0));
  const gear = RPG_GEAR[rpg?.gear?.[slot]];
  const base = gear ? gear.value || 40 : 40;
  return {
    coins: Math.round((Math.round(base * 0.35 + level * 45 + (gear?.rarity === 'legendario' ? 80 : 0))) * 1.85),
    material: slot === 'weapon' ? 'hierro' : 'hueso',
    amount: Math.ceil((1 + Math.floor(level / 2)) * 1.5),
    next: level + 1,
  };
}

export function chestRewards(tier, rng = Math.random) {
  const def = CHEST_TIERS[Math.max(0, Math.min(3, tier - 1))];
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const coins = Math.round(def.coins[0] + rng() * (def.coins[1] - def.coins[0]));
  const matDefs = Object.keys(MATERIALS);
  const material = matDefs[Math.floor(rng() * matDefs.length)];
  const matAmount = Math.round(def.materials[0] + rng() * (def.materials[1] - def.materials[0]));
  const rarity = pick(def.rarities);
  const pool = Object.values(RPG_GEAR).filter((g) => g.rarity === rarity);
  const gear = pool.length ? pick(pool) : null;
  const potions = Math.round(def.potions[0] + rng() * (def.potions[1] - def.potions[0]));
  return { coins, material, matAmount, gear: gear?.id || null, rarity, potions, tier };
}

export function bossChestTier(boss, final = false) {
  if (final) return 4;
  return boss.chestTier || 2;
}

export function enemyDrop(type, rng = Math.random) {
  const def = RPG_ENEMIES[type];
  if (!def) return { coins: 1, material: null, matAmount: 0 };
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const coins = Math.round(def.coins[0] + rng() * (def.coins[1] - def.coins[0]));
  const material = def.materials?.length && rng() < 0.55 ? pick(def.materials) : null;
  return { coins, material, matAmount: material ? 1 : 0 };
}

export function difficultyStars(zone) {
  return '★'.repeat(Math.max(1, Math.min(5, zone?.level?.[1] ? Math.ceil(zone.level[1] / 2) : 1)));
}

export const RPG_ZONE_LEGEND = RPG_ZONES.map((z) => ({
  id: z.id, zone: z.zone, name: z.name, kicker: z.kicker, color: z.color, accent: z.accent,
  rect: z.rect, bossId: z.bossId, description: z.description,
}));

export const RPG_QUESTS = [
  { id: "q_pradera", npc: "npc-captain", title: "Patrulla de la Capital", desc: "Derrota 5 enemigos en el continente.", goal: 5, stat: "kills", reward: { coins: 162, xp: 122, mat: "iron", qty: 4 } },
  { id: "q_golem", npc: "npc-smith", title: "Corazón de Piedra", desc: "Derrota al Mecha-Stone Golem en Pradera.", goal: 1, trophy: "golem", reward: { coins: 351, xp: 243, mat: "gold", qty: 3 } },
  { id: "q_bosque", npc: "npc-innkeeper", title: "Sombra del Bosque", desc: "Derrota al NightBorne Warrior en Bosque Encantado.", goal: 1, trophy: "nightborne", reward: { coins: 608, xp: 432, mat: "essence", qty: 3 } },
  { id: "q_ruinas", npc: "npc-captain", title: "Señor de las Catacumbas", desc: "Derrota al Necromancer en Ruinas Antiguas.", goal: 1, trophy: "necromancer", reward: { coins: 945, xp: 675, mat: "crystal", qty: 3 } },
  { id: "q_volcan", npc: "npc-smith", title: "Forja Infernal", desc: "Derrota al Señor del Magma en Volcán Infernal.", goal: 1, trophy: "magmaLord", reward: { coins: 1620, xp: 1215, mat: "essence", qty: 6 } },
];
