/** Utilidades de terreno: pinta mapas en canvases fuera de pantalla.
 *  Los canvas se generan a 4× de resolución (tiles de 64 px) y se dibujan
 *  sobre la cuadrícula lógica de 16 unidades por tile.
 */
import { TILE_SIZE, TILE_UNITS, TEX_SCALE } from '../shared/constants.js';

export function makeCanvas(w, h, scale = 1) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w * scale));
  c.height = Math.max(1, Math.ceil(h * scale));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  if (scale !== 1) ctx.setTransform(scale, 0, 0, scale, 0, 0);
  return { canvas: c, ctx };
}

export function drawImageTile(ctx, img, sx, sy, dx, dy) {
  ctx.drawImage(img, sx, sy, TILE_SIZE, TILE_SIZE, dx, dy, TILE_UNITS, TILE_UNITS);
}

/**
 * Isla con borde de césped auto-tileado (3x3) sobre agua.
 * mask(x,y) -> true si la celda es tierra.
 */
export function buildIslandLand(assets, w, h, mask, pathTileAt, decorTileAt) {
  const { canvas, ctx } = makeCanvas(w, h, TEX_SCALE);
  const grass = assets.img('tiles/grass.png');
  const path0 = assets.img('tiles/path-0.png');
  const path1 = assets.img('tiles/path-1.png');
  const soil = assets.img('tiles/soil.png');
  const tw = Math.ceil(w / TILE_UNITS);
  const th = Math.ceil(h / TILE_UNITS);
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      if (!mask(tx, ty)) continue;
      const n = mask(tx, ty - 1);
      const s = mask(tx, ty + 1);
      const e = mask(tx + 1, ty);
      const wst = mask(tx - 1, ty);
      const col = !wst ? 0 : !e ? 2 : 1;
      const row = !n ? 0 : !s ? 2 : 1;
      if (grass) ctx.drawImage(grass, col * TILE_SIZE, row * TILE_SIZE, TILE_SIZE, TILE_SIZE, tx * TILE_UNITS, ty * TILE_UNITS, TILE_UNITS, TILE_UNITS);
    }
  }
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      if (!mask(tx, ty)) continue;
      const p = pathTileAt?.(tx, ty);
      if (p) {
        if (p === 'soil' && soil) ctx.drawImage(soil, 0, 0, TILE_SIZE, TILE_SIZE, tx * TILE_UNITS, ty * TILE_UNITS, TILE_UNITS, TILE_UNITS);
        else {
          const img = ((tx + ty) % 2 === 0) ? path0 : path1;
          if (img) ctx.drawImage(img, 0, 0, TILE_SIZE, TILE_SIZE, tx * TILE_UNITS, ty * TILE_UNITS, TILE_UNITS, TILE_UNITS);
        }
      }
      decorTileAt?.(ctx, tx, ty);
    }
  }
  return canvas;
}

/** Piso de interior con tablones, piedra y pared superior. */
export function buildRoomGround(assets, w, h, opts = {}) {
  const { canvas, ctx } = makeCanvas(w, h, TEX_SCALE);
  const wood = (assets.manifest.tiles.wood || []).map((p) => assets.img(p)).filter(Boolean);
  const stone = (assets.manifest.tiles.stone || []).map((p) => assets.img(p)).filter(Boolean);
  const tw = Math.ceil(w / TILE_UNITS);
  const th = Math.ceil(h / TILE_UNITS);
  const wallTiles = Math.max(2, opts.wallTiles ?? 3);
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      const x = tx * TILE_UNITS, y = ty * TILE_UNITS;
      if (ty < wallTiles) {
        // pared: tabla oscura con paneles de ventana cada 3 tiles
        ctx.fillStyle = '#3a2832';
        ctx.fillRect(x, y, TILE_UNITS, TILE_UNITS);
        if (ty === wallTiles - 1) {
          ctx.fillStyle = '#2b1d26';
          ctx.fillRect(x, y + 12, TILE_UNITS, 4);
          ctx.fillStyle = '#5c3b31';
          ctx.fillRect(x, y + 10, TILE_UNITS, 2);
        } else {
          ctx.fillStyle = 'rgba(255,255,255,0.03)';
          ctx.fillRect(x, y, 1, TILE_UNITS);
        }
        continue;
      }
      if (ty === wallTiles && opts.beam !== false) {
        ctx.fillStyle = '#4a2d22';
        ctx.fillRect(x, y, TILE_UNITS, TILE_UNITS);
        ctx.fillStyle = '#6b422b';
        ctx.fillRect(x, y + 2, TILE_UNITS, 3);
        continue;
      }
      const edge = tx === 0 || tx === tw - 1 || ty === th - 1;
      if (opts.stoneBorder && edge) {
        const img = stone[(tx + ty) % Math.max(1, stone.length)];
        if (img) ctx.drawImage(img, x, y, TILE_UNITS, TILE_UNITS);
        else { ctx.fillStyle = '#6b6f6a'; ctx.fillRect(x, y, TILE_UNITS, TILE_UNITS); }
      } else {
        const img = wood[(tx * 3 + ty * 5) % Math.max(1, wood.length)];
        if (img) ctx.drawImage(img, x, y, TILE_UNITS, TILE_UNITS);
        else { ctx.fillStyle = '#8a5b3b'; ctx.fillRect(x, y, TILE_UNITS, TILE_UNITS); }
      }
    }
  }
  // bordes de profundidad: rodapié, sombra de pared y zócalo lateral
  const woodBorder = assets.img('tiles/wood-border.png');
  const stoneBorder = assets.img('tiles/stone-border.png');
  for (let tx = 0; tx < tw; tx++) {
    const img = (opts.stoneBorder && tx % 2 === 0 ? stoneBorder : woodBorder);
    if (img) ctx.drawImage(img, tx * TILE_UNITS, (th - 1) * TILE_UNITS, TILE_UNITS, TILE_UNITS);
  }
  if (opts.sideWalls !== false) {
    for (let ty = wallTiles; ty < th; ty++) {
      if (woodBorder) {
        ctx.drawImage(woodBorder, 0, ty * TILE_UNITS, TILE_UNITS, TILE_UNITS);
        ctx.drawImage(woodBorder, w - TILE_UNITS, ty * TILE_UNITS, TILE_UNITS, TILE_UNITS);
      }
    }
    ctx.fillStyle = 'rgba(20,12,24,0.28)';
    ctx.fillRect(0, wallTiles * TILE_UNITS + TILE_UNITS, w, 4);
    ctx.fillStyle = '#2b1d26';
    ctx.fillRect(0, 0, 6, h);
    ctx.fillRect(w - 6, 0, 6, h);
    ctx.fillStyle = '#4a2d22';
    ctx.fillRect(6, wallTiles * TILE_UNITS, 2, h);
    ctx.fillRect(w - 8, wallTiles * TILE_UNITS, 2, h);
    ctx.fillStyle = 'rgba(255,220,160,0.07)';
    ctx.fillRect(8, wallTiles * TILE_UNITS + 2, w - 16, 2);
  }
  return canvas;
}

/** Paneles de ventana/pared pegados al fondo del mapa. */
export function drawWallPanels(ctx, assets, w, top = 0, rows = 1) {
  const wall = assets.img('tiles/wall-panel.png');
  if (!wall) return;
  const panelW = 48;
  for (let x = -24; x < w; x += panelW) {
    for (let r = 0; r < rows; r++) {
      ctx.globalAlpha = r === 0 ? 1 : 0.82;
      ctx.drawImage(wall, x, top + r * panelW, panelW, panelW);
    }
  }
  ctx.globalAlpha = 1;
}

export function drawBeams(ctx, w, y, color = '#4a2d22') {
  ctx.fillStyle = color;
  ctx.fillRect(0, y, w, 6);
  ctx.fillStyle = '#6b422b';
  ctx.fillRect(0, y + 1, w, 2);
  ctx.fillStyle = '#2b1d26';
  ctx.fillRect(0, y + 6, w, 2);
}
