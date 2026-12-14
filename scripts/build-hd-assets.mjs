#!/usr/bin/env node
/**
 * Taberna Pixel — HD asset pass.
 *
 * Convierte el arte base (16 px de tile) en texturas de 64×64 px con detalle
 * adicional: bisel de luz, sombreado de contacto, grano de material y
 * contornos nítidos. Los personajes se reempaquetan en celdas de 4× para que
 * cada píxel de arte ocupe exactamente un píxel de mundo con zoom 4×.
 *
 * Ejecutar siempre después de `npm run build:assets` (lo hace `npm run build`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'public/assets');
const CACHE = path.join(ROOT, '.asset-cache/original');
const MANIFEST = path.join(OUT, 'manifest.json');
const HD_VERSION = 5;

const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

function make(w, h) {
  const png = new PNG({ width: w, height: h });
  png.data.fill(0);
  return png;
}

function readPng(file) {
  return PNG.sync.read(fs.readFileSync(file));
}

function writePng(file, png) {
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

function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const a = path.join(src, entry.name);
    const b = path.join(dst, entry.name);
    if (entry.isDirectory()) copyTree(a, b);
    else fs.copyFileSync(a, b);
  }
}

/* ------------------------------------------------------------------ *
 * Clasificación de assets
 * ------------------------------------------------------------------ */
function kindOf(rel) {
  if (/^characters\/portrait-/.test(rel)) return 'copy';
  if (/^characters\//.test(rel)) return 'character';
  if (/^pets\/portrait-/.test(rel)) return 'copy';
  if (/^pets\//.test(rel)) return 'pet';
  if (/^critters\/portrait-/.test(rel)) return 'copy';
  if (/^critters\//.test(rel)) return 'critter';
  if (/^tiles\//.test(rel)) return 'tile';
  if (/^objects\//.test(rel)) return 'object';
  if (/^props\/food\//.test(rel)) return 'copy';
  if (/^props\//.test(rel)) return 'prop';
  return 'copy';
}

const MODE = {
  tile: { noise: 0.028, bevel: 0.85, speckle: 0.018 },
  object: { noise: 0.038, bevel: 1.0, speckle: 0.012 },
  prop: { noise: 0.03, bevel: 0.9, speckle: 0.014 },
  critter: { noise: 0.028, bevel: 0.8, speckle: 0.006 },
  pet: { noise: 0.026, bevel: 0.8, speckle: 0.005 },
  character: { noise: 0.022, bevel: 0.75, speckle: 0.004 },
};

/**
 * Realza una imagen ya escalada con nearest-neighbor.
 * `step` es la distancia en píxeles de salida que corresponde a un píxel
 * de arte original (4 en tiles, 4 en personajes reempaquetados).
 */
function enhance(img, step, modeName) {
  const cfg = MODE[modeName] || MODE.prop;
  const copy = Buffer.from(img.data);
  const alphaAt = (x, y) => {
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) return 0;
    return copy[(y * img.width + x) * 4 + 3];
  };
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      const a = copy[i + 3];
      if (a < 8) continue;
      const r = copy[i];
      const g = copy[i + 1];
      const b = copy[i + 2];
      const up = alphaAt(x, y - step) > 8;
      const down = alphaAt(x, y + step) > 8;
      const left = alphaAt(x - step, y) > 8;
      const right = alphaAt(x + step, y) > 8;
      const ly = ((y % step) + step) % step;
      const lx = ((x % step) + step) % step;
      let f = 1;
      if (!up && ly === 0) f += 0.11 * cfg.bevel;
      if (!left && lx === 0) f += 0.055 * cfg.bevel;
      if (!down && ly === step - 1) f -= 0.14 * cfg.bevel;
      if (!right && lx === step - 1) f -= 0.075 * cfg.bevel;
      // Sombreado interno del bloque: arriba luz, abajo sombra.
      f += (0.5 - ly / Math.max(1, step - 1)) * 0.022;
      // Grano determinista para que la textura no parezca un zoom plano.
      f += (hash2(x, y) - 0.5) * cfg.noise;
      // Motas de material (brillo fino en bordes superiores y superficies).
      const sparkle = hash2(x + 911, y + 53) < cfg.speckle;
      if (sparkle) f += up ? 0.16 : 0.07;
      img.data[i] = clamp255(r * f);
      img.data[i + 1] = clamp255(g * f);
      img.data[i + 2] = clamp255(b * f);
      img.data[i + 3] = a;
    }
  }
}

/** Césped HD con briznas finas: sustituye la celda central del autotile. */
function makeGrassCenterHd(src) {
  // src es la hoja 3×3 original de 48×48; la celda central es la hierba plena.
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 16; y < 32; y++) {
    for (let x = 16; x < 32; x++) {
      const c = px(src, x, y);
      if (c[3] < 200) continue;
      r += c[0]; g += c[1]; b += c[2]; n++;
    }
  }
  if (!n) { r = 158; g = 196; b = 108; n = 1; }
  const base = [r / n, g / n, b / n];
  const size = 64;
  const out = make(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grain = (hash2(x, y) - 0.5) * 0.03;
      const band = Math.sin((y / size) * Math.PI * 4) * 0.006;
      setPx(out, x, y, [
        clamp255(base[0] * (1 + grain + band)),
        clamp255(base[1] * (1 + grain + band)),
        clamp255(base[2] * (1 + grain + band)),
        255,
      ]);
    }
  }
  // briznas y tréboles con detalle de 1 px físico
  for (let i = 0; i < 92; i++) {
    const x = Math.floor(hash2(i * 7 + 1, 91) * size);
    const y = Math.floor(hash2(i * 13 + 5, 37) * size);
    const len = 2 + Math.floor(hash2(i, 11) * 4);
    const tone = hash2(i * 3, 17);
    const c = tone > 0.62
      ? [clamp255(base[0] * 1.18), clamp255(base[1] * 1.16), clamp255(base[2] * 1.1), 255]
      : tone > 0.3
        ? [clamp255(base[0] * 0.82), clamp255(base[1] * 0.88), clamp255(base[2] * 0.8), 255]
        : [clamp255(base[0] * 1.07), clamp255(base[1] * 1.04), clamp255(base[2] * 1.14), 255];
    for (let k = 0; k < len; k++) setPx(out, x, y - k, c);
    if (tone > 0.9) {
      setPx(out, x + 1, y - 1, c);
      setPx(out, x - 1, y - 2, c);
    }
  }
  for (let i = 0; i < 12; i++) {
    const x = Math.floor(hash2(i * 31, 3) * size);
    const y = Math.floor(hash2(i * 47, 8) * size);
    const c = hash2(i, 5) > 0.5
      ? [clamp255(base[0] * 1.28), clamp255(base[1] * 1.22), clamp255(base[2] * 1.16), 255]
      : [230, 240, 170, 255];
    setPx(out, x, y, c);
    setPx(out, x + 1, y, c);
    setPx(out, x, y + 1, c);
  }
  return out;
}

/** Agua HD perfectamente repetible: ondas senoidales de periodo entero. */
function makeWaterHd(src) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const c = px(src, x, y);
      if (c[3] < 200) continue;
      r += c[0]; g += c[1]; b += c[2]; n++;
    }
  }
  if (!n) { r = 143; g = 199; b = 189; n = 1; }
  const base = [r / n, g / n, b / n];
  const size = 64;
  const frames = 4;
  const out = make(frames * size, size);
  const tau = Math.PI * 2;
  for (let f = 0; f < frames; f++) {
    const phase = (f / frames) * tau;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        let light = 1;
        light += Math.sin(tau * (v * 3) + phase) * 0.018;
        light += Math.sin(tau * (u * 2 + v) - phase) * 0.011;
        light += Math.sin(tau * (u * 3 - v * 2) + phase * 1.7) * 0.008;
        // destellos de cresta muy suaves (sin diagonales marcadas)
        const crest = Math.sin(tau * (v * 4) + phase * 1.4);
        if (crest > 0.93) light += (crest - 0.93) * 0.2;
        const trough = Math.sin(tau * (u - v * 2) + phase * 1.3);
        if (trough < -0.95) light -= (-trough - 0.95) * 0.12;
        const grain = (hash2(x + f * 97, y + f * 41) - 0.5) * 0.022;
        const i = ((y) * out.width + (f * size + x)) * 4;
        out.data[i] = clamp255(base[0] * (light + grain));
        out.data[i + 1] = clamp255(base[1] * (light + grain));
        out.data[i + 2] = clamp255(base[2] * (light + grain * 0.6));
        out.data[i + 3] = 255;
      }
    }
    // destellos de sol
    for (let k = 0; k < 9; k++) {
      const sx = Math.floor(hash2(f * 311 + k, 17) * size);
      const sy = Math.floor(hash2(f * 173 + k, 43) * size);
      const spark = 1.18 + hash2(k, f) * 0.12;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const x = (sx + dx) % size;
          const y = (sy + dy) % size;
          const i = (y * out.width + (f * size + x)) * 4;
          out.data[i] = clamp255(out.data[i] * spark + 12);
          out.data[i + 1] = clamp255(out.data[i + 1] * spark + 14);
          out.data[i + 2] = clamp255(out.data[i + 2] * spark + 10);
          out.data[i + 3] = 255;
        }
      }
    }
  }
  return out;
}

function upscaleNearest(src, factor) {
  const out = make(src.width * factor, src.height * factor);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const c = px(src, x, y);
      if (c[3] < 8) continue;
      for (let oy = 0; oy < factor; oy++) {
        for (let ox = 0; ox < factor; ox++) {
          setPx(out, x * factor + ox, y * factor + oy, c);
        }
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Personajes: recorte global + reempaquetado en celdas 4×
 * ------------------------------------------------------------------ */
function alphaBounds(src, fw, fh, cols, rows) {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
          const c = px(src, col * fw + x, row * fh + y);
          if (c[3] > 10) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
    }
  }
  if (x1 < 0) return { x0: 0, y0: 0, w: 1, h: 1 };
  return { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function repackCharacter(src, fw, fh, cols, rows, factor = 4) {
  const b = alphaBounds(src, fw, fh, cols, rows);
  const artW = b.w * factor;
  const artH = b.h * factor;
  const frame = Math.max(128, Math.ceil((Math.max(artW, artH) + 8) / 16) * 16);
  const out = make(cols * frame, rows * frame);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const baseX = col * frame + Math.floor((frame - artW) / 2);
      const baseY = row * frame + (frame - 4 - artH);
      for (let sy = 0; sy < b.h; sy++) {
        for (let sx = 0; sx < b.w; sx++) {
          const c = px(src, col * fw + b.x0 + sx, row * fh + b.y0 + sy);
          if (c[3] < 8) continue;
          for (let oy = 0; oy < factor; oy++) {
            for (let ox = 0; ox < factor; ox++) {
              setPx(out, baseX + sx * factor + ox, baseY + sy * factor + oy, c);
            }
          }
        }
      }
    }
  }
  enhance(out, factor, 'character');
  return {
    png: out,
    frameW: frame / factor,
    frameH: frame / factor,
    feet: (frame - 4) / factor,
  };
}

/* ------------------------------------------------------------------ *
 * Main
 * ------------------------------------------------------------------ */
function ensureCache() {
  if (fs.existsSync(path.join(CACHE, 'manifest.json'))) return true;
  const manifestFile = fs.existsSync(MANIFEST) ? readJson(MANIFEST) : null;
  if (manifestFile && Number(manifestFile.version) >= HD_VERSION) {
    console.log('· Los assets HD ya están presentes (sin caché de origen).');
    return false;
  }
  if (!manifestFile) throw new Error('No encuentro public/assets/manifest.json');
  console.log('· Guardando copia del arte base en .asset-cache/original…');
  copyTree(OUT, CACHE);
  return true;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function main() {
  if (!ensureCache()) return;
  const baseManifest = readJson(path.join(CACHE, 'manifest.json'));
  if (!baseManifest) throw new Error('La caché no tiene manifest.json');
  // El pase base acaba de generar los assets RPG. La caché guarda el arte
  // original de los packs clásicos, pero no debe perder las claves nuevas.
  const liveManifest = readJson(MANIFEST);
  if (liveManifest?.rpg) baseManifest.rpg = liveManifest.rpg;
  if (Array.isArray(liveManifest?.files)) {
    const known = new Set((baseManifest.files || []).map((f) => f.path));
    baseManifest.files = baseManifest.files || [];
    for (const f of liveManifest.files) {
      if (!known.has(f.path)) baseManifest.files.push(f);
    }
  }
  console.log('▶ Taberna Pixel — generando texturas HD 64×64…');

  const files = baseManifest.files || [];
  const characterIds = new Set((baseManifest.characters || []).map((c) => c.sheet));
  const metaBySheet = new Map((baseManifest.characters || []).map((c) => [c.sheet, c]));
  let processed = 0;

  for (const file of files) {
    const rel = file.path;
    const kind = kindOf(rel);
    const srcFile = path.join(CACHE, rel);
    const dstFile = path.join(OUT, rel);
    if (!fs.existsSync(srcFile)) continue;
    if (kind === 'copy') {
      fs.mkdirSync(path.dirname(dstFile), { recursive: true });
      fs.copyFileSync(srcFile, dstFile);
      file.bytes = fs.statSync(dstFile).size;
      continue;
    }
    const src = readPng(srcFile);
    if (kind === 'character' && characterIds.has(rel)) {
      const meta = metaBySheet.get(rel);
      const packed = repackCharacter(src, meta.frameW, meta.frameH, meta.cols || 4, meta.rows || 4, 4);
      writePng(dstFile, packed.png);
      meta.texScale = 4;
      meta.frameW = packed.frameW;
      meta.frameH = packed.frameH;
      meta.feet = packed.feet;
    } else if (rel === 'tiles/water.png') {
      writePng(dstFile, makeWaterHd(src));
    } else if (rel === 'tiles/grass.png') {
      const scaled = upscaleNearest(src, 4);
      enhance(scaled, 4, 'tile');
      // reemplaza la celda central del autotile 3×3 por césped procedural
      const center = makeGrassCenterHd(src);
      for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
          const c = px(center, x, y);
          setPx(scaled, 64 + x, 64 + y, c);
        }
      }
      writePng(dstFile, scaled);
    } else {
      const factor = kind === 'pet' ? 2 : 4;
      const scaled = upscaleNearest(src, factor);
      enhance(scaled, factor, kind === 'tile' ? 'tile' : kind === 'object' ? 'object' : kind === 'critter' ? 'critter' : kind === 'pet' ? 'pet' : 'prop');
      writePng(dstFile, scaled);
    }
    file.bytes = fs.statSync(dstFile).size;
    processed++;
  }

  for (const pet of baseManifest.pets || []) pet.texScale = 2;
  for (const critter of baseManifest.critters || []) critter.texScale = 4;

  baseManifest.version = HD_VERSION;
  baseManifest.tileSize = 64;
  baseManifest.texScale = 4;
  baseManifest.generatedAt = new Date().toISOString();
  const liveCredits = (liveManifest?.credits || []).filter((c) => !c.startsWith('Mejora HD'));
  const baseCredits = (baseManifest.credits || []).filter((c) => !c.startsWith('Mejora HD'));
  baseManifest.credits = [
    ...new Set([...liveCredits, ...baseCredits]),
    'Mejora HD 64×64 (bisel, sombreado y reempaquetado) — Taberna Pixel',
  ];
  fs.writeFileSync(MANIFEST, JSON.stringify(baseManifest, null, 2));

  const total = baseManifest.files.reduce((s, f) => s + (f.bytes || 0), 0);
  console.log(`✓ ${processed} texturas HD · ${(total / 1024 / 1024).toFixed(2)} MB · ${baseManifest.tileSize}px por tile`);
}

main();
