import { TILE_UNITS } from '../../shared/constants.js';
import { sampleContinent } from './continentMap.js';

export const CHUNK_TILES = 16;
export const CHUNK_PX = CHUNK_TILES * TILE_UNITS;

export class WorldChunkCache {
  constructor(assets, worldW, worldH) {
    this.assets = assets;
    this.worldW = worldW;
    this.worldH = worldH;
    this.cache = new Map();
    this.maxChunks = 110;
  }

  isRoad(wx, wy) { return sampleContinent(wx, wy).onRoad; }
  isWater(wx, wy) { return sampleContinent(wx, wy).isWater; }
  isBlockedTerrain(wx, wy) {
    const s = sampleContinent(wx, wy);
    return s.isWater || s.isCliff;
  }

  getChunk(cx, cy) {
    const key = `${cx},${cy}`;
    if (this.cache.has(key)) {
      const v = this.cache.get(key);
      this.cache.delete(key);
      this.cache.set(key, v);
      return v;
    }
    const c = document.createElement('canvas');
    c.width = CHUNK_PX;
    c.height = CHUNK_PX;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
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
        const wx = cx * CHUNK_PX + tx * TILE_UNITS + 8;
        const wy = cy * CHUNK_PX + ty * TILE_UNITS + 8;
        const dx = tx * TILE_UNITS, dy = ty * TILE_UNITS;
        const cell = sampleContinent(wx, wy);
        const h = Math.abs(((cx * 16 + tx) * 73856093) ^ ((cy * 16 + ty) * 19349663));

        if (cell.isBridge) {
          ctx.fillStyle = cell.zone.id === 'ruinas' || cell.zone.id === 'celestial' ? '#8c8896' : '#7a4b2a';
          ctx.fillRect(dx, dy, TILE_UNITS, TILE_UNITS);
          ctx.fillStyle = cell.zone.id === 'ruinas' ? '#b0acb8' : '#a36b3e';
          ctx.fillRect(dx + 1, dy + 2, TILE_UNITS - 2, 5);
          ctx.fillRect(dx + 1, dy + 9, TILE_UNITS - 2, 5);
          ctx.fillStyle = '#3b2416';
          ctx.fillRect(dx, dy, TILE_UNITS, 2);
          ctx.fillRect(dx, dy + TILE_UNITS - 2, TILE_UNITS, 2);
          continue;
        }

        if (cell.isWater) {
          if (cell.isOcean) {
            ctx.fillStyle = cell.elevation < 0.14 ? '#1b4f72' : '#2874a6';
            ctx.fillRect(dx, dy, TILE_UNITS, TILE_UNITS);
            if (cell.elevation > 0.20 && (tx + ty) % 2 === 0) {
              ctx.fillStyle = 'rgba(214, 242, 255, 0.35)';
              ctx.fillRect(dx + 2, dy + 7, 10, 2);
            }
          } else {
            ctx.fillStyle = cell.zone.id === 'volcan' ? '#e84a1a' : cell.zone.id === 'cienaga' ? '#2d4c2b' : cell.zone.id === 'abismo' ? '#3d1e4d' : '#2e86ab';
            ctx.fillRect(dx, dy, TILE_UNITS, TILE_UNITS);
            if ((h % 5) === 0) {
              ctx.fillStyle = cell.zone.id === 'volcan' ? '#ffd45e' : 'rgba(255,255,255,0.24)';
              ctx.fillRect(dx + 4, dy + 6, 7, 2);
            }
          }
          continue;
        }

        if (cell.elevation < 0.275 && !cell.onRoad) {
          ctx.fillStyle = cell.zone.id === 'tundra' ? '#cfe6f2' : cell.zone.id === 'volcan' ? '#4a3a38' : '#d8c28a';
          ctx.fillRect(dx, dy, TILE_UNITS, TILE_UNITS);
          continue;
        }

        if (cell.isCliff) {
          ctx.fillStyle = cell.zone.id === 'tundra' ? '#7fa4b8' : cell.zone.id === 'volcan' ? '#3b2422' : '#585260';
          ctx.fillRect(dx, dy, TILE_UNITS, TILE_UNITS);
          ctx.fillStyle = 'rgba(255,255,255,0.16)';
          ctx.fillRect(dx, dy, TILE_UNITS, 4);
          ctx.fillStyle = 'rgba(12,10,18,0.45)';
          ctx.fillRect(dx, dy + TILE_UNITS - 4, TILE_UNITS, 4);
          continue;
        }

        let list = tiles.grass || Array.of();
        if (cell.zone.id === 'bosque') list = tiles.autumn || list;
        else if (cell.zone.id === 'ruinas') list = tiles.ruin || list;
        else if (cell.zone.id === 'tundra') list = tiles.ice || list;
        else if (cell.zone.id === 'abismo' || cell.zone.id === 'volcan') list = tiles.abyss || list;

        if (cell.onRoad && paths.length) {
          const pImg = this.assets.img(paths.at(h % paths.length));
          if (pImg) { ctx.drawImage(pImg, 0, 0, pImg.width, pImg.height, dx, dy, TILE_UNITS, TILE_UNITS); continue; }
        }

        const k = ((h >>> 3) % 20) < 15 || list.length < 2 ? 0 : 1 + (h % (list.length - 1));
        const img = this.assets.img(list.at(k));
        if (img) ctx.drawImage(img, 0, 0, img.width, img.height, dx, dy, TILE_UNITS, TILE_UNITS);
        else { ctx.fillStyle = cell.zone.color; ctx.fillRect(dx, dy, TILE_UNITS, TILE_UNITS); }

        if (cell.zone.id === 'cienaga') { ctx.fillStyle = 'rgba(24,58,28,0.32)'; ctx.fillRect(dx, dy, TILE_UNITS, TILE_UNITS); }
        else if (cell.zone.id === 'volcan') { ctx.fillStyle = 'rgba(165,32,18,0.36)'; ctx.fillRect(dx, dy, TILE_UNITS, TILE_UNITS); }
        else if (cell.zone.id === 'celestial') { ctx.fillStyle = 'rgba(255,244,205,0.42)'; ctx.fillRect(dx, dy, TILE_UNITS, TILE_UNITS); }

        if ((h % 17) === 0) {
          ctx.fillStyle = cell.zone.id === 'pradera' ? '#ffd45e' : cell.zone.id === 'bosque' ? '#e2843c' : cell.zone.id === 'tundra' ? '#ffffff' : cell.zone.id === 'volcan' ? '#ff6a3a' : cell.zone.id === 'celestial' ? '#fff8d8' : '#a86fc8';
          ctx.fillRect(dx + (h % 10) + 2, dy + ((h >> 4) % 10) + 2, 2, 2);
        }
      }
    }
  }
}
