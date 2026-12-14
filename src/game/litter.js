/**
 * Sistema de limpieza: hojas, ramas, jarras, manchas y objetos perdidos.
 * Los sprites se dibujan a 4× para que se vean nítidos junto al mundo HD.
 */
import { makeCanvas } from './terrain.js';
import { rand, randInt, pick, dist } from '../core/utils.js';

export const LITTER_DEFS = {
  'leaf-pile': {
    name: 'hojas secas', label: 'Barrer las hojas secas', sub: 'Un montoncito crujiente.',
    icon: '🍂', coins: [2, 4], xp: 3, units: [16, 12], flat: false, island: 4, tavern: 0,
  },
  branch: {
    name: 'rama caída', label: 'Recoger la rama', sub: 'Se ha caído del árbol.',
    icon: '🌿', coins: [3, 5], xp: 4, units: [16, 10], flat: false, island: 3, tavern: 0,
  },
  jar: {
    name: 'jarra vacía', label: 'Recoger la jarra vacía', sub: 'Alguien olvidó su jarra.',
    icon: '🍺', coins: [3, 5], xp: 4, units: [12, 16], flat: false, island: 0, tavern: 4,
  },
  stain: {
    name: 'mancha', label: 'Fregar la mancha', sub: 'Un charco pegajoso en el suelo.',
    icon: '🫧', coins: [4, 7], xp: 5, units: [16, 8], flat: true, island: 0, tavern: 3,
  },
  coin: {
    name: 'moneda suelta', label: 'Recoger la moneda', sub: 'Brilla entre el polvo.',
    icon: '◉', coins: [6, 10], xp: 2, units: [12, 12], flat: false, island: 1, tavern: 1,
  },
  'lost-item': {
    name: 'objeto perdido', label: 'Recoger el objeto perdido', sub: 'Alguien lo echará de menos.',
    icon: '❦', coins: [8, 12], xp: 6, units: [14, 12], flat: false, island: 1, tavern: 1,
  },
};

const spriteCache = new Map();

function spriteCanvas(kind) {
  if (spriteCache.has(kind)) return spriteCache.get(kind);
  const def = LITTER_DEFS[kind];
  const [uw, uh] = def.units;
  const { canvas, ctx } = makeCanvas(uw, uh, 4);
  ctx.imageSmoothingEnabled = false;
  const P = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  // Cada sprite se dibuja en una rejilla lógica de uw×uh; el canvas ya está a 4×.
  if (kind === 'leaf-pile') {
    P(2, 8, 12, 2, '#4a3226');
    P(3, 6, 10, 2, '#7a4d2c');
    const leaves = [
      [2, 3, 5, 3, '#d99b3a'], [8, 2, 6, 3, '#c9792f'], [5, 5, 7, 3, '#e0b34a'],
      [1, 6, 5, 2, '#b5652c'], [9, 6, 6, 2, '#d99b3a'], [6, 8, 5, 2, '#a9552a'],
    ];
    for (const [x, y, w, h, c] of leaves) {
      P(x, y, w, h, c);
      P(x, y, w, 1, '#f0cd7a');
      P(x + w - 1, y + 1, 1, h - 1, '#8f4a24');
    }
    P(12, 8, 1, 2, '#4a3226');
    P(4, 9, 1, 1, '#4a3226');
  } else if (kind === 'branch') {
    P(1, 7, 14, 2, '#4f3324');
    P(2, 6, 3, 2, '#6d4429');
    P(5, 7, 2, 1, '#8a5b3b');
    P(11, 6, 2, 1, '#8a5b3b');
    P(3, 3, 3, 3, '#6d8f55');
    P(3, 2, 2, 2, '#86ae63');
    P(10, 2, 3, 3, '#7a9a4a');
    P(10, 1, 2, 2, '#a8c48a');
    P(6, 4, 2, 2, '#5f7d45');
    P(13, 8, 2, 1, '#8a5b3b');
  } else if (kind === 'jar') {
    P(3, 3, 6, 2, '#3a2832');
    P(2, 4, 8, 10, '#9c6b45');
    P(2, 4, 2, 10, '#c48a55');
    P(8, 4, 2, 10, '#6b422b');
    P(3, 6, 6, 1, '#e0b071');
    P(3, 9, 6, 1, '#7a4d36');
    P(9, 6, 2, 2, '#6b422b');
    P(10, 7, 1, 3, '#a06a47');
    P(10, 8, 2, 1, '#a06a47');
    P(1, 14, 10, 2, '#3a2832');
    P(2, 13, 8, 1, '#c48a55');
  } else if (kind === 'stain') {
    P(3, 3, 10, 4, '#5c5140');
    P(1, 4, 3, 3, '#6b5f48');
    P(12, 2, 3, 3, '#5c5140');
    P(5, 2, 6, 2, '#74674e');
    P(4, 5, 3, 1, '#8c7d5e');
    P(10, 6, 3, 1, '#4a4234');
    P(7, 1, 2, 1, '#8c7d5e');
  } else if (kind === 'coin') {
    P(3, 3, 6, 6, '#b98a2f');
    P(4, 2, 4, 8, '#f2ce6b');
    P(5, 3, 3, 6, '#ffe9a6');
    P(6, 4, 1, 3, '#b98a2f');
    P(5, 2, 1, 1, '#fff6d5');
    P(9, 7, 2, 3, '#e9a73c');
    P(10, 8, 1, 1, '#fff6d5');
  } else {
    // objeto perdido: guante de lana con botón dorado
    P(3, 4, 5, 6, '#9c3b4b');
    P(2, 5, 1, 4, '#c15160');
    P(4, 3, 2, 2, '#c15160');
    P(5, 4, 1, 4, '#7a2838');
    P(8, 6, 3, 3, '#9c3b4b');
    P(9, 6, 1, 2, '#c15160');
    P(6, 2, 3, 1, '#f2ce6b');
    P(6, 8, 2, 1, '#f3e9c6');
    P(3, 9, 5, 1, '#6d2030');
  }
  // brillos de un píxel de arte (4 px físicos) para que la pieza “llame”
  const bctx = canvas.getContext('2d');
  bctx.setTransform(1, 0, 0, 1, 0, 0);
  bctx.fillStyle = 'rgba(255,246,213,.85)';
  if (kind === 'coin') {
    bctx.fillRect(2, 2, 1, 1);
    bctx.fillRect(canvas.width - 3, canvas.height - 5, 1, 1);
  } else if (kind === 'jar' || kind === 'lost-item') {
    bctx.fillRect(2, 4, 1, 1);
  }
  spriteCache.set(kind, canvas);
  return canvas;
}

export function litterSprite(kind) {
  return spriteCanvas(kind);
}

export class LitterSystem {
  constructor(scene, config = {}) {
    this.scene = scene;
    this.config = {
      max: 6,
      minEvery: 6,
      maxEvery: 11,
      initial: 2,
      types: [['leaf-pile', 4], ['branch', 3], ['coin', 1], ['lost-item', 1]],
      ...config,
    };
    this.items = [];
    this.timer = rand(3, 6);
    this.nextId = 1;
  }

  start() {
    for (let i = 0; i < (this.config.initial || 0); i++) this.spawn();
  }

  pickType() {
    const pool = [];
    for (const [type, weight] of this.config.types) {
      for (let i = 0; i < weight; i++) pool.push(type);
    }
    return pick(pool);
  }

  spawn(type, x, y) {
    if (this.items.length >= this.config.max + 2) return null;
    const kind = type && LITTER_DEFS[type] ? type : this.pickType();
    if (x == null || y == null) {
      const spot = this.findSpot();
      if (!spot) return null;
      x = spot.x;
      y = spot.y;
    }
    const def = LITTER_DEFS[kind];
    const item = {
      id: this.nextId++, kind, def, x, y,
      born: this.scene.time, seed: rand(0, Math.PI * 2),
      dead: false,
      interact: null,
    };
    item.interact = {
      id: `litter-${item.id}`,
      x: () => item.x,
      y: () => item.y - 2,
      radius: 22,
      priority: 8,
      icon: def.icon,
      label: def.label,
      sub: def.sub,
      action: () => this.scene.collectLitter(item),
    };
    this.items.push(item);
    return item;
  }

  findSpot() {
    const scene = this.scene;
    for (let i = 0; i < 70; i++) {
      const x = rand(32, scene.w - 32);
      const y = rand(48, scene.h - 28);
      if (dist(x, y, scene.player.x, scene.player.y) < 34) continue;
      if (scene.litterAllowedAt && !scene.litterAllowedAt(x, y)) continue;
      if (scene.collidesAt(x, y, 5)) continue;
      // no tapar cofres, parcelas, mesas ni otros puntos de interés
      let tooClose = false;
      for (const it of scene.interactables || []) {
        const ix = typeof it.x === 'function' ? it.x() : it.x;
        const iy = typeof it.y === 'function' ? it.y() : it.y;
        if (dist(x, y, ix, iy) < 38) { tooClose = true; break; }
      }
      if (tooClose) continue;
      return { x, y };
    }
    return null;
  }

  update(dt) {
    if (this.scene.paused) return;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = rand(this.config.minEvery, this.config.maxEvery);
      if (this.items.length < this.config.max) this.spawn();
    }
    // pequeñas motas de polvo en las piezas para que se distingan
    if (Math.random() < dt * 0.6) {
      const visible = this.items.filter((l) => Math.abs(l.x - this.scene.player.x) < 160 && Math.abs(l.y - this.scene.player.y) < 120);
      if (visible.length) {
        const l = pick(visible);
        this.scene.particles.mote(l.x + rand(-5, 5), l.y - rand(1, 7), l.kind === 'coin' ? 'rgba(255,230,150,.8)' : 'rgba(230,210,160,.55)');
      }
    }
  }
}
