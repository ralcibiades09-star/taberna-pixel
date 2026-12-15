#!/usr/bin/env node
/**
 * Genera las mascotas fox, wolf, rabbit y dragon con sus variantes cromáticas
 * usando los sprites de critters como base. Actualiza el manifest a 35 mascotas.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'public/assets');

function read(rel) {
  return PNG.sync.read(fs.readFileSync(path.join(OUT, rel)));
}

function make(w, h) {
  return new PNG({ width: w, height: h });
}

function write(rel, png) {
  fs.writeFileSync(path.join(OUT, rel), PNG.sync.write(png, { colorType: 6 }));
}

function getPx(img, x, y) {
  const i = (y * img.width + x) << 2;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

function setPx(img, x, y, c) {
  const i = (y * img.width + x) << 2;
  img.data[i] = c[0];
  img.data[i + 1] = c[1];
  img.data[i + 2] = c[2];
  img.data[i + 3] = c[3];
}

function crop(src, x, y, w, h) {
  const out = make(w, h);
  for (let yy = 0; yy < h; yy++)
    for (let xx = 0; xx < w; xx++)
      setPx(out, xx, yy, getPx(src, x + xx, y + yy));
  return out;
}

function scaleNearest(src, factor) {
  const w = Math.max(1, Math.round(src.width * factor));
  const h = Math.max(1, Math.round(src.height * factor));
  const out = make(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      setPx(out, x, y, getPx(src, Math.floor(x / factor), Math.floor(y / factor)));
  return out;
}

function copyFrame(out, src, sx, sy, sw, sh, dx, dy, flip = false) {
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const xx = flip ? sw - 1 - x : x;
      setPx(out, dx + x, dy + y, getPx(src, sx + xx, sy + y));
    }
  }
}

function alphaBounds(src) {
  let minX = src.width, minY = src.height, maxX = 0, maxY = 0;
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      if (getPx(src, x, y)[3] > 0) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function squarePortrait(src, size = 72, maxFill = 0.84, bottomMargin = 3) {
  const b = alphaBounds(src);
  const pad = 2;
  const inner = Math.floor(size * maxFill) - pad * 2;
  const f = Math.min(inner / b.w, (inner - bottomMargin) / b.h);
  const scaled = f >= 1 ? scaleNearest(crop(src, b.x, b.y, b.w, b.h), Math.max(1, Math.floor(f))) : crop(src, b.x, b.y, b.w, b.h);
  const out = make(size, size);
  const x = Math.floor((size - scaled.width) / 2);
  const y = Math.floor((size - scaled.height) / 2) + 1;
  for (let yy = 0; yy < scaled.height; yy++)
    for (let xx = 0; xx < scaled.width; xx++)
      setPx(out, x + xx, Math.min(y + yy, size - scaled.height - 1 + yy), getPx(scaled, xx, yy));
  return out;
}

function applyTint(src, hueShift, satMult, lightMult) {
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

function petSheetFrom(src, fw, fh) {
  const out = make(fw * 8, fh * 4);
  const mapRight = { walkRow: 0, walk: [0, 1, 2, 3], idleRow: 1, idle: [0, 1, 0, 1], flip: false };
  const mapLeft = { ...mapRight, flip: true };
  const dirs = ['down', 'left', 'right', 'up'];
  const maps = { down: mapRight, right: mapRight, left: mapLeft, up: mapRight };
  dirs.forEach((dir, d) => {
    const m = maps[dir];
    for (let f = 0; f < 4; f++) {
      const fi = m.walk[Math.min(f, m.walk.length - 1)];
      copyFrame(out, src, fi * fw, m.walkRow * fh, fw, fh, f * fw, d * fh, m.flip);
    }
    for (let f = 0; f < 4; f++) {
      const fi = m.idle[Math.min(f, m.idle.length - 1)];
      copyFrame(out, src, fi * fw, m.idleRow * fh, fw, fh, (4 + f) * fw, d * fh, m.flip);
    }
  });
  return out;
}

function generateVariants(baseId, baseSheet, basePortrait, variants) {
  const results = [];
  for (const v of variants) {
    if (v.id === baseId) {
      results.push(v);
      continue;
    }
    const sheet = applyTint(baseSheet, v.hueShift || 0, v.satMult || 1, v.lightMult || 1);
    const portrait = applyTint(basePortrait, v.hueShift || 0, v.satMult || 1, v.lightMult || 1);
    write(`pets/${v.id}.png`, sheet);
    write(`pets/portrait-${v.id}.png`, portrait);
    results.push({ ...v, sheet: `pets/${v.id}.png`, portrait: `pets/portrait-${v.id}.png` });
  }
  return results;
}

const FOX_VARIANTS = [
  { id: 'fox-red-0', name: 'Zorro Rojo', accent: '#E07A3A', hueShift: 0, satMult: 1, lightMult: 1 },
  { id: 'fox-white-0', name: 'Zorro Ártico', accent: '#E8E8F0', hueShift: 0, satMult: 0.2, lightMult: 1.4 },
  { id: 'fox-black-0', name: 'Zorro Nocturno', accent: '#3A3A4A', hueShift: 0, satMult: 0.3, lightMult: 0.35 },
  { id: 'fox-silver-0', name: 'Zorro Plateado', accent: '#B8B8C8', hueShift: 0, satMult: 0.15, lightMult: 0.9 },
  { id: 'fox-gold-0', name: 'Zorro Dorado', accent: '#E8C85A', hueShift: 30, satMult: 1.2, lightMult: 1.1 },
];

const WOLF_VARIANTS = [
  { id: 'wolf-grey-0', name: 'Lobo Gris', accent: '#9A9AA8', hueShift: 0, satMult: 1, lightMult: 1 },
  { id: 'wolf-white-0', name: 'Lobo Blanco', accent: '#F0F0F8', hueShift: 0, satMult: 0.15, lightMult: 1.35 },
  { id: 'wolf-black-0', name: 'Lobo Sombrío', accent: '#2A2A3A', hueShift: 0, satMult: 0.2, lightMult: 0.3 },
  { id: 'wolf-brown-0', name: 'Lobo Marrón', accent: '#A0784A', hueShift: 25, satMult: 1.1, lightMult: 0.85 },
  { id: 'wolf-alpha-0', name: 'Lobo Alfa', accent: '#F0D85A', hueShift: 45, satMult: 1.3, lightMult: 1.05 },
];

const RABBIT_VARIANTS = [
  { id: 'rabbit-brown-0', name: 'Conejo Marrón', accent: '#A8784A', hueShift: 0, satMult: 1, lightMult: 1 },
  { id: 'rabbit-white-0', name: 'Conejo Blanco', accent: '#F8F8F8', hueShift: 0, satMult: 0.1, lightMult: 1.4 },
  { id: 'rabbit-grey-0', name: 'Conejo Gris', accent: '#A0A0A8', hueShift: 0, satMult: 0.2, lightMult: 0.9 },
  { id: 'rabbit-spotted-0', name: 'Conejo Manchado', accent: '#C8A078', hueShift: 15, satMult: 1, lightMult: 1.05 },
  { id: 'rabbit-golden-0', name: 'Conejo Dorado', accent: '#F0D85A', hueShift: 40, satMult: 1.3, lightMult: 1.15 },
];

const DRAGON_VARIANTS = [
  { id: 'dragon-red-0', name: 'Cría de Dragón Roja', accent: '#E04A3A', hueShift: 0, satMult: 1, lightMult: 1 },
  { id: 'dragon-blue-0', name: 'Cría de Dragón Azul', accent: '#4A8AE0', hueShift: 220, satMult: 1, lightMult: 1 },
  { id: 'dragon-green-0', name: 'Cría de Dragón Verde', accent: '#4AE06A', hueShift: 100, satMult: 1, lightMult: 1 },
  { id: 'dragon-gold-0', name: 'Cría de Dragón Dorada', accent: '#F0D83A', hueShift: 45, satMult: 1.3, lightMult: 1.15 },
  { id: 'dragon-void-0', name: 'Cría de Dragón del Vacío', accent: '#8A3AE0', hueShift: 280, satMult: 1.2, lightMult: 0.85 },
];

const BEAR_VARIANTS = [
  { id: 'bear-brown-0', name: 'Oso Pardo', accent: '#A0784A', hueShift: 0, satMult: 1, lightMult: 1 },
  { id: 'bear-black-0', name: 'Oso Negro', accent: '#3A3A4A', hueShift: 0, satMult: 0.3, lightMult: 0.4 },
  { id: 'bear-polar-0', name: 'Oso Polar', accent: '#F0F0F8', hueShift: 0, satMult: 0.1, lightMult: 1.4 },
  { id: 'bear-honey-0', name: 'Oso Miel', accent: '#E8C85A', hueShift: 35, satMult: 1.2, lightMult: 1.1 },
  { id: 'bear-shadow-0', name: 'Oso Umbrío', accent: '#6A5AC8', hueShift: 250, satMult: 0.9, lightMult: 0.7 },
];

function buildSpecies(srcPath, fw, fh, scale, kind, variants, speed, petScale, feet, blurb) {
  let src = read(srcPath);
  if (scale !== 1) src = scaleNearest(src, scale);
  const sheet = petSheetFrom(src, fw, fh);
  const portrait = squarePortrait(crop(src, 0, 0, fw, fh));
  const baseId = variants[0].id;
  write(`pets/${baseId}.png`, sheet);
  write(`pets/portrait-${baseId}.png`, portrait);
  const results = generateVariants(baseId, sheet, portrait, variants);
  return results.map((v) => ({
    id: v.id, name: v.name, accent: v.accent, kind,
    sheet: `pets/${v.id}.png`, portrait: `pets/portrait-${v.id}.png`,
    frameW: fw, frameH: fh, cols: 8, rows: 4,
    walk: [0, 1, 2, 3], idle: [4, 5, 6, 7],
    rowsMap: { down: 0, left: 1, right: 2, up: 3 },
    speed, scale: petScale, feet, blurb, texScale: 2,
    variants: variants.map((x) => x.id),
  }));
}

function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(OUT, 'manifest.json'), 'utf8'));
  
  const foxes = buildSpecies('critters/fox.png', 32, 32, 1, 'fox', FOX_VARIANTS, 1.15, 1, 26, 'Astuto y rápido, siempre husmeando tesoros.');
  const wolves = buildSpecies('critters/wolf.png', 32, 32, 1, 'wolf', WOLF_VARIANTS, 1.2, 1.1, 28, 'Leal compañero de caza, aúlla a la luna.');
  const rabbits = buildSpecies('critters/bunny.png', 24, 24, 0.75, 'rabbit', RABBIT_VARIANTS, 1.3, 0.9, 20, 'Pequeño y veloz, orejas siempre alerta.');
  const dragons = buildSpecies('critters/fox.png', 32, 32, 1, 'dragon', DRAGON_VARIANTS, 1.0, 1.2, 28, 'Pequeña pero con fuego en el corazón.');
  const bears = buildSpecies('critters/bear.png', 32, 26, 1, 'bear', BEAR_VARIANTS, 0.9, 1.2, 22, 'Grande y fuerte, duerme mucho y come más.');
  
  // Reemplazar las mascotas antiguas de estas especies y añadir las nuevas
  const cats = manifest.pets.filter((p) => p.kind === 'cat');
  const chicken = manifest.pets.filter((p) => p.kind === 'chicken');
  const cow = manifest.pets.filter((p) => p.kind === 'cow');
  
  manifest.pets = [...cats, ...chicken, ...cow, ...foxes, ...wolves, ...rabbits, ...dragons, ...bears];
  manifest.generatedAt = new Date().toISOString();
  
  // Actualizar lista de archivos
  const allPets = [...foxes, ...wolves, ...rabbits, ...dragons, ...bears];
  for (const pet of allPets) {
    for (const rel of [pet.sheet, pet.portrait]) {
      if (!manifest.files.some((f) => f.path === rel)) {
        manifest.files.push({ path: rel, bytes: fs.statSync(path.join(OUT, rel)).size });
      }
    }
  }
  
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`✓ ${manifest.pets.length} mascotas generadas`);
}

main().catch((err) => { console.error(err); process.exit(1); });
