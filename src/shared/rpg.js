/**
 * Datos compartidos del modo aventura: zonas, enemigos, jefes, equipo,
 * cofres y progresión. El cliente los usa para simular y el servidor para
 * validar límites y sincronizar la sala cooperativa.
 */

export const RPG_MAX_LEVEL = 20;
export const RPG_WORLD = { w: 1920, h: 1152 };
export const ADVENTURE_BOUNDS = { minX: 30, maxX: 1890, minY: 30, maxY: 1122 };

export const RPG_RARITIES = {
  comun: { id: 'comun', name: 'Común', color: '#b7b0a4', glow: '#8d8578', mult: 1 },
  hierro: { id: 'hierro', name: 'Hierro', color: '#a9bcc4', glow: '#6f8b96', mult: 1.18 },
  oro: { id: 'oro', name: 'Oro', color: '#f0c75e', glow: '#d19a32', mult: 1.38 },
  epico: { id: 'epico', name: 'Épico', color: '#c58cff', glow: '#8f52cc', mult: 1.62 },
  legendario: { id: 'legendario', name: 'Legendario', color: '#ff9a5c', glow: '#e46a2e', mult: 1.9 },
};

export const RPG_ZONES = [
  {
    id: 'pradera', zone: 1, name: 'Pradera Verde', short: 'Pradera',
    kicker: 'Zona 1 · Nv. 1–2 · Fácil', level: [1, 2], color: '#6f9a4e', accent: '#a8c46b',
    rect: { x: 0, y: 640, w: 760, h: 512 },
    spawn: { x: 260, y: 1080 }, bossSpawn: { x: 500, y: 800 }, bossId: 'golem',
    enemies: ['slime', 'mushroom', 'tinyZombie'], description: 'Colinas suaves, setos y slimes adormilados bajo el sol.',
  },
  {
    id: 'bosque', zone: 2, name: 'Bosque Otoñal', short: 'Bosque',
    kicker: 'Zona 2 · Nv. 3–4 · Normal', level: [3, 4], color: '#a06a36', accent: '#e2a45a',
    rect: { x: 0, y: 0, w: 760, h: 640 },
    spawn: { x: 260, y: 560 }, bossSpawn: { x: 500, y: 200 }, bossId: 'nightborne',
    enemies: ['bombGoblin', 'orc', 'pumpkin'], description: 'Hojas de cobre, duendes bomberos y orcos que no duermen.',
  },
  {
    id: 'ruinas', zone: 3, name: 'Ruinas Malditas', short: 'Ruinas',
    kicker: 'Zona 3 · Nv. 5–6 · Difícil', level: [5, 6], color: '#5b5b68', accent: '#9d7eb5',
    rect: { x: 760, y: 0, w: 600, h: 1152 },
    spawn: { x: 900, y: 1000 }, bossSpawn: { x: 1060, y: 560 }, bossId: 'necromancer',
    enemies: ['skeleton', 'flyingEye', 'doc'], description: 'Columnas rotas, ojos que flotan y un ejército de huesos.',
  },
  {
    id: 'tundra', zone: 4, name: 'Tundra Helada', short: 'Tundra',
    kicker: 'Zona 4 · Nv. 7–8 · Muy difícil', level: [7, 8], color: '#8fc4d8', accent: '#d6f2ff',
    rect: { x: 1360, y: 0, w: 560, h: 650 },
    spawn: { x: 1500, y: 560 }, bossSpawn: { x: 1660, y: 260 }, bossId: 'frost',
    enemies: ['iceBeast', 'fallenKnight'], description: 'Viento blanco, bestias de escarcha y caballeros que nunca volvieron.',
  },
  {
    id: 'abismo', zone: 5, name: 'Abismo del Segador', short: 'Abismo',
    kicker: 'Zona 5 · Nv. 9–10 · Pesadilla', level: [9, 10], color: '#4a2c5e', accent: '#d06ce0',
    rect: { x: 1360, y: 650, w: 560, h: 502 },
    spawn: { x: 1500, y: 1080 }, bossSpawn: { x: 1660, y: 900 }, bossId: 'bringer',
    enemies: ['specter'], description: 'El cielo se ha rasgado. Algo enorme arrastra una guadaña.',
  },
];

export const ZONE_BY_ID = Object.fromEntries(RPG_ZONES.map((z) => [z.id, z]));

export function zoneAt(x, y) {
  if (x < 760) return y < 640 ? ZONE_BY_ID.bosque : ZONE_BY_ID.pradera;
  if (x >= 1360) return y < 650 ? ZONE_BY_ID.tundra : ZONE_BY_ID.abismo;
  return ZONE_BY_ID.ruinas;
}

export function zoneOfEnemy(type) {
  return RPG_ENEMIES[type]?.zone || 1;
}

/** Enemigos normales. HP y daño según la tabla de dificultad del encargo. */
export const RPG_ENEMIES = {
  slime: {
    id: 'slime', name: 'Slime', zone: 1, hp: 60, dmg: 8, speed: 34, xp: 14,
    radius: 7, aggro: 150, range: 20, cooldown: 1.45, coins: [2, 5], kind: 'melee',
    materials: ['hierro'], color: '#7dc45a', boss: false,
  },
  mushroom: {
    id: 'mushroom', name: 'Hongo', zone: 1, hp: 60, dmg: 8, speed: 22, xp: 15,
    radius: 8, aggro: 145, range: 22, cooldown: 1.6, coins: [2, 5], kind: 'melee',
    materials: ['hierro'], color: '#c47a55', boss: false,
  },
  tinyZombie: {
    id: 'tinyZombie', name: 'Zombi Diminuto', zone: 1, hp: 45, dmg: 6, speed: 28, xp: 10,
    radius: 6, aggro: 130, range: 18, cooldown: 1.4, coins: [1, 4], kind: 'melee',
    materials: ['hueso'], color: '#8b9a72', boss: false,
  },
  bombGoblin: {
    id: 'bombGoblin', name: 'Duende Bomba', zone: 2, hp: 130, dmg: 16, speed: 44, xp: 27,
    radius: 8, aggro: 190, range: 92, cooldown: 2.2, coins: [4, 9], kind: 'ranged',
    projectile: 'bomb', materials: ['hierro', 'oro'], color: '#7c9a4c', boss: false,
  },
  orc: {
    id: 'orc', name: 'Orco', zone: 2, hp: 130, dmg: 16, speed: 40, xp: 29,
    radius: 9, aggro: 185, range: 24, cooldown: 1.35, coins: [5, 10], kind: 'melee',
    materials: ['hierro', 'hueso'], color: '#6f8a54', boss: false,
  },
  pumpkin: {
    id: 'pumpkin', name: 'Calabaza Errante', zone: 2, hp: 90, dmg: 12, speed: 30, xp: 18,
    radius: 7, aggro: 150, range: 20, cooldown: 1.5, coins: [3, 7], kind: 'melee',
    materials: ['esencia'], color: '#d08032', boss: false,
  },
  skeleton: {
    id: 'skeleton', name: 'Esqueleto con Escudo', zone: 3, hp: 240, dmg: 26, speed: 36, xp: 48,
    radius: 9, aggro: 200, range: 24, cooldown: 1.35, coins: [8, 15], kind: 'melee',
    defense: 4, materials: ['hueso', 'hierro'], color: '#d9d0b0', boss: false,
  },
  flyingEye: {
    id: 'flyingEye', name: 'Ojo Volador', zone: 3, hp: 240, dmg: 26, speed: 44, xp: 50,
    radius: 8, aggro: 220, range: 110, cooldown: 2.3, coins: [8, 15], kind: 'ranged',
    projectile: 'dark', materials: ['esencia', 'hueso'], color: '#c07870', boss: false,
  },
  doc: {
    id: 'doc', name: 'Doctor Errante', zone: 3, hp: 180, dmg: 20, speed: 32, xp: 34,
    radius: 7, aggro: 170, range: 20, cooldown: 1.6, coins: [6, 12], kind: 'melee',
    materials: ['esencia'], color: '#b7a58c', boss: false,
  },
  iceBeast: {
    id: 'iceBeast', name: 'Bestia de Hielo', zone: 4, hp: 400, dmg: 40, speed: 42, xp: 82,
    radius: 10, aggro: 220, range: 28, cooldown: 1.4, coins: [14, 24], kind: 'melee',
    materials: ['hielo', 'hierro'], color: '#9ad5ea', boss: false,
  },
  fallenKnight: {
    id: 'fallenKnight', name: 'Caballero Caído', zone: 4, hp: 400, dmg: 40, speed: 36, xp: 86,
    radius: 9, aggro: 210, range: 25, cooldown: 1.25, coins: [15, 26], kind: 'melee',
    defense: 6, materials: ['hielo', 'oro'], color: '#8ea4b8', boss: false,
  },
  specter: {
    id: 'specter', name: 'Espectro de Élite', zone: 5, hp: 650, dmg: 58, speed: 46, xp: 132,
    radius: 9, aggro: 240, range: 115, cooldown: 2.1, coins: [25, 40], kind: 'ranged',
    projectile: 'dark', materials: ['abisal', 'esencia'], color: '#a86fc8', boss: false,
  },
};

/** Jefes escalados con sus ataques telegrafiados. */
export const RPG_BOSSES = {
  golem: {
    id: 'golem', name: 'Mecha-Stone Golem', zone: 1, hp: 450, dmg: 18, speed: 24,
    radius: 22, coins: 80, chestTier: 2, xp: 160, color: '#9ca5b0', accent: '#69d8e8',
    attacks: ['slam', 'rocks'], enrage: 0.35,
    lore: 'Una estatua de guerra que despertó con el primer terremoto.',
  },
  nightborne: {
    id: 'nightborne', name: 'NightBorne Warrior', zone: 2, hp: 900, dmg: 30, speed: 34,
    radius: 20, coins: 180, chestTier: 3, xp: 320, color: '#9c76c8', accent: '#c58cff',
    attacks: ['charge', 'darkBurst'], enrage: 0.35,
    lore: 'Un campeón sin rostro que carga contra la luz.',
  },
  necromancer: {
    id: 'necromancer', name: 'Necromancer', zone: 3, hp: 1600, dmg: 44, speed: 26,
    radius: 20, coins: 350, chestTier: 3, xp: 560, color: '#7d5a97', accent: '#ce4a5a',
    attacks: ['darkRay', 'summon'], enrage: 0.3,
    lore: 'Habla con los muertos y les pide que se levanten otra vez.',
  },
  frost: {
    id: 'frost', name: 'Frost Guardian', zone: 4, hp: 2800, dmg: 62, speed: 28,
    radius: 24, coins: 650, chestTier: 4, xp: 900, color: '#8fd6ee', accent: '#d6f5ff',
    attacks: ['iceWave', 'slam'], enrage: 0.32,
    lore: 'El centinela de hielo que congela a quien huye de la tundra.',
  },
  bringer: {
    id: 'bringer', name: 'Bringer of Death', zone: 5, hp: 4800, dmg: 85, speed: 32,
    radius: 25, coins: 1200, chestTier: 4, xp: 1600, color: '#5a2e6e', accent: '#e05aef',
    attacks: ['scythe', 'abyssHands', 'teleport'], enrage: 0.25, final: true,
    lore: 'El segador que recoge las almas que el abismo dejó atrás.',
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
    icon: 'rpg/icons/armor-plate.png', def: 8, hp: 20, value: 200,
    blurb: 'Brillan tanto que los enemigos apuntan peor.',
  },
  'armadura-espinas': {
    id: 'armadura-espinas', name: 'Armadura de Espinas', type: 'armor', rarity: 'epico',
    icon: 'rpg/icons/armor-thorns.png', def: 12, value: 380, effect: 'reflect', effectText: 'Devuelve 20% del daño',
    blurb: 'Quien te golpea se lleva su propia medicina.',
  },
  'manto-abisal': {
    id: 'manto-abisal', name: 'Manto Abisal', type: 'armor', rarity: 'legendario',
    icon: 'rpg/icons/armor-plate.png', def: 16, hp: 50, value: 760,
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
    icon: 'rpg/icons/helmet-iron.png', def: 3, hp: 5, value: 58,
    blurb: 'Pesa, suena al caminar y te ha salvado más de una vez.',
  },
  'yelmo-dorado': {
    id: 'yelmo-dorado', name: 'Yelmo Dorado', type: 'helmet', rarity: 'oro',
    icon: 'rpg/icons/helmet-gold.png', def: 5, hp: 12, value: 175,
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
    icon: 'rpg/icons/helmet-abyss.png', def: 9, hp: 28, value: 720,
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
    icon: 'rpg/icons/ring-gold.png', hp: 30, value: 160,
    blurb: 'Late como un segundo corazón.',
  },
  'anillo-critico': {
    id: 'anillo-critico', name: 'Anillo Crítico', type: 'ring', rarity: 'epico',
    icon: 'rpg/icons/ring-gold.png', crit: 0.1, atk: 3, value: 300,
    blurb: 'El filo encuentra los puntos blandos.',
  },
  'anillo-legendario': {
    id: 'anillo-legendario', name: 'Anillo del Segador', type: 'ring', rarity: 'legendario',
    icon: 'rpg/icons/ring-gold.png', atk: 5, hp: 20, crit: 0.08, value: 700,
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
  return {
    level, maxHp: Math.round(maxHp), atk: Math.round(atk * 10) / 10,
    def: Math.round(def * 10) / 10, crit: Math.min(0.5, crit),
    speed: Math.round(speed * 100) / 100, lifesteal, reflect, dashCd,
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
    coins: Math.round(base * 0.35 + level * 45 + (gear?.rarity === 'legendario' ? 80 : 0)),
    material: slot === 'weapon' ? 'hierro' : 'hueso',
    amount: 1 + Math.floor(level / 2),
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
