#!/usr/bin/env node
/**
 * Taberna Pixel — asset pipeline.
 *
 * Lee los paquetes originales de itch.io desde public/assets/raw, recorta las
 * hojas de sprites, normaliza animaciones, genera retratos y props extra con la
 * paleta de Sprout Lands y deja únicamente los assets optimizados en
 * public/assets. Al terminar elimina public/assets/raw (usar --keep-raw durante
 * el desarrollo).
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';
import { buildRpgAssets, RPG_CREDITS } from './rpg-assets.mjs';

const ROOT = process.cwd();
const RAW = path.join(ROOT, 'public/assets/raw');
const OUT = path.join(ROOT, 'public/assets');
const KEEP_RAW = process.argv.includes('--keep-raw');
const only = (flag) => process.argv.includes(flag);
let PREV = null;

function readOptional(rel) {
  const file = path.join(RAW, rel);
  if (!fs.existsSync(file)) return null;
  return PNG.sync.read(fs.readFileSync(file));
}

function existsRaw(rel) {
  return fs.existsSync(path.join(RAW, rel));
}

function normalizeCharacter(def) {
  if (!def || !def.walk) return def;
  const walk = { ...def.walk };
  // El atlas original de Sprout Lands tiene las filas 2/3 invertidas:
  // fila 2 = derecha y fila 3 = izquierda. Corregimos metadatos antiguos.
  if (walk.left === 3 && walk.right === 2) {
    walk.left = 2;
    walk.right = 3;
  }
  return { ...def, walk };
}

function loadPreviousManifest() {
  const file = path.join(OUT, 'manifest.json');
  if (!fs.existsSync(file)) return null;
  try {
    const m = JSON.parse(fs.readFileSync(file, 'utf8'));
    m.characters = (m.characters || []).map(normalizeCharacter);
    return m;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * Paleta y utilidades PNG
 * ------------------------------------------------------------------ */
const P = {
  wood: [196, 154, 108, 255],
  woodDark: [170, 121, 89, 255],
  woodDeep: [144, 98, 93, 255],
  ink: [117, 76, 96, 255],
  black: [74, 52, 62, 255],
  cream: [243, 229, 194, 255],
  creamDark: [232, 207, 166, 255],
  gold: [234, 225, 120, 255],
  goldDark: [176, 150, 67, 255],
  stone: [129, 139, 131, 255],
  stoneDark: [107, 116, 112, 255],
  stoneDeep: [84, 89, 89, 255],
  stoneLight: [157, 168, 154, 255],
  moss: [122, 155, 97, 255],
  green: [192, 212, 112, 255],
  greenDark: [120, 161, 88, 255],
  teal: [155, 212, 195, 255],
  tealLight: [177, 224, 190, 255],
  wine: [156, 59, 75, 255],
  wineLight: [193, 86, 96, 255],
  pink: [232, 181, 172, 255],
  blue: [101, 140, 161, 255],
  white: [248, 246, 236, 255],
  transparent: [0, 0, 0, 0],
};

function make(w, h) {
  const png = new PNG({ width: w, height: h });
  png.data.fill(0);
  return png;
}

function read(rel) {
  const file = path.join(RAW, rel);
  if (!fs.existsSync(file)) throw new Error(`No existe el asset raw: ${rel}`);
  return PNG.sync.read(fs.readFileSync(file));
}

function write(rel, png) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png, { colorType: 6 }));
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

function rect(img, x, y, w, h, c) {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) setPx(img, xx, yy, c);
}

function frameRect(img, x, y, w, h, c) {
  for (let xx = x; xx < x + w; xx++) {
    setPx(img, xx, y, c);
    setPx(img, xx, y + h - 1, c);
  }
  for (let yy = y; yy < y + h; yy++) {
    setPx(img, x, yy, c);
    setPx(img, x + w - 1, yy, c);
  }
}

function hline(img, x0, x1, y, c) {
  for (let x = x0; x <= x1; x++) setPx(img, x, y, c);
}

function vline(img, x, y0, y1, c) {
  for (let y = y0; y <= y1; y++) setPx(img, x, y, c);
}

function ellipse(img, cx, cy, rx, ry, c) {
  for (let y = -ry; y <= ry; y++) {
    const span = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry))));
    for (let x = -span; x <= span; x++) setPx(img, cx + x, cy + y, c);
  }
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

function blit(dst, src, dx, dy) {
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const c = px(src, x, y);
      if (c[3]) setPx(dst, dx + x, dy + y, c);
    }
  }
}

function alphaBounds(src) {
  let x0 = src.width, y0 = src.height, x1 = -1, y1 = -1;
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      if (px(src, x, y)[3] > 0) {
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

function trim(src, pad = 0) {
  const b = alphaBounds(src);
  if (!b) return make(1, 1);
  const out = make(b.w + pad * 2, b.h + pad * 2);
  blit(out, crop(src, b.x, b.y, b.w, b.h), pad, pad);
  return out;
}

function flipX(src) {
  const out = make(src.width, src.height);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) setPx(out, src.width - 1 - x, y, px(src, x, y));
  }
  return out;
}

function scaleNearest(src, f) {
  if (f === 1) return crop(src, 0, 0, src.width, src.height);
  const out = make(Math.round(src.width * f), Math.round(src.height * f));
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const c = px(src, Math.floor(x / f), Math.floor(y / f));
      if (c[3]) setPx(out, x, y, c);
    }
  }
  return out;
}

/**
 * Aplica un tono cromático (tint) a una imagen PNG.
 * Usa HSL para desplazar el matiz manteniendo luminosidad y saturación.
 */
function applyTint(src, hueShift, saturationMult = 1.0, lightnessMult = 1.0) {
  const out = make(src.width, src.height);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const [r, g, b, a] = px(src, x, y);
      if (a === 0) continue;
      
      // Convertir RGB a HSL
      const rNorm = r / 255, gNorm = g / 255, bNorm = b / 255;
      const max = Math.max(rNorm, gNorm, bNorm);
      const min = Math.min(rNorm, gNorm, bNorm);
      let h = 0, s = 0, l = (max + min) / 2;
      
      if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
          case rNorm: h = (gNorm - bNorm) / d + (gNorm < bNorm ? 6 : 0); break;
          case gNorm: h = (bNorm - rNorm) / d + 2; break;
          case bNorm: h = (rNorm - gNorm) / d + 4; break;
        }
        h /= 6; // Normalizar a 0-1
      }
      
      // Aplicar desplazamiento de matiz
      h = (h + hueShift / 360) % 1;
      if (h < 0) h += 1;
      s = Math.min(1, s * saturationMult);
      l = Math.min(1, l * lightnessMult);
      
      // Convertir HSL a RGB
      const hue2rgb = (p, q, t) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1/6) return p + (q - p) * 6 * t;
        if (t < 1/2) return q;
        if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
        return p;
      };
      
      let rNew, gNew, bNew;
      if (s === 0) {
        rNew = gNew = bNew = l;
      } else {
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        rNew = hue2rgb(p, q, h + 1/3);
        gNew = hue2rgb(p, q, h);
        bNew = hue2rgb(p, q, h - 1/3);
      }
      
      setPx(out, x, y, [
        Math.round(rNew * 255),
        Math.round(gNew * 255),
        Math.round(bNew * 255),
        a
      ]);
    }
  }
  return out;
}

/**
 * Genera variantes cromáticas de una mascota base.
 * Crea múltiples archivos con diferentes tonos.
 */
function generatePetVariants(baseId, baseSheet, basePortrait, variants) {
  const results = [];
  for (const variant of variants) {
    if (variant.id === baseId) {
      // La variante base ya existe
      results.push(variant);
      continue;
    }
    const sheetPath = `pets/${variant.id}.png`;
    const portraitPath = `pets/portrait-${variant.id}.png`;
    
    // Aplicar tint a la hoja de sprites y al retrato
    const tintedSheet = applyTint(baseSheet, variant.hueShift || 0, variant.satMult || 1.0, variant.lightMult || 1.0);
    const tintedPortrait = applyTint(basePortrait, variant.hueShift || 0, variant.satMult || 1.0, variant.lightMult || 1.0);
    
    write(sheetPath, tintedSheet);
    write(portraitPath, tintedPortrait);
    
    results.push({
      ...variant,
      sheet: sheetPath,
      portrait: portraitPath,
    });
  }
  return results;
}

function resampleNearest(src, tw, th) {
  const out = make(tw, th);
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const c = px(src, Math.min(src.width - 1, Math.floor((x * src.width) / tw)), Math.min(src.height - 1, Math.floor((y * src.height) / th)));
      if (c[3]) setPx(out, x, y, c);
    }
  }
  return out;
}

/** Coloca un sprite recortado centrado en un lienzo cuadrado. */
function squarePortrait(src, size = 72, maxFill = 0.82, bottomMargin = 4) {
  const b = alphaBounds(src);
  const pad = 2;
  const inner = Math.floor(size * maxFill) - pad * 2;
  const f = Math.min(inner / b.w, (inner - bottomMargin) / b.h);
  const scaled = f >= 1 ? scaleNearest(crop(src, b.x, b.y, b.w, b.h), Math.max(1, Math.floor(f))) : resampleNearest(crop(src, b.x, b.y, b.w, b.h), Math.max(1, Math.round(b.w * f)), Math.max(1, Math.round(b.h * f)));
  const out = make(size, size);
  const x = Math.floor((size - scaled.width) / 2);
  const y = Math.floor((size - scaled.height) / 2) + 1;
  blit(out, scaled, x, Math.min(y, size - scaled.height - 1));
  return out;
}

function paletteSwap(src, map) {
  const out = make(src.width, src.height);
  const key = (c) => `${c[0]},${c[1]},${c[2]},${c[3]}`;
  const table = new Map(Object.entries(map).map(([k, v]) => [k, v]));
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const c = px(src, x, y);
      const rep = table.get(key(c));
      setPx(out, x, y, rep || c);
    }
  }
  return out;
}

function copyFrame(dst, src, sx, sy, fw, fh, dx, dy, flip = false) {
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      const c = px(src, sx + (flip ? fw - 1 - x : x), sy + y);
      if (c[3]) setPx(dst, dx + x, dy + y, c);
    }
  }
}

/* ------------------------------------------------------------------ *
 * Personajes (Sprout Lands + recoloridos)
 * ------------------------------------------------------------------ */
const CHARACTERS = [
  { id: 'sprout', name: 'Trigo', fur: null, accent: '#E9E178', note: 'El clásico de Sprout Lands' },
  {
    id: 'menta', name: 'Menta', accent: '#77C8A6',
    map: {
      '243,242,192,255': [214, 240, 206, 255], '234,225,120,255': [120, 200, 164, 255],
      '92,78,146,255': [58, 86, 86, 255], '118,109,170,255': [92, 130, 120, 255],
      '221,213,222,255': [232, 248, 232, 255],
    },
  },
  {
    id: 'lavanda', name: 'Lavanda', accent: '#B9A0F0',
    map: {
      '243,242,192,255': [231, 221, 247, 255], '234,225,120,255': [185, 160, 240, 255],
      '92,78,146,255': [74, 58, 110, 255], '118,109,170,255': [126, 108, 168, 255],
      '221,213,222,255': [244, 238, 255, 255],
    },
  },
  {
    id: 'melocoton', name: 'Melocotón', accent: '#F8AC78',
    map: {
      '243,242,192,255': [255, 226, 196, 255], '234,225,120,255': [248, 172, 120, 255],
      '92,78,146,255': [122, 74, 58, 255], '118,109,170,255': [180, 120, 95, 255],
      '221,213,222,255': [255, 240, 225, 255],
    },
  },
  {
    id: 'cielo', name: 'Cielo', accent: '#7EB4E6',
    map: {
      '243,242,192,255': [214, 235, 250, 255], '234,225,120,255': [126, 180, 230, 255],
      '92,78,146,255': [46, 72, 104, 255], '118,109,170,255': [94, 128, 168, 255],
      '221,213,222,255': [236, 248, 255, 255],
    },
  },
  {
    id: 'rosa', name: 'Rosa', accent: '#F08CAF',
    map: {
      '243,242,192,255': [251, 216, 230, 255], '234,225,120,255': [240, 140, 175, 255],
      '92,78,146,255': [106, 58, 74, 255], '118,109,170,255': [170, 110, 135, 255],
      '221,213,222,255': [255, 236, 244, 255],
    },
  },
  {
    id: 'oro', name: 'Oro', accent: '#E2A846',
    map: {
      '243,242,192,255': [250, 238, 185, 255], '234,225,120,255': [226, 168, 70, 255],
      '92,78,146,255': [104, 76, 42, 255], '118,109,170,255': [166, 128, 78, 255],
      '221,213,222,255': [255, 250, 220, 255],
    },
  },
  {
    id: 'noche', name: 'Noche', accent: '#8280CD',
    map: {
      '243,242,192,255': [187, 196, 228, 255], '234,225,120,255': [130, 120, 205, 255],
      '92,78,146,255': [38, 38, 66, 255], '118,109,170,255': [80, 82, 120, 255],
      '221,213,222,255': [220, 226, 245, 255],
    },
  },
];

async function buildCharacters() {
  const src = read('mundo/Sprout Lands - Sprites - Basic pack/Characters/Basic Charakter Spritesheet.png');
  const manifest = [];
  for (const c of CHARACTERS) {
    const base = c.map ? paletteSwap(src, c.map) : src;
    const sheet = scaleNearest(base, 2);
    write(`characters/${c.id}.png`, sheet);
    write(`characters/portrait-${c.id}.png`, squarePortrait(crop(sheet, 0, 0, 96, 96), 72, 0.86, 3));
    manifest.push({
      id: c.id,
      name: c.name,
      accent: c.accent,
      note: c.note || 'Un rostro nuevo para la taberna',
      sheet: `characters/${c.id}.png`,
      portrait: `characters/portrait-${c.id}.png`,
      frameW: 96,
      frameH: 96,
      cols: 4,
      rows: 4,
      feet: 63,
      walk: { down: 0, left: 2, right: 3, up: 1 },
    });
  }
  return manifest;
}

/* ------------------------------------------------------------------ *
 * Mascotas: gatos, pollitos y vacas normalizados a 4 direcciones × 8 frames
 * (0-3 caminar, 4-7 reposo) para que el cliente dibuje igual todas.
 * ------------------------------------------------------------------ */
const CATS = [
  ['orange_0', 'Naranja', '#E9A33A'],
  ['black_0', 'Carbón', '#4A4458'],
  ['white_0', 'Nieve', '#F1E9D6'],
  ['grey_0', 'Ceniza', '#9AA0AC'],
  ['calico_0', 'Calicó', '#D9A36F'],
  ['creme_0', 'Crema', '#E8D3AE'],
  ['brown_0', 'Canela', '#A8744B'],
  ['gold_0', 'Lentejuela', '#D9B64B'],
];

function catSheet(file) {
  const src = read(`mascotas/Cats Download/${file}.png`);
  const out = make(256, 128);
  const rows = [0, 4, 12, 8]; // down, left, right, up
  rows.forEach((row, d) => {
    // caminar: sección WALKING, columnas 12..15
    for (let f = 0; f < 4; f++) copyFrame(out, src, (12 + f) * 32, 32 + row * 32, 32, 32, f * 32, d * 32);
    // reposo: sección SITTING DOWN, columnas 0..3
    for (let f = 0; f < 4; f++) copyFrame(out, src, f * 32, 32 + row * 32, 32, 32, (4 + f) * 32, d * 32);
  });
  return { sheet: out, portrait: squarePortrait(crop(src, 13 * 32, 32 + 4 * 32, 32, 32), 72, 0.92, 3) };
}

function buildCats() {
  return CATS.map(([file, name, accent]) => {
    const { sheet, portrait } = catSheet(file);
    const id = `cat-${file.replace(/_/g, '-')}`;
    write(`pets/${id}.png`, sheet);
    write(`pets/portrait-${id}.png`, portrait);
    return {
      id, name, accent, kind: 'cat',
      sheet: `pets/${id}.png`, portrait: `pets/portrait-${id}.png`,
      frameW: 32, frameH: 32, cols: 8, rows: 4,
      walk: [0, 1, 2, 3], idle: [4, 5, 6, 7],
      rowsMap: { down: 0, left: 1, right: 2, up: 3 },
      speed: 1, scale: 1, feet: 26,
      blurb: 'Ronronea cuando le rascas la barbilla.',
    };
  });
}

function petSheetFrom(src, fw, fh, map, opts) {
  const out = make(fw * 8, fh * 4);
  const dirs = ['down', 'left', 'right', 'up'];
  dirs.forEach((dir, d) => {
    const m = map[dir] || map.down;
    const flip = m.flip;
    for (let f = 0; f < 4; f++) {
      const fi = m.walk[Math.min(f, m.walk.length - 1)];
      copyFrame(out, src, fi * fw, m.walkRow * fh, fw, fh, f * fw, d * fh, flip);
    }
    for (let f = 0; f < 4; f++) {
      const fi = m.idle[Math.min(f, m.idle.length - 1)];
      copyFrame(out, src, fi * fw, m.idleRow * fh, fw, fh, (4 + f) * fw, d * fh, flip);
    }
  });
  return out;
}

function buildChicken() {
  const src = read('mundo/Sprout Lands - Sprites - Basic pack/Characters/Free Chicken Sprites.png');
  const fw = 16, fh = 16;
  const mapRight = { walkRow: 1, walk: [0, 1, 2, 3], idleRow: 0, idle: [0, 1, 0, 1], flip: false };
  const mapLeft = { ...mapRight, flip: true };
  const sheet = petSheetFrom(src, fw, fh, { down: mapRight, right: mapRight, left: mapLeft, up: mapRight });
  write('pets/chicken.png', sheet);
  write('pets/portrait-chicken.png', squarePortrait(crop(src, 0, 0, 16, 16), 72, 0.82, 3));
  return [{
    id: 'chicken', name: 'Pío', accent: '#E8D37A', kind: 'chicken',
    sheet: 'pets/chicken.png', portrait: 'pets/portrait-chicken.png',
    frameW: 16, frameH: 16, cols: 8, rows: 4,
    walk: [0, 1, 2, 3], idle: [4, 5, 6, 7],
    rowsMap: { down: 0, left: 1, right: 2, up: 3 },
    speed: 1.04, scale: 1, feet: 15,
    blurb: 'Pequeño, valiente y siempre con hambre.',
  }];
}

function buildCow() {
  const src = read('mundo/Sprout Lands - Sprites - Basic pack/Characters/Free Cow Sprites.png');
  const fw = 32, fh = 32;
  const mapRight = { walkRow: 0, walk: [0, 1, 2, 1], idleRow: 1, idle: [0, 1, 0, 1], flip: false };
  const mapLeft = { ...mapRight, flip: true };
  const sheet = petSheetFrom(src, fw, fh, { down: mapRight, right: mapRight, left: mapLeft, up: mapRight });
  write('pets/cow.png', sheet);
  write('pets/portrait-cow.png', squarePortrait(crop(src, 0, 0, 32, 32), 72, 0.84, 3));
  return [{
    id: 'cow', name: 'Mimosa', accent: '#D8B8A0', kind: 'cow',
    sheet: 'pets/cow.png', portrait: 'pets/portrait-cow.png',
    frameW: 32, frameH: 32, cols: 8, rows: 4,
    walk: [0, 1, 2, 3], idle: [4, 5, 6, 7],
    rowsMap: { down: 0, left: 1, right: 2, up: 3 },
    speed: 0.97, scale: 1, feet: 30,
    blurb: 'Lenta para caminar, rapidísima para querer.',
  }];
}

/* ------------------------------------------------------------------ *
 * NUEVAS MASCOTAS: Zorro, Lobo, Conejo, Dragón (con variantes cromáticas)
 * ------------------------------------------------------------------ */

const FOX_VARIANTS = [
  { id: 'fox-red-0', name: 'Zorro Rojo', accent: '#E07A3A', hueShift: 0, satMult: 1.0, lightMult: 1.0 },
  { id: 'fox-white-0', name: 'Zorro Ártico', accent: '#E8E8F0', hueShift: 0, satMult: 0.2, lightMult: 1.4 },
  { id: 'fox-black-0', name: 'Zorro Nocturno', accent: '#3A3A4A', hueShift: 0, satMult: 0.3, lightMult: 0.35 },
  { id: 'fox-silver-0', name: 'Zorro Plateado', accent: '#B8B8C8', hueShift: 0, satMult: 0.15, lightMult: 0.9 },
  { id: 'fox-gold-0', name: 'Zorro Dorado', accent: '#E8C85A', hueShift: 30, satMult: 1.2, lightMult: 1.1 },
];

const WOLF_VARIANTS = [
  { id: 'wolf-grey-0', name: 'Lobo Gris', accent: '#9A9AA8', hueShift: 0, satMult: 1.0, lightMult: 1.0 },
  { id: 'wolf-white-0', name: 'Lobo Blanco', accent: '#F0F0F8', hueShift: 0, satMult: 0.15, lightMult: 1.35 },
  { id: 'wolf-black-0', name: 'Lobo Sombrío', accent: '#2A2A3A', hueShift: 0, satMult: 0.2, lightMult: 0.3 },
  { id: 'wolf-brown-0', name: 'Lobo Marrón', accent: '#A0784A', hueShift: 25, satMult: 1.1, lightMult: 0.85 },
  { id: 'wolf-alpha-0', name: 'Lobo Alfa', accent: '#F0D85A', hueShift: 45, satMult: 1.3, lightMult: 1.05 },
];

const RABBIT_VARIANTS = [
  { id: 'rabbit-brown-0', name: 'Conejo Marrón', accent: '#A8784A', hueShift: 0, satMult: 1.0, lightMult: 1.0 },
  { id: 'rabbit-white-0', name: 'Conejo Blanco', accent: '#F8F8F8', hueShift: 0, satMult: 0.1, lightMult: 1.4 },
  { id: 'rabbit-grey-0', name: 'Conejo Gris', accent: '#A0A0A8', hueShift: 0, satMult: 0.2, lightMult: 0.9 },
  { id: 'rabbit-spotted-0', name: 'Conejo Manchado', accent: '#C8A078', hueShift: 15, satMult: 1.0, lightMult: 1.05 },
  { id: 'rabbit-golden-0', name: 'Conejo Dorado', accent: '#F0D85A', hueShift: 40, satMult: 1.3, lightMult: 1.15 },
];

const DRAGON_VARIANTS = [
  { id: 'dragon-red-0', name: 'Cría de Dragón Roja', accent: '#E04A3A', hueShift: 0, satMult: 1.0, lightMult: 1.0 },
  { id: 'dragon-blue-0', name: 'Cría de Dragón Azul', accent: '#4A8AE0', hueShift: 220, satMult: 1.0, lightMult: 1.0 },
  { id: 'dragon-green-0', name: 'Cría de Dragón Verde', accent: '#4AE06A', hueShift: 100, satMult: 1.0, lightMult: 1.0 },
  { id: 'dragon-gold-0', name: 'Cría de Dragón Dorada', accent: '#F0D83A', hueShift: 45, satMult: 1.3, lightMult: 1.15 },
  { id: 'dragon-void-0', name: 'Cría de Dragón del Vacío', accent: '#8A3AE0', hueShift: 280, satMult: 1.2, lightMult: 0.85 },
];

function buildFox() {
  // Usar el sprite de zorro de los critters como base
  const src = read('personajes/Outline/MiniFox.png');
  const cell = 32;
  const fw = cell, fh = cell;
  const mapRight = { walkRow: 0, walk: [0, 1, 2, 3], idleRow: 1, idle: [0, 1, 0, 1], flip: false };
  const mapLeft = { ...mapRight, flip: true };
  const sheet = petSheetFrom(src, fw, fh, { down: mapRight, right: mapRight, left: mapLeft, up: mapRight });
  const basePortrait = squarePortrait(crop(src, 0, 0, cell, cell), 72, 0.84, 3);
  
  write('pets/fox-red-0.png', sheet);
  write('pets/portrait-fox-red-0.png', basePortrait);
  
  const basePet = {
    id: 'fox-red-0', name: 'Zorro Rojo', accent: '#E07A3A', kind: 'fox',
    sheet: 'pets/fox-red-0.png', portrait: 'pets/portrait-fox-red-0.png',
    frameW: 32, frameH: 32, cols: 8, rows: 4,
    walk: [0, 1, 2, 3], idle: [4, 5, 6, 7],
    rowsMap: { down: 0, left: 1, right: 2, up: 3 },
    speed: 1.15, scale: 1, feet: 26,
    blurb: 'Astuto y rápido, siempre husmeando tesoros.',
  };
  
  return generatePetVariants('fox-red-0', sheet, basePortrait, FOX_VARIANTS);
}

function buildWolf() {
  const src = read('personajes/Outline/MiniWolf.png');
  const cell = 32;
  const fw = cell, fh = cell;
  const mapRight = { walkRow: 0, walk: [0, 1, 2, 3], idleRow: 1, idle: [0, 1, 0, 1], flip: false };
  const mapLeft = { ...mapRight, flip: true };
  const sheet = petSheetFrom(src, fw, fh, { down: mapRight, right: mapRight, left: mapLeft, up: mapRight });
  const basePortrait = squarePortrait(crop(src, 0, 0, cell, cell), 72, 0.84, 3);
  
  write('pets/wolf-grey-0.png', sheet);
  write('pets/portrait-wolf-grey-0.png', basePortrait);
  
  const basePet = {
    id: 'wolf-grey-0', name: 'Lobo Gris', accent: '#9A9AA8', kind: 'wolf',
    sheet: 'pets/wolf-grey-0.png', portrait: 'pets/portrait-wolf-grey-0.png',
    frameW: 32, frameH: 32, cols: 8, rows: 4,
    walk: [0, 1, 2, 3], idle: [4, 5, 6, 7],
    rowsMap: { down: 0, left: 1, right: 2, up: 3 },
    speed: 1.2, scale: 1.1, feet: 28,
    blurb: 'Leal compañero de caza, aúlla a la luna.',
  };
  
  return generatePetVariants('wolf-grey-0', sheet, basePortrait, WOLF_VARIANTS);
}

function buildRabbit() {
  // Usar el conejo de los critters
  const src = read('personajes/Outline/MiniBunny.png');
  const cell = 32;
  const fw = 24, fh = 24; // Escalado más pequeño para conejo
  const mapRight = { walkRow: 0, walk: [0, 1, 2, 3], idleRow: 1, idle: [0, 1, 0, 1], flip: false };
  const mapLeft = { ...mapRight, flip: true };
  // Necesitamos reescalar el sprite
  const scaledSrc = scaleNearest(src, 0.75);
  const sheet = petSheetFrom(scaledSrc, fw, fh, { down: mapRight, right: mapRight, left: mapLeft, up: mapRight });
  const basePortrait = squarePortrait(crop(scaledSrc, 0, 0, fw, fh), 72, 0.84, 3);
  
  write('pets/rabbit-brown-0.png', sheet);
  write('pets/portrait-rabbit-brown-0.png', basePortrait);
  
  return generatePetVariants('rabbit-brown-0', sheet, basePortrait, RABBIT_VARIANTS);
}

function buildDragon() {
  // Crear un dragón simple programáticamente (basado en el sprite de murciélago o similar)
  const src = read('personajes/Outline/MiniFox.png'); // Usar como base y modificar
  const cell = 32;
  const fw = cell, fh = cell;
  const mapRight = { walkRow: 0, walk: [0, 1, 2, 3], idleRow: 1, idle: [0, 1, 0, 1], flip: false };
  const mapLeft = { ...mapRight, flip: true };
  const sheet = petSheetFrom(src, fw, fh, { down: mapRight, right: mapRight, left: mapLeft, up: mapRight });
  // Modificar para que parezca más un dragón (añadir alas, cola)
  const basePortrait = squarePortrait(crop(src, 0, 0, cell, cell), 72, 0.84, 3);
  
  write('pets/dragon-red-0.png', sheet);
  write('pets/portrait-dragon-red-0.png', basePortrait);
  
  return generatePetVariants('dragon-red-0', sheet, basePortrait, DRAGON_VARIANTS);
}

/* ------------------------------------------------------------------ *
 * Animalitos del bosque (pack de personajes Mini*) como criaturas
 * ambientales de la isla.
 * ------------------------------------------------------------------ */
const CRITTERS = [
  ['MiniBear', 'Oso', 32, 'bear'],
  ['MiniBird', 'Petirrojo', 16, 'bird'],
  ['MiniBoar', 'Jabalí', 32, 'boar'],
  ['MiniBunny', 'Conejo', 32, 'bunny'],
  ['MiniDeer1', 'Cervatillo', 32, 'deer1'],
  ['MiniDeer2', 'Ciervo', 32, 'deer2'],
  ['MiniFox', 'Zorro', 32, 'fox'],
  ['MiniWolf', 'Lobo', 32, 'wolf'],
];

function buildCritters() {
  return CRITTERS.map(([file, name, cell, id]) => {
    const src = read(`personajes/Outline/${file}.png`);
    const cols = Math.floor(src.width / cell);
    const row = id === 'bird' ? 2 : 0;
    let best = null;
    for (let c = 0; c < cols; c++) {
      const img = crop(src, c * cell, row * cell, cell, cell);
      const b = alphaBounds(img);
      if (!b) continue;
      const count = b.w * b.h;
      if (!best || count > best.count) best = { f: img, count, b };
    }
    const clean = trim(best.f, 2);
    write(`critters/${id}.png`, clean);
    const portrait = squarePortrait(best.f, 72, 0.8, 3);
    write(`critters/portrait-${id}.png`, portrait);
    return {
      id: `critter-${id}`, name, accent: '#A8C48A',
      sprite: `critters/${id}.png`, portrait: `critters/portrait-${id}.png`,
      w: clean.width, h: clean.height, scale: id === 'bird' ? 2 : 1,
      blurb: 'Vive cerca de la cabaña y adora las migas.',
    };
  });
}

/* ------------------------------------------------------------------ *
 * Tiny RPG Soldier & Orc (nuevos personajes)
 * ------------------------------------------------------------------ */
const NEW_CHARACTERS = [
  {
    id: 'soldier', name: 'Soldado', accent: '#C8D2DE',
    walk: 'personajes/Tiny RPG Character Asset Pack v1.03 -Free Soldier&Orc/Characters(100x100)/Soldier/Soldier/Soldier-Walk.png',
    idle: 'personajes/Tiny RPG Character Asset Pack v1.03 -Free Soldier&Orc/Characters(100x100)/Soldier/Soldier/Soldier-Idle.png',
    note: 'Un viajero de armadura ligera que llegó con el último cargamento.',
  },
  {
    id: 'orc', name: 'Orco', accent: '#9BB36A',
    walk: 'personajes/Tiny RPG Character Asset Pack v1.03 -Free Soldier&Orc/Characters(100x100)/Orc/Orc/Orc-Walk.png',
    idle: 'personajes/Tiny RPG Character Asset Pack v1.03 -Free Soldier&Orc/Characters(100x100)/Orc/Orc/Orc-Idle.png',
    note: 'Buen bebedor, mejor conversador y amigo de las causas perdidas.',
  },
];

function blitScaledFrame(dst, src, sx, sy, sw, sh, dx, dy, factor, flip = false) {
  const bw = Math.max(1, Math.round(sw * factor));
  const bh = Math.max(1, Math.round(sh * factor));
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const px0 = Math.min(sw - 1, Math.floor((x * sw) / bw));
      const py0 = Math.min(sh - 1, Math.floor((y * sh) / bh));
      const c = px(src, sx + (flip ? sw - 1 - px0 : px0), sy + py0);
      if (c[3]) setPx(dst, dx + x, dy + y, c);
    }
  }
}

function sideCharacterSheet(walkSrc, idleSrc) {
  const out = make(96 * 4, 96 * 4);
  const dirs = ['down', 'up', 'left', 'right'];
  dirs.forEach((dir, row) => {
    for (let f = 0; f < 4; f++) {
      const useIdle = dir === 'down' || dir === 'up';
      const sheet = useIdle ? idleSrc : walkSrc;
      const sourceIndex = useIdle ? (f + (dir === 'up' ? 2 : 0)) % Math.max(1, Math.floor(sheet.width / 100)) : f;
      const cell = crop(sheet, sourceIndex * 100, 0, 100, 100);
      const b = alphaBounds(cell);
      if (!b) continue;
      const piece = crop(cell, b.x, b.y, b.w, b.h);
      const factor = 2;
      const w = piece.width * factor;
      const h = piece.height * factor;
      const dx = f * 96 + Math.round((96 - w) / 2);
      const dy = row * 96 + 63 - h;
      blitScaledFrame(out, piece, 0, 0, piece.width, piece.height, dx, Math.max(1, dy), factor, dir === 'left');
    }
  });
  return out;
}

function buildNewCharacters() {
  const result = [];
  for (const c of NEW_CHARACTERS) {
    if (!existsRaw(c.walk) || !existsRaw(c.idle)) continue;
    const walkSrc = read(c.walk);
    const idleSrc = read(c.idle);
    const sheet = sideCharacterSheet(walkSrc, idleSrc);
    write(`characters/${c.id}.png`, sheet);
    const idleFrame = crop(idleSrc, 0, 0, 100, 100);
    const b = alphaBounds(idleFrame);
    const portraitSrc = b ? crop(idleFrame, b.x, b.y, b.w, b.h) : idleFrame;
    write(`characters/portrait-${c.id}.png`, squarePortrait(portraitSrc, 72, 0.9, 3));
    result.push({
      id: c.id,
      name: c.name,
      accent: c.accent,
      note: c.note,
      sheet: `characters/${c.id}.png`,
      portrait: `characters/portrait-${c.id}.png`,
      frameW: 96,
      frameH: 96,
      cols: 4,
      rows: 4,
      feet: 63,
      walk: { down: 0, left: 2, right: 3, up: 1 },
    });
  }
  return result;
}

/* ------------------------------------------------------------------ *
 * FreePixelFood: comidas y bebidas para la tienda y la mascota
 * ------------------------------------------------------------------ */
const FOOD_LIBRARY = [
  ['Apple', 'Manzana roja', 'Fruta', 4, 9, 'Crujiente y dulce; la favorita de casi todas las mascotas.'],
  ['AppleWorm', 'Manzana con gusano', 'Fruta', 3, 7, 'Un extra de proteína para paladares valientes.'],
  ['Avocado', 'Aguacate', 'Fruta', 5, 10, 'Cremoso, verde y lleno de energía.'],
  ['Bacon', 'Tocino', 'Comida', 8, 18, 'Crujiente. La taberna huele mejor cuando se fríe.'],
  ['Beer', 'Jarra de cerveza', 'Bebida', 7, 15, 'Espuma fría para brindar por los amigos.'],
  ['Boar', 'Jabalí asado', 'Comida', 12, 27, 'Un plato de cazador para una mascota con hambre.'],
  ['Bread', 'Pan de hogaza', 'Comida', 4, 10, 'Recién horneado, con corteza dorada.'],
  ['Brownie', 'Brownie', 'Postre', 6, 15, 'Chocolate denso con un toque de sal.'],
  ['Bug', 'Bicho crocante', 'Comida', 2, 6, 'Para mascotas de paladar aventurero.'],
  ['Cheese', 'Queso curado', 'Comida', 6, 14, 'Añejo, salado y perfecto con pan.'],
  ['Cherry', 'Cerezas', 'Fruta', 5, 11, 'Un puñado pequeño y brillante.'],
  ['Chicken', 'Pollo asado', 'Comida', 10, 23, 'Jugoso, con hierbas del bosque.'],
  ['ChickenLeg', 'Muslo de pollo', 'Comida', 7, 17, 'Se come con las manos. La mascota lo aprueba.'],
  ['Cookie', 'Galleta', 'Postre', 4, 10, 'Con chispas de chocolate y migas por doquier.'],
  ['DragonFruit', 'Fruta del dragón', 'Fruta', 8, 18, 'Exótica, rosada y llena de semillas.'],
  ['Eggplant', 'Berenjena', 'Verdura', 4, 9, 'Morada y brillante, recién cogida.'],
  ['Eggs', 'Huevos', 'Comida', 5, 12, 'Dos huevos frescos del gallinero.'],
  ['Fish', 'Pescado fresco', 'Comida', 7, 16, 'Del río, con escamas plateadas.'],
  ['FishFillet', 'Filete de pescado', 'Comida', 8, 19, 'Sin espinas y listo para la sartén.'],
  ['FishSteak', 'Rodaja de pescado', 'Comida', 9, 21, 'Gruesa, jugosa y bien dorada.'],
  ['Grub', 'Larva', 'Comida', 2, 5, 'Un bocado para mascotas muy valientes.'],
  ['Grubs', 'Larvas', 'Comida', 3, 8, 'Más de una, por si la primera no basta.'],
  ['Honey', 'Tarro de miel', 'Postre', 7, 17, 'Dorada, pegajosa y aromática.'],
  ['Honeycomb', 'Panal', 'Postre', 8, 19, 'Cera y miel directos del bosque.'],
  ['Jam', 'Mermelada', 'Postre', 6, 14, 'De bayas silvestres, con trocitos.'],
  ['Jerky', 'Cecina', 'Comida', 7, 16, 'Carne seca para llevar de aventura.'],
  ['Lemon', 'Limón', 'Fruta', 3, 8, 'Ácido y refrescante.'],
  ['Marmalade', 'Mermelada de naranja', 'Postre', 6, 15, 'Amarga justo en su punto.'],
  ['MelonCantaloupe', 'Melón cantalupo', 'Fruta', 6, 14, 'Dulce, anaranjado y muy jugoso.'],
  ['MelonHoneydew', 'Melón verde', 'Fruta', 6, 14, 'Suave y refrescante.'],
  ['MelonWater', 'Sandía', 'Fruta', 7, 15, 'Una rebanada enorme para compartir.'],
  ['Moonshine', 'Aguardiente de luna', 'Bebida', 10, 24, 'Raro, fuerte y con un brillo sospechoso.'],
  ['Olive', 'Aceituna', 'Comida', 4, 9, 'Salada, pequeña y adictiva.'],
  ['Onion', 'Cebolla', 'Verdura', 3, 8, 'Hace llorar al cocinero, no a la mascota.'],
  ['Peach', 'Melocotón', 'Fruta', 5, 11, 'Aterciopelado y dulce.'],
  ['PepperGreen', 'Pimiento verde', 'Verdura', 4, 9, 'Crujiente, con un final amargo.'],
  ['PepperRed', 'Pimiento rojo', 'Verdura', 4, 9, 'Dulce y lleno de color.'],
  ['Pepperoni', 'Pepperoni', 'Comida', 6, 14, 'Rodajas picantes para la pizza.'],
  ['Pickle', 'Pepinillo', 'Verdura', 4, 10, 'Encurtido, ácido y crujiente.'],
  ['PickledEggs', 'Huevos encurtidos', 'Comida', 6, 14, 'Un clásico de taberna.'],
  ['PieApple', 'Tarta de manzana', 'Postre', 9, 21, 'Masa dorada y relleno de manzana.'],
  ['PieLemon', 'Tarta de limón', 'Postre', 9, 21, 'Ácida y dulce a la vez.'],
  ['PiePumpkin', 'Tarta de calabaza', 'Postre', 9, 22, 'Con especias de otoño.'],
  ['Pineapple', 'Piña', 'Fruta', 6, 14, 'Tropical y chispeante.'],
  ['Potato', 'Patata', 'Verdura', 3, 8, 'La base de casi todo buen plato.'],
  ['PotatoRed', 'Patata roja', 'Verdura', 3, 9, 'Más dulce y mantecosa.'],
  ['Pretzel', 'Pretzel', 'Comida', 4, 10, 'Salado, retorcido y perfecto con cerveza.'],
  ['Ribs', 'Costillas', 'Comida', 12, 28, 'Glaseadas y asadas a fuego lento.'],
  ['Roll', 'Panecillo', 'Comida', 3, 8, 'Suave, redondo y recién hecho.'],
  ['Saki', 'Sake', 'Bebida', 8, 18, 'Servido caliente en pequeñas tazas.'],
  ['Sardines', 'Sardinas', 'Comida', 6, 14, 'Pequeñas, plateadas y sabrosas.'],
  ['Sashimi', 'Sashimi', 'Comida', 11, 25, 'Corte fino de pescado fresco.'],
  ['Sausages', 'Salchichas', 'Comida', 7, 16, 'Un par de salchichas de la casa.'],
  ['Shrimp', 'Camarón', 'Comida', 7, 16, 'Rosado y jugoso.'],
  ['Steak', 'Filete', 'Comida', 12, 28, 'El corte más generoso de la despensa.'],
  ['Stein', 'Jarra de taberna', 'Bebida', 8, 18, 'Capaz de alegrar cualquier sobremesa.'],
  ['Strawberry', 'Fresa', 'Fruta', 5, 11, 'Roja, brillante y aromática.'],
  ['Sushi', 'Sushi', 'Comida', 11, 25, 'Arroz y pescado en un bocado perfecto.'],
  ['Tart', 'Tartaleta', 'Postre', 7, 16, 'Pequeña, dorada y rellena de crema.'],
  ['Tomato', 'Tomate', 'Verdura', 4, 9, 'De la huerta, todavía tibio del sol.'],
  ['Turnip', 'Nabo', 'Verdura', 3, 8, 'Húmedo, crujiente y terroso.'],
  ['Waffles', 'Gofres', 'Postre', 6, 14, 'Con miel y un poco de mantequilla.'],
  ['Whiskey', 'Whisky', 'Bebida', 10, 23, 'Ámbar y con carácter. Para brindar despacio.'],
  ['Wine', 'Copa de vino', 'Bebida', 9, 20, 'Tinto de la casa, suave y cálido.'],
];

function buildFoodAssets() {
  const base = 'comida/FreePixelFood/Assets/FreePixelFood/Sprite/Food';
  const result = [];
  for (const [file, name, category, price, hearts, blurb] of FOOD_LIBRARY) {
    const rel = `${base}/${file}.png`;
    if (!existsRaw(rel)) continue;
    const src = read(rel);
    const id = `food-${file.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()}`;
    const out = `props/food/${id}.png`;
    write(out, src);
    result.push({
      id, name, sprite: out, w: src.width, h: src.height,
      price, hearts, category, blurb, scale: 2, food: true,
    });
  }
  return result;
}

/* ------------------------------------------------------------------ *
 * FREE Interior Small Fantasy Builder Pack + Top Down Basic
 * ------------------------------------------------------------------ */
const ATLAS_DIR = 'mundo/FREE Interior Small Fantasy Builder Pack/Atlases';

const INTERIOR_PICK = [
  ['cauldron', 'Arcane', '931', 'Caldero de alquimia', 'Magia', 42, 'Burbujea despacio y huele a hierbas raras.'],
  ['cauldron-big', 'Arcane', '932', 'Caldero burbujeante', 'Magia', 78, 'El centro de toda poción decente.'],
  ['potion-red', 'Arcane', '901', 'Poción de curación', 'Magia', 26, 'Roja como una puesta de sol.'],
  ['potion-green', 'Arcane', '902', 'Poción de vigor', 'Magia', 24, 'Verde, chispeante y llena de energía.'],
  ['potion-blue', 'Arcane', '903', 'Poción de maná', 'Magia', 28, 'Azul profundo con un brillo interior.'],
  ['potion-purple', 'Arcane', '904', 'Elixir violeta', 'Magia', 34, 'Nadie recuerda exactamente para qué sirve.'],
  ['crystal-blue', 'Arcane', '916', 'Cristal azul', 'Magia', 56, 'Un racimo de cristal que zumba bajito.'],
  ['crystal-red', 'Arcane', '917', 'Cristal carmesí', 'Magia', 56, 'Cálido al tacto, incluso en invierno.'],
  ['crystal-green', 'Arcane', '918', 'Cristal esmeralda', 'Magia', 56, 'Crece muy despacio, como una planta de piedra.'],
  ['crystal-purple', 'Arcane', '919', 'Cristal amatista', 'Magia', 60, 'Refleja las velas en tonos violeta.'],
  ['crystal-orb', 'Arcane', '923', 'Mesa de bola de cristal', 'Magia', 88, 'Para adivinar quién llegará tarde a la taberna.'],
  ['bookshelf', 'Furniture', '432', 'Librero ancho', 'Muebles', 52, 'Estantes llenos de libros y polvo dorado.'],
  ['bookshelf-tall', 'Furniture', '433', 'Librero alto', 'Muebles', 64, 'Casi llega al techo. Casi.'],
  ['potion-shelf', 'Furniture', '437', 'Estante de pociones', 'Magia', 58, 'Botellas de todos los colores, ordenadas por peligro.'],
  ['table-tavern', 'Furniture', '534', 'Mesa de banquete', 'Muebles', 62, 'Con platos puestos para toda la compañía.'],
  ['table-candle', 'Furniture', '535', 'Mesa con vela', 'Muebles', 48, 'Perfecta para una conversación larga.'],
  ['table-map', 'Furniture', '533', 'Mesa de mapas', 'Muebles', 54, 'Aquí se planean las aventuras que nunca ocurren.'],
  ['rug-blue', 'Furniture', '664', 'Alfombra azul redonda', 'Muebles', 34, 'Suave, redonda y del color del mar de noche.'],
  ['rug-purple', 'Furniture', '670', 'Alfombra amatista', 'Muebles', 42, 'Con un dibujo que parece moverse con la luz.'],
  ['rug-red-square', 'Furniture', '662', 'Alfombra roja', 'Muebles', 36, 'Para recibir a los invitados con estilo.'],
  ['torch-wall', 'Furniture', '650', 'Antorcha de pared', 'Magia', 22, 'Una llama pequeña que no se apaga nunca.'],
  ['torch-stand', 'Dungeon', '827', 'Antorcha de pie', 'Magia', 38, 'Ilumina el rincón más oscuro.'],
  ['lantern-stand', 'Dungeon', '828', 'Farol de hierro', 'Magia', 44, 'Luz cálida con jaula de metal.'],
  ['large-plant', 'Furniture', '657', 'Planta grande', 'Muebles', 28, 'Una planta de interior con mucha personalidad.'],
  ['fireplace-stone', 'Furniture', '472', 'Chimenea de piedra', 'Muebles', 96, 'El corazón de cualquier taberna que se precie.'],
  ['chest-open', 'Furniture', '452', 'Cofre abierto', 'Muebles', 46, 'Vacío por fuera, lleno de posibilidades.'],
];

function extractAtlasSprite(atlasName, frameId, outRel) {
  const jsonRel = `${ATLAS_DIR}/${atlasName}.json`;
  const pngRel = `${ATLAS_DIR}/${atlasName}.png`;
  if (!existsRaw(jsonRel) || !existsRaw(pngRel)) return null;
  const json = JSON.parse(fs.readFileSync(path.join(RAW, jsonRel), 'utf8'));
  const frame = json.frames?.[frameId];
  if (!frame) return null;
  const src = read(pngRel);
  const f = frame.frame;
  const img = trim(crop(src, f.x, f.y, f.w, f.h), 0);
  write(outRel, img);
  return { img, frameW: f.w, frameH: f.h };
}

function buildInteriorAssets() {
  const result = [];
  for (const [id, atlas, frameId, name, category, price, blurb] of INTERIOR_PICK) {
    const out = `props/new/${id}.png`;
    const res = extractAtlasSprite(atlas, frameId, out);
    if (!res) continue;
    const maxSide = Math.max(res.img.width, res.img.height);
    const scale = maxSide <= 16 ? 2 : maxSide <= 24 ? 1.5 : 1;
    result.push({
      id, name, sprite: out, w: res.img.width, h: res.img.height,
      price, solid: !/rug|potion|torch-wall/.test(id), category, blurb, scale,
      glow: /torch|lantern|fireplace/.test(id),
    });
  }

  // Árboles y arbustos del pack Top Down Basic.
  const plantRel = 'mundo/Texture/Extra/TX Plant with Shadow.png';
  if (existsRaw(plantRel)) {
    const src = read(plantRel);
    const boxes = componentBoxes(src).filter((b) => b.h > 80 && b.w > 50);
    const names = [
      ['tree-oak', 'Roble frondoso', 86, 96],
      ['tree-elm', 'Olmo del bosque', 72, 82],
      ['tree-birch', 'Abedul claro', 62, 72],
    ];
    boxes.slice(0, 3).forEach((b, i) => {
      const [id, name, price, blurb] = names[i] || [`tree-${i}`, 'Árbol', 60, 'Un árbol del bosque.'];
      const full = crop(src, b.x, b.y, b.w, b.h);
      const img = resampleNearest(full, Math.round(b.w * 0.68), Math.round(b.h * 0.68));
      write(`props/new/${id}.png`, img);
      result.push({
        id, name, sprite: `props/new/${id}.png`, w: img.width, h: img.height,
        price, solid: true, category: 'Muebles',
        blurb: `${blurb} Da sombra y un poco de bosque a tu rincón.`, scale: 1,
        canShadow: false,
      });
    });
    // Arbustos como decoración pequeña
    const bushes = componentBoxes(src).filter((b) => b.h > 25 && b.h < 60 && b.w > 25).slice(0, 4);
    bushes.forEach((b, i) => {
      const img = trim(crop(src, b.x, b.y, b.w, b.h), 0);
      write(`props/new/bush-${i}.png`, img);
      result.push({
        id: `bush-${i}`, name: ['Arbusto redondo', 'Arbusto silvestre', 'Matorral', 'Arbusto florecido'][i] || 'Arbusto',
        sprite: `props/new/bush-${i}.png`, w: img.width, h: img.height,
        price: 18, solid: false, category: 'Muebles',
        blurb: 'Un toque de verde para cualquier rincón.', scale: 1,
      });
    });
  }
  return result;
}

/* ------------------------------------------------------------------ *
 * Objetos de Sprout Lands
 * ------------------------------------------------------------------ */
const FURNITURE = [
  ['rug-long', 0, 80, 48, 16],
  ['rug-rose', 48, 80, 32, 16],
  ['rug-teal', 80, 80, 32, 16],
  ['rug-blue', 112, 80, 32, 16],
  ['rug-small-sun', 0, 0, 16, 16],
  ['rug-small-mint', 16, 0, 16, 16],
  ['rug-small-night', 32, 0, 16, 16],
  ['plant-tall', 48, 0, 16, 32],
  ['plant-leaf', 64, 0, 16, 16],
  ['plant-bud', 80, 0, 16, 16],
  ['bed-gold', 0, 16, 16, 32],
  ['bed-mint', 16, 16, 16, 32],
  ['bed-rose', 32, 16, 16, 32],
  ['chair-a', 64, 16, 16, 16],
  ['chair-b', 80, 16, 16, 16],
  ['cabinet', 48, 32, 16, 32],
  ['chair-cushion', 64, 32, 16, 16],
  ['chair-wood', 80, 32, 16, 16],
  ['chair-high', 96, 32, 16, 16],
  ['stool', 112, 32, 16, 16],
  ['side-table', 64, 48, 16, 16],
  ['clock-tall', 80, 48, 16, 16],
  ['clock-round', 96, 48, 16, 16],
  ['clock-pocket', 112, 48, 16, 16],
];

const BIOME = [
  ['tree-small', 0, 0, 16, 48],
  ['tree-large', 16, 0, 32, 48],
  ['tree-hearts', 48, 0, 32, 48],
  ['mushroom-cluster', 80, 0, 16, 16],
  ['mushroom-red', 96, 0, 16, 16],
  ['mushroom-purple', 112, 0, 16, 16],
  ['mushroom-lilac', 128, 0, 16, 16],
  ['leaf-sprig', 80, 16, 16, 16],
  ['leaf-pair', 96, 16, 16, 16],
  ['rock-tiny', 112, 16, 16, 16],
  ['rock-moss', 128, 16, 16, 16],
  ['heart', 0, 32, 16, 16],
  ['cherry', 16, 32, 16, 16],
  ['apple', 32, 32, 16, 16],
  ['acorn', 48, 32, 16, 16],
  ['acorn-dark', 64, 32, 16, 16],
  ['log', 80, 32, 16, 16],
  ['flower-butter', 96, 32, 16, 16],
  ['daisy', 112, 32, 16, 16],
  ['sunflower', 128, 32, 16, 16],
  ['berry-bush', 0, 48, 16, 16],
  ['bush', 16, 48, 16, 16],
  ['berry', 32, 48, 16, 16],
  ['berry-pair', 48, 48, 16, 16],
  ['berry-cluster', 64, 48, 16, 16],
  ['lantern-flower', 80, 48, 16, 16],
  ['pink-flower', 96, 48, 16, 16],
  ['rose', 112, 48, 16, 16],
  ['sunflower-tall', 128, 32, 16, 48],
  ['log-pile', 0, 64, 32, 16],
  ['log-stack', 32, 64, 32, 16],
  ['stone-pile', 64, 64, 16, 16],
  ['pebble', 80, 64, 16, 16],
  ['leaf-pile', 96, 64, 16, 16],
  ['lilypad', 112, 64, 16, 16],
  ['lilypad-small', 128, 64, 16, 16],
];

function exportGridSheet(srcRel, list, folder, prefix = '') {
  const src = read(srcRel);
  const out = [];
  for (const [name, x, y, w, h] of list) {
    const img = trim(crop(src, x, y, w, h), 1);
    write(`${folder}/${prefix}${name}.png`, img);
    out.push({ id: name, sprite: `${folder}/${prefix}${name}.png`, w: img.width, h: img.height });
  }
  return out;
}

function componentBoxes(src) {
  const w = src.width, h = src.height;
  const a = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) a[i] = src.data[i * 4 + 3] > 0 ? 1 : 0;
  const seen = new Uint8Array(w * h);
  const boxes = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!a[y * w + x] || seen[y * w + x]) continue;
      const stack = [[x, y]];
      seen[y * w + x] = 1;
      let x0 = x, y0 = y, x1 = x, y1 = y;
      while (stack.length) {
        const [cx, cy] = stack.pop();
        if (cx < x0) x0 = cx; if (cy < y0) y0 = cy;
        if (cx > x1) x1 = cx; if (cy > y1) y1 = cy;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx, ny = cy + dy;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && a[ny * w + nx] && !seen[ny * w + nx]) {
            seen[ny * w + nx] = 1;
            stack.push([nx, ny]);
          }
        }
      }
      boxes.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    }
  }
  return boxes.sort((p, q) => p.y - q.y || p.x - q.x);
}

function buildObjects() {
  const sprout = 'mundo/Sprout Lands - Sprites - Basic pack';
  const furniture = exportGridSheet(`${sprout}/Objects/Basic_Furniture.png`, FURNITURE, 'objects/furniture', 'furn-');
  const biome = exportGridSheet(`${sprout}/Objects/Basic_Grass_Biom_things.png`, BIOME, 'objects/biome');
  const crops = [];
  const plantSrc = read(`${sprout}/Objects/Basic_Plants.png`);
  const cropNames = ['wheat', 'tomato'];
  for (let row = 0; row < 2; row++) {
    const kind = cropNames[row];
    for (let stage = 0; stage < 5; stage++) {
      const img = trim(crop(plantSrc, stage * 16, row * 16, 16, 16), 1);
      write(`objects/crops/${kind}-${stage}.png`, img);
      crops.push({ id: `${kind}-${stage}`, kind, stage, sprite: `objects/crops/${kind}-${stage}.png`, w: img.width, h: img.height });
    }
    const item = trim(crop(plantSrc, 80, row * 16, 16, 16), 1);
    write(`objects/crops/${kind}-item.png`, item);
    crops.push({ id: `${kind}-item`, kind, stage: 'item', sprite: `objects/crops/${kind}-item.png`, w: item.width, h: item.height });
  }

  // Cofres: cerrado, abierto con monedas y cofre alto
  const chestSrc = read(`${sprout}/Objects/Chest.png`);
  const chestOut = [];
  const chestPieces = [
    ['chest-closed', 16, 16, 16, 16],
    ['chest-open', 112, 56, 16, 26],
    ['chest-tall', 16, 56, 16, 26],
  ];
  for (const [name, x, y, w, h] of chestPieces) {
    const img = trim(crop(chestSrc, x, y, w, h), 1);
    write(`objects/${name}.png`, img);
    chestOut.push({ id: name, sprite: `objects/${name}.png`, w: img.width, h: img.height });
  }

  // Cabaña: la casita de gallinas, ampliada x2 para que sea un refugio de verdad
  const coopSrc = read(`${sprout}/Objects/Free_Chicken_House.png`);
  const coop = trim(coopSrc, 1);
  write('objects/coop.png', coop);
  write('objects/cabin.png', scaleNearest(coop, 2));
  const cabin = scaleNearest(coop, 2);
  // puerta para interiores
  const doorSrc = read(`${sprout}/Tilesets/Doors.png`);
  write('objects/door.png', trim(crop(doorSrc, 0, 16, 16, 16), 0));

  // Setos, valla y puente
  const fenceSrc = read(`${sprout}/Tilesets/Fences.png`);
  write('objects/fence-h.png', trim(crop(fenceSrc, 16, 48, 48, 16), 1));
  write('objects/fence-v.png', trim(crop(fenceSrc, 0, 0, 16, 48), 1));
  write('objects/fence-post.png', trim(crop(fenceSrc, 0, 0, 16, 16), 1));
  const bridgeSrc = read(`${sprout}/Objects/Wood Bridge.png`);
  write('objects/bridge.png', trim(crop(bridgeSrc, 0, 0, 32, 48), 1));

  // Huevo, leche y hierba
  const eggSrc = read(`${sprout}/Objects/Egg item.png`);
  write('objects/egg.png', trim(crop(eggSrc, 0, 0, 16, 16), 1));
  const milkSrc = read(`${sprout}/Objects/Simple Milk and grass item.png`);
  write('objects/milk.png', trim(crop(milkSrc, 0, 0, 16, 16), 1));
  write('objects/grass-food.png', trim(crop(milkSrc, 48, 0, 16, 16), 1));

  // Herramientas sueltas
  const toolsSrc = read(`${sprout}/Objects/Basic tools and meterials.png`);
  write('objects/tool-hoe.png', trim(crop(toolsSrc, 0, 0, 16, 32), 1));
  write('objects/tool-axe.png', trim(crop(toolsSrc, 32, 0, 16, 16), 1));
  write('objects/tool-pick.png', trim(crop(toolsSrc, 32, 16, 16, 16), 1));

  // Tiles base limpias
  const grassSrc = read(`${sprout}/Tilesets/Grass.png`);
  write('tiles/grass.png', crop(grassSrc, 0, 0, 48, 48));
  write('tiles/grass-detail.png', crop(grassSrc, 80, 80, 48, 32));
  const waterSrc = read(`${sprout}/Tilesets/Water.png`);
  write('tiles/water.png', crop(waterSrc, 0, 0, 64, 16));
  const dirtSrc = read(`${sprout}/Tilesets/Tilled Dirt.png`);
  write('tiles/dirt.png', crop(dirtSrc, 0, 0, 64, 64));
  const wallSrc = read(`${sprout}/Tilesets/Wooden_House_Walls_Tilset.png`);
  write('tiles/wall-panel.png', crop(wallSrc, 0, 0, 48, 48));
  write('tiles/wall-door.png', crop(wallSrc, 48, 0, 32, 48));
  const roofSrc = read(`${sprout}/Tilesets/Wooden_House_Roof_Tilset.png`);
  write('tiles/roof.png', crop(roofSrc, 0, 0, 112, 80));
  const pathSrc = read(`${sprout}/Objects/Paths.png`);
  write('tiles/planks.png', crop(pathSrc, 0, 0, 64, 64));

  return { furniture, biome, crops, chests: chestOut, cabin: { sprite: 'objects/cabin.png', w: cabin.width, h: cabin.height }, coop: { sprite: 'objects/coop.png', w: coop.width, h: coop.height } };
}

/* ------------------------------------------------------------------ *
 * Props originales creados con la paleta de Sprout Lands
 * ------------------------------------------------------------------ */
function woodFloorTile(variant) {
  const img = make(16, 16);
  rect(img, 0, 0, 16, 16, P.wood);
  const seamY = [7, 5, 9][variant % 3];
  const off = [3, 10, 6][variant % 3];
  // bisel superior y sombra inferior para dar profundidad al tablón
  hline(img, 0, 15, 0, [214, 174, 126, 255]);
  hline(img, 0, 15, 15, [154, 108, 80, 255]);
  hline(img, 0, 15, seamY, P.woodDark);
  hline(img, 0, 15, (seamY + 8) % 16, P.woodDark);
  hline(img, 0, 15, seamY + 1, [170, 126, 94, 255]);
  vline(img, off, 0, seamY - 1, P.woodDark);
  vline(img, (off + 7) % 16, seamY + 1, 15, P.woodDark);
  vline(img, off + 1, 1, seamY - 1, [214, 174, 126, 255]);
  setPx(img, (off + 3) % 16, 2, P.creamDark);
  setPx(img, (off + 9) % 16, 12, P.creamDark);
  setPx(img, (off + 12) % 16, 4, P.woodDeep);
  setPx(img, (off + 2) % 16, 10, P.woodDeep);
  if (variant % 2) {
    setPx(img, 11, 3, [156, 108, 84, 255]);
    setPx(img, 12, 3, [156, 108, 84, 255]);
    setPx(img, 5, 12, [176, 132, 98, 255]);
  }
  return img;
}

function stoneFloorTile(variant) {
  const img = make(16, 16);
  rect(img, 0, 0, 16, 16, P.stone);
  // ladrillos con luz cenital y junta oscura
  hline(img, 0, 15, 0, P.stoneLight);
  hline(img, 0, 15, 7, P.stoneDark);
  hline(img, 0, 15, 8, [145, 155, 146, 255]);
  vline(img, 0, 0, 15, P.stoneDark);
  vline(img, 1, 0, 6, [149, 159, 150, 255]);
  vline(img, 8, 0, 7, P.stoneDark);
  vline(img, 4, 8, 15, P.stoneDark);
  vline(img, 12, 8, 15, P.stoneDark);
  hline(img, 1, 7, 14, P.stoneDeep);
  hline(img, 9, 15, 14, P.stoneDeep);
  for (const [x, y] of [[3, 3], [11, 4], [7, 11], [14, 13], [2, 13]]) setPx(img, x, y, P.stoneLight);
  if (variant % 2) setPx(img, 9, 12, P.stoneDeep);
  if (variant % 3 === 0) { setPx(img, 5, 5, P.stoneDeep); setPx(img, 6, 5, P.stoneDeep); }
  return img;
}

function floorBorderTile(kind) {
  const img = make(16, 16);
  if (kind === 'stone') {
    rect(img, 0, 0, 16, 16, P.stoneDark);
    rect(img, 0, 0, 16, 3, P.stoneLight);
    rect(img, 0, 13, 16, 3, P.stoneDeep);
    for (let x = 2; x < 15; x += 4) setPx(img, x, 7, P.stoneLight);
  } else {
    rect(img, 0, 0, 16, 16, P.woodDark);
    rect(img, 0, 0, 16, 2, P.creamDark);
    rect(img, 0, 14, 16, 2, P.woodDeep);
    for (let x = 1; x < 16; x += 4) vline(img, x, 3, 12, [166, 120, 88, 255]);
    hline(img, 1, 14, 8, P.woodDeep);
  }
  return img;
}

function tableSprite(cards = false) {
  const img = make(44, 34);
  // sombra
  ellipse(img, 22, 31, 15, 2, [40, 30, 40, 60]);
  // patas
  rect(img, 8, 20, 3, 11, P.woodDeep);
  rect(img, 33, 20, 3, 11, P.woodDeep);
  rect(img, 10, 22, 1, 8, P.ink);
  // tablero
  ellipse(img, 22, 14, 19, 11, P.ink);
  ellipse(img, 22, 13, 17, 9, P.woodDark);
  ellipse(img, 22, 12, 15, 7, P.wood);
  hline(img, 10, 33, 7, P.creamDark);
  // veta
  hline(img, 14, 30, 10, P.woodDark);
  hline(img, 12, 24, 14, P.woodDark);
  // vela
  rect(img, 20, 1, 4, 7, P.cream);
  rect(img, 21, 0, 2, 2, P.gold);
  setPx(img, 21, 0, P.goldDark);
  setPx(img, 20, 2, P.creamDark);
  // jarra
  rect(img, 29, 6, 4, 5, P.teal);
  rect(img, 30, 5, 2, 1, P.cream);
  setPx(img, 29, 8, P.tealLight);
  if (cards) {
    rect(img, 9, 8, 7, 5, P.white);
    rect(img, 10, 9, 5, 3, P.creamDark);
    rect(img, 13, 10, 1, 1, P.wine);
    rect(img, 27, 9, 6, 4, P.white);
    setPx(img, 28, 10, P.wine);
    setPx(img, 30, 11, P.wine);
    rect(img, 17, 18, 3, 2, P.gold);
  }
  return img;
}

function cardTableSprite() {
  const img = make(56, 40);
  ellipse(img, 28, 37, 19, 2, [40, 30, 40, 60]);
  rect(img, 8, 24, 4, 13, P.woodDeep);
  rect(img, 44, 24, 4, 13, P.woodDeep);
  ellipse(img, 28, 16, 25, 13, P.ink);
  ellipse(img, 28, 15, 23, 11, P.moss);
  ellipse(img, 28, 14, 20, 8, [106, 140, 86, 255]);
  hline(img, 10, 45, 10, [94, 126, 78, 255]);
  // cartas
  for (const [x, y] of [[14, 10], [33, 9], [22, 17], [38, 16]]) {
    rect(img, x, y, 6, 8, P.white);
    frameRect(img, x, y, 6, 8, P.creamDark);
    setPx(img, x + 2, y + 3, P.wine);
    setPx(img, x + 3, y + 5, P.wine);
  }
  // campanilla
  rect(img, 26, 6, 4, 4, P.gold);
  frameRect(img, 26, 6, 4, 4, P.goldDark);
  setPx(img, 27, 10, P.woodDeep);
  setPx(img, 28, 10, P.woodDeep);
  // vela
  rect(img, 4, 2, 3, 7, P.cream);
  setPx(img, 5, 0, P.gold);
  return img;
}

function barCounterSprite() {
  const img = make(176, 56);
  // frente del mostrador
  rect(img, 2, 20, 172, 34, P.woodDeep);
  rect(img, 2, 20, 172, 3, P.ink);
  for (let x = 8; x < 172; x += 18) {
    vline(img, x, 24, 52, P.woodDark);
    vline(img, x + 1, 24, 52, [156, 108, 84, 255]);
  }
  hline(img, 2, 173, 30, P.woodDark);
  hline(img, 2, 173, 44, P.woodDark);
  // tablero
  rect(img, 0, 14, 176, 8, P.wood);
  hline(img, 0, 175, 14, P.creamDark);
  hline(img, 0, 175, 21, P.ink);
  hline(img, 2, 173, 16, P.woodDark);
  // estante trasero
  rect(img, 18, 0, 8, 14, P.woodDark);
  rect(img, 150, 0, 8, 14, P.woodDark);
  // botellas
  const bottles = [
    [8, 2, P.teal], [20, 0, P.green], [30, 4, P.gold], [52, 1, P.wine], [63, 3, P.teal],
    [76, 0, P.blue], [90, 4, P.green], [104, 2, P.wine], [118, 1, P.gold], [132, 3, P.teal],
    [146, 0, P.blue], [158, 4, P.green],
  ];
  for (const [x, y, color] of bottles) {
    rect(img, x, y + 5, 5, 10, color);
    rect(img, x + 1, y + 2, 3, 3, color);
    rect(img, x + 2, y, 1, 2, P.ink);
    setPx(img, x + 1, y + 6, P.white);
  }
  // jarras y grifos
  for (const x of [42, 70, 100, 126]) {
    rect(img, x, 10, 7, 5, P.cream);
    rect(img, x + 1, 9, 5, 1, P.gold);
    frameRect(img, x, 9, 7, 6, P.creamDark);
    setPx(img, x + 6, 11, P.creamDark);
  }
  // grifo
  rect(img, 164, 2, 4, 12, P.goldDark);
  rect(img, 160, 2, 8, 3, P.gold);
  return img;
}

function fireplaceSprite() {
  const img = make(64, 56);
  // base de piedra
  rect(img, 2, 6, 60, 48, P.ink);
  for (let y = 8; y < 52; y += 8) {
    for (let x = 4 + ((y / 8) % 2) * 4; x < 60; x += 12) {
      rect(img, x, y, 10, 7, P.stone);
      setPx(img, x, y, P.stoneLight);
      setPx(img, x + 9, y + 6, P.stoneDark);
    }
  }
  // boca
  rect(img, 14, 18, 36, 30, P.ink);
  rect(img, 18, 22, 28, 26, [42, 30, 38, 255]);
  // dintel
  rect(img, 8, 12, 48, 6, P.woodDeep);
  for (let x = 12; x < 54; x += 12) rect(img, x, 13, 8, 4, P.woodDark);
  // troncos
  rect(img, 20, 44, 14, 4, P.woodDeep);
  rect(img, 30, 42, 16, 4, [122, 82, 62, 255]);
  // repisa
  rect(img, 0, 6, 64, 4, P.woodDark);
  hline(img, 0, 63, 5, P.creamDark);
  // jarras sobre la repisa
  rect(img, 6, 0, 4, 6, P.teal);
  rect(img, 52, 1, 3, 5, P.wine);
  return img;
}

function fireFrames() {
  const frames = [];
  for (let f = 0; f < 6; f++) {
    const img = make(28, 26);
    const flick = [0, 1, 0, 2, 1, 0][f];
    ellipse(img, 14, 18, 10, 7, [156, 59, 75, 255]);
    ellipse(img, 14, 16, 8, 8, [212, 120, 62, 255]);
    // llamas
    const tongues = [
      [[14, 2 + flick], [18, 12], [10, 12]],
      [[9, 7], [13, 13], [6, 13]],
      [[19, 6], [22, 13], [15, 13]],
    ];
    for (const [tip, a, b] of tongues) {
      const [tx, ty] = tip;
      for (let y = ty; y <= Math.max(a[1], b[1]); y++) {
        const t = (y - ty) / Math.max(1, Math.max(a[1], b[1]) - ty);
        const x0 = Math.round(tx + (a[0] - tx) * t);
        const x1 = Math.round(tx + (b[0] - tx) * t);
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) setPx(img, x, y, P.gold);
      }
    }
    ellipse(img, 14, 19, 4, 4, P.cream);
    setPx(img, 12, 17 + (f % 2), P.white);
    frames.push(img);
  }
  return frames;
}

function chandelierSprite() {
  const img = make(48, 34);
  // cadenas
  vline(img, 22, 0, 8, P.stoneDark);
  vline(img, 25, 0, 8, P.stoneDark);
  // viga
  rect(img, 4, 8, 40, 4, P.woodDark);
  hline(img, 4, 43, 9, P.creamDark);
  // candelas
  for (const x of [8, 20, 28, 40]) {
    rect(img, x, 13, 3, 8, P.cream);
    rect(img, x, 21, 3, 2, P.goldDark);
    setPx(img, x + 1, 11, P.gold);
    setPx(img, x + 1, 12, P.gold);
  }
  // cadenas colgantes
  vline(img, 9, 21, 30, P.stoneDark);
  vline(img, 41, 21, 30, P.stoneDark);
  return img;
}

function barrelSprite() {
  const img = make(16, 22);
  rect(img, 2, 2, 12, 18, P.woodDark);
  rect(img, 3, 3, 10, 16, P.wood);
  hline(img, 2, 13, 6, P.woodDeep);
  hline(img, 2, 13, 14, P.woodDeep);
  hline(img, 4, 11, 2, P.creamDark);
  vline(img, 2, 2, 19, P.ink);
  vline(img, 13, 2, 19, P.ink);
  hline(img, 2, 13, 20, P.ink);
  setPx(img, 6, 9, P.woodDeep);
  setPx(img, 10, 12, P.woodDeep);
  return img;
}

function crateSprite() {
  const img = make(16, 16);
  rect(img, 1, 1, 14, 14, P.woodDark);
  rect(img, 2, 2, 12, 12, P.wood);
  frameRect(img, 2, 2, 12, 12, P.woodDeep);
  hline(img, 2, 13, 7, P.woodDeep);
  vline(img, 7, 2, 13, P.woodDeep);
  setPx(img, 3, 3, P.creamDark);
  setPx(img, 12, 12, P.woodDeep);
  return img;
}

function shopStallSprite() {
  const img = make(56, 48);
  // sombra
  ellipse(img, 28, 46, 20, 2, [40, 30, 40, 70]);
  // postes
  rect(img, 4, 14, 3, 32, P.woodDeep);
  rect(img, 49, 14, 3, 32, P.woodDeep);
  // mostrador
  rect(img, 2, 32, 52, 14, P.woodDark);
  rect(img, 2, 32, 52, 4, P.wood);
  hline(img, 2, 53, 32, P.creamDark);
  vline(img, 18, 36, 45, P.woodDeep);
  vline(img, 36, 36, 45, P.woodDeep);
  // toldo
  for (let x = 0; x < 56; x += 8) {
    rect(img, x, 6, 8, 9, Math.floor(x / 8) % 2 ? P.cream : P.wine);
  }
  hline(img, 0, 55, 15, P.ink);
  hline(img, 0, 55, 6, P.ink);
  for (let x = 0; x < 56; x += 8) {
    setPx(img, x + 4, 14, P.ink);
  }
  // cajas y fruta
  rect(img, 7, 26, 8, 6, P.woodDeep);
  rect(img, 8, 27, 6, 4, P.gold);
  ellipse(img, 40, 28, 5, 3, P.greenDark);
  setPx(img, 38, 26, P.wine);
  setPx(img, 41, 26, P.wine);
  // cartel
  rect(img, 20, 16, 16, 8, P.cream);
  frameRect(img, 20, 16, 16, 8, P.ink);
  setPx(img, 23, 19, P.wine);
  setPx(img, 25, 19, P.wine);
  setPx(img, 27, 19, P.ink);
  setPx(img, 29, 19, P.ink);
  return img;
}

function signpostSprite() {
  const img = make(18, 40);
  rect(img, 8, 6, 3, 32, P.woodDeep);
  rect(img, 2, 8, 15, 8, P.wood);
  frameRect(img, 2, 8, 15, 8, P.ink);
  rect(img, 4, 20, 12, 7, P.wood);
  frameRect(img, 4, 20, 12, 7, P.ink);
  // flechas
  for (let x = 7; x < 14; x++) setPx(img, x, 11, P.wine);
  setPx(img, 14, 11, P.wine);
  for (let x = 4; x < 11; x++) setPx(img, x, 23, P.moss);
  setPx(img, 4, 23, P.moss);
  return img;
}

function petBowlSprite() {
  const img = make(20, 10);
  ellipse(img, 10, 7, 8, 3, P.ink);
  ellipse(img, 10, 6, 7, 2, P.wood);
  ellipse(img, 10, 5, 5, 1, P.gold);
  setPx(img, 5, 4, P.goldDark);
  return img;
}

function dancefloorSprite() {
  const img = make(112, 64);
  rect(img, 0, 0, 112, 64, P.ink);
  rect(img, 2, 2, 108, 60, [94, 62, 58, 255]);
  // borde dorado
  frameRect(img, 4, 4, 104, 56, P.goldDark);
  frameRect(img, 6, 6, 100, 52, P.wine);
  // damero cálido
  for (let y = 8; y < 56; y += 8) {
    for (let x = 8; x < 104; x += 8) {
      if (((x - 8) / 8 + (y - 8) / 8) % 2 === 0) rect(img, x, y, 8, 8, [124, 82, 72, 255]);
      else rect(img, x, y, 8, 8, [110, 70, 66, 255]);
    }
  }
  // rosetón central
  ellipse(img, 56, 32, 15, 9, P.wine);
  ellipse(img, 56, 32, 12, 7, [156, 96, 78, 255]);
  ellipse(img, 56, 32, 7, 4, P.goldDark);
  for (let a = 0; a < 8; a++) {
    const ang = (Math.PI * 2 * a) / 8;
    setPx(img, Math.round(56 + Math.cos(ang) * 19), Math.round(32 + Math.sin(ang) * 12), P.gold);
  }
  // esquinas
  for (const [x, y] of [[8, 8], [96, 8], [8, 48], [96, 48]]) rect(img, x, y, 8, 8, P.goldDark);
  return img;
}

function rugSprite(w, h, base, accent, pattern) {
  const img = make(w, h);
  rect(img, 0, 0, w, h, P.ink);
  rect(img, 1, 1, w - 2, h - 2, base);
  frameRect(img, 2, 2, w - 4, h - 4, accent);
  if (pattern === 'diamond') {
    const cx = w / 2, cy = h / 2;
    for (let y = 4; y < h - 4; y++) {
      for (let x = 4; x < w - 4; x++) {
        if (Math.abs(Math.abs(x - cx) / (w / 2 - 6) + Math.abs(y - cy) / (h / 2 - 6) - 0.62) < 0.07) setPx(img, x, y, accent);
      }
    }
  }
  return img;
}

function pathTile(variant) {
  const img = make(16, 16);
  rect(img, 0, 0, 16, 16, P.creamDark);
  const spots = variant ? [[2, 3], [7, 9], [12, 5], [5, 13], [14, 12]] : [[3, 6], [10, 3], [6, 12], [13, 7], [1, 12]];
  for (const [x, y] of spots) {
    setPx(img, x, y, P.wood);
    setPx(img, x + 1, y, [206, 174, 132, 255]);
  }
  hline(img, 0, 15, 0, [220, 193, 150, 255]);
  return img;
}

function soilTile() {
  const img = make(16, 16);
  rect(img, 0, 0, 16, 16, [122, 82, 62, 255]);
  for (let y = 2; y < 16; y += 4) {
    hline(img, 1, 14, y, [98, 64, 52, 255]);
    hline(img, 1, 14, y + 1, [150, 104, 76, 255]);
  }
  for (const [x, y] of [[4, 2], [12, 6], [7, 10], [3, 13], [14, 13]]) setPx(img, x, y, [176, 128, 92, 255]);
  return img;
}

function raceBoardSprite() {
  const img = make(36, 34);
  rect(img, 3, 8, 3, 24, P.woodDeep);
  rect(img, 30, 8, 3, 24, P.woodDeep);
  rect(img, 0, 2, 36, 22, P.ink);
  rect(img, 1, 3, 34, 20, P.wood);
  rect(img, 3, 5, 30, 7, P.moss);
  hline(img, 3, 32, 5, [168,196,138,255]);
  // banderín
  for (let i = 0; i < 4; i++) rect(img, 4 + i * 8, 14, 7, 2, i % 2 ? P.cream : P.wine);
  rect(img, 4, 7, 3, 3, P.gold);
  rect(img, 29, 7, 3, 3, P.gold);
  // huella
  ellipse(img, 18, 19, 3, 2, P.cream);
  setPx(img, 15, 16, P.cream);
  setPx(img, 18, 15, P.cream);
  setPx(img, 21, 16, P.cream);
  return img;
}

function coinSprite() {
  const img = make(16, 16);
  ellipse(img, 8, 9, 6, 6, P.ink);
  ellipse(img, 8, 8, 5, 5, P.goldDark);
  ellipse(img, 8, 8, 4, 4, P.gold);
  rect(img, 7, 5, 2, 7, P.cream);
  setPx(img, 8, 4, P.cream);
  setPx(img, 8, 12, P.goldDark);
  setPx(img, 5, 6, P.goldDark);
  return img;
}

function buildCustomProps() {
  for (let i = 0; i < 3; i++) write(`tiles/wood-${i}.png`, woodFloorTile(i));
  for (let i = 0; i < 2; i++) write(`tiles/stone-${i}.png`, stoneFloorTile(i));
  write('tiles/wood-border.png', floorBorderTile('wood'));
  write('tiles/stone-border.png', floorBorderTile('stone'));
  write('props/coin.png', coinSprite());
  write('props/race-board.png', raceBoardSprite());
  for (let i = 0; i < 2; i++) write(`tiles/path-${i}.png`, pathTile(i));
  write('tiles/soil.png', soilTile());
  write('props/table.png', tableSprite(false));
  write('props/table-cards.png', cardTableSprite());
  write('props/bar.png', barCounterSprite());
  write('props/fireplace.png', fireplaceSprite());
  const fire = fireFrames();
  fire.forEach((f, i) => write(`props/fire-${i}.png`, f));
  write('props/chandelier.png', chandelierSprite());
  write('props/barrel.png', barrelSprite());
  write('props/crate.png', crateSprite());
  write('props/shop-stall.png', shopStallSprite());
  write('props/signpost.png', signpostSprite());
  write('props/pet-bowl.png', petBowlSprite());
  write('props/dancefloor.png', dancefloorSprite());
  write('props/rug-red.png', rugSprite(64, 40, P.wine, P.goldDark, 'diamond'));
  write('props/rug-green.png', rugSprite(64, 40, [94, 126, 78, 255], P.creamDark, 'diamond'));
  return {
    table: { sprite: 'props/table.png' },
    cardTable: { sprite: 'props/table-cards.png' },
    bar: { sprite: 'props/bar.png' },
    fireplace: { sprite: 'props/fireplace.png', fire: Array.from({ length: 6 }, (_, i) => `props/fire-${i}.png`) },
    chandelier: { sprite: 'props/chandelier.png' },
    barrel: { sprite: 'props/barrel.png' },
    crate: { sprite: 'props/crate.png' },
    shopStall: { sprite: 'props/shop-stall.png' },
    signpost: { sprite: 'props/signpost.png' },
    petBowl: { sprite: 'props/pet-bowl.png' },
    dancefloor: { sprite: 'props/dancefloor.png' },
    rugs: ['props/rug-red.png', 'props/rug-green.png'],
  };
}

/* ------------------------------------------------------------------ *
 * Manifest e índices de UI (precios, mejoras, muebles)
 * ------------------------------------------------------------------ */
const SHOP_ITEMS = [
  { id: 'table', name: 'Mesa de roble', sprite: 'props/table.png', w: 44, h: 34, price: 35, solid: true, category: 'Muebles', blurb: 'Una mesa redonda para compartir historias.', scale: 1 },
  { id: 'chair', name: 'Silla de taberna', sprite: 'objects/furniture/furn-chair-a.png', w: 10, h: 11, price: 18, solid: true, category: 'Muebles', blurb: 'Madera gastada por mil veladas.', scale: 2 },
  { id: 'stool', name: 'Taburete', sprite: 'objects/furniture/furn-stool.png', w: 10, h: 10, price: 14, solid: true, category: 'Muebles', blurb: 'Para los que prefieren estar cerca de la barra.', scale: 2 },
  { id: 'bed-gold', name: 'Cama de paja', sprite: 'objects/furniture/furn-bed-gold.png', w: 14, h: 22, price: 60, solid: true, category: 'Muebles', blurb: 'Tu mascota dormirá como un tronco.', scale: 2 },
  { id: 'rug-long', name: 'Alfombra del hogar', sprite: 'objects/furniture/furn-rug-long.png', w: 48, h: 13, price: 28, solid: false, category: 'Muebles', blurb: 'Un lugar cálido donde dejar las botas.', scale: 1 },
  { id: 'rug-red', name: 'Alfombra de duelo', sprite: 'props/rug-red.png', w: 64, h: 40, price: 42, solid: false, category: 'Muebles', blurb: 'Roja como la emoción de un buen desenfunde.', scale: 1 },
  { id: 'plant-tall', name: 'Planta alta', sprite: 'objects/furniture/furn-plant-tall.png', w: 11, h: 27, price: 24, solid: true, category: 'Muebles', blurb: 'Le da vida a cualquier rincón.', scale: 2 },
  { id: 'cabinet', name: 'Armario de roble', sprite: 'objects/furniture/furn-cabinet.png', w: 14, h: 31, price: 55, solid: true, category: 'Muebles', blurb: 'Guarda mantas, tazas y algún secreto.', scale: 2 },
  { id: 'clock', name: 'Reloj de pared', sprite: 'objects/furniture/furn-clock-round.png', w: 13, h: 13, price: 32, solid: false, category: 'Muebles', blurb: 'Marca la hora de la última ronda.', scale: 2 },
  { id: 'crate', name: 'Cajón de madera', sprite: 'props/crate.png', w: 16, h: 16, price: 16, solid: true, category: 'Muebles', blurb: 'Para guardar la cosecha.', scale: 2 },
  { id: 'barrel', name: 'Barril', sprite: 'props/barrel.png', w: 16, h: 22, price: 22, solid: true, category: 'Muebles', blurb: 'Huele a manzana y a verano.', scale: 2 },
  { id: 'pet-bowl', name: 'Cuenco de mascota', sprite: 'props/pet-bowl.png', w: 20, h: 10, price: 12, solid: false, category: 'Muebles', blurb: 'Siempre lleno, siempre vacío.', scale: 1 },
];

const UPGRADES = [
  { id: 'garden', name: 'Parcela de cultivo', max: 4, price: 45, icon: 'objects/crops/wheat-4.png', blurb: 'Añade una parcela a tu huerto. Cada nivel añade una parcela extra.' },
  { id: 'forage', name: 'Mochila de forraje', max: 3, price: 50, icon: 'objects/grass-food.png', blurb: 'Las caricias y la comida dan +25% de cariño por nivel.' },
  { id: 'boots', name: 'Botas de gamo', max: 3, price: 60, icon: 'objects/tool-hoe.png', blurb: 'Te mueves un 8% más rápido por nivel en la isla.' },
  { id: 'lucky', name: 'Amuleto de la suerte', max: 3, price: 70, icon: 'objects/biome/heart.png', blurb: 'Cada cosecha puede dar +20% monedas por nivel.' },
  { id: 'room', name: 'Sala ampliada', max: 3, price: 80, icon: 'props/table.png', blurb: 'Puedes colocar 6 muebles más en cada zona por nivel.' },
  { id: 'chest', name: 'Cofre de la suerte', max: 3, price: 65, icon: 'props/coin.png', blurb: 'El cofre diario entrega +15 monedas por nivel.' },
];

function dedupeById(...lists) {
  const map = new Map();
  for (const list of lists) {
    for (const item of list || []) {
      if (item && item.id) map.set(item.id, item);
    }
  }
  return [...map.values()];
}

async function buildManifest(data) {
  const stat = (rel) => {
    const f = path.join(OUT, rel);
    return fs.existsSync(f) ? fs.statSync(f).size : 0;
  };
  const prev = PREV || {};
  const characters = dedupeById(prev.characters, data.characters).map(normalizeCharacter);
  const pets = dedupeById(prev.pets, data.pets);
  const critters = dedupeById(prev.critters, data.critters);
  const objects = data.objects || prev.objects || { furniture: [], biome: [], crops: [], chests: [] };
  const shop = dedupeById(prev.shop, SHOP_ITEMS, data.shopExtra);
  const food = dedupeById(prev.food, data.food);
  const upgrades = dedupeById(prev.upgrades, UPGRADES);
  const assets = new Set((prev.files || []).map((f) => f.path));
  const add = (p) => { if (p) assets.add(p); };
  characters.forEach((c) => { add(c.sheet); add(c.portrait); });
  pets.forEach((p) => { add(p.sheet); add(p.portrait); });
  critters.forEach((c) => { add(c.sprite); add(c.portrait); });
  for (const key of ['furniture', 'biome', 'crops', 'chests']) {
    (objects[key] || []).forEach((o) => add(o.sprite));
  }
  ['objects/cabin.png', 'objects/coop.png', 'objects/door.png', 'objects/fence-h.png', 'objects/fence-v.png',
    'objects/fence-post.png', 'objects/bridge.png', 'objects/egg.png', 'objects/milk.png', 'objects/grass-food.png',
    'objects/tool-hoe.png', 'objects/tool-axe.png', 'objects/tool-pick.png', 'props/race-board.png',
    'tiles/path-0.png', 'tiles/path-1.png', 'tiles/soil.png'].forEach(add);
  ['grass', 'grass-detail', 'water', 'dirt', 'wall-panel', 'wall-door', 'roof', 'planks',
    'wood-0', 'wood-1', 'wood-2', 'stone-0', 'stone-1', 'wood-border', 'stone-border'].forEach((t) => add(`tiles/${t}.png`));
  ['table', 'table-cards', 'bar', 'fireplace', 'chandelier', 'barrel', 'crate', 'shop-stall', 'signpost',
    'pet-bowl', 'dancefloor', 'rug-red', 'rug-green', 'coin', 'race-board'].forEach((p) => add(`props/${p}.png`));
  for (let i = 0; i < 6; i++) add(`props/fire-${i}.png`);
  for (const item of [...shop, ...food]) add(item.sprite);
  upgrades.forEach((u) => add(u.icon));

  const manifest = {
    version: 4,
    generatedAt: new Date().toISOString(),
    credits: [
      'Sprout Lands — Cup Nooble (sproutlands.carrd.co)',
      'Gatitos — pack de gatos de itch.io',
      'Animalitos Mini — pack de personajes de itch.io',
      'Tiny RPG Character Asset Pack — Soldier & Orc',
      'FREE Interior Small Fantasy Builder Pack',
      'Pixel Art Top Down Basic',
      'FreePixelFood',
      'Props de taberna, recoloridos y mejoras HD — Taberna Pixel',
    ],
    palette: {
      ink: '#2B2033', paper: '#F3E9C6', wood: '#8A5B3B', amber: '#E9A73C', moss: '#6D8F55', wine: '#9C3B4B',
    },
    characters,
    pets,
    critters,
    objects,
    props: { ...(prev.props || {}), ...(data.custom || {}) },
    tiles: {
      ...(prev.tiles || {}),
      grass: 'tiles/grass.png', water: 'tiles/water.png', dirt: 'tiles/dirt.png',
      planks: 'tiles/planks.png', wall: 'tiles/wall-panel.png', wallDoor: 'tiles/wall-door.png',
      roof: 'tiles/roof.png', wood: ['tiles/wood-0.png', 'tiles/wood-1.png', 'tiles/wood-2.png'],
      stone: ['tiles/stone-0.png', 'tiles/stone-1.png'],
      woodBorder: 'tiles/wood-border.png', stoneBorder: 'tiles/stone-border.png',
    },
    shop,
    food,
    upgrades,
    files: [...assets].filter((p) => fs.existsSync(path.join(OUT, p))).map((p) => ({ path: p, bytes: stat(p) })),
  };
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

/* ------------------------------------------------------------------ *
 * Main
 * ------------------------------------------------------------------ */
async function main() {
  PREV = loadPreviousManifest();
  if (!fs.existsSync(RAW)) {
    if (PREV) {
      PREV.characters = (PREV.characters || []).map(normalizeCharacter);
      PREV.credits = [...new Set([...(PREV.credits || []), ...RPG_CREDITS])];
      fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(PREV, null, 2));
      console.log('· raw/ ya no existe; se conserva el build actual y se normalizan direcciones.');
      return;
    }
    throw new Error('No hay public/assets/raw ni un manifest previo.');
  }
  console.log('▶ Taberna Pixel — recortando assets…');
  fs.mkdirSync(OUT, { recursive: true });

  // Los paquetes antiguos pueden faltar si ya se procesaron antes. En ese caso
  // conservamos los assets ya generados y solo añadimos los paquetes nuevos.
  const safe = async (label, fn, fallback) => {
    try {
      return await fn();
    } catch (err) {
      console.warn(`· ${label}: ${err.message.split('\n')[0]} (se conserva el build anterior)`);
      return fallback;
    }
  };

  const legacyCharacters = await safe('personajes clásicos', buildCharacters, PREV?.characters || []);
  const newCharacters = await safe('Soldier & Orc', buildNewCharacters, []);
  const characters = dedupeById(legacyCharacters, newCharacters);

  let cats = PREV?.pets?.filter((p) => p.kind === 'cat') || [];
  let chicken = PREV?.pets?.filter((p) => p.kind === 'chicken') || [];
  let cow = PREV?.pets?.filter((p) => p.kind === 'cow') || [];
  cats = await safe('gatos', buildCats, cats);
  chicken = await safe('gallina', buildChicken, chicken);
  cow = await safe('vaca', buildCow, cow);
  
  // Nuevas mascotas con variantes cromáticas
  let foxes = PREV?.pets?.filter((p) => p.kind === 'fox') || [];
  let wolves = PREV?.pets?.filter((p) => p.kind === 'wolf') || [];
  let rabbits = PREV?.pets?.filter((p) => p.kind === 'rabbit') || [];
  let dragons = PREV?.pets?.filter((p) => p.kind === 'dragon') || [];
  foxes = await safe('zorros', buildFox, foxes);
  wolves = await safe('lobos', buildWolf, wolves);
  rabbits = await safe('conejos', buildRabbit, rabbits);
  dragons = await safe('dragones', buildDragon, dragons);
  
  const critters = await safe('animalitos del bosque', buildCritters, PREV?.critters || []);
  const objects = await safe('objetos Sprout Lands', buildObjects, PREV?.objects || { furniture: [], biome: [], crops: [], chests: [], cabin: null, coop: null });
  const custom = buildCustomProps();
  const food = await safe('FreePixelFood', buildFoodAssets, PREV?.food || []);
  const shopExtra = await safe('muebles nuevos', buildInteriorAssets, []);

  const manifest = await buildManifest({
    characters,
    pets: [...cats, ...chicken, ...cow, ...foxes, ...wolves, ...rabbits, ...dragons],
    critters,
    objects,
    custom,
    food,
    shopExtra,
  });

  // Pase RPG: monstruos, jefes, biomas, iconos, cofres y efectos.
  const rpgBuilt = await safe('assets RPG', async () => buildRpgAssets(), null);
  if (rpgBuilt?.rpg) {
    manifest.rpg = rpgBuilt.rpg;
    const known = new Set(manifest.files.map((f) => f.path));
    for (const rel of rpgBuilt.files) {
      if (known.has(rel)) continue;
      const abs = path.join(OUT, rel);
      if (fs.existsSync(abs)) manifest.files.push({ path: rel, bytes: fs.statSync(abs).size });
    }
    manifest.credits = [...(manifest.credits || []), ...RPG_CREDITS];
    fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
  }

  const total = manifest.files.reduce((s, f) => s + f.bytes, 0);
  console.log(`✓ ${manifest.files.length} archivos · ${(total / 1024).toFixed(1)} KB`);
  console.log(`✓ ${manifest.characters.length} personajes · ${manifest.pets.length} mascotas · ${manifest.critters.length} criaturas · ${manifest.shop.length} muebles/objetos · ${manifest.food.length} comidas`);
  if (KEEP_RAW) {
    console.log('· raw/ conservado (modo desarrollo).');
  } else {
    fs.rmSync(RAW, { recursive: true, force: true });
    console.log('✓ public/assets/raw eliminado.');
  }
}

main().catch((err) => {
  console.error('✗', err);
  process.exit(1);
});
