#!/usr/bin/env node
/**
 * Genera iconos PWA 192×192 y 512×512 pixel-art estilo taberna.
 * Se ejecuta una sola vez: `node scripts/gen-pwa-icons.mjs`
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'public');

// Paleta Taberna Pixel
const P = {
  ink: '#2B2033',
  wood: '#8A5B3B',
  woodDark: '#5C3A26',
  amber: '#E9A73C',
  paper: '#F3E9C6',
  bg: '#1b1523',
};

function hexToRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function fillRect(png, x, y, w, h, color) {
  const [r, g, b] = hexToRgb(color);
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      if (xx < 0 || xx >= png.width || yy < 0 || yy >= png.height) continue;
      const idx = (yy * png.width + xx) * 4;
      png.data[idx] = r;
      png.data[idx + 1] = g;
      png.data[idx + 2] = b;
      png.data[idx + 3] = 255;
    }
  }
}

function drawTavernIcon(size) {
  const png = new PNG({ width: size, height: size });
  const scale = size / 64;

  // Fondo
  fillRect(png, 0, 0, size, size, P.bg);

  // Techo (triángulo aproximado)
  const roofH = Math.round(16 * scale);
  const roofW = Math.round(48 * scale);
  const roofX = Math.round((64 - 48) / 2 * scale);
  const roofY = Math.round(8 * scale);
  for (let y = 0; y < roofH; y++) {
    const w = Math.round((y + 1) * (roofW / roofH));
    const x = Math.round((size - w) / 2);
    fillRect(png, x, roofY + y, w, 1, P.woodDark);
  }

  // Cuerpo
  const bodyY = roofY + roofH;
  const bodyH = Math.round(28 * scale);
  fillRect(png, roofX + 2 * scale, bodyY, roofW - 4 * scale, bodyH, P.wood);

  // Puerta
  const doorW = Math.round(12 * scale);
  const doorH = Math.round(20 * scale);
  const doorX = Math.round((64 - 12) / 2 * scale);
  fillRect(png, doorX, bodyY + bodyH - doorH, doorW, doorH, P.ink);
  fillRect(png, doorX + 2 * scale, bodyY + bodyH - doorH + 2 * scale, doorW - 4 * scale, doorH - 2 * scale, P.woodDark);

  // Ventana
  const winW = Math.round(10 * scale);
  const winH = Math.round(10 * scale);
  const winX = roofX + 6 * scale;
  const winY = bodyY + 6 * scale;
  fillRect(png, winX, winY, winW, winH, P.amber);
  fillRect(png, winX + winW / 2 - scale / 2, winY, scale, winH, P.ink);
  fillRect(png, winX, winY + winH / 2 - scale / 2, winW, scale, P.ink);

  // Chimenea
  const chimW = Math.round(6 * scale);
  const chimH = Math.round(10 * scale);
  const chimX = roofX + roofW - 12 * scale;
  const chimY = roofY - chimH;
  fillRect(png, chimX, chimY, chimW, chimH, P.woodDark);

  return png;
}

for (const size of [192, 512]) {
  const png = drawTavernIcon(size);
  const filename = size === 192 ? 'pwa-192x192.png' : 'pwa-512x512.png';
  fs.writeFileSync(path.join(OUT, filename), PNG.sync.write(png));
  console.log(`✓ Generado ${filename}`);
}

console.log('Listo. Ejecuta `npm run build` para incluir los iconos en dist/.');