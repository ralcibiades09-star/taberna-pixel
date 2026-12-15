import { clamp, dist } from '../core/utils.js';
import { TEX_SCALE } from '../shared/constants.js';

export function animFrame(t, fps = 8) {
  return Math.floor(t * fps) % 4;
}

export function pixelShadow(ctx, x, y, w = 16, alpha = 0.26) {
  ctx.save();
  const x0 = Math.round(x - w / 2);
  const yy = Math.round(y);
  // Sombra suave en capas: contacto + penumbra + halo muy tenue.
  ctx.globalAlpha = alpha * 0.22;
  ctx.fillStyle = '#140d19';
  ctx.fillRect(x0, yy + 2, Math.max(1, w), 2);
  ctx.fillRect(x0 + 2, yy + 1, Math.max(1, w - 4), 2);
  ctx.globalAlpha = alpha * 0.58;
  ctx.fillRect(x0 + 2, yy + 1, Math.max(1, w - 4), 1);
  ctx.fillRect(x0 + 4, yy + 2, Math.max(1, w - 8), 1);
  ctx.globalAlpha = alpha;
  ctx.fillRect(x0 + 4, yy, Math.max(1, w - 8), 1);
  ctx.fillRect(x0 + 6, yy + 1, Math.max(1, w - 12), 1);
  ctx.restore();
}

const glowCache = new Map();
function glowSprite(color) {
  let c = glowCache.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, `rgba(${color},1)`);
  grad.addColorStop(0.38, `rgba(${color},0.42)`);
  grad.addColorStop(0.72, `rgba(${color},0.1)`);
  grad.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  // Posteriza el degradado en 5 bandas: el brillo pasa a ser píxel duro, sin blur.
  const px = g.getImageData(0, 0, 64, 64);
  for (let i = 3; i < px.data.length; i += 4) px.data[i] = Math.round((px.data[i] / 255) * 4) * 63.75;
  g.putImageData(px, 0, 0);
  glowCache.set(color, c);
  return c;
}

const crispCache = new Map();
/**
 * Dibuja una forma vectorial como píxel duro (2 px por unidad de mundo, sin
 * antialiasing). `box` = { w, h, ox, oy } en unidades; el origen local (0,0)
 * cae en (ox, oy). `alpha` se aplica al compositar, no a la forma.
 * Con `key` el resultado se cachea (formas estáticas).
 */
export function crisp(ctx, box, alpha, draw, key = null) {
  const S = 2;
  let c = key ? crispCache.get(key) : null;
  if (!c) {
    const sk = `scratch-${box.w}x${box.h}`;
    c = key ? null : crispCache.get(sk);
    if (!c) {
      c = document.createElement('canvas');
      c.width = box.w * S;
      c.height = box.h * S;
      if (!key) crispCache.set(sk, c);
    }
    const g = c.getContext('2d', { willReadFrequently: true });
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    g.setTransform(S, 0, 0, S, box.ox * S, box.oy * S);
    draw(g);
    const d = g.getImageData(0, 0, c.width, c.height);
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = d.data[i] >= 110 ? 255 : 0;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.putImageData(d, 0, 0);
    if (key) crispCache.set(key, c);
  }
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(c, -box.ox, -box.oy, box.w, box.h);
  ctx.restore();
}

export function drawGlow(ctx, x, y, radius, color = '255,196,100', alpha = 0.16, t = 0) {
  const pulse = 0.84 + 0.16 * Math.sin(t * 3.4 + x * 0.07 + y * 0.05);
  const sprite = glowSprite(color);
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha * 1.7 * pulse);
  ctx.drawImage(sprite, Math.round(x - radius), Math.round(y - radius), Math.round(radius * 2), Math.round(radius * 2));
  ctx.restore();
}

export function drawCharacter(ctx, assets, def, x, y, direction = 'down', frame = 0, opts = {}) {
  const img = assets.img(def.sheet);
  if (!img) return;
  const row = def.walk[direction] ?? def.walk.down ?? 0;
  const col = opts.moving ? frame % 4 : (opts.idleFrame ?? 0) % 4;
  const tex = def.texScale ?? TEX_SCALE;
  const fw = def.frameW;
  const fh = def.frameH;
  const sx = col * fw * tex;
  const sy = row * fh * tex;
  const sw = fw * tex;
  const sh = fh * tex;
  const feet = def.feet ?? fh - 2;
  const scale = opts.scale ?? 1;
  const isVert = direction === "up" || direction === "down";
  const stepPhase = opts.moving ? (frame % 4) : 0;
  // Zancada vertical y balanceo lateral marcado al subir y bajar para que cada paso se note claro
  const vertStep = (opts.moving && isVert) ? (stepPhase === 1 || stepPhase === 3 ? -2.2 : 0) : 0;
  const stepSway = (opts.moving && isVert) ? (stepPhase === 1 ? -1.4 : stepPhase === 3 ? 1.4 : 0) : 0;
  const tilt = (opts.moving && isVert) ? (stepPhase === 1 ? -0.065 : stepPhase === 3 ? 0.065 : 0) : 0;
  const bob = (opts.bob ?? 0) + vertStep;
  const dx = Math.round(x - (fw * scale) / 2 + stepSway);
  const dy = Math.round(y - feet * scale + bob);
  pixelShadow(ctx, x, y, (opts.shadowW ?? 18) * scale, opts.shadowAlpha ?? 0.24);
  ctx.save();
  if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
  if (tilt !== 0) {
    ctx.translate(Math.round(x), Math.round(y));
    ctx.rotate(tilt);
    ctx.drawImage(img, sx, sy, sw, sh, Math.round(-(fw * scale) / 2 + stepSway), Math.round(-feet * scale + bob), fw * scale, fh * scale);
  } else {
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, fw * scale, fh * scale);
  }
  ctx.restore();
}

export function drawPet(ctx, assets, def, x, y, direction = 'down', frame = 0, opts = {}) {
  const img = assets.img(def.sheet);
  if (!img) return;
  const row = def.rowsMap?.[direction] ?? 0;
  const col = (def.id === "bunny-white") ? (frame % 4) : (opts.moving ? (frame % 4) : (4 + (frame % 4)));
  const tex = def.texScale ?? TEX_SCALE;
  const fw = def.frameW;
  const fh = def.frameH;
  const sx = col * fw * tex;
  const sy = row * fh * tex;
  const feet = def.feet ?? fh - 2;
  const scale = def.scale ?? 1;
  const bob = opts.bob ?? 0;
  const extra = opts.scale ?? 1;
  const dw = fw * scale * extra;
  const dh = fh * scale * extra;
  const dx = Math.round(x - dw / 2);
  const dy = Math.round(y - feet * scale * extra + bob);
  pixelShadow(ctx, x, y, (opts.shadowW ?? Math.max(10, fw * 0.65)) * extra, opts.shadowAlpha ?? 0.22);
  ctx.save();
  if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
  if (opts.flip) {
    ctx.translate(Math.round(x), 0);
    ctx.scale(-1, 1);
    ctx.drawImage(img, sx, sy, fw * tex, fh * tex, Math.round(-dw / 2), dy, dw, dh);
  } else {
    ctx.drawImage(img, sx, sy, fw * tex, fh * tex, dx, dy, dw, dh);
  }
  ctx.restore();
}

export function drawCritter(ctx, assets, def, x, y, opts = {}) {
  const img = assets.img(def.sprite);
  if (!img) return;
  const tex = def.texScale ?? TEX_SCALE;
  const w = (img.width / tex) * (def.scale ?? 1) * (opts.scale ?? 1);
  const h = (img.height / tex) * (def.scale ?? 1) * (opts.scale ?? 1);
  const bob = opts.bob ?? 0;
  pixelShadow(ctx, x, y, Math.max(10, w * 0.7), 0.18);
  ctx.save();
  if (opts.flip) {
    ctx.translate(Math.round(x), 0);
    ctx.scale(-1, 1);
    ctx.drawImage(img, Math.round(-w / 2), Math.round(y - h + bob), w, h);
  } else {
    ctx.drawImage(img, Math.round(x - w / 2), Math.round(y - h + bob), w, h);
  }
  ctx.restore();
}

export function drawSprite(ctx, img, x, y, opts = {}) {
  if (!img) return;
  const scale = opts.scale ?? 1;
  const tex = opts.texScale ?? TEX_SCALE;
  const w = (img.width / tex) * scale;
  const h = (img.height / tex) * scale;
  const dx = Math.round(x - w / 2);
  const dy = Math.round(opts.centerY ? y - h / 2 : y - h);
  if (opts.shadow) pixelShadow(ctx, x, y, opts.shadowW ?? w * 0.7, opts.shadowAlpha ?? 0.22);
  ctx.save();
  if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
  if (opts.flip) {
    ctx.translate(Math.round(x), 0);
    ctx.scale(-1, 1);
    ctx.drawImage(img, Math.round(-w / 2), dy, w, h);
  } else {
    ctx.drawImage(img, dx, dy, w, h);
  }
  ctx.restore();
}

export function nameTag(ctx, text, x, y, color = '#f3e9c6', bounds = null) {
  const label = String(text || '').slice(0, 18);
  if (!label) return;
  ctx.save();
  ctx.font = '7px "Jersey 10", "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = Math.ceil(ctx.measureText(label).width) + 8;
  let bx = Math.round(x - w / 2);
  if (bounds) bx = Math.max(bounds.minX, Math.min(bounds.maxX - w, bx));
  const by = Math.round(y - 9);
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = '#1b1424';
  ctx.fillRect(bx, by, w, 8);
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.fillText(label, Math.round(bx + w / 2), by + 4.5);
  ctx.restore();
}

export function speechBubble(ctx, text, x, y, maxChars = 26, bounds = null) {
  const clean = String(text || '').trim().slice(0, 80);
  if (!clean) return;
  ctx.save();
  ctx.font = '6px "Jersey 10", "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const words = clean.split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > 3) {
    lines.length = 3;
    lines[2] = `${lines[2].slice(0, maxChars - 1)}…`;
  }
  const widths = lines.map((l) => ctx.measureText(l).width);
  const w = Math.max(18, Math.ceil(Math.max(...widths)) + 10);
  const h = 8 + lines.length * 7;
  let bx = Math.round(clamp(x - w / 2, 2, 9999));
  if (bounds) bx = Math.max(bounds.minX, Math.min(bounds.maxX - w, bx));
  const tailX = Math.round(clamp(x, bx + 3, bx + w - 3));
  const by = Math.round(y - h - 6);
  ctx.globalAlpha = 0.96;
  ctx.fillStyle = '#f3e9c6';
  ctx.fillRect(bx, by, w, h);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#2b2033';
  ctx.lineWidth = 1;
  ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, h - 1);
  ctx.fillStyle = '#3b2c33';
  lines.forEach((l, i) => ctx.fillText(l, bx + w / 2, by + 5 + i * 7));
  // colita
  ctx.fillStyle = '#f3e9c6';
  ctx.fillRect(tailX - 2, by + h, 4, 2);
  ctx.fillRect(tailX - 1, by + h + 2, 2, 1);
  ctx.restore();
}

export function interactionSpark(ctx, x, y, t, color = '#f2ce6b') {
  const n = 4;
  for (let i = 0; i < n; i++) {
    const a = (t * 1.6 + (i / n) * Math.PI * 2);
    const r = 8 + Math.sin(t * 3 + i) * 2;
    const px = Math.round(x + Math.cos(a) * r);
    const py = Math.round(y - 14 + Math.sin(a) * r * 0.55);
    ctx.save();
    ctx.globalAlpha = 0.55 + Math.sin(t * 5 + i) * 0.3;
    ctx.fillStyle = color;
    ctx.fillRect(px, py, 1, 1);
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ */
/* Emotes y corona (pixel art dibujado, sin assets externos)            */
/* ------------------------------------------------------------------ */
export const EMOTES = [
  { id: 'heart', name: 'Corazón' },
  { id: 'laugh', name: 'Risa' },
  { id: 'fire', name: 'Fuego' },
  { id: 'crown', name: 'Corona' },
  { id: 'surprise', name: 'Sorpresa' },
  { id: 'music', name: 'Música' },
];

function pxRect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

/** Emote en una placa pixelada. x,y son el centro de la placa. */
export function drawEmote(ctx, id, x, y, scale = 1, alpha = 1, t = 0) {
  const s = scale;
  const cx = Math.round(x);
  const cy = Math.round(y);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = false;
  // placa con marco dorado y esquinas recortadas
  pxRect(ctx, cx - 8 * s, cy - 6 * s, 16 * s, 12 * s, '#1b1119');
  pxRect(ctx, cx - 7 * s, cy - 8 * s, 14 * s, 2 * s, '#1b1119');
  pxRect(ctx, cx - 7 * s, cy + 6 * s, 14 * s, 2 * s, '#1b1119');
  pxRect(ctx, cx - 9 * s, cy - 5 * s, 2 * s, 10 * s, '#1b1119');
  pxRect(ctx, cx + 7 * s, cy - 5 * s, 2 * s, 10 * s, '#1b1119');
  pxRect(ctx, cx - 7 * s, cy - 7 * s, 14 * s, 1 * s, '#e6bd63');
  pxRect(ctx, cx - 7 * s, cy + 6 * s, 14 * s, 1 * s, '#8f6421');
  pxRect(ctx, cx - 8 * s, cy - 6 * s, 1 * s, 12 * s, '#e6bd63');
  pxRect(ctx, cx + 7 * s, cy - 6 * s, 1 * s, 12 * s, '#8f6421');
  // colita de la placa
  pxRect(ctx, cx - 1 * s, cy + 8 * s, 3 * s, 2 * s, '#1b1119');
  pxRect(ctx, cx, cy + 10 * s, 1 * s, 1 * s, '#1b1119');

  const P = (dx, dy, w, h, color) => pxRect(ctx, cx + dx * s, cy + dy * s, w * s, h * s, color);
  if (id === 'heart') {
    P(-4, -4, 3, 2, '#ff9fb0'); P(1, -4, 3, 2, '#ff9fb0');
    P(-5, -2, 10, 4, '#e4556f'); P(-4, 2, 8, 2, '#e4556f');
    P(-3, 4, 6, 1, '#c23350'); P(-2, 5, 4, 1, '#c23350'); P(0, 6, 1, 1, '#c23350');
    P(-4, -3, 2, 2, '#ffd4dc'); P(-3, -1, 1, 2, '#ffd4dc');
  } else if (id === 'laugh') {
    P(-4, -4, 8, 8, '#f2ce6b'); P(-5, -3, 10, 6, '#f2ce6b');
    P(-4, -4, 3, 2, '#ffe9a6');
    P(-3, -2, 1, 2, '#3b2430'); P(2, -2, 1, 2, '#3b2430');
    P(-3, 2, 6, 3, '#6d2030'); P(-2, 4, 4, 1, '#c15160');
    P(-3, 1, 6, 1, '#3b2430');
    P(-6, 1, 1, 2, '#7fbfb0'); P(5, 0, 1, 2, '#7fbfb0');
  } else if (id === 'fire') {
    P(-3, -6, 4, 4, '#e4556f'); P(0, -5, 3, 5, '#f08a3c');
    P(-5, -2, 9, 5, '#e9a73c'); P(-4, 2, 7, 3, '#f2ce6b');
    P(-3, -2, 3, 3, '#ff9f43'); P(-2, 1, 4, 3, '#ffe496');
    P(-1, 4, 2, 2, '#e4556f');
  } else if (id === 'crown') {
    P(-5, 1, 11, 4, '#e6bd63'); P(-5, 1, 11, 1, '#ffe9a6');
    P(-6, -3, 2, 5, '#f5d37a'); P(-2, -5, 2, 7, '#f5d37a'); P(2, -3, 2, 5, '#f5d37a'); P(5, -4, 2, 6, '#f5d37a');
    P(-4, 2, 2, 2, '#c15160'); P(0, 2, 2, 2, '#7fbfb0'); P(4, 2, 2, 2, '#c15160');
    P(-5, 5, 11, 1, '#8f6421');
    P(-6, -4, 1, 1, '#fff3c9'); P(5, -5, 1, 1, '#fff3c9');
  } else if (id === 'surprise') {
    P(-4, -4, 8, 8, '#f2ce6b'); P(-5, -3, 10, 6, '#f2ce6b');
    P(-4, -4, 3, 2, '#ffe9a6');
    P(-3, -2, 2, 2, '#3b2430'); P(1, -2, 2, 2, '#3b2430');
    P(-2, 2, 4, 3, '#3b2430'); P(-1, 3, 2, 1, '#6d2030');
    P(-1, -6, 3, 1, '#fff3c9');
  } else if (id === 'music') {
    P(-3, -5, 2, 10, '#f5d37a'); P(-1, -5, 6, 2, '#f5d37a'); P(4, -3, 2, 2, '#f5d37a');
    P(-5, 4, 4, 3, '#e6bd63'); P(2, 0, 4, 3, '#e6bd63');
    P(-4, 4, 1, 1, '#fff3c9'); P(3, 0, 1, 1, '#fff3c9');
  } else {
    P(-2, -5, 4, 10, '#e6bd63'); P(-5, -5, 10, 3, '#e6bd63');
  }
  // brillo animado
  if (t) {
    const shine = Math.sin(t * 5.2) > 0.78 ? 1 : 0;
    if (shine) P(5, -6, 1, 1, '#fff6d5');
  }
  ctx.restore();
}

/** Corona dorada pixelada sobre la cabeza del campeón. */
export function drawCrown(ctx, x, y, t = 0, scale = 1) {
  const s = scale;
  const bob = Math.round(Math.sin(t * 2.4 + x * 0.07) * 1.2);
  const cx = Math.round(x);
  const cy = Math.round(y) + bob;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  const glow = 0.14 + 0.06 * Math.sin(t * 3);
  ctx.globalAlpha = glow;
  ctx.fillStyle = '#ffd46a';
  ctx.fillRect(cx - 8 * s, cy - 1 * s, 16 * s, 7 * s);
  ctx.globalAlpha = 1;
  // cuerpo
  pxRect(ctx, cx - 6 * s, cy + 1 * s, 12 * s, 4 * s, '#e6bd63');
  pxRect(ctx, cx - 6 * s, cy + 1 * s, 12 * s, 1 * s, '#fff0b0');
  pxRect(ctx, cx - 6 * s, cy + 5 * s, 12 * s, 1 * s, '#8f6421');
  // picos
  pxRect(ctx, cx - 7 * s, cy - 4 * s, 2 * s, 5 * s, '#f5d37a');
  pxRect(ctx, cx - 3 * s, cy - 6 * s, 2 * s, 7 * s, '#f5d37a');
  pxRect(ctx, cx + 1 * s, cy - 6 * s, 2 * s, 7 * s, '#f5d37a');
  pxRect(ctx, cx + 5 * s, cy - 4 * s, 2 * s, 5 * s, '#f5d37a');
  // joyas
  pxRect(ctx, cx - 4 * s, cy + 2 * s, 2 * s, 2 * s, '#c15160');
  pxRect(ctx, cx - 1 * s, cy + 2 * s, 2 * s, 2 * s, '#7fbfb0');
  pxRect(ctx, cx + 2 * s, cy + 2 * s, 2 * s, 2 * s, '#c15160');
  // destellos
  const tw = Math.sin(t * 4 + x) > 0.6;
  if (tw) {
    pxRect(ctx, cx - 7 * s, cy - 5 * s, 1 * s, 1 * s, '#fff6d5');
    pxRect(ctx, cx + 6 * s, cy - 5 * s, 1 * s, 1 * s, '#fff6d5');
  }
  ctx.restore();
}

export function nearest(list, x, y, maxDist = 40) {
  let best = null;
  let bd = maxDist;
  for (const it of list) {
    const d = dist(x, y, it.x, it.y);
    if (d < bd) { bd = d; best = it; }
  }
  return best;
}
