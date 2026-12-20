import fs from 'fs';
import zlib from 'zlib';

const crc = b => { let c = -1; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); } return (c ^ -1) >>> 0; };
const makePng = (w, h, rgba) => {
  const chk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const tp = Buffer.from(t), cr = Buffer.alloc(4); cr.writeUInt32BE(crc(Buffer.concat([tp, d]))); return Buffer.concat([l, tp, d, cr]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w); ih.writeUInt32BE(h, 4); ih.writeUInt8(8, 8); ih.writeUInt8(6, 9);
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chk('IHDR', ih), chk('IDAT', zlib.deflateSync(raw)), chk('IEND', Buffer.alloc(0))]);
};

function readPng(file) {
  const b = fs.readFileSync(file);
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), colorType = b[25];
  const idats = [];
  for (let p = 8; p < b.length; ) {
    const len = b.readUInt32BE(p), type = b.toString('ascii', p + 4, p + 8);
    if (type === 'IDAT') idats.push(b.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idats));
  const bpp = colorType === 6 ? 4 : 3, stride = w * bpp + 1;
  const rgba = Buffer.alloc(w * h * 4), recon = Buffer.alloc(w * h * bpp);
  const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
  for (let y = 0; y < h; y++) {
    const f = raw[y * stride];
    for (let x = 0; x < w * bpp; x++) {
      const val = raw[y * stride + 1 + x];
      const a = x >= bpp ? recon[y * w * bpp + x - bpp] : 0;
      const up = y > 0 ? recon[(y - 1) * w * bpp + x] : 0;
      const ul = y > 0 && x >= bpp ? recon[(y - 1) * w * bpp + x - bpp] : 0;
      recon[y * w * bpp + x] = (f === 1 ? val + a : f === 2 ? val + up : f === 3 ? val + ((a + up) >> 1) : f === 4 ? val + paeth(a, up, ul) : val) & 255;
    }
    for (let x = 0; x < w; x++) {
      const si = (y * w + x) * bpp, di = (y * w + x) * 4;
      rgba[di] = recon[si]; rgba[di + 1] = recon[si + 1]; rgba[di + 2] = recon[si + 2];
      rgba[di + 3] = bpp === 4 ? recon[si + 3] : 255;
    }
  }
  return { w, h, rgba };
}

const home = process.env.HOME;
const srcPath = fs.existsSync(`${home}/Descargas/ia-animados.png`) ? `${home}/Descargas/ia-animados.png` : `${home}/Downloads/ia-animados.png`;
if (!fs.existsSync(srcPath)) { console.error('Guarda primero ia-animados.png en Descargas'); process.exit(1); }

const img = readPng(srcPath);
for (let i = 0; i < img.rgba.length; i += 4) {
  const r = img.rgba[i], g = img.rgba[i + 1], b = img.rgba[i + 2];
  if (Math.hypot(r - 255, g, b - 255) < 120 || (r > 180 && b > 180 && g < 95)) {
    img.rgba[i + 3] = 0;
  } else if (r > 150 && b > 150 && g < 120) {
    img.rgba[i] = 16; img.rgba[i + 1] = 10; img.rgba[i + 2] = 22;
  }
}

// 14 personajes en cuadrícula 2 columnas de bloques (4 frames cada uno) x 7 filas
const BLOCKS = [
  { row: 0, colBlock: 0, targets: ['boss:bogWitch'] },
  { row: 0, colBlock: 1, targets: ['boss:magmaLord', 'enemy:lavaElemental'] },
  { row: 1, colBlock: 0, targets: ['boss:archon', 'enemy:cherub'] },
  { row: 1, colBlock: 1, targets: ['enemy:thornBeast'] },
  { row: 2, colBlock: 0, targets: ['enemy:mossWalker', 'enemy:cursedKnight'] },
  { row: 2, colBlock: 1, targets: ['enemy:shadowStalker'] },
  { row: 3, colBlock: 0, targets: ['enemy:frostWyrm'] },
  { row: 3, colBlock: 1, targets: ['enemy:blizzardSpirit', 'enemy:willowWisp'] },
  { row: 4, colBlock: 0, targets: ['enemy:voidWalker'] },
  { row: 4, colBlock: 1, targets: ['enemy:abyssMaw', 'enemy:bogSlime'] },
  { row: 5, colBlock: 0, targets: ['enemy:soulHarvester'] },
  { row: 5, colBlock: 1, targets: ['enemy:rotWorm'] },
  { row: 6, colBlock: 0, targets: ['enemy:ashGolem'] },
  { row: 6, colBlock: 1, targets: ['enemy:emberBat', 'enemy:mosquitoSwarm'] },
  { row: 7, colBlock: 0, targets: ['enemy:pyroclast'] },
  { row: 7, colBlock: 1, targets: ['enemy:lightSentinel', 'enemy:starGuardian', 'enemy:hallowKnight'] },
];

const cellW = img.w / 8, cellH = img.h / 8;
const m = JSON.parse(fs.readFileSync('public/assets/rpg/manifest.json', 'utf8'));
let saved = 0;

for (const blk of BLOCKS) {
  const frames64 = [];
  for (let f = 0; f < 4; f++) {
    const col = blk.colBlock * 4 + f;
    const x0 = Math.floor(col * cellW), y0 = Math.floor(blk.row * cellH);
    const x1 = Math.floor((col + 1) * cellW), y1 = Math.floor((blk.row + 1) * cellH);
    let minX = x1, maxX = x0, minY = y1, maxY = y0;
    for (let y = y0 + 2; y < y1 - 2; y++) for (let x = x0 + 2; x < x1 - 2; x++) {
      if (img.rgba[(y * img.w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    const cw = Math.max(1, maxX - minX + 1), ch = Math.max(1, maxY - minY + 1);
    const scale = Math.min(58 / cw, 54 / ch);
    const dw = Math.max(1, Math.round(cw * scale)), dh = Math.max(1, Math.round(ch * scale));
    const fb = Buffer.alloc(64 * 64 * 4);
    const ox = Math.floor((64 - dw) / 2), oy = 62 - dh;
    for (let dy = 0; dy < dh; dy++) for (let dx = 0; dx < dw; dx++) {
      const sx = minX + Math.min(cw - 1, Math.floor(dx / scale));
      const sy = minY + Math.min(ch - 1, Math.floor(dy / scale));
      const si = (sy * img.w + sx) * 4, di = ((oy + dy) * 64 + (ox + dx)) * 4;
      fb[di] = img.rgba[si]; fb[di + 1] = img.rgba[si + 1]; fb[di + 2] = img.rgba[si + 2]; fb[di + 3] = img.rgba[si + 3];
    }
    frames64.push(fb);
  }

  for (const t of blk.targets) {
    const [kind, id] = t.split(':');
    const metaObj = (kind === 'boss' ? m.bosses : m.enemies).find(x => x.id === id);
    if (!metaObj) continue;

    // Asignar los 4 frames reales de la IA a cada animación
    const seqs = { idle: Array.of(0, 1, 0, 3), walk: Array.of(1, 0, 3, 0), attack: Array.of(0, 2, 2, 3), death: Array.of(3, 3, 3, 3) };
    for (const [anim, order] of Object.entries(seqs)) {
      const sheet = Buffer.alloc(256 * 64 * 4);
      order.forEach((srcIdx, f) => {
        const src = frames64[srcIdx];
        const aMult = anim === 'death' ? Math.max(0.2, 1 - f * 0.25) : 1;
        const dropY = anim === 'death' ? f * 4 : 0;
        for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
          const si = (y * 64 + x) * 4;
          if (!src[si + 3]) continue;
          const ty = Math.min(63, y + dropY);
          const di = (ty * 256 + f * 64 + x) * 4;
          sheet[di] = src[si]; sheet[di + 1] = src[si + 1]; sheet[di + 2] = src[si + 2];
          sheet[di + 3] = Math.round(src[si + 3] * aMult);
        }
      });
      metaObj.animations[anim].frames = 4;
      metaObj.animations[anim].frameW = 64;
      metaObj.animations[anim].frameH = 64;
      fs.writeFileSync('public/assets/' + metaObj.animations[anim].sheet, makePng(256, 64, sheet));
      saved++;
    }
  }
}

fs.writeFileSync('public/assets/rpg/manifest.json', JSON.stringify(m, null, 2));
console.log('¡56 poses animadas importadas con éxito! Hojas guardadas:', saved);
