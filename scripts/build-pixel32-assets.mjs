#!/usr/bin/env node
/**
 * Taberna Pixel — pase "Cozy Pixel 32×32".
 *
 * Sustituye al pase HD de 64 px (bisel + ruido, que rompía el look pixel art).
 *
 *  1. Recupera el arte base (1 píxel de arte = 1 unidad de mundo) deshaciendo
 *     el ×4 / ×2 del pase anterior.
 *  2. Construye UNA paleta única (k-means en Lab, anclada en tinta y papel).
 *  3. Ajusta todo el arte a esa paleta (cero degradados, cero ruido).
 *  4. Duplica la resolución con Scale2x (EPX): diagonales limpias sin blur,
 *     el mundo pasa a 32 px por tile (2 px por unidad de mundo).
 *  5. Contorno interno selectivo (sel-out) y luz de borde de 1 px.
 *  6. Agua y césped procedurales en píxel duro, con paleta.
 *
 * Idempotente: la primera ejecución guarda una copia del arte anterior en
 * .asset-cache/hd64 y siempre se parte de esa copia.
 *
 *   node scripts/build-pixel32-assets.mjs [--colors=48]
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'public/assets');
const BACKUP = path.join(ROOT, '.asset-cache/hd64');
const MANIFEST = path.join(OUT, 'manifest.json');
const VERSION = 6;
const COLORS = Number((process.argv.find((a) => a.startsWith('--colors=')) || '').split('=')[1]) || 64;
const OUT_SCALE = 2; // píxeles de textura por unidad de mundo

/* ------------------------------------------------------------------ *
 * Utilidades
 * ------------------------------------------------------------------ */
const readPng = (f) => PNG.sync.read(fs.readFileSync(f));
function writePng(file, png) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png, { colorType: 6 }));
}
function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const a = path.join(src, e.name);
    const b = path.join(dst, e.name);
    if (e.isDirectory()) copyTree(a, b);
    else fs.copyFileSync(a, b);
  }
}
function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* color: sRGB <-> Lab */
function srgbToLab(r, g, b) {
  const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const R = f(r), G = f(g), B = f(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const Y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const t = (v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const fx = t(X), fy = t(Y), fz = t(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
function labToSrgb(L, a, b) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const X = inv(fx) * 0.95047, Y = inv(fy), Z = inv(fz) * 1.08883;
  let R = X * 3.2406 + Y * -1.5372 + Z * -0.4986;
  let G = X * -0.9689 + Y * 1.8758 + Z * 0.0415;
  let B = X * 0.0557 + Y * -0.204 + Z * 1.057;
  const g = (v) => { v = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055; return Math.max(0, Math.min(255, Math.round(v * 255))); };
  return [g(R), g(G), g(B)];
}

/* ------------------------------------------------------------------ *
 * 1) Deshacer la escala anterior → arte base (1 px = 1 unidad)
 * ------------------------------------------------------------------ */
function downsample(src, s) {
  const w = Math.floor(src.width / s);
  const h = Math.floor(src.height / s);
  const rgb = new Uint8Array(w * h * 3);
  const a = new Uint8Array(w * h);
  const lo = s >= 4 ? 1 : 0;
  const hi = s >= 4 ? s - 2 : s - 1;
  for (let by = 0; by < h; by++) {
    for (let bx = 0; bx < w; bx++) {
      let opaque = 0;
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const i = ((by * s + y) * src.width + (bx * s + x)) * 4;
          if (src.data[i + 3] >= 128) {
            opaque++;
            if (x >= lo && x <= hi && y >= lo && y <= hi) {
              r += src.data[i]; g += src.data[i + 1]; b += src.data[i + 2]; n++;
            }
          }
        }
      }
      const o = by * w + bx;
      if (opaque * 2 < s * s || !n) { a[o] = 0; continue; }
      a[o] = 255;
      rgb[o * 3] = r / n; rgb[o * 3 + 1] = g / n; rgb[o * 3 + 2] = b / n;
    }
  }
  return { w, h, rgb, a };
}

/* ------------------------------------------------------------------ *
 * 2) Paleta única
 * ------------------------------------------------------------------ */
function buildPalette(images, k) {
  const counts = new Map();
  for (const im of images) {
    for (let i = 0; i < im.w * im.h; i++) {
      if (!im.a[i]) continue;
      // cuantiza suave (5 bits) para agrupar ruido residual antes del k-means
      const r = im.rgb[i * 3] & 0xf8, g = im.rgb[i * 3 + 1] & 0xf8, b = im.rgb[i * 3 + 2] & 0xf8;
      const key = (r << 16) | (g << 8) | b;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const pts = [];
  for (const [key, c] of counts) {
    const r = (key >> 16) & 255, g = (key >> 8) & 255, b = key & 255;
    pts.push({ lab: srgbToLab(r + 4, g + 4, b + 4), w: c ** 0.55 });
  }
  const anchors = [[0x2b, 0x20, 0x33], [0xf3, 0xe9, 0xc6]].map((c) => srgbToLab(...c));
  const rnd = mulberry(20260614);
  const dist = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
  // k-means++ ponderado
  const cents = anchors.map((a) => a.slice());
  const dmin = pts.map((p) => Math.min(...cents.map((c) => dist(p.lab, c))));
  while (cents.length < k) {
    let total = 0;
    for (let i = 0; i < pts.length; i++) total += dmin[i] * pts[i].w;
    let t = rnd() * total;
    let pick = 0;
    for (let i = 0; i < pts.length; i++) { t -= dmin[i] * pts[i].w; if (t <= 0) { pick = i; break; } }
    cents.push(pts[pick].lab.slice());
    for (let i = 0; i < pts.length; i++) dmin[i] = Math.min(dmin[i], dist(pts[i].lab, cents[cents.length - 1]));
  }
  for (let iter = 0; iter < 14; iter++) {
    const sum = cents.map(() => [0, 0, 0, 0]);
    for (const p of pts) {
      let bi = 0, bd = Infinity;
      for (let c = 0; c < cents.length; c++) { const d = dist(p.lab, cents[c]); if (d < bd) { bd = d; bi = c; } }
      const s = sum[bi];
      s[0] += p.lab[0] * p.w; s[1] += p.lab[1] * p.w; s[2] += p.lab[2] * p.w; s[3] += p.w;
    }
    for (let c = anchors.length; c < cents.length; c++) {
      if (sum[c][3]) cents[c] = [sum[c][0] / sum[c][3], sum[c][1] / sum[c][3], sum[c][2] / sum[c][3]];
    }
  }
  const pal = cents.map((c, i) => {
    const rgb = i < anchors.length ? [[0x2b, 0x20, 0x33], [0xf3, 0xe9, 0xc6]][i] : labToSrgb(...c);
    return { rgb, lab: srgbToLab(...rgb) };
  });
  pal.sort((p, q) => p.lab[0] - q.lab[0]);
  return pal;
}

function makeSnapper(pal) {
  const cache = new Map();
  const nearestLab = (lab) => {
    let bi = 0, bd = Infinity;
    for (let i = 0; i < pal.length; i++) {
      const p = pal[i].lab;
      const d = (lab[0] - p[0]) ** 2 + (lab[1] - p[1]) ** 2 + (lab[2] - p[2]) ** 2;
      if (d < bd) { bd = d; bi = i; }
    }
    return bi;
  };
  const snap = (r, g, b) => {
    const key = (r << 16) | (g << 8) | b;
    let v = cache.get(key);
    if (v === undefined) { v = nearestLab(srgbToLab(r, g, b)); cache.set(key, v); }
    return v;
  };
  return { snap, nearestLab };
}

/* ------------------------------------------------------------------ *
 * 4) Scale2x / EPX sobre índices de paleta (-1 = transparente)
 * ------------------------------------------------------------------ */
function scale2x(idx, w, h) {
  const out = new Int16Array(w * 2 * h * 2);
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -2 : idx[y * w + x]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const P = idx[y * w + x];
      let A = at(x, y - 1), B = at(x + 1, y), C = at(x - 1, y), D = at(x, y + 1);
      // los bordes de la imagen se comportan como "igual a P" para no inventar huecos
      if (A === -2) A = P; if (B === -2) B = P; if (C === -2) C = P; if (D === -2) D = P;
      let e0 = P, e1 = P, e2 = P, e3 = P;
      if (C === A && C !== D && A !== B) e0 = A;
      if (A === B && A !== C && B !== D) e1 = B;
      if (D === C && D !== B && C !== A) e2 = C;
      if (B === D && B !== A && D !== C) e3 = D;
      const o = y * 2 * (w * 2) + x * 2;
      out[o] = e0; out[o + 1] = e1; out[o + w * 2] = e2; out[o + w * 2 + 1] = e3;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 5) Contorno interno selectivo + luz de borde
 * ------------------------------------------------------------------ */
function outlinePass(idx, w, h, pal, nearestLab) {
  const out = Int16Array.from(idx);
  const flag = new Uint8Array(w * h);
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : idx[y * w + x]);
  const edge = (x, y) => (x <= 0 || y <= 0 || x >= w - 1 || y >= h - 1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = idx[y * w + x];
      if (p < 0) continue;
      const open = (nx, ny) => nx >= 0 && ny >= 0 && nx < w && ny < h && idx[ny * w + nx] < 0;
      if (!(open(x - 1, y) || open(x + 1, y) || open(x, y - 1) || open(x, y + 1))) continue;
      const [L, a, b] = pal[p].lab;
      if (L < 24) { flag[y * w + x] = 1; continue; }
      const dark = nearestLab([Math.max(10, L - 17), a * 0.9, b * 0.9]);
      out[y * w + x] = dark;
      flag[y * w + x] = 1;
    }
  }
  // luz de borde: el píxel justo debajo/derecha de un contorno superior/izquierdo se aclara 1 paso
  for (let y = 1; y < h; y++) {
    for (let x = 1; x < w; x++) {
      const p = out[y * w + x];
      if (p < 0 || flag[y * w + x]) continue;
      if (flag[(y - 1) * w + x] && at(x, y - 2) < 0 || (flag[y * w + x - 1] && at(x - 2, y) < 0)) {
        const [L, a, b] = pal[p].lab;
        if (L > 30 && L < 92) out[y * w + x] = nearestLab([L + 7, a, b]);
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 6) Agua y césped procedurales (píxel duro)
 * ------------------------------------------------------------------ */
function modeIdx(idx, w, x0, y0, x1, y1) {
  const m = new Map();
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const v = idx[y * w + x]; if (v >= 0) m.set(v, (m.get(v) || 0) + 1); }
  let best = -1, bc = 0;
  for (const [v, c] of m) if (c > bc) { bc = c; best = v; }
  return best;
}
const shift = (pal, nearestLab, i, dl) => { const [L, a, b] = pal[i].lab; return nearestLab([L + dl, a, b]); };

function makeGrassCenter(base, pal, nearestLab) {
  const S = 32;
  const out = new Int16Array(S * S).fill(base);
  const light = shift(pal, nearestLab, base, 7);
  const dark = shift(pal, nearestLab, base, -7);
  for (let i = 0; i < 26; i++) {
    const x = 1 + Math.floor(hash2(i * 7 + 1, 91) * (S - 3));
    const y = 2 + Math.floor(hash2(i * 13 + 5, 37) * (S - 4));
    const c = hash2(i * 3, 17) > 0.45 ? light : dark;
    out[y * S + x] = c;
    if (hash2(i, 11) > 0.5) out[(y - 1) * S + x] = c;
  }
  for (let i = 0; i < 5; i++) { // tréboles claros de 2 px
    const x = 2 + Math.floor(hash2(i * 31, 3) * (S - 5));
    const y = 2 + Math.floor(hash2(i * 47, 8) * (S - 5));
    out[y * S + x] = light; out[y * S + x + 1] = light;
  }
  return out;
}

function makeWater(base, pal, nearestLab) {
  const S = 32, F = 4;
  const L1 = shift(pal, nearestLab, base, 6);
  const L2 = shift(pal, nearestLab, base, 13);
  const D1 = shift(pal, nearestLab, base, -6);
  const out = new Int16Array(S * F * S).fill(base);
  const set = (f, x, y, c) => { out[y * (S * F) + f * S + (((x % S) + S) % S)] = c; };
  const rows = [3, 11, 19, 27];
  for (let f = 0; f < F; f++) {
    rows.forEach((ry, r) => {
      const len = 6 + (r % 2) * 3;
      const x0 = r * 9 + f * 8 * (r % 2 ? -1 : 1);
      for (let k = 0; k < len; k++) set(f, x0 + k, ry, L1);
      for (let k = 1; k < len - 1; k++) set(f, x0 + k + 1, ry + 1, D1);
      if (len > 6) { set(f, x0 + 3, ry, L2); set(f, x0 + 4, ry, L2); }
    });
    for (let k = 0; k < 4; k++) { // destellos que parpadean con la animación
      if ((f + k) % 2) continue;
      const sx = Math.floor(hash2(k * 17, 5) * S);
      const sy = Math.floor(hash2(k * 29, 9) * S);
      set(f, sx, sy, L2);
    }
  }
  return { data: out, w: S * F, h: S };
}

/* ------------------------------------------------------------------ *
 * Clasificación
 * ------------------------------------------------------------------ */
function kindOf(rel) {
  if (/^characters\/portrait-/.test(rel)) return 'copy';
  if (/^characters\//.test(rel)) return 'character';
  if (/^pets\/portrait-/.test(rel)) return 'copy';
  if (/^pets\//.test(rel)) return 'pet';
  if (/^critters\/portrait-/.test(rel)) return 'copy';
  if (/^critters\//.test(rel)) return 'critter';
  if (/^tiles\//.test(rel)) return 'tile';
  if (/^rpg\/tiles\//.test(rel)) return 'rpgtile';
  if (/^objects\//.test(rel)) return 'object';
  if (/^props\/food\//.test(rel)) return 'copy';
  if (/^props\//.test(rel)) return 'prop';
  return 'copy';
}
const SRC_SCALE = { tile: 4, rpgtile: 4, object: 4, prop: 4, critter: 4, character: 4, pet: 2 };
const OUTLINED = new Set(['object', 'prop', 'critter', 'character', 'pet']);

function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }

function toPng(idx, w, h, pal) {
  const png = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) {
    const p = idx[i];
    if (p < 0) { png.data[i * 4 + 3] = 0; continue; }
    png.data[i * 4] = pal[p].rgb[0]; png.data[i * 4 + 1] = pal[p].rgb[1]; png.data[i * 4 + 2] = pal[p].rgb[2]; png.data[i * 4 + 3] = 255;
  }
  return png;
}

/* ------------------------------------------------------------------ *
 * Main
 * ------------------------------------------------------------------ */
function main() {
  if (!fs.existsSync(path.join(BACKUP, 'manifest.json'))) {
    const live = readJson(MANIFEST);
    if (!live) throw new Error('No encuentro public/assets/manifest.json');
    if (Number(live.version) >= VERSION) throw new Error('Los assets ya son 32 px y no hay copia de origen en .asset-cache/hd64.');
    console.log('· Guardando copia del arte HD anterior en .asset-cache/hd64…');
    copyTree(OUT, BACKUP);
  }
  const manifest = readJson(path.join(BACKUP, 'manifest.json'));
  console.log(`▶ Taberna Pixel — Cozy Pixel 32×32 (paleta de ${COLORS} colores)…`);

  const jobs = [];
  for (const f of manifest.files) {
    const kind = kindOf(f.path);
    if (kind === 'copy') continue;
    const file = path.join(BACKUP, f.path);
    if (!fs.existsSync(file)) continue;
    const src = readPng(file);
    const s = SRC_SCALE[kind];
    if (f.path === 'tiles/water.png') continue; // procedural
    if (src.width % s || src.height % s) { console.warn(`  ! ${f.path}: ${src.width}×${src.height} no es múltiplo de ${s}, se omite`); continue; }
    jobs.push({ f, kind, img: downsample(src, s) });
  }
  const waterSrc = readPng(path.join(BACKUP, 'tiles/water.png'));
  const waterDown = downsample(waterSrc, 4);

  const pal = buildPalette([...jobs.map((j) => j.img), waterDown], COLORS);
  const { snap, nearestLab } = makeSnapper(pal);
  fs.writeFileSync(path.join(OUT, 'palette.json'), JSON.stringify(pal.map((p) => '#' + p.rgb.map((v) => v.toString(16).padStart(2, '0')).join('')), null, 1));

  let n = 0;
  for (const { f, kind, img } of jobs) {
    const idx = new Int16Array(img.w * img.h);
    for (let i = 0; i < idx.length; i++) idx[i] = img.a[i] ? snap(img.rgb[i * 3], img.rgb[i * 3 + 1], img.rgb[i * 3 + 2]) : -1;
    if (f.path === 'tiles/grass.png') { // césped central procedural en píxel duro
      const base = modeIdx(idx, img.w, 16, 16, 32, 32);
      const center = makeGrassCenter(base, pal, nearestLab);
      let big = scale2x(idx, img.w, img.h);
      const W = img.w * 2;
      for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) big[(32 + y) * W + 32 + x] = center[y * 32 + x];
      writePng(path.join(OUT, f.path), toPng(big, W, img.h * 2, pal));
    } else {
      let big = scale2x(idx, img.w, img.h);
      if (OUTLINED.has(kind)) big = outlinePass(big, img.w * 2, img.h * 2, pal, nearestLab);
      writePng(path.join(OUT, f.path), toPng(big, img.w * 2, img.h * 2, pal));
    }
    f.bytes = fs.statSync(path.join(OUT, f.path)).size;
    n++;
  }
  // agua
  {
    const wi = new Int16Array(waterDown.w * waterDown.h);
    for (let i = 0; i < wi.length; i++) wi[i] = snap(waterDown.rgb[i * 3], waterDown.rgb[i * 3 + 1], waterDown.rgb[i * 3 + 2]);
    const base = modeIdx(wi, waterDown.w, 0, 0, 16, 16);
    const wt = makeWater(base, pal, nearestLab);
    writePng(path.join(OUT, 'tiles/water.png'), toPng(wt.data, wt.w, wt.h, pal));
    const wf = manifest.files.find((x) => x.path === 'tiles/water.png');
    if (wf) wf.bytes = fs.statSync(path.join(OUT, 'tiles/water.png')).size;
  }

  for (const c of manifest.characters || []) c.texScale = OUT_SCALE;
  for (const p of manifest.pets || []) p.texScale = OUT_SCALE;
  for (const c of manifest.critters || []) c.texScale = OUT_SCALE;
  manifest.version = VERSION;
  manifest.tileSize = 16 * OUT_SCALE;
  manifest.texScale = OUT_SCALE;
  manifest.palette32 = pal.map((p) => '#' + p.rgb.map((v) => v.toString(16).padStart(2, '0')).join(''));
  manifest.generatedAt = new Date().toISOString();
  manifest.credits = [
    ...(manifest.credits || []).filter((c) => !c.startsWith('Mejora HD') && !c.startsWith('Estilo Pixel')),
    'Estilo Pixel 32×32 (paleta única, Scale2x y contorno interno) — Taberna Pixel',
  ];
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
  console.log(`✓ ${n + 1} texturas · paleta ${pal.length} colores · ${manifest.tileSize}px por tile`);
}

main();
