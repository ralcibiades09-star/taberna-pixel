/**
 * Pase de assets RPG de Taberna Pixel.
 *
 * Recorta y normaliza monstruos, jefes, cofres, efectos de corte, iconos,
 * biomas y decoración de los paquetes raw/rpg. Se ejecuta desde
 * scripts/build-assets.mjs antes de borrar public/assets/raw.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const OUT = path.join(process.cwd(), 'public/assets');
const RAW = path.join(process.cwd(), 'public/assets/raw/rpg');

/* ------------------------------------------------------------------ *
 * Utilidades PNG
 * ------------------------------------------------------------------ */
function make(w, h) {
  const png = new PNG({ width: Math.max(1, Math.ceil(w)), height: Math.max(1, Math.ceil(h)) });
  png.data.fill(0);
  return png;
}

function readRaw(rel) {
  const file = path.join(RAW, rel);
  if (!fs.existsSync(file)) throw new Error(`No existe ${rel}`);
  return PNG.sync.read(fs.readFileSync(file));
}

function writeOut(rel, png) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png, { colorType: 6 }));
  return file;
}

function px(img, x, y) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return [0, 0, 0, 0];
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

function setPx(img, x, y, c) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const i = (y * img.width + x) * 4;
  img.data[i] = c[0];
  img.data[i + 1] = c[1];
  img.data[i + 2] = c[2];
  img.data[i + 3] = c.length > 3 ? c[3] : 255;
}

function crop(src, x, y, w, h) {
  const out = make(w, h);
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const c = px(src, x + xx, y + yy);
      if (c[3]) setPx(out, xx, yy, c);
    }
  }
  return out;
}

function boundsOf(src, ox = 0, oy = 0, w = src.width, h = src.height) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px(src, ox + x, oy + y)[3] > 8) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function nearestScale(src, sx, sy, sw, sh, dw, dh) {
  const out = make(dw, dh);
  for (let y = 0; y < dh; y++) {
    const yy = Math.min(sh - 1, Math.floor((y / dh) * sh));
    for (let x = 0; x < dw; x++) {
      const xx = Math.min(sw - 1, Math.floor((x / dw) * sw));
      const c = px(src, sx + xx, sy + yy);
      if (c[3]) setPx(out, x, y, c);
    }
  }
  return out;
}

function tint(src, fn) {
  const out = make(src.width, src.height);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const c = px(src, x, y);
      if (!c[3]) continue;
      setPx(out, x, y, fn(c, x, y));
    }
  }
  return out;
}

function mix(c, target, amount) {
  return [
    Math.round(c[0] + (target[0] - c[0]) * amount),
    Math.round(c[1] + (target[1] - c[1]) * amount),
    Math.round(c[2] + (target[2] - c[2]) * amount),
    c[3],
  ];
}

function hash2(x, y, seed = 0) {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function addSpeckles(img, color, count, seed = 1, size = 1) {
  for (let i = 0; i < count; i++) {
    const x = Math.floor(hash2(i, seed, 7) * img.width);
    const y = Math.floor(hash2(i, seed, 11) * img.height);
    for (let yy = 0; yy < size; yy++) {
      for (let xx = 0; xx < size; xx++) {
        if (px(img, x + xx, y + yy)[3] > 0) setPx(img, x + xx, y + yy, color);
      }
    }
  }
}

function scaleTo(src, factor) {
  const out = make(src.width * factor, src.height * factor);
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const c = px(src, Math.floor(x / factor), Math.floor(y / factor));
      if (c[3]) setPx(out, x, y, c);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Recorte de animaciones
 * ------------------------------------------------------------------ */
/**
 * Construye una tira horizontal de fotogramas normalizados.
 * @param {object} spec { rel, cellW, cellH, cols, rows, frames:[[col,row],...],
 *                        outW, outH, refFrames?, pad? }
 */
function buildAction(spec) {
  const src = readRaw(spec.rel);
  const cellW = spec.cellW || Math.floor(src.width / (spec.cols || 1));
  const cellH = spec.cellH || Math.floor(src.height / (spec.rows || 1));
  const frames = spec.frames || [[0, 0]];
  const refs = spec.refFrames || frames;
  // Escala común basada en los fotogramas de referencia (idle).
  let maxW = 1, maxH = 1;
  for (const [col, row] of refs) {
    const b = boundsOf(src, col * cellW, row * cellH, cellW, cellH);
    if (b) { maxW = Math.max(maxW, b.w); maxH = Math.max(maxH, b.h); }
  }
  const outW = spec.outW || 64;
  const outH = spec.outH || 64;
  const pad = spec.pad ?? 3;
  let scale = Math.min((outW - pad * 2) / maxW, (outH - pad * 2) / maxH);
  if (spec.integerScale) scale = Math.max(1, Math.floor(scale));
  scale = Math.max(0.25, scale);
  const png = make(outW * frames.length, outH);
  frames.forEach(([col, row], i) => {
    const b = boundsOf(src, col * cellW, row * cellH, cellW, cellH);
    if (!b) return;
    const dw = Math.max(1, Math.round(b.w * scale));
    const dh = Math.max(1, Math.round(b.h * scale));
    const piece = nearestScale(src, col * cellW + b.x, row * cellH + b.y, b.w, b.h, dw, dh);
    const dx = i * outW + Math.round((outW - dw) / 2);
    const dy = outH - pad - dh;
    for (let y = 0; y < piece.height; y++) {
      for (let x = 0; x < piece.width; x++) {
        const c = px(piece, x, y);
        if (c[3]) setPx(png, dx + x, dy + y, c);
      }
    }
  });
  return { png, frameW: outW, frameH: outH, frames: frames.length };
}

function exportActions(prefix, actions, animMeta) {
  const manifest = {};
  for (const [name, spec] of Object.entries(actions)) {
    const built = buildAction(spec);
    const rel = `rpg/enemies/${prefix}-${name}.png`;
    writeOut(rel, built.png);
    manifest[name] = {
      sheet: rel,
      frames: built.frames,
      frameW: built.frameW,
      frameH: built.frameH,
      fps: spec.fps || (name === 'walk' ? 9 : name === 'attack' ? 12 : 6),
    };
  }
  return { ...animMeta, animations: manifest };
}

/* ------------------------------------------------------------------ *
 * Especificaciones de monstruos y jefes
 * ------------------------------------------------------------------ */
const MC = 'monstruos/Monsters_Creatures_Fantasy';
const TINY = 'monstruos/Tiny RPG Character Asset Pack 01 v2.0 -Free Soldier&Orc/Characters(100x100 split)';
const MW = 'mapa/MiniWorldSprites/Characters/Monsters';
const FRAMES = (n, row = 0) => Array.from({ length: n }, (_, i) => [i, row]);
const ROWFRAMES = (n, row) => Array.from({ length: n }, (_, i) => [i, row]);

const ENEMY_SPECS = [
  {
    id: 'slime', name: 'Slime', zone: 1, renderScale: 1.9, shadow: 0.55,
    actions: {
      idle: { rel: `${MW}/Slimes/Slime.png`, cellW: 12, cellH: 16, frames: [[0, 0], [0, 1], [0, 2], [0, 3]], fps: 6 },
      walk: { rel: `${MW}/Slimes/Slime.png`, cellW: 12, cellH: 16, frames: [[0, 0], [0, 1], [0, 2], [0, 3]], fps: 8 },
      attack: { rel: `${MW}/Slimes/Slime.png`, cellW: 12, cellH: 16, frames: [[0, 0], [0, 1], [0, 2], [0, 3]], fps: 11 },
      death: { rel: `${MW}/Slimes/Slime.png`, cellW: 12, cellH: 16, frames: [[0, 3]], fps: 6 },
    },
  },
  {
    id: 'mushroom', name: 'Hongo', zone: 1, renderScale: 1.45, shadow: 0.5,
    actions: {
      idle: { rel: `${MC}/Mushroom/Idle.png`, cellW: 150, cellH: 150, cols: 4, frames: FRAMES(4), fps: 6 },
      walk: { rel: `${MC}/Mushroom/Run.png`, cellW: 150, cellH: 150, cols: 8, frames: FRAMES(8), fps: 10 },
      attack: { rel: `${MC}/Mushroom/Attack.png`, cellW: 150, cellH: 150, cols: 8, frames: FRAMES(8), fps: 12 },
      death: { rel: `${MC}/Mushroom/Death.png`, cellW: 150, cellH: 150, cols: 4, frames: FRAMES(4), fps: 8 },
    },
  },
  {
    id: 'bombGoblin', name: 'Duende Bomba', zone: 2, renderScale: 1.75, shadow: 0.55,
    actions: {
      idle: { rel: `${MW}/Orcs/KamikazeGoblin.png`, cellW: 20, cellH: 32, frames: FRAMES(4, 0), fps: 6 },
      walk: { rel: `${MW}/Orcs/KamikazeGoblin.png`, cellW: 20, cellH: 32, frames: FRAMES(4, 0), fps: 10 },
      attack: { rel: `${MW}/Orcs/KamikazeGoblin.png`, cellW: 20, cellH: 32, frames: FRAMES(4, 0), fps: 12 },
      death: { rel: `${MW}/Orcs/KamikazeGoblin.png`, cellW: 20, cellH: 32, frames: [[0, 0]], fps: 6 },
    },
  },
  {
    id: 'orc', name: 'Orco', zone: 2, renderScale: 1.65, shadow: 0.62,
    actions: {
      idle: { rel: `${TINY}/Orc/Orc/Orc_Idle.png`, cellW: 100, cellH: 100, cols: 6, frames: FRAMES(6), fps: 6 },
      walk: { rel: `${TINY}/Orc/Orc/Orc_Walk.png`, cellW: 100, cellH: 100, cols: 8, frames: FRAMES(8), fps: 10 },
      attack: { rel: `${TINY}/Orc/Orc/Orc_Attack01.png`, cellW: 100, cellH: 100, cols: 6, frames: FRAMES(6), fps: 12 },
      death: { rel: `${TINY}/Orc/Orc/Orc_Death.png`, cellW: 100, cellH: 100, cols: 4, frames: FRAMES(4), fps: 8 },
    },
  },
  {
    id: 'skeleton', name: 'Esqueleto con Escudo', zone: 3, renderScale: 1.5, shadow: 0.52,
    actions: {
      idle: { rel: `${MC}/Skeleton/Shield.png`, cellW: 150, cellH: 150, cols: 4, frames: FRAMES(4), fps: 6 },
      walk: { rel: `${MC}/Skeleton/Walk.png`, cellW: 150, cellH: 150, cols: 4, frames: FRAMES(4), fps: 8 },
      attack: { rel: `${MC}/Skeleton/Attack.png`, cellW: 150, cellH: 150, cols: 8, frames: FRAMES(8), fps: 12 },
      death: { rel: `${MC}/Skeleton/Death.png`, cellW: 150, cellH: 150, cols: 4, frames: FRAMES(4), fps: 8 },
    },
  },
  {
    id: 'flyingEye', name: 'Ojo Volador', zone: 3, renderScale: 1.5, shadow: 0.45,
    actions: {
      idle: { rel: `${MC}/Flying eye/Flight.png`, cellW: 150, cellH: 150, cols: 8, frames: FRAMES(8), fps: 10 },
      walk: { rel: `${MC}/Flying eye/Flight.png`, cellW: 150, cellH: 150, cols: 8, frames: FRAMES(8), fps: 12 },
      attack: { rel: `${MC}/Flying eye/Attack.png`, cellW: 150, cellH: 150, cols: 8, frames: FRAMES(8), fps: 12 },
      death: { rel: `${MC}/Flying eye/Death.png`, cellW: 150, cellH: 150, cols: 4, frames: FRAMES(4), fps: 8 },
    },
  },
  {
    id: 'iceBeast', name: 'Bestia de Hielo', zone: 4, renderScale: 1.85, shadow: 0.68,
    actions: {
      idle: { rel: `${MW}/Frostborn/Yeti.png`, cellW: 24, cellH: 32, frames: FRAMES(4, 0), fps: 6 },
      walk: { rel: `${MW}/Frostborn/Yeti.png`, cellW: 24, cellH: 32, frames: FRAMES(4, 0), fps: 9 },
      attack: { rel: `${MW}/Frostborn/Yeti.png`, cellW: 24, cellH: 32, frames: FRAMES(4, 0), fps: 12 },
      death: { rel: `${MW}/Frostborn/Yeti.png`, cellW: 24, cellH: 32, frames: [[0, 0]], fps: 6 },
    },
  },
  {
    id: 'fallenKnight', name: 'Caballero Caído', zone: 4, renderScale: 1.65, shadow: 0.62,
    actions: {
      idle: { rel: `${TINY}/Soldier/Soldier/Soldier_Idle.png`, cellW: 100, cellH: 100, cols: 6, frames: FRAMES(6), fps: 6 },
      walk: { rel: `${TINY}/Soldier/Soldier/Soldier_Walk.png`, cellW: 100, cellH: 100, cols: 8, frames: FRAMES(8), fps: 10 },
      attack: { rel: `${TINY}/Soldier/Soldier/Soldier_Attack01.png`, cellW: 100, cellH: 100, cols: 6, frames: FRAMES(6), fps: 12 },
      death: { rel: `${TINY}/Soldier/Soldier/Soldier_Death.png`, cellW: 100, cellH: 100, cols: 4, frames: FRAMES(4), fps: 8 },
    },
  },
  {
    id: 'specter', name: 'Espectro de Élite', zone: 5, renderScale: 1.85, shadow: 0.55,
    actions: {
      idle: { rel: `${MW}/Demons/PurpleDemon.png`, cellW: 24, cellH: 32, frames: FRAMES(4, 0), fps: 6 },
      walk: { rel: `${MW}/Demons/PurpleDemon.png`, cellW: 24, cellH: 32, frames: FRAMES(4, 0), fps: 10 },
      attack: { rel: `${MW}/Demons/PurpleDemon.png`, cellW: 24, cellH: 32, frames: FRAMES(4, 0), fps: 12 },
      death: { rel: `${MW}/Demons/PurpleDemon.png`, cellW: 24, cellH: 32, frames: [[0, 0]], fps: 6 },
    },
  },
  {
    id: 'pumpkin', name: 'Calabaza Errante', zone: 2, renderScale: 1.5, shadow: 0.5,
    actions: {
      idle: { rel: 'mapa/0x72_DungeonTilesetII_v1.7/frames/pumpkin_dude_idle_anim_f0.png', cellW: 16, cellH: 23, frames: [[0, 0]], fps: 1, integerScale: false },
      walk: { rel: 'mapa/0x72_DungeonTilesetII_v1.7/frames/pumpkin_dude_run_anim_f0.png', cellW: 16, cellH: 23, frames: [[0, 0]], fps: 1 },
      attack: { rel: 'mapa/0x72_DungeonTilesetII_v1.7/frames/pumpkin_dude_run_anim_f1.png', cellW: 16, cellH: 23, frames: [[0, 0]], fps: 1 },
      death: { rel: 'mapa/0x72_DungeonTilesetII_v1.7/frames/pumpkin_dude_run_anim_f2.png', cellW: 16, cellH: 23, frames: [[0, 0]], fps: 1 },
    },
  },
  {
    id: 'doc', name: 'Doctor Errante', zone: 3, renderScale: 1.5, shadow: 0.5,
    actions: {
      idle: { rel: 'mapa/0x72_DungeonTilesetII_v1.7/frames/doc_idle_anim_f0.png', cellW: 16, cellH: 23, frames: [[0, 0]], fps: 1 },
      walk: { rel: 'mapa/0x72_DungeonTilesetII_v1.7/frames/doc_run_anim_f0.png', cellW: 16, cellH: 23, frames: [[0, 0]], fps: 1 },
      attack: { rel: 'mapa/0x72_DungeonTilesetII_v1.7/frames/doc_run_anim_f1.png', cellW: 16, cellH: 23, frames: [[0, 0]], fps: 1 },
      death: { rel: 'mapa/0x72_DungeonTilesetII_v1.7/frames/doc_run_anim_f2.png', cellW: 16, cellH: 23, frames: [[0, 0]], fps: 1 },
    },
  },
  {
    id: 'tinyZombie', name: 'Zombi Diminuto', zone: 1, renderScale: 1.7, shadow: 0.45,
    actions: {
      idle: { rel: 'mapa/0x72_DungeonTilesetII_v1.7/frames/tiny_zombie_idle_anim_f0.png', cellW: 16, cellH: 23, frames: [[0, 0]], fps: 1 },
      walk: { rel: 'mapa/0x72_DungeonTilesetII_v1.7/frames/tiny_zombie_run_anim_f0.png', cellW: 16, cellH: 23, frames: [[0, 0]], fps: 1 },
      attack: { rel: 'mapa/0x72_DungeonTilesetII_v1.7/frames/tiny_zombie_run_anim_f1.png', cellW: 16, cellH: 23, frames: [[0, 0]], fps: 1 },
      death: { rel: 'mapa/0x72_DungeonTilesetII_v1.7/frames/tiny_zombie_run_anim_f2.png', cellW: 16, cellH: 23, frames: [[0, 0]], fps: 1 },
    },
  },
];

const BOSS_SPECS = [
  {
    id: 'golem', name: 'Mecha-Stone Golem', zone: 1, outW: 192, outH: 192, renderScale: 1,
    actions: {
      idle: { rel: 'jefes/Mecha-stone Golem 0.1/PNG sheet/Character_sheet.png', cellW: 100, cellH: 100, frames: FRAMES(4, 0), fps: 5 },
      walk: { rel: 'jefes/Mecha-stone Golem 0.1/PNG sheet/Character_sheet.png', cellW: 100, cellH: 100, frames: FRAMES(8, 1), fps: 8 },
      attack: { rel: 'jefes/Mecha-stone Golem 0.1/PNG sheet/Character_sheet.png', cellW: 100, cellH: 100, frames: FRAMES(9, 2), fps: 10 },
      death: { rel: 'jefes/Mecha-stone Golem 0.1/PNG sheet/Character_sheet.png', cellW: 100, cellH: 100, frames: FRAMES(8, 3), fps: 8 },
    },
  },
  {
    id: 'nightborne', name: 'NightBorne Warrior', zone: 2, outW: 192, outH: 192, renderScale: 1.02,
    actions: {
      idle: { rel: 'jefes/NightBorne.png', cellW: 184, cellH: 80, frames: FRAMES(8, 0), fps: 6 },
      walk: { rel: 'jefes/NightBorne.png', cellW: 184, cellH: 80, frames: FRAMES(8, 1), fps: 10 },
      attack: { rel: 'jefes/NightBorne.png', cellW: 184, cellH: 80, frames: FRAMES(10, 2), fps: 12 },
      death: { rel: 'jefes/NightBorne.png', cellW: 184, cellH: 80, frames: FRAMES(10, 4), fps: 9 },
    },
  },
  {
    id: 'necromancer', name: 'Necromancer', zone: 3, outW: 192, outH: 192, renderScale: 1,
    actions: {
      idle: { rel: 'jefes/Necromancer_creativekind-Sheet.png', cellW: 170, cellH: 112, frames: FRAMES(8, 0), fps: 6 },
      walk: { rel: 'jefes/Necromancer_creativekind-Sheet.png', cellW: 170, cellH: 112, frames: FRAMES(16, 4), fps: 10 },
      attack: { rel: 'jefes/Necromancer_creativekind-Sheet.png', cellW: 170, cellH: 112, frames: FRAMES(13, 2), fps: 12 },
      death: { rel: 'jefes/Necromancer_creativekind-Sheet.png', cellW: 170, cellH: 112, frames: FRAMES(8, 6), fps: 8 },
    },
  },
  {
    id: 'frost', name: 'Frost Guardian', zone: 4, outW: 192, outH: 192, renderScale: 1.04,
    actions: {
      idle: { rel: 'jefes/Frost_Guardian_FREE_v1.0/frost_guardian_free_192x128_SpriteSheet.png', cellW: 192, cellH: 128, frames: FRAMES(6, 0), fps: 6 },
      walk: { rel: 'jefes/Frost_Guardian_FREE_v1.0/frost_guardian_free_192x128_SpriteSheet.png', cellW: 192, cellH: 128, frames: FRAMES(10, 1), fps: 9 },
      attack: { rel: 'jefes/Frost_Guardian_FREE_v1.0/frost_guardian_free_192x128_SpriteSheet.png', cellW: 192, cellH: 128, frames: FRAMES(14, 2), fps: 11 },
      death: { rel: 'jefes/Frost_Guardian_FREE_v1.0/frost_guardian_free_192x128_SpriteSheet.png', cellW: 192, cellH: 128, frames: FRAMES(16, 4), fps: 8 },
    },
  },
  {
    id: 'bringer', name: 'Bringer of Death', zone: 5, outW: 192, outH: 192, renderScale: 1.08,
    actions: {
      idle: { rel: 'jefes/Bringer-Of-Death/SpriteSheet/Bringer-of-Death-SpritSheet.png', cellW: 140, cellH: 93, frames: FRAMES(8, 0), fps: 6 },
      walk: { rel: 'jefes/Bringer-Of-Death/SpriteSheet/Bringer-of-Death-SpritSheet.png', cellW: 140, cellH: 93, frames: FRAMES(8, 1), fps: 9 },
      attack: { rel: 'jefes/Bringer-Of-Death/SpriteSheet/Bringer-of-Death-SpritSheet.png', cellW: 140, cellH: 93, frames: [...FRAMES(8, 2), [0, 3], [1, 3]], fps: 12 },
      death: { rel: 'jefes/Bringer-Of-Death/SpriteSheet/Bringer-of-Death-SpritSheet.png', cellW: 140, cellH: 93, frames: FRAMES(8, 6), fps: 8 },
    },
  },
];

/* ------------------------------------------------------------------ *
 * Iconos, cofres, efectos y biomas
 * ------------------------------------------------------------------ */
const ICON_SHEET = "armas/Shikashi's Fantasy Icons Pack/#1 - Transparent Icons.png";
const ICONS = {
  'sword-basic': 49,
  'sword-enchanted': 50,
  'sword-vampiric': 51,
  'axe': 59,
  'hammer': 61,
  'staff': 71,
  'staff-gem': 73,
  'staff-frost': 75,
  'armor-leather': 82,
  'armor-iron': 80,
  'armor-plate': 81,
  'armor-thorns': 83,
  'boots': 94,
  'boots-steel': 95,
  'ring': 96,
  'ring-gold': 97,
  'potion': 102,
  'potion-gold': 105,
  'forge': 43,
  'ore': 230,
  'gold-ore': 231,
  'gem': 232,
  'claw': 236,
  'feather': 237,
  'bone': 0,
  'ice': 281,
  'skull': 2,
  'chest': 157,
  'coin': 172,
  'heart': 11,
};

function buildIcons() {
  const src = readRaw(ICON_SHEET);
  const cols = Math.floor(src.width / 32);
  const icons = {};
  for (const [name, index] of Object.entries(ICONS)) {
    const col = index % cols;
    const row = Math.floor(index / cols);
    if (row * 32 >= src.height) continue;
    const piece = crop(src, col * 32, row * 32, 32, 32);
    const rel = `rpg/icons/${name}.png`;
    writeOut(rel, piece);
    icons[name] = rel;
  }
  return icons;
}

function buildChests() {
  const src = readRaw('cofres/Animated Chests/Chests.png');
  // 5 columnas × 8 filas de 48×32. Cada nivel usa dos filas:
  // fila superior cerrada y fila inferior con la animación de apertura.
  const tiers = [];
  const rows = [0, 2, 4, 6];
  for (let t = 0; t < 4; t++) {
    const r = rows[t];
    const frames = [];
    // cerrado + 5 fotogramas de apertura
    frames.push(crop(src, 0, r * 32, 48, 32));
    for (let c = 0; c < 5; c++) frames.push(crop(src, c * 48, (r + 1) * 32, 48, 32));
    const png = make(48 * frames.length, 32);
    frames.forEach((f, i) => {
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 48; x++) {
          const c = px(f, x, y);
          if (c[3]) setPx(png, i * 48 + x, y, c);
        }
      }
    });
    const rel = `rpg/chests/chest-${t + 1}.png`;
    writeOut(rel, png);
    tiers.push({ tier: t + 1, sheet: rel, frames: frames.length, frameW: 48, frameH: 32 });
  }
  return tiers;
}

function buildSlashes() {
  const src = readRaw('efectos/SLASH101/slashes_101.png');
  // Selección de cortes de distintos colores y formas.
  const cells = [0, 3, 4, 5, 9, 14, 22, 33, 44, 56, 67, 78, 88, 93, 98, 100];
  const gridW = 4;
  const gridH = Math.ceil(cells.length / gridW);
  const png = make(96 * gridW, 96 * gridH);
  cells.forEach((cell, i) => {
    const sx = (cell % 11) * 96;
    const sy = Math.floor(cell / 11) * 96;
    const piece = crop(src, sx, sy, 96, 96);
    const dx = (i % gridW) * 96;
    const dy = Math.floor(i / gridW) * 96;
    for (let y = 0; y < 96; y++) {
      for (let x = 0; x < 96; x++) {
        const c = px(piece, x, y);
        if (c[3]) setPx(png, dx + x, dy + y, c);
      }
    }
  });
  writeOut('rpg/fx/slashes.png', png);
  return { sheet: 'rpg/fx/slashes.png', frameW: 96, frameH: 96, cols: gridW, rows: gridH, count: cells.length };
}

function buildTiles() {
  const zones = {};
  // Pradera: variantes de hierba de MiniWorld, escaladas a 64 y con detalle.
  const grassSrc = readRaw('mapa/MiniWorldSprites/Ground/Grass.png');
  const texturedGrassSrc = readRaw('mapa/MiniWorldSprites/Ground/TexturedGrass.png');
  const grassVariants = [];
  const grassTints = [[92, 150, 72], [92, 150, 72], [92, 150, 72], [92, 150, 72]];
  for (let i = 0; i < 4; i++) {
    const baseIdx = 2;
    let t = scaleTo(crop(grassSrc, baseIdx * 16, 0, 16, 16), 4);
    t = tint(t, (c) => mix(c, grassTints[i], 0.16));
    // briznas y florecillas para que la pradera no sea una losa plana.
    for (let n = 0; n < 26; n++) {
      const x = Math.floor(hash2(n, i, 3) * 60) + 2;
      const y = Math.floor(hash2(n, i, 5) * 58) + 4;
      setPx(t, x, y, [70, 112, 54, 255]);
      setPx(t, x, y + 1, [58, 96, 46, 255]);
      if (n % 5 === 0) setPx(t, x + 1, y, [126, 178, 88, 255]);
    }
    for (let n = 0; n < 3; n++) {
      const x = Math.floor(hash2(n, i, 13) * 54) + 5;
      const y = Math.floor(hash2(n, i, 17) * 54) + 5;
      const flower = [[242, 214, 106], [240, 240, 220], [224, 120, 140]][n % 3];
      setPx(t, x, y, [...flower, 255]);
      setPx(t, x + 1, y, [...flower, 255]);
      setPx(t, x, y + 1, [...flower, 255]);
    }
    addSpeckles(t, [62, 102, 48, 255], 14, i + 2);
    writeOut(`rpg/tiles/grass-${i}.png`, t);
    grassVariants.push(`rpg/tiles/grass-${i}.png`);
  }
  zones.grass = grassVariants;

  // Otoño: hierba seca y texturada, tintada a cobre.
  const deadSrc = readRaw('mapa/MiniWorldSprites/Ground/DeadGrass.png');
  const texturedSrc = readRaw('mapa/MiniWorldSprites/Ground/TexturedGrass.png');
  const autumn = [];
  for (let i = 0; i < 6; i++) {
    const src = i < 3 ? deadSrc : texturedSrc;
    const idx = i % 3;
    let t = scaleTo(crop(src, idx * 16, 0, 16, 32), 4);
    t = tint(t, (c) => mix(c, i < 3 ? [120, 78, 40] : [160, 110, 55], 0.4));
    addSpeckles(t, [196, 120, 48, 255], 24, i + 30, 2);
    addSpeckles(t, [90, 55, 30, 255], 12, i + 50);
    writeOut(`rpg/tiles/autumn-${i}.png`, t);
    autumn.push(`rpg/tiles/autumn-${i}.png`);
  }
  zones.autumn = autumn;

  // Ruinas: piedra del proyecto tintada, con grietas y musgo.
  const stoneFile = path.join(OUT, 'tiles/stone-0.png');
  const stoneBase = fs.existsSync(stoneFile) ? PNG.sync.read(fs.readFileSync(stoneFile)) : scaleTo(readRaw('mapa/0x72_DungeonTilesetII_v1.7/frames/floor_1.png'), 4);
  const ruin = [];
  for (let i = 0; i < 6; i++) {
    let t = make(64, 64);
    const flipX = i % 2 === 1;
    const flipY = i >= 4;
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const sx = flipX ? 63 - x : x;
        const sy = flipY ? 63 - y : y;
        const c = px(stoneBase, sx % stoneBase.width, sy % stoneBase.height);
        if (c[3]) setPx(t, x, y, mix(c, [96, 100, 88], 0.18));
      }
    }
    // grietas
    for (let n = 0; n < 3; n++) {
      const x = Math.floor(hash2(n, i, 171) * 48) + 8;
      const y = Math.floor(hash2(n, i, 181) * 48) + 8;
      for (let k = 0; k < 9; k++) {
        setPx(t, x + k, y + (k % 3 === 0 ? 1 : 0), [54, 50, 55, 255]);
        if (k % 3 === 1) setPx(t, x + k, y + 1, [74, 70, 76, 255]);
      }
    }
    addSpeckles(t, [92, 112, 84, 255], 8, i + 70);
    writeOut(`rpg/tiles/ruin-${i}.png`, t);
    ruin.push(`rpg/tiles/ruin-${i}.png`);
  }
  zones.ruin = ruin;

  // Tundra: nieve de MiniWorld, azulada y con cristales.
  const winterSrc = readRaw('mapa/MiniWorldSprites/Ground/Winter.png');
  const ice = [];
  for (let i = 0; i < 8; i++) {
    const idx = [3, 2, 4, 3, 2, 3, 4, 2][i];
    let t = scaleTo(crop(winterSrc, idx * 16, 0, 16, 16), 4);
    t = tint(t, (c) => mix(c, [186, 224, 255], 0.28));
    addSpeckles(t, [240, 252, 255, 255], 22, i + 90);
    addSpeckles(t, [150, 196, 235, 255], 12, i + 110);
    // grietas de hielo
    for (let n = 0; n < 3; n++) {
      const x = Math.floor(hash2(n, i, 121) * 50) + 7;
      const y = Math.floor(hash2(n, i, 131) * 50) + 7;
      for (let k = 0; k < 6; k++) setPx(t, x + k, y + Math.floor(k / 2), [172, 214, 244, 255]);
    }
    writeOut(`rpg/tiles/ice-${i}.png`, t);
    ice.push(`rpg/tiles/ice-${i}.png`);
  }
  zones.ice = ice;

  // Abismo: piedra oscura con vetas violetas.
  const abyss = [];
  for (let i = 0; i < 6; i++) {
    let t = make(64, 64);
    const flipX = i % 2 === 1;
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const c = px(stoneBase, (flipX ? 63 - x : x) % stoneBase.width, ((i >= 3 ? 63 - y : y)) % stoneBase.height);
        if (c[3]) setPx(t, x, y, mix(mix(c, [38, 20, 56], 0.72), [62, 34, 78], 0.18));
      }
    }
    for (let n = 0; n < 5; n++) {
      const x = Math.floor(hash2(n, i, 191) * 52) + 6;
      const y = Math.floor(hash2(n, i, 201) * 52) + 6;
      setPx(t, x, y, [142, 60, 170, 255]);
      setPx(t, x, y + 1, [94, 38, 120, 255]);
      if (n % 2) { setPx(t, x + 1, y, [180, 82, 210, 255]); setPx(t, x, y + 2, [70, 28, 90, 255]); }
    }
    addSpeckles(t, [120, 54, 148, 255], 16, i + 130);
    addSpeckles(t, [208, 94, 224, 255], 5, i + 150);
    writeOut(`rpg/tiles/abyss-${i}.png`, t);
    abyss.push(`rpg/tiles/abyss-${i}.png`);
  }
  zones.abyss = abyss;

  // Sendero: textura de camino del proyecto, con variantes.
  const pathFile = path.join(OUT, 'tiles/path-0.png');
  const pathSrc = fs.existsSync(pathFile) ? PNG.sync.read(fs.readFileSync(pathFile)) : scaleTo(readRaw('mapa/0x72_DungeonTilesetII_v1.7/frames/floor_3.png'), 4);
  const pathTiles = [];
  for (let i = 0; i < 3; i++) {
    let t = make(64, 64);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const c = px(pathSrc, (i === 1 ? 63 - x : x) % pathSrc.width, (i === 2 ? 63 - y : y) % pathSrc.height);
        if (c[3]) setPx(t, x, y, mix(c, [188, 166, 126], 0.12));
      }
    }
    addSpeckles(t, [125, 102, 72, 255], 10, i + 170);
    writeOut(`rpg/tiles/path-${i}.png`, t);
    pathTiles.push(`rpg/tiles/path-${i}.png`);
  }
  zones.path = pathTiles;

  return zones;
}

function buildProps() {
  const props = {};
  const nature = [
    ['tree-0', 'mapa/MiniWorldSprites/Nature/Trees.png', 0, 0, 32],
    ['tree-1', 'mapa/MiniWorldSprites/Nature/Trees.png', 1, 0, 32],
    ['tree-2', 'mapa/MiniWorldSprites/Nature/Trees.png', 2, 0, 32],
    ['tree-3', 'mapa/MiniWorldSprites/Nature/Trees.png', 3, 0, 32],
    ['pine-0', 'mapa/MiniWorldSprites/Nature/PineTrees.png', 0, 0, 32],
    ['pine-1', 'mapa/MiniWorldSprites/Nature/PineTrees.png', 1, 0, 32],
    ['pine-2', 'mapa/MiniWorldSprites/Nature/PineTrees.png', 2, 0, 32],
    ['dead-tree-0', 'mapa/MiniWorldSprites/Nature/DeadTrees.png', 0, 0, 32],
    ['dead-tree-1', 'mapa/MiniWorldSprites/Nature/DeadTrees.png', 1, 0, 32],
    ['winter-tree-0', 'mapa/MiniWorldSprites/Nature/WinterTrees.png', 0, 0, 32],
    ['winter-tree-1', 'mapa/MiniWorldSprites/Nature/WinterTrees.png', 0, 1, 32],
    ['winter-tree-2', 'mapa/MiniWorldSprites/Nature/WinterTrees.png', 1, 0, 32],
    ['winter-tree-3', 'mapa/MiniWorldSprites/Nature/WinterTrees.png', 1, 1, 32],
    ['rock-0', 'mapa/MiniWorldSprites/Nature/Rocks.png', 0, 1, 48],
    ['rock-1', 'mapa/MiniWorldSprites/Nature/Rocks.png', 1, 1, 48],
    ['rock-2', 'mapa/MiniWorldSprites/Nature/Rocks.png', 2, 1, 48],
    ['rock-3', 'mapa/MiniWorldSprites/Nature/Rocks.png', 0, 2, 48],
    ['tumbleweed', 'mapa/MiniWorldSprites/Nature/Tumbleweed.png', 0, 0, 18],
    ['cactus', 'mapa/MiniWorldSprites/Nature/Cactus.png', 0, 0, 28],
    ['wheat', 'mapa/MiniWorldSprites/Nature/Wheatfield.png', 0, 0, 26],
  ];
  for (const [id, rel, col, row, scale] of nature) {
    const src = readRaw(rel);
    const cw = (id.startsWith('winter-tree') || id.startsWith('tree') ? 16 : id.startsWith('rock') ? 16 : 16);
    const ch = id.startsWith('winter-tree') ? 16 : 16;
    let t = scaleTo(crop(src, col * cw, row * ch, cw, ch), scale / cw);
    writeOut(`rpg/props/${id}.png`, t);
    props[id] = `rpg/props/${id}.png`;
  }

  const misc = [
    ['tombstone-0', 'mapa/MiniWorldSprites/Miscellaneous/Tombstones.png', 0, 0, 32],
    ['tombstone-1', 'mapa/MiniWorldSprites/Miscellaneous/Tombstones.png', 1, 0, 32],
    ['tombstone-2', 'mapa/MiniWorldSprites/Miscellaneous/Tombstones.png', 2, 0, 32],
    ['well', 'mapa/MiniWorldSprites/Miscellaneous/Well.png', 0, 0, 40],
    ['portal', 'mapa/MiniWorldSprites/Miscellaneous/Portal.png', 0, 0, 40],
    ['sign', 'mapa/MiniWorldSprites/Miscellaneous/Signs.png', 0, 0, 24],
  ];
  for (const [id, rel, col, row, scale] of misc) {
    const src = readRaw(rel);
    const cw = id.startsWith('well') ? 48 : 16;
    const ch = id.startsWith('well') ? 48 : 16;
    writeOut(`rpg/props/${id}.png`, scaleTo(crop(src, col * cw, row * ch, cw, ch), scale / cw));
    props[id] = `rpg/props/${id}.png`;
  }

  // Columnas, calaveras y cajas del calabozo.
  const dungeon = [
    ['column', 'mapa/0x72_DungeonTilesetII_v1.7/frames/column.png', 16, 48, 48],
    ['column-wall', 'mapa/0x72_DungeonTilesetII_v1.7/frames/column_wall.png', 16, 48, 48],
    ['skull', 'mapa/0x72_DungeonTilesetII_v1.7/frames/skull.png', 16, 16, 24],
    ['crate', 'mapa/0x72_DungeonTilesetII_v1.7/frames/crate.png', 16, 24, 28],
    ['bomb', 'mapa/0x72_DungeonTilesetII_v1.7/frames/bomb_f0.png', 16, 16, 20],
    ['bomb-1', 'mapa/0x72_DungeonTilesetII_v1.7/frames/bomb_f1.png', 16, 16, 20],
    ['bomb-2', 'mapa/0x72_DungeonTilesetII_v1.7/frames/bomb_f2.png', 16, 16, 20],
  ];
  for (const [id, rel, cw, ch, scale] of dungeon) {
    const src = readRaw(rel);
    writeOut(`rpg/props/${id}.png`, scaleTo(crop(src, 0, 0, cw, ch), scale / cw));
    props[id] = `rpg/props/${id}.png`;
  }

  return props;
}

function buildProjectiles() {
  const out = {};
  const arrow = readRaw('mapa/0x72_DungeonTilesetII_v1.7/frames/weapon_arrow.png');
  writeOut('rpg/fx/arrow.png', scaleTo(arrow, 4));
  out.arrow = 'rpg/fx/arrow.png';
  const fire = readRaw('mapa/MiniWorldSprites/Objects/FireballProjectile.png');
  writeOut('rpg/fx/fireball.png', scaleTo(crop(fire, 0, 0, 16, 16), 4));
  out.fireball = 'rpg/fx/fireball.png';
  const bomb = readRaw('monstruos/Monster_Creatures_Fantasy(Version 1.3)/Goblin/Bomb_sprite.png');
  const b = make(bomb.width * 3, bomb.height * 3);
  for (let y = 0; y < b.height; y++) {
    for (let x = 0; x < b.width; x++) {
      const c = px(bomb, Math.floor(x / 3), Math.floor(y / 3));
      if (c[3]) setPx(b, x, y, c);
    }
  }
  writeOut('rpg/fx/bomb.png', b);
  out.bomb = 'rpg/fx/bomb.png';
  return out;
}

/* ------------------------------------------------------------------ *
 * Export principal
 * ------------------------------------------------------------------ */
export function buildRpgAssets() {
  if (!fs.existsSync(RAW)) {
    console.log('· raw/rpg no existe; se conservan los assets RPG actuales.');
    return null;
  }
  console.log('▶ Assets RPG: recortando monstruos, jefes, cofres y biomas…');
  const enemies = [];
  for (const spec of ENEMY_SPECS) {
    const entry = exportActions(spec.id, spec.actions, {
      id: spec.id, name: spec.name, zone: spec.zone, renderScale: spec.renderScale, shadow: spec.shadow,
    });
    // Calabaza y doctor usan un único fotograma: fabricamos una animación de 4.
    enemies.push(entry);
  }
  const bosses = [];
  for (const spec of BOSS_SPECS) {
    const entry = exportActions(`boss-${spec.id}`, spec.actions, {
      id: spec.id, name: spec.name, zone: spec.zone, renderScale: spec.renderScale, boss: true,
    });
    // Las hojas de jefes se escriben en enemies/; muévelas a bosses/.
    for (const anim of Object.values(entry.animations)) {
      const oldRel = anim.sheet;
      const newRel = oldRel.replace('rpg/enemies/', 'rpg/bosses/');
      fs.mkdirSync(path.dirname(path.join(OUT, newRel)), { recursive: true });
      fs.renameSync(path.join(OUT, oldRel), path.join(OUT, newRel));
      anim.sheet = newRel;
    }
    bosses.push(entry);
  }
  const icons = buildIcons();
  const chests = buildChests();
  const slashes = buildSlashes();
  const tiles = buildTiles();
  const props = buildProps();
  const projectiles = buildProjectiles();

  const rpg = {
    version: 1,
    enemies,
    bosses,
    icons,
    chests,
    slashes,
    tiles,
    props,
    projectiles,
  };
  fs.writeFileSync(path.join(OUT, 'rpg/manifest.json'), JSON.stringify(rpg, null, 2));

  // Lista de archivos para el manifiesto general.
  const files = [];
  const addDir = (dir) => {
    const abs = path.join(OUT, dir);
    if (!fs.existsSync(abs)) return;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) addDir(rel);
      else files.push(rel);
    }
  };
  addDir('rpg');
  console.log(`✓ RPG: ${enemies.length} monstruos · ${bosses.length} jefes · ${chests.length} cofres · ${Object.keys(icons).length} iconos · ${files.length} archivos`);
  return { rpg, files };
}

export const RPG_CREDITS = [
  'Monsters Creatures Fantasy — LuizMelo',
  'Tiny RPG Character Asset Pack — Zerie',
  'MiniWorldSprites — Cameron G. (Free Game Assets)',
  '0x72 DungeonTileset II — 0x72',
  'Animated Chests — Pixel Frog / Free Game Assets',
  'SLASH101 — Chaos Arcanum',
  "Shikashi's Fantasy Icons Pack — Shikashi",
  'Mecha-stone Golem, NightBorne, Necromancer, Frost Guardian y Bringer of Death — sus autores originales',
];
