#!/usr/bin/env node
/**
 * Genera los sprites de personajes que faltan en public/assets/characters/
 * usando los sprites base válidos como referencia y aplicando paletas temáticas.
 *
 * Personajes a generar: mage, archer, paladin, rogue
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'public/assets/characters');

function read(rel) {
  return PNG.sync.read(fs.readFileSync(path.join(OUT, rel)));
}

function make(w, h) {
  return new PNG({ width: w, height: h });
}

function write(rel, png) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png, { colorType: 6 }));
}

function getPx(img, x, y) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return [0, 0, 0, 0];
  const i = (y * img.width + x) << 2;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

function setPx(img, x, y, c) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const i = (y * img.width + x) << 2;
  img.data[i] = c[0];
  img.data[i + 1] = c[1];
  img.data[i + 2] = c[2];
  img.data[i + 3] = c.length > 3 ? c[3] : 255;
}

function crop(src, x, y, w, h) {
  const out = make(w, h);
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const c = getPx(src, x + xx, y + yy);
      if (c[3]) setPx(out, xx, yy, c);
    }
  }
  return out;
}

function scaleNearest(src, factor) {
  const w = Math.max(1, Math.round(src.width * factor));
  const h = Math.max(1, Math.round(src.height * factor));
  const out = make(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = getPx(src, Math.floor(x / factor), Math.floor(y / factor));
      if (c[3]) setPx(out, x, y, c);
    }
  }
  return out;
}

function alphaBounds(src) {
  let x0 = src.width, y0 = src.height, x1 = -1, y1 = -1;
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      if (getPx(src, x, y)[3] > 0) {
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

function squarePortrait(src, size = 72, maxFill = 0.86, bottomMargin = 3) {
  const b = alphaBounds(src);
  if (!b) return make(size, size);
  const pad = 2;
  const inner = Math.floor(size * maxFill) - pad * 2;
  const f = Math.min(inner / b.w, (inner - bottomMargin) / b.h);
  const scaled = f >= 1 ? scaleNearest(crop(src, b.x, b.y, b.w, b.h), Math.max(1, Math.floor(f))) : crop(src, b.x, b.y, b.w, b.h);
  const out = make(size, size);
  const x = Math.floor((size - scaled.width) / 2);
  const y = Math.floor((size - scaled.height) / 2) + 1;
  for (let yy = 0; yy < scaled.height; yy++) {
    for (let xx = 0; xx < scaled.width; xx++) {
      setPx(out, x + xx, Math.min(y + yy, size - scaled.height - 1 + yy), getPx(scaled, xx, yy));
    }
  }
  return out;
}

function applyTint(src, hueShift, satMult = 1.0, lightMult = 1.0) {
  const out = make(src.width, src.height);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const [r, g, b, a] = getPx(src, x, y);
      if (a === 0) continue;
      // RGB to HSL
      const r1 = r / 255, g1 = g / 255, b1 = b / 255;
      const max = Math.max(r1, g1, b1), min = Math.min(r1, g1, b1);
      let h, s, l = (max + min) / 2;
      if (max === min) {
        h = s = 0;
      } else {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
          case r1: h = (g1 - b1) / d + (g1 < b1 ? 6 : 0); break;
          case g1: h = (b1 - r1) / d + 2; break;
          case b1: h = (r1 - g1) / d + 4; break;
        }
        h /= 6;
      }
      h = (h + hueShift / 360) % 1;
      if (h < 0) h += 1;
      s = Math.min(1, s * satMult);
      l = Math.min(1, l * lightMult);
      // HSL to RGB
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
      setPx(out, x, y, [Math.round(rNew * 255), Math.round(gNew * 255), Math.round(bNew * 255), a]);
    }
  }
  return out;
}

// Definición de personajes a generar con sus paletas temáticas
const CHARACTER_VARIANTS = [
  {
    id: 'mage',
    name: 'Mago',
    accent: '#B890E8',
    base: 'sprout', // Usar sprout como base
    hueShift: 280, // Violeta/púrpura
    satMult: 1.2,
    lightMult: 1.1,
    note: 'Un erudito de la magia antigua.',
  },
  {
    id: 'archer',
    name: 'Arquera',
    accent: '#8FD8A8',
    base: 'sprout',
    hueShift: 100, // Verde
    satMult: 1.1,
    lightMult: 1.0,
    note: 'Una arquera élfica que protege el bosque.',
  },
  {
    id: 'paladin',
    name: 'Paladín',
    accent: '#F0D878',
    base: 'soldier', // Usar soldier como base para paladín
    hueShift: 45, // Dorado
    satMult: 1.3,
    lightMult: 1.15,
    note: 'Guardián de la luz, espada y escudo.',
  },
  {
    id: 'rogue',
    name: 'Pícaro',
    accent: '#C878A0',
    base: 'sprout',
    hueShift: 320, // Rosa/púrpura oscuro
    satMult: 0.9,
    lightMult: 0.85,
    note: 'Sombras y dagas, el arte del engaño.',
  },
];

function generateCharacter(def) {
  console.log(`Generando ${def.name} (${def.id})...`);
  
  // Leer el sprite base
  const basePath = `${def.base}.png`;
  if (!fs.existsSync(path.join(OUT, basePath))) {
    console.error(`  ✗ No existe el sprite base: ${basePath}`);
    return null;
  }
  
  const base = read(basePath);
  
  // Aplicar tinte para crear la variante
  const tinted = applyTint(base, def.hueShift, def.satMult, def.lightMult);
  
  // Guardar el sprite principal
  write(`${def.id}.png`, tinted);
  
  // Generar el retrato
  // Usar el primer frame del sprite (posición idle hacia abajo)
  const frameW = def.base === 'soldier' ? 96 : 96;
  const frameH = def.base === 'soldier' ? 96 : 96;
  const firstFrame = crop(tinted, 0, 0, frameW, frameH);
  const portrait = squarePortrait(firstFrame, 72, 0.86, 3);
  write(`portrait-${def.id}.png`, portrait);
  
  console.log(`  ✓ Generado ${def.id}.png (${tinted.width}x${tinted.height}) y portrait-${def.id}.png`);
  
  return {
    id: def.id,
    name: def.name,
    accent: def.accent,
    note: def.note,
    sheet: `characters/${def.id}.png`,
    portrait: `characters/portrait-${def.id}.png`,
    frameW: def.base === 'soldier' ? 40 : 36,
    frameH: def.base === 'soldier' ? 40 : 36,
    cols: 4,
    rows: 4,
    feet: def.base === 'soldier' ? 36 : 35,
    walk: { down: 0, left: 2, right: 3, up: 1 },
    texScale: 2,
  };
}

function updateManifest(newCharacters) {
  const manifestPath = path.join(ROOT, 'public/assets/manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  
  // Filtrar personajes existentes que vamos a reemplazar
  const existingIds = new Set(newCharacters.map(c => c.id));
  manifest.characters = manifest.characters.filter(c => !existingIds.has(c.id));
  
  // Añadir los nuevos personajes
  manifest.characters.push(...newCharacters);
  
  // Actualizar timestamp
  manifest.generatedAt = new Date().toISOString();
  
  // Guardar manifest
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`\n✓ Manifest actualizado con ${newCharacters.length} personajes nuevos`);
}

function main() {
  console.log('▶ Generando personajes faltantes para Taberna Pixel\n');
  
  const generated = [];
  
  for (const def of CHARACTER_VARIANTS) {
    const result = generateCharacter(def);
    if (result) generated.push(result);
  }
  
  if (generated.length > 0) {
    updateManifest(generated);
    console.log(`\n✓ ${generated.length} personajes generados exitosamente`);
  } else {
    console.error('\n✗ No se pudo generar ningún personaje');
    process.exit(1);
  }
}

main();
