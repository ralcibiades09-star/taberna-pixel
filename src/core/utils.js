export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
export const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
export const dist2 = (x1, y1, x2, y2) => (x2 - x1) ** 2 + (y2 - y1) ** 2;
export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const chance = (p) => Math.random() < p;
export const pad2 = (n) => String(n).padStart(2, '0');

export function hashInt(n) {
  let x = n | 0;
  x = ((x >> 16) ^ x) * 0x45d9f3b;
  x = ((x >> 16) ^ x) * 0x45d9f3b;
  x = (x >> 16) ^ x;
  return x >>> 0;
}

export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function escapeHTML(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function formatCoins(n) {
  return new Intl.NumberFormat('es-MX').format(Math.max(0, Math.floor(n)));
}

export function beepText(n) {
  return n === 1 ? '1 jugador' : `${n} jugadores`;
}

export function now() {
  return Date.now();
}

export function debounce(fn, ms) {
  let t = null;
  return (...args) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export function makeId(len = 8) {
  return Math.random().toString(36).slice(2, 2 + len);
}

export function cssUrl(path) {
  return path.startsWith('http') || path.startsWith('/') || path.startsWith('.') ? path : `/assets/${path}`;
}

export function zoneName(zone) {
  return zone === 'tavern' ? 'La Taberna Central' : zone === 'cabin' ? 'Tu cabaña' : 'Mi Mundito';
}

export function petXpNeeded(level) {
  return 45 + (level - 1) * 35;
}

export function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `hace ${s}s`;
  const m = Math.floor(s / 60);
  return `hace ${m}m`;
}

export function drawPixelShadow(ctx, x, y, w = 16, h = 5, alpha = 0.24) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#1a1320';
  const rows = [
    [3, 0], [1, 1], [0, 2], [0, 3], [1, 4], [3, 5],
  ];
  ctx.fillRect(x - w / 2 + rows[1][0], y - 2, w - 2, 2);
  ctx.fillRect(x - w / 2, y - 1, w, h - 2);
  ctx.fillRect(x - w / 2 + 2, y + h - 3, w - 4, 2);
  ctx.restore();
}
