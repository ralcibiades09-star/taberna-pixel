/** Utilidades de terreno: pinta mapas en canvases fuera de pantalla. */
export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  return { canvas: c, ctx };
}

export function drawImageTile(ctx, img, sx, sy, dx, dy) {
  ctx.drawImage(img, sx, sy, 16, 16, dx, dy, 16, 16);
}

/** 4 frames de agua pre-renderizadas para toda la isla. */
export function buildWater(assets, w, h) {
  const water = assets.img('tiles/water.png');
  const frames = [];
  for (let f = 0; f < 4; f++) {
    const { canvas, ctx } = makeCanvas(w, h);
    for (let y = 0; y < h; y += 16) {
      for (let x = 0; x < w; x += 16) {
        ctx.drawImage(water, f * 16, 0, 16, 16, x, y, 16, 16);
      }
    }
    frames.push(canvas);
  }
  return frames;
}

/**
 * Isla con borde de césped auto-tileado (3x3) sobre agua.
 * mask(x,y) -> true si la celda es tierra.
 */
export function buildIslandLand(assets, w, h, mask, pathTileAt, decorTileAt) {
  const { canvas, ctx } = makeCanvas(w, h);
  const grass = assets.img('tiles/grass.png');
  const path0 = assets.img('tiles/path-0.png');
  const path1 = assets.img('tiles/path-1.png');
  const soil = assets.img('tiles/soil.png');
  const tw = Math.ceil(w / 16);
  const th = Math.ceil(h / 16);
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      if (!mask(tx, ty)) continue;
      const n = mask(tx, ty - 1);
      const s = mask(tx, ty + 1);
      const e = mask(tx + 1, ty);
      const wst = mask(tx - 1, ty);
      const col = !wst ? 0 : !e ? 2 : 1;
      const row = !n ? 0 : !s ? 2 : 1;
      ctx.drawImage(grass, col * 16, row * 16, 16, 16, tx * 16, ty * 16, 16, 16);
    }
  }
  // caminos y tierra de cultivo encima del césped
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      if (!mask(tx, ty)) continue;
      const p = pathTileAt?.(tx, ty);
      if (p) {
        if (p === 'soil') ctx.drawImage(soil, tx * 16, ty * 16);
        else {
          const img = ((tx + ty) % 2 === 0) ? path0 : path1;
          if (img) ctx.drawImage(img, 0, 0, 16, 16, tx * 16, ty * 16, 16, 16);
        }
      }
      decorTileAt?.(ctx, tx, ty);
    }
  }
  return canvas;
}

/** Piso de interior con tablones, piedra y pared superior. */
export function buildRoomGround(assets, w, h, opts = {}) {
  const { canvas, ctx } = makeCanvas(w, h);
  const wood = (assets.manifest.tiles.wood || []).map((p) => assets.img(p)).filter(Boolean);
  const stone = (assets.manifest.tiles.stone || []).map((p) => assets.img(p)).filter(Boolean);
  const tw = Math.ceil(w / 16);
  const th = Math.ceil(h / 16);
  const wallTiles = Math.max(2, opts.wallTiles ?? 3);
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      const x = tx * 16, y = ty * 16;
      if (ty < wallTiles) {
        // pared: tabla oscura con paneles de ventana cada 3 tiles
        ctx.fillStyle = '#3a2832';
        ctx.fillRect(x, y, 16, 16);
        if (ty === wallTiles - 1) {
          ctx.fillStyle = '#2b1d26';
          ctx.fillRect(x, y + 12, 16, 4);
          ctx.fillStyle = '#5c3b31';
          ctx.fillRect(x, y + 10, 16, 2);
        } else {
          ctx.fillStyle = 'rgba(255,255,255,0.03)';
          ctx.fillRect(x, y, 1, 16);
        }
        continue;
      }
      if (ty === wallTiles && opts.beam !== false) {
        ctx.fillStyle = '#4a2d22';
        ctx.fillRect(x, y, 16, 16);
        ctx.fillStyle = '#6b422b';
        ctx.fillRect(x, y + 2, 16, 3);
        continue;
      }
      const edge = tx === 0 || tx === tw - 1 || ty === th - 1;
      if (opts.stoneBorder && edge) {
        const img = stone[(tx + ty) % Math.max(1, stone.length)];
        if (img) ctx.drawImage(img, x, y);
        else { ctx.fillStyle = '#6b6f6a'; ctx.fillRect(x, y, 16, 16); }
      } else {
        const img = wood[(tx * 3 + ty * 5) % Math.max(1, wood.length)];
        if (img) ctx.drawImage(img, x, y);
        else { ctx.fillStyle = '#8a5b3b'; ctx.fillRect(x, y, 16, 16); }
      }
    }
  }
  // bordes de profundidad: rodapié, sombra de pared y zócalo lateral
  const woodBorder = assets.img('tiles/wood-border.png');
  const stoneBorder = assets.img('tiles/stone-border.png');
  for (let tx = 0; tx < tw; tx++) {
    const img = (opts.stoneBorder && tx % 2 === 0 ? stoneBorder : woodBorder);
    if (img) ctx.drawImage(img, tx * 16, (th - 1) * 16);
  }
  if (opts.sideWalls !== false) {
    for (let ty = wallTiles; ty < th; ty++) {
      if (woodBorder) {
        ctx.drawImage(woodBorder, 0, ty * 16);
        ctx.drawImage(woodBorder, w - 16, ty * 16);
      }
    }
    ctx.fillStyle = 'rgba(20,12,24,0.28)';
    ctx.fillRect(0, wallTiles * 16 + 16, w, 4);
    ctx.fillStyle = '#2b1d26';
    ctx.fillRect(0, 0, 6, h);
    ctx.fillRect(w - 6, 0, 6, h);
    ctx.fillStyle = '#4a2d22';
    ctx.fillRect(6, wallTiles * 16, 2, h);
    ctx.fillRect(w - 8, wallTiles * 16, 2, h);
    ctx.fillStyle = 'rgba(255,220,160,0.07)';
    ctx.fillRect(8, wallTiles * 16 + 2, w - 16, 2);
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
      ctx.drawImage(wall, x, top + r * 48);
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
