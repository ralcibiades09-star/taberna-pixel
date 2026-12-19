import { TILE_UNITS } from '../../shared/constants.js';
import { zoneAt } from '../../shared/rpg.js';

export const CHUNK_TILES = 16;
export const CHUNK_PX = CHUNK_TILES * TILE_UNITS;

function hash2d(x, y, seed = 1337) {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class WorldChunkCache {
  constructor(assets, worldW, worldH) {
    this.assets = assets;
    this.worldW = worldW;
    this.worldH = worldH;
    this.cache = new Map();
    this.maxChunks = 96;
    this.roads = Array.of(
      Array.of(Array.of(1120, 5600), Array.of(1120, 4680), Array.of(1120, 3840), Array.of(1120, 3000), Array.of(1440, 1792), Array.of(1440, 560)),
      Array.of(Array.of(1120, 4680), Array.of(2480, 4320), Array.of(2880, 4680), Array.of(4680, 4220), Array.of(5440, 4480), Array.of(7180, 4120)),
      Array.of(Array.of(1440, 1100), Array.of(2560, 1020), Array.of(3780, 760), Array.of(4608, 1480), Array.of(5720, 680)),
      Array.of(Array.of(7120, 4120), Array.of(7120, 2560), Array.of(7420, 540))
    );
  }

  isRoad(wx, wy) {
    for (const poly of this.roads) {
      for (let i = 0; i < poly.length - 1; i++) {
        const x1 = poly.at(i).at(0), y1 = poly.at(i).at(1);
        const x2 = poly.at(i + 1).at(0), y2 = poly.at(i + 1).at(1);
        const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((wx - x1) * dx + (wy - y1) * dy) / len2));
        if (Math.hypot(wx - (x1 + t * dx), wy - (y1 + t * dy)) < 34) return true;
      }
    }
    return false;
  }

  isWater(wx, wy) {
    if (this.isRoad(wx, wy)) return false;
    if (Math.abs(wx - (2820 + Math.sin(wy * 0.0022) * 140)) < 42 && wy > 1800) return true;
    if (Math.hypot(wx - 760, wy - 4860) < 135) return true;
    if (wx > 5500 && wy > 2700 && hash2d(Math.floor(wx / 96), Math.floor(wy / 96), 77) < 0.22) return true;
    return false;
  }

  blendedZoneAt(wx, wy) {
    const n1 = (hash2d(Math.floor(wx / 64), Math.floor(wy / 64), 11) - 0.5) * 180;
    const n2 = (hash2d(Math.floor(wx / 64), Math.floor(wy / 64), 29) - 0.5) * 180;
    return zoneAt(Math.max(0, Math.min(this.worldW - 1, wx + n1)), Math.max(0, Math.min(this.worldH - 1, wy + n2)));
  }

  getChunk(cx, cy) {
    const key = `${cx},${cy}`;
    if (this.cache.has(key)) { const v = this.cache.get(key); this.cache.delete(key); this.cache.set(key, v); return v; }
    const c = document.createElement('canvas'); c.width = CHUNK_PX; c.height = CHUNK_PX;
    const ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = false;
    this.paintChunk(ctx, cx, cy);
    if (this.cache.size >= this.maxChunks) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, c);
    return c;
  }

  paintChunk(ctx, cx, cy) {
    const tiles = this.assets.manifest?.rpg?.tiles || {};
    const paths = tiles.path || Array.of();
    for (let ty = 0; ty < CHUNK_TILES; ty++) {
      for (let tx = 0; tx < CHUNK_TILES; tx++) {
        const wx = cx * CHUNK_PX + tx * TILE_UNITS + 8, wy = cy * CHUNK_PX + ty * TILE_UNITS + 8;
        const dx = tx * TILE_UNITS, dy = ty * TILE_UNITS;
        if (this.isWater(wx, wy)) {
          const z = zoneAt(wx, wy);
          ctx.fillStyle = z.id === 'volcan' ? '#e84a1a' : z.id === 'cienaga' ? '#2e4a2b' : z.id === 'abismo' ? '#3b1c4a' : '#2f7fa3';
          ctx.fillRect(dx, dy, TILE_UNITS, TILE_UNITS);
          continue;
        }
        const zone = this.blendedZoneAt(wx, wy);
        let list = tiles.grass || Array.of();
        if (zone.id === 'bosque') list = tiles.autumn || list;
        else if (zone.id === 'ruinas') list = tiles.ruin || list;
        else if (zone.id === 'tundra') list = tiles.ice || list;
        else if (zone.id === 'abismo' || zone.id === 'volcan') list = tiles.abyss || list;
        const h = Math.abs(((cx * 16 + tx) * 73856093) ^ ((cy * 16 + ty) * 19349663) ^ (zone.zone * 83492791));
        if (this.isRoad(wx, wy) && paths.length) {
          const pImg = this.assets.img(paths.at(h % paths.length));
          if (pImg) { ctx.drawImage(pImg, 0, 0, pImg.width, pImg.height, dx, dy, TILE_UNITS, TILE_UNITS); continue; }
        }
        const k = ((h >>> 3) % 20) < 16 || list.length < 2 ? 0 : 1 + (h % (list.length - 1));
        const img = this.assets.img(list.at(k));
        if (img) ctx.drawImage(img, 0, 0, img.width, img.height, dx, dy, TILE_UNITS, TILE_UNITS);
        else { ctx.fillStyle = zone.color; ctx.fillRect(dx, dy, TILE_UNITS, TILE_UNITS); }
        if (zone.id === 'cienaga') { ctx.fillStyle = 'rgba(25,58,28,0.28)'; ctx.fillRect(dx, dy, TILE_UNITS, TILE_UNITS); }
        else if (zone.id === 'volcan') { ctx.fillStyle = 'rgba(155,32,18,0.34)'; ctx.fillRect(dx, dy, TILE_UNITS, TILE_UNITS); }
        else if (zone.id === 'celestial') { ctx.fillStyle = 'rgba(255,244,205,0.38)'; ctx.fillRect(dx, dy, TILE_UNITS, TILE_UNITS); }
      }
    }
  }
}
