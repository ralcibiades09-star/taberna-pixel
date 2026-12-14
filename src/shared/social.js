/**
 * Datos compartidos entre cliente y servidor para la capa social:
 * buffs de comida, carta de barra, títulos y utilidades de perfiles.
 */

export const PROFILE_ID_PREFIX = '#TP-';
export const PROFILE_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const TITLE_POOL = [
  'Habitual de la taberna',
  'Buscador de duelos',
  'Amigo de las mascotas',
  'Leyenda del Conecta 4',
  'Catador de tartas',
  'Alma de la fiesta',
  'Barrendero mayor',
  'Rey de la piñata',
  'Hechicero de sobremesa',
  'Cronista de la isla',
];

export const BUFF_DEFS = {
  turbo: {
    id: 'turbo',
    label: 'Velocidad Turbo',
    short: 'Turbo',
    icon: '🔥',
    color: '#f08a3c',
    duration: 30,
    speed: 1.72,
    trail: 'fire',
    desc: 'Corres como un rayo y dejas una estela de fuego.',
  },
  giant: {
    id: 'giant',
    label: 'Modo Gigante',
    short: 'Gigante',
    icon: '🪨',
    color: '#c9a27a',
    duration: 40,
    scale: 1.35,
    coinMult: 2,
    desc: 'Te vuelves enorme y cada limpieza paga el doble de monedas.',
  },
  mini: {
    id: 'mini',
    label: 'Modo Mini',
    short: 'Mini',
    icon: '🐭',
    color: '#7fbfb0',
    duration: 30,
    scale: 0.62,
    speed: 1.12,
    desc: 'Te encoges hasta caber en una jarra. Sigues siendo rapidísimo.',
  },
  drunk: {
    id: 'drunk',
    label: 'Modo Mareado',
    short: 'Mareado',
    icon: '🍺',
    color: '#c58cff',
    duration: 35,
    speed: 0.94,
    wobble: true,
    bubbles: true,
    desc: 'Caminas en zigzag y sueltas burbujas de colores. ¡Salud!',
  },
  lucky: {
    id: 'lucky',
    label: 'Aura de Suerte',
    short: 'Suerte',
    icon: '🍀',
    color: '#f2ce6b',
    duration: 45,
    coinMult: 2,
    aura: true,
    desc: 'Un aura dorada te rodea: todas las monedas valen el doble.',
  },
};

export const BUFF_IDS = Object.keys(BUFF_DEFS);

export function buffDef(id) {
  return BUFF_DEFS[id] || null;
}

export function buffSecondsLeft(buff, at = Date.now()) {
  if (!buff || !buff.until) return 0;
  return Math.max(0, Math.ceil((buff.until - at) / 1000));
}

/* ------------------------------------------------------------------ */
/* Carta de la barra: se sirve dentro de la taberna                    */
/* ------------------------------------------------------------------ */
export const BAR_MENU = [
  {
    id: 'tavern-coffee',
    name: 'Café de la taberna',
    buff: 'turbo',
    price: 6,
    sprite: 'props/food/food-moonshine.png',
    blurb: 'Negro, humeante y con un poso de energía. Te pone a mil.',
  },
  {
    id: 'tavern-spicy',
    name: 'Tapa picante',
    buff: 'turbo',
    price: 5,
    sprite: 'props/food/food-pepper-red.png',
    blurb: 'Pimientos del huerto con salsa secreta. Arde al caminar.',
  },
  {
    id: 'tavern-cake',
    name: 'Pastel de la casa',
    buff: 'giant',
    price: 7,
    sprite: 'props/food/food-pie-apple.png',
    blurb: 'Una porción enorme. Te hace sentir el doble de grande.',
  },
  {
    id: 'tavern-meat',
    name: 'Carne asada',
    buff: 'giant',
    price: 9,
    sprite: 'props/food/food-steak.png',
    blurb: 'Chisporrotea en el asador de Rufián. Fuerza de gigante.',
  },
  {
    id: 'tavern-milk',
    name: 'Vaso de leche',
    buff: 'mini',
    price: 3,
    sprite: 'props/food/food-honey.png',
    blurb: 'Fresca de la vaquita. Te deja pequeño y ágil.',
  },
  {
    id: 'tavern-fruit',
    name: 'Fruta fresca',
    buff: 'mini',
    price: 4,
    sprite: 'props/food/food-strawberry.png',
    blurb: 'Un bocado ligero que encoge hasta las botas.',
  },
  {
    id: 'tavern-drink',
    name: 'Bebida de taberna',
    buff: 'drunk',
    price: 6,
    sprite: 'props/food/food-beer.png',
    blurb: 'La jarra de la casa. El suelo se mueve, pero qué bien suena.',
  },
  {
    id: 'tavern-golden',
    name: 'Comida dorada',
    buff: 'lucky',
    price: 12,
    sprite: 'props/food/food-honeycomb.png',
    blurb: 'Brilla con luz propia. Dicen que atrae la suerte y las monedas.',
  },
];

export const BAR_BY_ID = new Map(BAR_MENU.map((item) => [item.id, item]));

/* ------------------------------------------------------------------ */
/* Comidas de la despensa que activan buffs                           */
/* ------------------------------------------------------------------ */
export function buffForFood(food) {
  if (!food) return null;
  const id = String(food.id || '').toLowerCase();
  const name = String(food.name || '').toLowerCase();
  const category = String(food.category || '');
  const hay = `${id} ${name}`;
  if (/caf[eé]|coffee|picante|chili|chile|pepper|pepperoni|aguardiente|moonshine/.test(hay)) return 'turbo';
  if (/milk|leche/.test(hay)) return 'mini';
  if (/honey|honeycomb|miel|golden|dorad/.test(hay)) return 'lucky';
  if (/steak|ribs|boar|bacon|chicken|jerky|sausage|meat|carne|jabal|tocino|pollo|costilla|filete/.test(hay)) return 'giant';
  if (/pie|tart|cake|pastel|brownie|waffle|galleta|cookie|jam|marmalade|mermelada/.test(hay)) return 'giant';
  if (category === 'Fruta') return 'mini';
  if (category === 'Bebida') return 'drunk';
  return null;
}

export function buffFromBar(itemId) {
  return BAR_BY_ID.get(itemId)?.buff || null;
}

export const THROW_DEFS = {
  cake: { id: 'cake', name: 'pastelazo', icon: '🎂', color: '#f3e9c6', splat: '#e97d8c', cooldown: 1600 },
  tomato: { id: 'tomato', name: 'tomatazo', icon: '🍅', color: '#e4556f', splat: '#c23350', cooldown: 1100 },
};

export const JUKEBOX_TRACKS = [
  { id: 'tavern', name: 'Taberna de pueblo', blurb: 'El compás cálido de siempre.' },
  { id: 'fiesta', name: 'Noche de fiesta', blurb: 'Acordeón rápido y palmas.' },
  { id: 'noche', name: 'Brasas y estrellas', blurb: 'Melancolía lenta junto al fuego.' },
  { id: 'folk', name: 'Cuento de caminantes', blurb: 'Un aire de aventura de camino.' },
];

export function ambientForJukebox(track) {
  return track && track !== 'tavern' ? `tavern-${track}` : 'tavern';
}
