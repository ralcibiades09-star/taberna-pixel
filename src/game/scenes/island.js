import { BaseScene } from '../base-scene.js';
import { Save } from '../../core/save.js';
import { sfx } from '../../core/audio.js';
import { clamp, dist, hashInt, rand, seeded } from '../../core/utils.js';
import { buildRoomGround, drawWallPanels, drawBeams, makeCanvas } from '../terrain.js';
import { drawCharacter, drawSprite, drawPet, drawCritter, nameTag, pixelShadow, animFrame, speechBubble, drawGlow, crisp } from '../sprites.js';
import { Particles } from '../particles.js';
import { TILE_UNITS, TILE_SIZE, TEX_SCALE } from '../../shared/constants.js';

const T = TILE_UNITS;
const IW = 1472;
const IH = 1088;

const CRITTER_SPOTS = [
  { id: 'fox', x: 168, y: 320, home: 54 },
  { id: 'bunny', x: 560, y: 420, home: 42 },
  { id: 'bird', x: 300, y: 410, home: 32 },
  { id: 'deer2', x: 640, y: 280, home: 48 },
  { id: 'bear', x: 120, y: 460, home: 38 },
  { id: 'boar', x: 556, y: 420, home: 36 },
  { id: 'deer1', x: 180, y: 368, home: 40 },
  { id: 'wolf', x: 612, y: 280, home: 44 },
  { id: 'wolf', x: 1120, y: 620, home: 62 },
  { id: 'deer1', x: 930, y: 760, home: 58 },
  { id: 'fox', x: 1240, y: 930, home: 56 },
  { id: 'bunny', x: 620, y: 930, home: 48 },
  { id: 'bear', x: 1320, y: 760, home: 60 },
  { id: 'bird', x: 860, y: 540, home: 42 },
];

const GARDEN = {
  left: 430,
  right: 626,
  top: 248,
  bottom: 352,
  plotX: [456, 504, 552, 600],
  plotY: [284, 332],
};

export class HomeScene extends BaseScene {
  constructor(app) {
    super(app, { key: 'island', w: IW, h: IH, speed: 68, spawn: { x: 368, y: 284 }, zoom: 2.5 });
    this.area = 'island';
    this.showPlayerName = false;
    this.zoomDesktop = 2.5;
    this.mobileZoom = 2;
    this.critters = [];
    this.chickens = [];
    this.fireflies = [];
    this.placed = [];
    this.placement = null;
    this.ghost = null;
    this.ambient = [];
    this.cabinObjects = [];
    this.plotSpriteCache = new Map();
    this.critterCooldowns = new Map();
    this.fireCooldown = 0;
    this.chestAnim = 0;
    this.transitionLock = 0;
    this.glowSpots = [];
    this.leafTimer = 0;
    this.moteTimer = 0;
    this.waterGlints = [];
    this.smokeTimer = 0;
    this.enterArea('island', { x: 368, y: 284 });
  }

  get zone() { return this.area; }

  enterArea(area, spawn) {
    this.area = area;
    this.paused = false;
    this.interaction = null;
    this.player.clickTarget = null;
    this.player.pending = null;
    this.placement = null;
    this.ghost = null;
    this.particles.clear();
    this.mapDecor = [];
    this.objects = [];
    this.solids = [];
    this.interactables = [];
    this.critters = [];
    this.chickens = [];
    this.placed = [];
    this.glowSpots = [];
    this.litterSystem = null;
    if (area === 'island') {
      this.w = IW;
      this.h = IH;
      this.ground = null;
      this.waterFrames = null;
      this.buildIsland();
      this.player.x = spawn?.x ?? 368;
      this.player.y = spawn?.y ?? 284;
      this.player.dir = 'up';
      this.zoomDesktop = 2.5;
      this.mobileZoom = 2;
      this.app.ui.setZone({ kicker: 'Zona 1', name: 'Mi Mundito', sub: `Isla de ${this.app.profileName()}` });
    } else {
      this.w = 800;
      this.h = 560;
      this.waterFrames = null;
      this.buildCabin();
      this.player.x = spawn?.x ?? 480;
      this.player.y = spawn?.y ?? 520;
      this.player.dir = 'up';
      this.zoomDesktop = 2.5;
      this.mobileZoom = 2.4;
      this.app.ui.setZone({ kicker: 'Mi Mundito · Cabaña', name: 'Tu cabaña', sub: 'Forja, trofeos y un rincón junto al fuego' });
    }
    this.pet.x = this.player.x - 20;
    this.pet.y = this.player.y + 4;
    this.pet.dir = 'right';
    this.snapCamera();
    this.buildPlaced();
    this.app.resize?.();
    if (area === 'island') {
      this.rebuildCritterInteractions();
      this.rebuildPlotInteractions();
      this.setupLitter({
        max: 9,
        initial: 3,
        minEvery: 5,
        maxEvery: 9.5,
        types: [['leaf-pile', 5], ['branch', 3], ['coin', 1], ['lost-item', 1]],
      });
    } else {
      this.refreshInteractables();
    }
    this.app.ui.setChatUI?.(false);
  }

  /* ------------------------------------------------------------------ */
  /* Mapa isla                                                           */
  /* ------------------------------------------------------------------ */
  land(tx, ty) {
    if (tx < 2 || ty < 2 || tx > 89 || ty > 65) return false;
    const cx = 46, cy = 34, rx = 46, ry = 33;
    const dx = (tx - cx) / rx;
    const dy = (ty - cy) / ry;
    let v = dx * dx + dy * dy;
    v += 0.032 * Math.sin(tx * 1.37 + 1.2) + 0.03 * Math.sin(ty * 1.91 + 0.4) + 0.022 * Math.sin((tx + ty) * 0.83);
    if (tx >= 21 && tx <= 25 && ty >= 27 && ty <= 33) return true;
    // ensenada del portal de aventura
    if (tx >= 52 && tx <= 62 && ty >= 29 && ty <= 36) return true;
    return v < 1;
  }

  isPath(tx, ty) {
    if (tx >= 22 && tx <= 23 && ty >= 12 && ty <= 31) return true;
    if (tx >= 20 && tx <= 25 && ty >= 12 && ty <= 13) return true;
    if (ty >= 15 && ty <= 16 && tx >= 14 && tx <= 21) return true;
    if (ty >= 18 && ty <= 19 && tx >= 23 && tx <= 26) return true;
    if (ty >= 29 && ty <= 33 && tx >= 22 && tx <= 23) return true;
    // sendero al portal de aventura
    if (ty >= 31 && ty <= 32 && tx >= 23 && tx <= 58) return true;
    if (tx >= 56 && tx <= 58 && ty >= 28 && ty <= 35) return true;
    // sendero al mirador de trofeos y al huerto nuevo
    if (tx >= 39 && tx <= 40 && ty >= 20 && ty <= 56) return true;
    if (ty >= 55 && ty <= 56 && tx >= 25 && tx <= 47) return true;
    return false;
  }

  buildIsland() {
    const tw = Math.ceil(IW / T);
    const th = Math.ceil(IH / T);
    this.walkable = new Uint8Array(tw * th);
    this.landMask = new Uint8Array(tw * th);
    this.pathMask = new Uint8Array(tw * th);
    for (let ty = 0; ty < th; ty++) {
      for (let tx = 0; tx < tw; tx++) {
        const i = ty * tw + tx;
        if (this.land(tx, ty)) {
          this.landMask[i] = 1;
          this.walkable[i] = 1;
          if (this.isPath(tx, ty)) this.pathMask[i] = 1;
        }
      }
    }
    this._islandTw = tw;
    this._islandTh = th;

    this.addIslandDecor();
    this.addIslandObjects();
    this.addIslandInteractions();
    this.addCritters();
    this.makeFireflies();
    this.makeWaterGlints();

    const rnd = seeded(hashInt(9281));
    for (let i = 0; i < 24; i++) {
      const x = 40 + rnd() * (IW - 80);
      const y = 60 + rnd() * (IH - 100);
      if (!this.pointOnLand(x, y)) continue;
      if (this.isPath(Math.floor(x / T), Math.floor(y / T))) continue;
      if (x > GARDEN.left - 10 && x < GARDEN.right + 10 && y > GARDEN.top - 10 && y < GARDEN.bottom + 30) continue;
      if (x > 300 && x < 450 && y > 170 && y < 250) continue;
      const kind = ['pebble', 'leaf-sprig', 'berry', 'pink-flower', 'daisy', 'mushroom-red'][Math.floor(rnd() * 6)];
      const sprite = `objects/biome/${kind}.png`;
      this.mapDecor.push({ sprite, x, y, scale: 1, alpha: 0.95 });
    }
  }

  pointOnLand(x, y) {
    return this.isWalkableTile(Math.floor(x / T), Math.floor(y / T));
  }

  landAt(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= this._islandTw || ty >= this._islandTh) return false;
    return this.landMask[ty * this._islandTw + tx] !== 0;
  }

  pathAt(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= this._islandTw || ty >= this._islandTh) return false;
    return this.pathMask[ty * this._islandTw + tx] !== 0;
  }

  litterAllowedAt(x, y) {
    if (this.area !== 'island') return false;
    if (!this.pointOnLand(x, y)) return false;
    // deja libre el huerto y la entrada de la cabaña
    if (x > GARDEN.left - 8 && x < GARDEN.right + 8 && y > GARDEN.top - 12 && y < GARDEN.bottom + 30) return false;
    if (x > 330 && x < 406 && y > 190 && y < 238) return false;
    return true;
  }

  /** Agua + césped + caminos dibujados con texturas de 64 px, sólo en la
   *  ventana visible para mantener 60 FPS y un uso de memoria contenido.
   *  El terreno se cachea en un lienzo de la ventana: al estar quieto sólo
   *  se pinta una vez y luego se estampa. */
  drawTerrain(ctx) {
    if (this.area !== 'island') {
      if (this.ground) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(this.ground, 0, 0, this.w, this.h);
      }
      return;
    }
    const camX = Math.round(this.camera.x);
    const camY = Math.round(this.camera.y);
    const cw = Math.max(1, Math.ceil(this.view.w) + 2 * T);
    const ch = Math.max(1, Math.ceil(this.view.h) + 2 * T);
    const frame = Math.floor(this.time / 0.5) % 4;
    const key = `${camX},${camY},${cw}x${ch},${frame}`;
    if (!this._terrainCache) this._terrainCache = { key: '', canvas: null, ctx: null };
    const cache = this._terrainCache;
    if (cache.key !== key || !cache.canvas) {
      if (!cache.canvas || cache.canvas.width !== cw || cache.canvas.height !== ch) {
        cache.canvas = document.createElement('canvas');
        cache.canvas.width = cw;
        cache.canvas.height = ch;
        cache.ctx = cache.canvas.getContext('2d');
      }
      const g = cache.ctx;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, cw, ch);
      g.imageSmoothingEnabled = false;
      this.paintTerrain(g, camX, camY, cw, ch, frame);
      cache.key = key;
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(cache.canvas, camX, camY);
  }

  paintTerrain(ctx, camX, camY, viewW, viewH, frame) {
    const water = this.assets.img('tiles/water.png');
    const grass = this.assets.img('tiles/grass.png');
    const path0 = this.assets.img('tiles/path-0.png');
    const path1 = this.assets.img('tiles/path-1.png');
    const soil = this.assets.img('tiles/soil.png');
    const tw = Math.ceil(this.w / T);
    const th = Math.ceil(this.h / T);
    const tx0 = Math.max(0, Math.floor(camX / T) - 1);
    const ty0 = Math.max(0, Math.floor(camY / T) - 1);
    const tx1 = Math.min(tw - 1, Math.ceil((camX + viewW) / T) + 1);
    const ty1 = Math.min(th - 1, Math.ceil((camY + viewH) / T) + 1);
    ctx.imageSmoothingEnabled = false;
    // agua animada
    if (water) {
      const sx = frame * TILE_SIZE;
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          // el agua sólo se ve en la costa: no la dibujes bajo tierra firme
          if (this.landAt(tx, ty) && this.landAt(tx - 1, ty) && this.landAt(tx + 1, ty) && this.landAt(tx, ty - 1) && this.landAt(tx, ty + 1)) continue;
          ctx.drawImage(water, sx, 0, TILE_SIZE, TILE_SIZE, tx * T - camX, ty * T - camY, T, T);
        }
      }
    }
    // tierra con auto-tile de 3×3
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!this.landAt(tx, ty)) continue;
        if (grass) {
          const n = this.landAt(tx, ty - 1);
          const s = this.landAt(tx, ty + 1);
          const e = this.landAt(tx + 1, ty);
          const wst = this.landAt(tx - 1, ty);
          const dx = tx * T - camX;
          const dy = ty * T - camY;
          if (n && s && e && wst) {
            // Variantes espejadas para romper la repetición del tile interior.
            const variants = this.grassTileVariants();
            const idx = Math.abs((tx * 73856093) ^ (ty * 19349663)) % variants.length;
            ctx.drawImage(variants[idx], dx, dy, T, T);
          } else {
            const col = !wst ? 0 : !e ? 2 : 1;
            const row = !n ? 0 : !s ? 2 : 1;
            ctx.drawImage(grass, col * TILE_SIZE, row * TILE_SIZE, TILE_SIZE, TILE_SIZE, dx, dy, T, T);
          }
        }
        if (this.pathAt(tx, ty)) {
          const img = ((tx + ty) % 2 === 0) ? path0 : path1;
          if (img) ctx.drawImage(img, 0, 0, TILE_SIZE, TILE_SIZE, tx * T - camX, ty * T - camY, T, T);
        } else if (this.isSoil?.(tx, ty) && soil) {
          ctx.drawImage(soil, 0, 0, TILE_SIZE, TILE_SIZE, tx * T - camX, ty * T - camY, T, T);
        }
      }
    }
  }

  grassTileVariants() {
    if (this._grassTiles) return this._grassTiles;
    const grass = this.assets.img('tiles/grass.png');
    if (!grass) return (this._grassTiles = []);
    const variants = [];
    for (let i = 0; i < 4; i++) {
      const { canvas, ctx } = makeCanvas(TILE_SIZE, TILE_SIZE);
      ctx.save();
      ctx.translate(i & 1 ? TILE_SIZE : 0, i & 2 ? TILE_SIZE : 0);
      ctx.scale(i & 1 ? -1 : 1, i & 2 ? -1 : 1);
      ctx.drawImage(grass, TILE_SIZE, TILE_SIZE, TILE_SIZE, TILE_SIZE, 0, 0, TILE_SIZE, TILE_SIZE);
      ctx.restore();
      variants.push(canvas);
    }
    this._grassTiles = variants;
    return variants;
  }

  addIslandDecor() {
    const deco = (sprite, x, y, scale = 1, alpha = 1) => {
      const sway = /flower|daisy|sunflower|rose/.test(sprite);
      this.mapDecor.push({ sprite, x, y, scale, alpha, sortY: y, sway, swayAmp: 0.9 });
      // arbustos, rocas y troncos también son sólidos
      if (/bush|rock|stone-pile|log-pile|mushroom-cluster/.test(sprite)) {
        this.solids.push({ x: x - 9, y: y - 6, w: 18, h: 6, decor: true });
      }
    };
    // flores, setos y piedras
    const rnd = seeded(441);
    const flowers = ['flower-butter', 'daisy', 'pink-flower', 'rose', 'lantern-flower', 'sunflower'];
    for (let i = 0; i < 58; i++) {
      const x = 80 + rnd() * (IW - 160);
      const y = 80 + rnd() * (IH - 160);
      if (!this.pointOnLand(x, y)) continue;
      if (this.isPath(Math.floor(x / T), Math.floor(y / T))) continue;
      if (x > GARDEN.left - 10 && x < GARDEN.right + 10 && y > GARDEN.top - 10 && y < GARDEN.bottom + 30) continue;
      if (x > 304 && x < 432 && y > 100 && y < 220) continue;
      deco(`objects/biome/${flowers[Math.floor(rnd() * flowers.length)]}.png`, x, y, 1, 0.95);
    }
    const bushes = [[100, 260], [250, 300], [610, 190], [596, 388], [300, 430], [120, 352], [560, 396], [460, 130], [820, 250], [980, 180], [1120, 360], [1280, 520], [1360, 300], [780, 720], [1020, 880], [1220, 720], [1360, 900], [620, 980], [500, 820], [880, 1040]];
    for (const [x, y] of bushes) deco(`objects/biome/${rnd() > 0.45 ? 'bush' : 'berry-bush'}.png`, x, y);
    const rocks = [[86, 300], [210, 430], [620, 240], [622, 342], [286, 360], [900, 380], [1180, 260], [1330, 620], [760, 840], [1130, 1000], [640, 700]];
    for (const [x, y] of rocks) deco(`objects/biome/${rnd() > 0.5 ? 'rock-moss' : 'stone-pile'}.png`, x, y);
    // nenúfares en el agua
    for (const [x, y] of [[80, 120], [620, 90], [60, 490], [680, 470], [310, 80], [500, 510]]) {
      deco(`objects/biome/${rnd() > 0.5 ? 'lilypad' : 'lilypad-small'}.png`, x, y, 1, 0.95);
    }
    // tablones flotantes del muelle
    this.mapDecor.push({ sprite: 'objects/bridge.png', x: 368, y: 520, scale: 1, sortY: 518 });
    // caminito de piedras hacia la tienda
    for (let i = 0; i < 4; i++) deco('objects/biome/pebble.png', 252 + i * 30, 258 + (i % 2) * 8, 1, 0.9);

    // matas de hierba pixelada que se mecen al pasar (sprites cacheados)
    let gseed = 90210;
    const grnd = () => {
      gseed = (gseed * 1664525 + 1013904223) >>> 0;
      return gseed / 4294967296;
    };
    for (let i = 0; i < 36; i++) {
      const x = 48 + grnd() * (IW - 96);
      const y = 62 + grnd() * (IH - 110);
      if (!this.pointOnLand(x, y)) continue;
      if (this.isPath(Math.floor(x / T), Math.floor(y / T))) continue;
      if (x > GARDEN.left - 16 && x < GARDEN.right + 16 && y > GARDEN.top - 16 && y < GARDEN.bottom + 34) continue;
      if (x > 300 && x < 450 && y > 140 && y < 260) continue;
      const variant = Math.floor(grnd() * 8);
      const img = this.grassSprite(variant);
      this.mapDecor.push({
        x, y, sortY: y - 1, sway: true, swayAmp: 1.15,
        draw: (ctx) => {
          ctx.drawImage(img, Math.round(x) - 5, Math.round(y) - 8);
        },
      });
    }
  }

  grassSprite(variant) {
    if (!this._grassCache) this._grassCache = new Map();
    const hit = this._grassCache.get(variant);
    if (hit) return hit;
    const { canvas, ctx } = makeCanvas(11, 9);
    const dark = variant % 2 ? '#4f7242' : '#5d8248';
    const tone = variant % 3 ? '#6f9a55' : '#86ae63';
    const blades = 3 + (variant % 3);
    for (let b = 0; b < blades; b++) {
      const ox = 2 + b * 2 + (variant % 2);
      const h = 3 + ((b + variant) % 3);
      ctx.fillStyle = dark;
      ctx.fillRect(ox, 8 - h, 1, h);
    }
    for (let b = 0; b < blades; b += 2) {
      const ox = 2 + b * 2 + (variant % 2);
      ctx.fillStyle = tone;
      ctx.fillRect(ox, 5 - (b % 2), 1, 4);
    }
    ctx.fillStyle = '#a8c48a';
    ctx.fillRect(1 + (variant % 3), 3, 1, 2);
    this._grassCache.set(variant, canvas);
    return canvas;
  }

  addTree(x, y, kind = 'tree-large', scale = 1) {
    const solid = { x: x - 7, y: y - 7, w: 14, h: 8 };
    this.solids.push(solid);
    this.objects.push({
      sprite: `objects/biome/${kind}.png`,
      x, y, scale, sortY: y, shadowW: 16,
    });
  }

  addIslandObjects() {
    // árboles del bosque de la isla
    const trees = [
      [110, 210, 'tree-large'], [86, 290, 'tree-small'], [150, 380, 'tree-hearts'],
      [222, 180, 'tree-large'], [118, 434, 'tree-large'], [250, 430, 'tree-small'],
      [286, 140, 'tree-small'], [470, 132, 'tree-large'], [555, 150, 'tree-hearts'],
      [628, 240, 'tree-large'], [630, 330, 'tree-small'], [560, 412, 'tree-large'],
      [496, 404, 'tree-small'], [470, 390, 'tree-large'], [612, 300, 'tree-small'],
      [340, 110, 'tree-hearts'],
    ];
    for (const [x, y, k] of trees) this.addTree(x, y, k);
    // bosque nuevo del este y del sur
    const newTrees = [
      [800, 260, 'tree-large'], [930, 180, 'tree-small'], [1060, 300, 'tree-hearts'],
      [1200, 200, 'tree-large'], [1320, 360, 'tree-small'], [1390, 520, 'tree-large'],
      [860, 620, 'tree-small'], [980, 540, 'tree-large'], [1110, 700, 'tree-hearts'],
      [1260, 820, 'tree-large'], [1370, 980, 'tree-small'], [1160, 940, 'tree-large'],
      [880, 900, 'tree-small'], [700, 1020, 'tree-hearts'], [520, 960, 'tree-small'],
      [420, 860, 'tree-large'], [600, 720, 'tree-small'], [300, 760, 'tree-large'],
    ];
    for (const [x, y, k] of newTrees) this.addTree(x, y, k);
    // mirador del portal
    this.objects.push({ sprite: 'objects/biome/stone-pile.png', x: 840, y: 560, sortY: 560, shadowW: 18 });
    this.objects.push({ sprite: 'objects/biome/stone-pile.png', x: 960, y: 560, sortY: 560, shadowW: 18 });
    this.objects.push({ sprite: 'props/signpost.png', x: 840, y: 500, sortY: 500, shadowW: 12 });
    this.solids.push({ x: 834, y: 492, w: 12, h: 6 });
    this.objects.push({ sprite: 'props/new/lantern-stand.png', x: 810, y: 580, sortY: 580, shadowW: 8 });
    this.objects.push({ sprite: 'props/new/lantern-stand.png', x: 990, y: 580, sortY: 580, shadowW: 8 });
    this.glowSpots.push({ x: 810, y: 566, r: 22, alpha: 0.16 }, { x: 990, y: 566, r: 22, alpha: 0.16 });
    this.adventurePortal = { x: 900, y: 520 };
    this.objects.push({
      x: 900, y: 520, sortY: 520,
      draw: (ctx) => this.drawAdventurePortal(ctx, 900, 520),
    });

    // cabaña
    const cabin = { x: 368, y: 208, sprite: 'objects/cabin.png', scale: 1, sortY: 208, shadowW: 64, shadowAlpha: 0.18 };
    this.objects.push(cabin);
    this.solids.push({ x: 338, y: 176, w: 60, h: 32 });
    this.solids.push({ x: 344, y: 150, w: 48, h: 28 });
    this.cabinSmoke = { x: 396, y: 122 };

    // tienda
    this.objects.push({ sprite: 'props/shop-stall.png', x: 216, y: 262, sortY: 262, shadowW: 40 });
    this.solids.push({ x: 190, y: 246, w: 52, h: 16 });
    // gallinero
    this.objects.push({ sprite: 'objects/coop.png', x: 520, y: 258, sortY: 258, shadowW: 30 });
    this.solids.push({ x: 502, y: 244, w: 36, h: 14 });
    // cofre
    this.chestObj = { sprite: 'objects/chest-closed.png', x: 302, y: 242, sortY: 242, shadowW: 14 };
    this.objects.push(this.chestObj);
    // cuenco de mascota
    this.mapDecor.push({ sprite: 'props/pet-bowl.png', x: 330, y: 246, sortY: 246 });
    // cartel de la taberna
    this.objects.push({ sprite: 'props/signpost.png', x: 420, y: 446, sortY: 446, shadowW: 12 });
    this.solids.push({ x: 414, y: 438, w: 12, h: 6 });

    // Rincón mágico con los nuevos muebles del pack de interiores.
    const magic = [
      ['props/new/lantern-stand.png', 314, 258, 8, true],
      ['props/new/lantern-stand.png', 434, 272, 8, true],
      ['props/new/cauldron-big.png', 452, 236, 14, false],  // Moved up
      ['props/new/crystal-blue.png', 474, 252, 6, false],   // Moved up
      ['props/new/crystal-purple.png', 498, 258, 6, false], // Spread right
      ['props/new/crystal-green.png', 450, 262, 6, false],  // Added green crystal
      ['props/new/large-plant.png', 342, 268, 6, false],
      ['props/new/tree-birch.png', 690, 360, 12, true],
    ];
    for (const [sprite, x, y, sw, solid] of magic) {
      this.objects.push({ sprite, x, y, sortY: y, shadowW: sw, shadowAlpha: 0.18 });
      if (solid) this.solids.push({ x: x - 6, y: y - 5, w: 12, h: 5 });
      if (/lantern|cauldron|crystal/.test(sprite)) this.glowSpots.push({ x, y: y - 14, r: /cauldron/.test(sprite) ? 30 : 22, alpha: /cauldron/.test(sprite) ? 0.22 : 0.16 });
    }
    this.glowSpots.push({ x: 368, y: 170, r: 44, alpha: 0.12, color: '255,190,105' });

    // vallas del huerto
    this.buildGardenFence();

    // gallinitas
    this.chickens.push(
      { x: 480, y: 276, homeX: 480, homeY: 276, dir: 'right', moving: false, t: 0, wait: 2 },
      { x: 548, y: 286, homeX: 548, homeY: 286, dir: 'left', moving: false, t: 0, wait: 4 },
    );
  }

  buildGardenFence() {
    const { left, right, top, bottom } = GARDEN;
    const addFenceH = (x, y) => {
      this.objects.push({ sprite: 'objects/fence-h.png', x: x + 16, y: y + 11, sortY: y + 11, shadow: false });
      this.solids.push({ x, y: y + 2, w: 32, h: 7 });
    };
    const addFenceV = (x, y) => {
      this.objects.push({ sprite: 'objects/fence-v.png', x, y: y + 48, sortY: y + 48, shadow: false });
      this.solids.push({ x: x - 6, y, w: 12, h: 48 });
    };
    for (let x = left; x < right - 8; x += 32) {
      addFenceH(x, top - 10);
      addFenceH(x, bottom + 4);
    }
    // laterales con portal en el lado izquierdo
    const sideFence = (x, y0, y1, gate) => {
      const topY = y0;
      const botY = y1;
      // barrotes verticales continuos
      this.objects.push({
        draw: (ctx) => {
          ctx.fillStyle = '#7a4d36';
          ctx.fillRect(x - 3, topY, 2, botY - topY);
          ctx.fillRect(x + 2, topY, 2, botY - topY);
          ctx.fillStyle = '#a06a47';
          ctx.fillRect(x - 3, topY, 1, botY - topY);
          ctx.fillRect(x + 2, topY, 1, botY - topY);
          if (gate) {
            ctx.fillStyle = '#3b2620';
            ctx.fillRect(x - 4, gate, 9, 4);
            ctx.fillStyle = '#a06a47';
            ctx.fillRect(x - 4, gate + 1, 9, 1);
          }
        },
        sortY: botY,
      });
      // postes
      for (let y = topY; y <= botY; y += 34) {
        this.objects.push({ sprite: 'objects/fence-post.png', x, y: y + 5, sortY: y + 5, shadow: false });
      }
      // colisiones
      if (gate) {
        this.solids.push({ x: x - 4, y: topY, w: 8, h: gate - topY });
        this.solids.push({ x: x - 4, y: gate + 30, w: 8, h: botY - gate - 30 });
      } else {
        this.solids.push({ x: x - 4, y: topY, w: 8, h: botY - topY });
      }
    };
    sideFence(left, top + 12, bottom - 2, top + 50);
    sideFence(right - 8, top + 12, bottom - 2, null);

    // suelo de las parcelas y sus brotes
    for (let slot = 0; slot < 8; slot++) {
      const col = slot % 4;
      const row = Math.floor(slot / 4);
      const x = GARDEN.plotX[col];
      const y = GARDEN.plotY[row];
      this.mapDecor.push({
        draw: (ctx) => {
          const px = Math.round(x);
          const py = Math.round(y);
          const locked = slot >= this.plotCount();
          if (locked) {
            ctx.fillStyle = '#3b2a22';
            ctx.fillRect(px - 12, py - 11, 24, 22);
            ctx.fillStyle = '#5b4636';
            for (let i = -10; i < 10; i += 6) ctx.fillRect(px - 10, py + i, 20, 2);
            ctx.fillStyle = '#2b1d26';
            ctx.fillRect(px - 12, py - 11, 24, 2);
            ctx.fillRect(px - 12, py + 9, 24, 2);
            // cuerdas
            ctx.strokeStyle = '#a06a47';
            ctx.beginPath(); ctx.moveTo(px - 10, py - 9); ctx.lineTo(px + 10, py + 8); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(px + 10, py - 9); ctx.lineTo(px - 10, py + 8); ctx.stroke();
            return;
          }
          ctx.fillStyle = '#4a2d22';
          ctx.fillRect(px - 13, py - 12, 26, 24);
          ctx.fillStyle = '#7a4d36';
          ctx.fillRect(px - 12, py - 11, 24, 22);
          // tierra arada
          ctx.fillStyle = '#8b5b40';
          ctx.fillRect(px - 10, py - 9, 20, 18);
          ctx.fillStyle = '#6e4432';
          for (let i = -8; i < 9; i += 5) ctx.fillRect(px - 10, py + i, 20, 1);
          ctx.fillStyle = '#a87351';
          ctx.fillRect(px - 8, py - 7, 2, 1);
          ctx.fillRect(px + 4, py + 1, 2, 1);
          ctx.fillRect(px - 3, py + 6, 2, 1);
          // esquinas de madera
          ctx.fillStyle = '#2b1d26';
          ctx.fillRect(px - 13, py - 12, 3, 3);
          ctx.fillRect(px + 10, py - 12, 3, 3);
          ctx.fillRect(px - 13, py + 9, 3, 3);
          ctx.fillRect(px + 10, py + 9, 3, 3);
        },
        sortY: -9998,
      });
    }
  }

  drawAdventurePortal(ctx, x, y) {
    const t = this.time;
    const BOX = { w: 80, h: 90, ox: 40, oy: 60 };
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    // círculo de piedra
    crisp(ctx, BOX, 0.9, (g) => { g.fillStyle = '#5d4b38'; g.beginPath(); g.ellipse(0, 0, 34, 22, 0, 0, Math.PI * 2); g.fill(); }, 'iportal-base');
    crisp(ctx, BOX, 0.9, (g) => { g.fillStyle = '#8b7a60'; g.beginPath(); g.ellipse(0, -3, 27, 16, 0, 0, Math.PI * 2); g.fill(); }, 'iportal-rim');
    // portal
    crisp(ctx, BOX, 0.32 + 0.14 * Math.sin(t * 2.4), (g) => { g.fillStyle = '#66d8e8'; g.beginPath(); g.ellipse(0, -24, 19, 28, 0, 0, Math.PI * 2); g.fill(); }, 'iportal-glow');
    crisp(ctx, BOX, 0.9, (g) => { g.strokeStyle = '#a8f0ff'; g.lineWidth = 2; g.beginPath(); g.ellipse(0, -24, 13, 22, 0, 0, Math.PI * 2); g.stroke(); }, 'iportal-ring');
    crisp(ctx, BOX, 0.7, (g) => {
      g.strokeStyle = '#e6ffff'; g.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        const a = t * 1.3 + (i / 4) * Math.PI * 2;
        g.beginPath(); g.ellipse(0, -24, 6 + i * 2, 14 + i * 3, a, 0, Math.PI * 1.2); g.stroke();
      }
    });
    // runas
    for (let i = 0; i < 8; i++) {
      const a = t * 0.3 + (i / 8) * Math.PI * 2;
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = '#a8f0ff';
      ctx.fillRect(Math.round(Math.cos(a) * 24) - 1, Math.round(Math.sin(a) * 14) - 1, 3, 3);
    }
    ctx.restore();
  }

  addIslandInteractions() {
    this.baseInteractables = [
      {
        id: 'cabin', x: 368, y: 214, radius: 30, priority: 12, icon: '⌂',
        label: 'Entrar en tu cabaña', sub: 'La puerta está entreabierta.',
        action: () => this.enterCabin(),
      },
      {
        id: 'shop', x: 216, y: 246, radius: 34, priority: 20, icon: '▣',
        label: 'Hablar con la mercader', sub: 'Muebles, mejoras y semillas.',
        action: () => this.app.ui.openShop(this),
      },
      {
        id: 'chest', x: 302, y: 238, radius: 26, priority: 12, icon: '◈',
        label: () => Save.chestReady() ? 'Abrir el cofre diario' : 'Cofre vacío',
        sub: () => Save.chestReady() ? 'Hay monedas esperando.' : `Se recarga en ${Math.ceil(Save.chestRemaining() / 1000)} s.`,
        action: () => this.claimChest(),
      },
      {
        id: 'coop', x: 520, y: 244, radius: 30, priority: 11, icon: '✦',
        label: 'Revisar el gallinero', sub: 'Las gallinas cacarean bajito.',
        action: () => this.collectEggs(),
      },
      {
        id: 'sign', x: 420, y: 430, radius: 28, priority: 9, icon: '➜',
        label: 'Leer el cartel', sub: '«La Taberna Central · abierta hasta tarde»',
        action: () => this.app.ui.openTavernDialog(),
      },
      {
        id: 'adventure-portal', x: 900, y: 520, radius: 42, priority: 18, icon: '⚔',
        label: 'Partir a la aventura', sub: '5 zonas, 5 jefes, cofres y equipo legendario.',
        action: () => this.app.ui.openAdventureDialog(),
      },
    ];
    this.rebuildPlotInteractions();
  }

  rebuildPlotInteractions() {
    if (!this.baseInteractables) return;
    this.baseInteractables = this.baseInteractables.filter((i) => !i.id.startsWith('plot-'));
    for (let slot = 0; slot < 8; slot++) {
      const col = slot % 4;
      const row = Math.floor(slot / 4);
      const x = GARDEN.plotX[col];
      const y = GARDEN.plotY[row];
      this.baseInteractables.push({
        id: `plot-${slot}`, x, y: y + 2, radius: 25, priority: 10, icon: '✿',
        label: () => slot < this.plotCount() ? this.plotLabel(slot) : 'Parcela bloqueada',
        sub: () => slot < this.plotCount() ? this.plotSub(slot) : 'Compra «Parcela de cultivo» en la tienda para ampliar el huerto.',
        enabled: () => slot < this.plotCount(),
        action: () => this.usePlot(slot),
      });
    }
    this.interactables = [...this.baseInteractables];
    this.interaction = null;
    this.refreshInteractables();
  }

  rebuildCritterInteractions() {
    if (!this.baseInteractables) return;
    this.baseInteractables = this.baseInteractables.filter((i) => i.id !== 'pet' && !i.id.startsWith('critter-') && !i.id.startsWith('chicken-'));
    this.baseInteractables.unshift({
      id: 'pet', x: () => this.pet.x, y: () => this.pet.y, dynamic: true,
      radius: 30, priority: 1, icon: '♥', label: `Acariciar a ${this.app.petName()}`,
      sub: () => Save.canPet() ? 'Le encanta que le rasques la barbilla.' : 'Aún está disfrutando del último cariño.',
      action: () => this.petPet(),
    });
    this.critters.forEach((c, i) => {
      this.baseInteractables.push({
        id: `critter-${i}`, x: () => c.x, y: () => c.y, dynamic: true, radius: 26, priority: 2, icon: '✦',
        label: `Saludar a ${c.def.name}`, sub: 'Un vecino del bosque. Le gustan las migas.',
        action: () => this.greetCritter(c, i),
      });
    });
    this.chickens.forEach((ch, i) => {
      this.baseInteractables.push({
        id: `chicken-${i}`, x: () => ch.x, y: () => ch.y, dynamic: true, radius: 24, priority: 1, icon: '♥',
        label: 'Acariciar a la gallina', sub: 'Cacarea feliz.', action: () => this.petPet(),
      });
    });
    this.interactables = [...this.baseInteractables];
    this.refreshInteractables();
  }

  greetCritter(c, index) {
    const now = Date.now();
    const until = this.critterCooldowns.get(index) || 0;
    if (now < until) {
      sfx.error();
      this.app.ui.toast(`${c.def.name} ya está contento. Vuelve en un rato.`, 'info');
      return;
    }
    this.critterCooldowns.set(index, now + 45000);
    Save.addCoins(1);
    Save.missionProgress('greet');
    this.particles.hearts(c.x, c.y - 10);
    this.particles.float(c.x, c.y - 24, '+1', '#f2ce6b');
    sfx.pet();
    this.app.ui.refreshStats();
    this.app.ui.toast(`${c.def.name} te regala una moneda encontrada en el bosque.`, 'good');
  }

  plotCount() { return Save.plotCount(); }

  plotData(slot) {
    return Save.data.plots?.[slot] || null;
  }

  plotLabel(slot) {
    const p = this.plotData(slot);
    if (!p) return 'Plantar una semilla';
    if (Save.plotReady(p)) return `Cosechar ${p.kind === 'tomato' ? 'tomates' : 'trigo'}`;
    return 'Regar la parcela…';
  }

  plotSub(slot) {
    const p = this.plotData(slot);
    if (!p) return 'La tierra está mullida y espera semillas.';
    const prog = Save.plotProgress(p);
    if (prog >= 1) return '¡Está en su punto!';
    return `Creciendo… ${Math.floor(prog * 100)}%`;
  }

  usePlot(slot) {
    if (slot >= this.plotCount()) {
      this.app.ui.toast('Esa parcela aún no es tuya. Mejora el huerto en la tienda.', 'info');
      return;
    }
    const p = this.plotData(slot);
    if (!p) {
      const kind = Math.random() > 0.5 ? 'tomato' : 'wheat';
      Save.plant(slot, kind);
      this.particles.dust(GARDEN.plotX[slot % 4], GARDEN.plotY[Math.floor(slot / 4)] + 4);
      this.particles.sparkle(GARDEN.plotX[slot % 4], GARDEN.plotY[Math.floor(slot / 4)] - 8, '#a8c48a', 5);
      sfx.harvest();
      this.app.ui.toast(kind === 'tomato' ? 'Plantaste una semilla de tomate.' : 'Plantaste una semilla de trigo.', 'info');
      this.app.ui.refreshStats();
      return;
    }
    const res = Save.harvest(slot);
    if (!res.ok) {
      this.particles.dust(GARDEN.plotX[slot % 4], GARDEN.plotY[Math.floor(slot / 4)]);
      sfx.error();
      return;
    }
    const coinMult = Save.buffCoinMult();
    if (coinMult > 1) {
      const bonus = Math.round(res.coins * (coinMult - 1));
      if (bonus > 0) {
        Save.addCoins(bonus);
        res.coins += bonus;
      }
    }
    this.particles.coins(GARDEN.plotX[slot % 4], GARDEN.plotY[Math.floor(slot / 4)] - 8, 7);
    this.particles.float(GARDEN.plotX[slot % 4], GARDEN.plotY[Math.floor(slot / 4)] - 22, `+${res.coins}`, '#f2ce6b');
    sfx.harvest();
    this.app.ui.refreshStats();
    this.app.ui.toast(`Cosechaste ${res.kind === 'tomato' ? 'tomates' : 'trigo'} y ganaste ${res.coins} monedas.`, 'good');
  }

  claimChest() {
    const r = Save.claimChest();
    if (!r) {
      sfx.error();
      this.app.ui.toast('El cofre todavía está vacío. Vuelve en un rato.', 'info');
      return;
    }
    this.chestObj.sprite = 'objects/chest-open.png';
    this.chestAnim = 1;
    this.particles.coins(302, 230, 12);
    this.particles.float(302, 224, `+${r}`, '#f2ce6b');
    sfx.coin();
    this.app.ui.refreshStats();
    this.app.ui.toast(`Abriste el cofre: ${r} monedas.`, 'good');
  }

  collectEggs() {
    const now = Date.now();
    if (this.eggCooldown && now < this.eggCooldown) {
      this.app.ui.toast('Las gallinas están poniendo. Vuelve en un momento.', 'info');
      return;
    }
    this.eggCooldown = now + 55000;
    Save.addCoins(3);
    this.particles.coins(520, 236, 4);
    this.particles.float(520, 228, '+3', '#f2ce6b');
    sfx.coin();
    this.app.ui.refreshStats();
    this.app.ui.toast('Encontraste 3 monedas entre la paja.', 'good');
  }

  /* ------------------------------------------------------------------ */
  /* Huerto y muebles                                                    */
  /* ------------------------------------------------------------------ */
  drawCrop(ctx, slot) {
    const p = this.plotData(slot);
    if (!p) return;
    const col = slot % 4;
    const row = Math.floor(slot / 4);
    const x = GARDEN.plotX[col];
    const y = GARDEN.plotY[row];
    const prog = Save.plotProgress(p);
    const stage = Math.min(4, Math.floor(prog * 5));
    const img = this.assets.img(`objects/crops/${p.kind}-${stage}.png`);
    if (img) {
      const ready = prog >= 1;
      const bob = ready ? Math.sin(this.time * 3 + slot) : 0;
      const iw = img.width / TEX_SCALE;
      const ih = img.height / TEX_SCALE;
      ctx.drawImage(img, Math.round(x - iw / 2), Math.round(y + 4 - ih + bob), iw, ih);
      if (ready) {
        this.app.ui?._sparkle?.(x, y - 16);
      }
    }
  }

  rebuildPlacedObjects() {
    this.placed = [];
    this.solids = this.solids.filter((s) => !s.fromFurniture);
    this.objects = this.objects.filter((o) => !o.placed);
    this.mapDecor = this.mapDecor.filter((d) => !d.fromPlaced);
    const defs = this.app.assets.manifest.shop;
    for (const p of Save.placed(this.area)) {
      const item = defs.find((s) => s.id === p.itemId);
      if (!item) continue;
      const sc = item.scale || 1;
      const dW = item.w * sc;
      const dH = item.h * sc;
      const obj = {
        sprite: item.sprite, x: p.x, y: p.y, sortY: p.y,
        placed: p, item, shadow: item.solid !== false,
        shadowW: Math.max(10, dW * 0.7), drawW: dW, drawH: dH,
      };
      if (item.solid === false) {
        this.mapDecor.push({ ...obj, sortY: -9997, fromPlaced: true });
      } else {
        this.objects.push(obj);
        const w = Math.max(10, dW * 0.62);
        const h = Math.max(6, Math.min(18, dH * 0.28));
        this.solids.push({ x: p.x - w / 2, y: p.y - h, w, h, fromFurniture: true, placed: p, item });
      }
      this.placed.push({ ...obj, item, data: p });
    }
    this.refreshInteractables();
  }

  buildPlaced() {
    this.rebuildPlacedObjects();
  }

  refreshInteractables() {
    // quita acciones de muebles anteriores
    this.interactables = this.interactables.filter((i) => i.id !== 'pet' && !i.id.startsWith('furn-'));
    const petItem = {
      id: 'pet', x: () => this.pet.x, y: () => this.pet.y, dynamic: true,
      radius: 30, priority: 1, icon: '♥', label: `Acariciar a ${this.app.petName()}`,
      sub: () => Save.canPet() ? 'Le encanta que le rasques la barbilla.' : 'Aún está disfrutando del último cariño.',
      action: () => this.petPet(),
    };
    this.interactables = this.interactables.filter((i) => i.id === 'pet' || !i.id.startsWith('furn-'));
    if (!this.interactables.some((i) => i.id === 'pet')) this.interactables.unshift(petItem);
    for (const p of this.placed) {
      if (p.item?.solid === false) continue;
      this.interactables.push({
        id: `furn-${p.data.uid}`, x: p.data.x, y: p.data.y - 6, radius: 26, priority: 2, icon: '⌂',
        label: `Recoger ${p.item.name}`, sub: 'Vuelve a tu mochila.',
        action: () => this.pickupPlaced(p.data.uid),
      });
    }
  }

  beginPlacement(itemId) {
    const item = this.app.assets.manifest.shop.find((s) => s.id === itemId);
    if (!item) return;
    if (Save.itemCount(itemId) <= 0) {
      this.app.ui.toast('No tienes ese mueble en la mochila.', 'bad');
      return;
    }
    this.placement = { itemId, item, x: this.player.x, y: this.player.y - 20, valid: false };
    this.app.ui.closeModal();
    this.app.ui.toast(`Colocando ${item.name}. Toca el suelo para colocarlo, Esc para cancelar.`, 'info');
    this.app.ui.setPlacementMode?.(true);
  }

  cancelPlacement() {
    if (!this.placement) return;
    this.placement = null;
    this.ghost = null;
    this.app.ui.setPlacementMode?.(false);
    this.app.ui.toast('Colocación cancelada.', 'info');
  }

  onPointerMoveWorld(wx, wy) {
    if (!this.placement) return;
    this.placement.x = wx;
    this.placement.y = wy;
    this.placement.valid = this.validatePlacement(wx, wy);
  }

  validatePlacement(wx, wy) {
    const item = this.placement?.item;
    if (!item) return false;
    const sc = item.scale || 1;
    const w = Math.max(10, item.w * sc * 0.62);
    const h = Math.max(6, Math.min(18, item.h * sc * 0.28));
    const foot = { x: wx - w / 2, y: wy - h, w, h };
    if (foot.x < 4 || foot.y < 4 || foot.x + foot.w > this.w - 4 || foot.y + foot.h > this.h - 6) return false;
    for (const p of [[foot.x, foot.y], [foot.x + foot.w, foot.y], [foot.x, foot.y + foot.h], [foot.x + foot.w, foot.y + foot.h]]) {
      if (!this.isWalkableTile(Math.floor(p[0] / T), Math.floor(p[1] / T))) return false;
    }
    for (const s of this.solids) {
      if (s.disabled) continue;
      if (foot.x < s.x + s.w && foot.x + foot.w > s.x && foot.y < s.y + s.h && foot.y + foot.h > s.y) return false;
    }
    // no pisar el huerto
    if (this.area === 'island') {
      for (let slot = 0; slot < 8; slot++) {
        const px = GARDEN.plotX[slot % 4];
        const py = GARDEN.plotY[Math.floor(slot / 4)];
        if (Math.abs(wx - px) < 24 && Math.abs(wy - py) < 24) return false;
      }
    }
    if (dist(wx, wy, this.player.x, this.player.y) < 18) return false;
    return true;
  }

  placeAt(wx, wy) {
    if (!this.placement) return false;
    if (!this.validatePlacement(wx, wy)) {
      this.app.ui.toast('No cabe ahí. Busca un hueco libre.', 'bad');
      sfx.error();
      return true;
    }
    const itemId = this.placement.itemId;
    const item = this.placement.item;
    const res = Save.placeFurniture(this.area, itemId, wx, wy);
    if (!res.ok) {
      this.app.ui.toast(res.error || 'No pude colocar el mueble.', 'bad');
      sfx.error();
      return true;
    }
    this.particles.sparkle(wx, wy - 8, '#f2ce6b', 8);
    sfx.coin();
    this.app.ui.toast(`${item.name} colocado.`, 'good');
    this.placement = null;
    this.ghost = null;
    this.app.ui.setPlacementMode?.(false);
    this.rebuildPlacedObjects();
    this.refreshStatsUI();
    return true;
  }

  pickupPlaced(uid) {
    const item = Save.pickupFurniture(this.area, uid);
    if (!item) return;
    this.particles.sparkle(this.player.x, this.player.y - 12, '#f2ce6b', 6);
    sfx.coin();
    this.app.ui.toast('Mueble guardado en la mochila.', 'good');
    this.rebuildPlacedObjects();
    this.refreshStatsUI();
    this.app.ui.openInventory?.(this);
  }

  /* ------------------------------------------------------------------ */
  /* Cabaña                                                             */
  /* ------------------------------------------------------------------ */
  /* ------------------------------------------------------------------ */
  /* Cabaña - Compacta y organizada                                     */
  /* ------------------------------------------------------------------ */
  buildCabin() {
    // Reducir tamaño interior: 800x560 (era 960x640)
    this.w = 800;
    this.h = 560;
    const tw = 50, th = 35;
    this.walkable = new Uint8Array(tw * th);
    for (let ty = 0; ty < th; ty++) {
      for (let tx = 0; tx < tw; tx++) {
        if (tx === 0 || tx === tw - 1 || ty < 3 || ty > 32) continue;
        this.walkable[ty * tw + tx] = 1;
      }
    }
    this.ground = buildRoomGround(this.assets, this.w, this.h, { wallTiles: 3, sideWalls: true });
    const g = this.ground.getContext('2d');
    drawWallPanels(g, this.assets, this.w, 0, 1);
    drawBeams(g, this.w, 46);
    // pared inferior y zócalos
    g.fillStyle = '#2b1d26';
    g.fillRect(0, 528, this.w, 32);
    g.fillStyle = '#3a2832';
    g.fillRect(0, 528, this.w, 8);
    g.fillStyle = '#5c3b31';
    g.fillRect(0, 530, this.w, 2);
    g.fillStyle = '#4a2d22';
    for (let x = 0; x < this.w; x += 40) g.fillRect(x, 538, 2, 22);
    
    // Alfombra central unificada
    this.mapDecor.push({ sprite: 'props/new/rug-purple.png', x: 400, y: 260, sortY: -9999, scale: 2.5 });

    const add = (sprite, x, y, opts = {}) => {
      this.objects.push({ sprite, x, y, sortY: y, ...opts });
      if (opts.solid !== false) {
        const fw = opts.fw ?? 14;
        const fh = opts.fh ?? 9;
        this.solids.push({ x: x - fw / 2, y: y - fh, w: fw, h: fh });
      }
    };
    
    // ┌─────────────────────────────────────────────────────────────┐
    // │  ZONA OESTE (izquierda): Dormitorio + Cofres                │
    // └─────────────────────────────────────────────────────────────┘
    // Cama - esquina superior izquierda
    add('objects/furniture/furn-bed-gold.png', 100, 160, { shadowW: 26, fw: 24, fh: 14, scale: 2 });
    add('objects/furniture/furn-cabinet.png', 160, 110, { shadowW: 24, fw: 22, fh: 10, scale: 2 });
    add('objects/furniture/furn-plant-tall.png', 60, 108, { shadowW: 18, fw: 14, fh: 7, scale: 2 });
    add('objects/furniture/furn-clock-round.png', 200, 70, { solid: false, scale: 2 });
    
    // Cofres - junto a la cama
    add('objects/chest-closed.png', 180, 220, { shadowW: 24, fw: 22, fh: 10, scale: 2 });
    add('objects/chest-closed.png', 230, 220, { shadowW: 24, fw: 22, fh: 10, scale: 2 });
    add('objects/chest-closed.png', 155, 280, { shadowW: 24, fw: 22, fh: 10, scale: 2 });
    
    // Cuenco de mascota
    add('props/pet-bowl.png', 80, 260, { solid: false, scale: 2 });
    add('objects/biome/log-pile.png', 50, 200, { solid: false, scale: 1 });
    
    // ┌─────────────────────────────────────────────────────────────┐
    // │  ZONA CENTRO: Chimenea + Mesa de reunión                    │
    // └─────────────────────────────────────────────────────────────┘
    add('props/fireplace.png', 300, 200, { shadowW: 48, fw: 40, fh: 12 });
    add('props/barrel.png', 240, 200, { solid: false, scale: 2 });
    add('objects/furniture/furn-plant-leaf.png', 340, 240, { solid: false, scale: 2 });
    
    // Mesa central con sillas
    add('props/table.png', 300, 300, { shadowW: 34, fw: 30, fh: 12 });
    add('objects/furniture/furn-chair-a.png', 260, 315, { shadowW: 16, fw: 14, fh: 7, scale: 2 });
    add('objects/furniture/furn-chair-b.png', 340, 315, { shadowW: 16, fw: 14, fh: 7, scale: 2 });
    add('props/new/lantern-stand.png', 250, 250, { solid: false, scale: 2 });
    add('props/new/lantern-stand.png', 350, 250, { solid: false, scale: 2 });
    
    // ┌─────────────────────────────────────────────────────────────┐
    // │  ZONA ESTE (derecha): Forja + Sala de Trofeos               │
    // └─────────────────────────────────────────────────────────────┘
    
    // Sala de Trofeos - pared superior derecha (compacta) - 8 jefes
    this.trophySpots = [
      { x: 520, y: 100, boss: 'golem' },
      { x: 570, y: 100, boss: 'nightborne' },
      { x: 620, y: 100, boss: 'necromancer' },
      { x: 670, y: 100, boss: 'frost' },
      { x: 720, y: 100, boss: 'bringer' },
      { x: 520, y: 140, boss: 'bogWitch' },
      { x: 570, y: 140, boss: 'magmaLord' },
      { x: 620, y: 140, boss: 'archon' },
    ];
    this.objects.push({
      x: 620, y: 60, sortY: 60,
      draw: (ctx) => {
        ctx.save();
        ctx.fillStyle = '#2b1d26';
        ctx.fillRect(500, 30, 260, 36);
        ctx.fillStyle = '#6b422b';
        ctx.fillRect(504, 34, 252, 28);
        ctx.fillStyle = '#8a5b3b';
        ctx.fillRect(508, 38, 244, 20);
        ctx.fillStyle = '#f2ce6b';
        ctx.font = '14px "Jersey 10", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('SALA DE TROFEOS', 620, 53);
        ctx.fillStyle = '#c5b98f';
        ctx.font = '7px "Karla", sans-serif';
        ctx.fillText('Cinco jefes · Cinco estatuas', 620, 62);
        ctx.restore();
      },
    });
    for (const spot of this.trophySpots) {
      this.objects.push({ x: spot.x, y: spot.y, sortY: spot.y, draw: (ctx) => this.drawTrophyPedestal(ctx, spot) });
      this.solids.push({ x: spot.x - 10, y: spot.y - 5, w: 20, h: 6 });
    }
    
    // Forja / yunque - zona inferior derecha
    this.cabinForge = { x: 600, y: 400 };
    this.objects.push({
      x: 600, y: 400, sortY: 400,
      draw: (ctx) => this.drawForge(ctx, 600, 400),
    });
    this.solids.push({ x: 558, y: 378, w: 86, h: 24 });
    add('props/barrel.png', 530, 430, { solid: false, scale: 2 });
    add('objects/furniture/furn-plant-leaf.png', 680, 430, { solid: false, scale: 2 });
    add('props/new/bookshelf-tall.png', 740, 280, { shadowW: 18, fw: 20, fh: 9 });
    add('props/new/table-map.png', 660, 350, { shadowW: 20, fw: 22, fh: 8 });
    
    // Librero y plantas decorativas
    add('objects/furniture/furn-plant-tall.png', 750, 160, { solid: false, scale: 2 });
    add('props/new/crystal-blue.png', 700, 180, { solid: false, scale: 1.5 });
    add('props/new/crystal-purple.png', 730, 180, { solid: false, scale: 1.5 });
    add('props/new/crystal-green.png', 760, 180, { solid: false, scale: 1.5 });

    // Puerta de salida - centro abajo
    this.objects.push({
      draw: (ctx) => {
        ctx.fillStyle = '#3a2832';
        ctx.fillRect(384, 488, 64, 60);
        ctx.fillStyle = '#2b1d26';
        ctx.fillRect(390, 496, 52, 52);
        const door = this.assets.img('objects/door.png');
        if (door) ctx.drawImage(door, 404, 506, 24, 42);
        ctx.fillStyle = '#6b422b';
        ctx.fillRect(404, 548, 24, 3);
        ctx.fillStyle = '#f2ce6b';
        ctx.fillRect(410, 554, 12, 2);
      },
      sortY: 540,
    });

    // Paredes sólidas
    this.solids.push({ x: 0, y: 0, w: this.w, h: 48 });
    this.solids.push({ x: 0, y: 528, w: 384, h: 32 });
    this.solids.push({ x: 448, y: 528, w: 352, h: 32 });
    this.solids.push({ x: 0, y: 48, w: 6, h: 480 });
    this.solids.push({ x: this.w - 6, y: 48, w: 6, h: 480 });

    this.firePos = { x: 300, y: 178 };
    this.glowSpots = [
      { x: 300, y: 178, r: 54, alpha: 0.24 },
      { x: 100, y: 140, r: 24, alpha: 0.1 },
      { x: 200, y: 70, r: 18, alpha: 0.08 },
      { x: 600, y: 366, r: 50, alpha: 0.22 },
      { x: 620, y: 80, r: 40, alpha: 0.1 },
      { x: 700, y: 180, r: 18, alpha: 0.12 }, // cristales
      { x: 730, y: 180, r: 18, alpha: 0.12 },
      { x: 760, y: 180, r: 18, alpha: 0.12 },
    ];
    
    this.interactables = [
      {
        id: 'pet', x: () => this.pet.x, y: () => this.pet.y, dynamic: true, radius: 30, priority: 1, icon: '♥',
        label: `Acariciar a ${this.app.petName()}`,
        sub: () => Save.canPet() ? 'Ronronea junto a la lumbre.' : 'Está muy a gusto.',
        action: () => this.petPet(),
      },
      {
        id: 'exit', x: 400, y: 508, radius: 50, priority: 4, icon: '➜',
        label: 'Salir al jardín', sub: 'La isla te espera fuera.',
        action: () => this.exitCabin(),
      },
      {
        id: 'fire', x: 300, y: 198, radius: 38, priority: 2, icon: '♨',
        label: 'Calentarse junto al fuego', sub: 'La lumbre crepita y huele a pino.',
        action: () => this.warmByFire(),
      },
      {
        id: 'bed', x: 100, y: 156, radius: 32, priority: 2, icon: '☾',
        label: 'Descansar un momento', sub: 'Una manta de lana espera.',
        action: () => this.restInBed(),
      },
      {
        id: 'cabin-chest', x: 180, y: 216, radius: 24, priority: 2, icon: '◈',
        label: 'Mirar los cofres', sub: 'Tus tesoros y provisiones.',
        action: () => this.app.ui.toast('Tus cofres guardan los recuerdos de cada aventura.', 'info'),
      },
      {
        id: 'forge', x: 600, y: 408, radius: 56, priority: 16, icon: '⚒',
        label: 'Usar la forja y el yunque', sub: 'Refuerza tu arma y tu armadura de +1 a +5.',
        action: () => this.app.ui.openForge(this),
      },
      {
        id: 'trophies', x: 620, y: 130, radius: 110, priority: 15, icon: '★',
        label: 'Visitar la Sala de Trofeos', sub: 'Estatuas de los jefes que has derrotado.',
        action: () => this.app.ui.openTrophyRoom(this),
      },
    ];
  }


  drawForge(ctx, x, y) {
    const t = this.time;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    // chimenea de piedra
    ctx.fillStyle = '#3a2832';
    ctx.fillRect(-42, -78, 84, 82);
    ctx.fillStyle = '#5b4636';
    ctx.fillRect(-38, -74, 76, 74);
    ctx.fillStyle = '#6e5742';
    for (let yy = -70; yy < 0; yy += 14) ctx.fillRect(-34, yy, 68, 2);
    ctx.fillStyle = '#2b1d26';
    ctx.fillRect(-22, -42, 44, 36);
    // fuego
    const fire = this.assets.img(`props/fire-${Math.floor(t * 8) % 6}.png`);
    if (fire) ctx.drawImage(fire, -15, -34, 30, 27);
    ctx.globalAlpha = 0.25 + 0.06 * Math.sin(t * 6);
    ctx.fillStyle = '#ffb85c';
    ctx.beginPath(); ctx.arc(0, -22, 34, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    // yunque
    ctx.fillStyle = '#2b1d26';
    ctx.fillRect(-26, 4, 52, 10);
    ctx.fillStyle = '#7b8790';
    ctx.fillRect(-20, -2, 40, 10);
    ctx.fillStyle = '#a9bcc4';
    ctx.fillRect(-24, -6, 48, 8);
    ctx.fillStyle = '#59636b';
    ctx.fillRect(-12, -14, 24, 9);
    ctx.fillStyle = '#8b98a1';
    ctx.fillRect(-10, -16, 20, 4);
    ctx.fillStyle = '#c7d5da';
    ctx.fillRect(-8, -17, 12, 2);
    // martillo colgado
    ctx.fillStyle = '#6b422b';
    ctx.fillRect(36, -54, 3, 24);
    ctx.fillStyle = '#59636b';
    ctx.fillRect(30, -58, 16, 7);
    ctx.restore();
  }

  drawTrophyPedestal(ctx, spot) {
    const def = this.app.assets.manifest.rpg?.bosses?.find((b) => b.id === spot.boss);
    const unlocked = Save.rpg().trophies?.[spot.boss];
    ctx.save();
    ctx.translate(Math.round(spot.x), Math.round(spot.y));
    // pedestal
    ctx.fillStyle = '#2b1d26';
    ctx.fillRect(-14, -4, 28, 8);
    ctx.fillStyle = '#6e5742';
    ctx.fillRect(-12, -2, 24, 5);
    ctx.fillStyle = '#8b7a60';
    ctx.fillRect(-9, -9, 18, 8);
    ctx.fillStyle = '#a9977a';
    ctx.fillRect(-7, -11, 14, 3);
    if (unlocked && def) {
      const meta = def.animations.idle;
      const img = this.assets.img(meta.sheet);
      if (img) {
        const size = 32;
        const sx = 0;
        const sy = 0;
        ctx.globalAlpha = 0.95;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, sx, sy, meta.frameW, meta.frameH, -size / 2, -11 - size, size, size);
        // brillo de estatua
        ctx.globalAlpha = 0.16 + 0.06 * Math.sin(this.time * 2 + spot.x);
        ctx.fillStyle = '#f2ce6b';
        ctx.beginPath(); ctx.ellipse(0, -24, 20, 16, 0, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      ctx.fillStyle = '#2b2033';
      ctx.fillRect(-10, -30, 20, 20);
      ctx.fillStyle = '#4a3550';
      ctx.fillRect(-7, -27, 14, 14);
      ctx.fillStyle = '#b8ad96';
      ctx.font = '12px "Jersey 10", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('?', 0, -16);
    }
    ctx.restore();
  }

  warmByFire() {
    if (this.fireCooldown > this.time) {
      this.app.ui.toast('Tu mascota ya está calentita.', 'info');
      return;
    }
    this.fireCooldown = this.time + 50;
    const res = Save.addPetXp(4, 'cozy');
    this.particles.hearts(this.pet.x, this.pet.y - 12);
    this.particles.float(this.pet.x, this.pet.y - 30, '+4 ♥', '#e97d8c');
    sfx.pet();
    this.app.ui.refreshStats();
    this.app.ui.toast('Tu mascota se acurruca junto al fuego.', 'good');
    this.checkLevelUp(0, { ...res, levelUps: 0 });
  }

  restInBed() {
    this.particles.sparkle(82, 220, '#f2ce6b', 8);
    sfx.level();
    this.app.ui.toast('Descansas un momento. Fuera, la isla sigue creciendo.', 'info');
  }

  enterCabin() {
    if (this.transitionLock > Date.now()) return;
    this.transitionLock = Date.now() + 900;
    this.app.ui.fadeTo(() => {
      this.enterArea('cabin', { x: 480, y: 520 });
      this.area = 'cabin';
    });
  }

  exitCabin() {
    if (this.transitionLock > Date.now()) return;
    this.transitionLock = Date.now() + 900;
    this.app.ui.fadeTo(() => {
      this.enterArea('island', { x: 368, y: 250 });
      this.area = 'island';
    });
  }

  /* ------------------------------------------------------------------ */
  /* Cíclos ambientales                                                 */
  /* ------------------------------------------------------------------ */
  addCritters() {
    this.critters = CRITTER_SPOTS.map((spot) => {
      const def = this.assets.critter(`critter-${spot.id}`) || this.assets.critters[0];
      return {
        def, x: spot.x, y: spot.y, homeX: spot.x, homeY: spot.y,
        tx: spot.x, ty: spot.y, dir: 'left', flip: true, moving: false,
        animT: rand(0, 4), wait: rand(1, 4), homeRange: spot.home,
      };
    });
  }

  makeFireflies() {
    const rnd = seeded(1307);
    this.fireflies = Array.from({ length: 46 }, () => ({
      x: 40 + rnd() * (IW - 80),
      y: 80 + rnd() * (IH - 120),
      phase: rnd() * Math.PI * 2,
      speed: 0.2 + rnd() * 0.5,
      size: rnd() > 0.7 ? 2 : 1,
    }));
  }

  makeWaterGlints() {
    const rnd = seeded(7713);
    this.waterGlints = [];
    for (let i = 0; i < 280; i++) {
      const x = 8 + rnd() * (IW - 16);
      const y = 8 + rnd() * (IH - 16);
      const tx = Math.floor(x / T);
      const ty = Math.floor(y / T);
      if (this.isWalkableTile(tx, ty)) continue;
      this.waterGlints.push({
        x, y, phase: rnd() * Math.PI * 2, speed: 0.8 + rnd() * 1.8,
        size: rnd() > 0.82 ? 2 : 1,
      });
    }
  }

  updateExtra(dt) {
    // gallinitas
    for (const ch of this.chickens) {
      ch.t += dt;
      if (ch.wait > 0) {
        ch.wait -= dt;
        ch.moving = false;
        if (ch.wait <= 0) {
          ch.tx = ch.homeX + rand(-28, 28);
          ch.ty = ch.homeY + rand(-20, 20);
          ch.wait = 0;
          ch.moving = true;
          ch.dir = ch.tx > ch.x ? 'right' : 'left';
        }
      } else {
        const dx = ch.tx - ch.x;
        const dy = ch.ty - ch.y;
        const d = Math.hypot(dx, dy);
        if (d < 2) { ch.moving = false; ch.wait = rand(1.4, 4.5); }
        else {
          this.tryMove(ch, (dx / d) * 16 * dt, (dy / d) * 16 * dt, 2.8);
          if (ch.blocked) ch.wait = rand(0.6, 1.6);
          ch.animT += dt;
          ch.dir = dx > 0 ? 'right' : 'left';
        }
      }
    }
    // animalitos del bosque
    for (const c of this.critters) {
      c.animT += dt;
      if (c.wait > 0) {
        c.wait -= dt;
        c.moving = false;
        continue;
      }
      const dx = c.tx - c.x;
      const dy = c.ty - c.y;
      const d = Math.hypot(dx, dy);
      if (d < 2) {
        c.wait = rand(1.2, 3.8);
        c.tx = clamp(c.homeX + rand(-c.homeRange, c.homeRange), 40, IW - 40);
        c.ty = clamp(c.homeY + rand(-c.homeRange, c.homeRange), 60, IH - 40);
        if (!this.pointOnLand(c.tx, c.ty)) { c.tx = c.homeX; c.ty = c.homeY; }
        c.flip = c.tx < c.x;
      } else {
        c.moving = true;
        c.x += (dx / d) * 12 * dt;
        c.y += (dy / d) * 12 * dt;
      }
    }
    if (this.chestAnim > 0) {
      this.chestAnim -= dt;
      if (this.chestAnim <= 0 && Save.chestReady()) this.chestObj.sprite = 'objects/chest-open.png';
    }
    if (this.area === 'island') {
      if (this.chestObj) this.chestObj.sprite = Save.chestReady() || this.chestAnim > 0 ? 'objects/chest-open.png' : 'objects/chest-closed.png';
      if (!this._smokeT) this._smokeT = 0;
      this._smokeT += dt;
      if (this._smokeT > 0.55) {
        this._smokeT = 0;
        // humo pixelado de la chimenea de la cabaña
        this.particles.smoke(this.cabinSmoke.x + rand(-2, 2), this.cabinSmoke.y - 2, 1);
        if (Math.random() < 0.55) {
          this.particles.spawnBurst('mote', this.cabinSmoke.x + rand(-8, 8), this.cabinSmoke.y - rand(10, 26), {
            count: 1, speedMin: 1, speedMax: 3, ttlMin: 1.4, ttlMax: 2.4, gravity: -2,
            color: 'rgba(255,214,150,.4)',
          });
        }
      }
      // hojas cayendo y polvo dorado flotando sobre la isla
      this.leafTimer += dt;
      if (this.leafTimer > 0.22) {
        this.leafTimer = 0;
        this.particles.leaves(rand(40, IW - 40), rand(70, 170), 1);
      }
      this.moteTimer += dt;
      if (this.moteTimer > 0.35) {
        this.moteTimer = 0;
        this.particles.mote(rand(60, IW - 60), rand(90, IH - 80), 'rgba(255,222,150,.55)');
      }
    }
    // brasas de la chimenea
    if (this.area === 'cabin') {
      if (Math.random() < dt * 8) {
        this.particles.sparkle(this.firePos.x - 10 + rand(-8, 8), this.firePos.y + 20, Math.random() > 0.5 ? '#e9a73c' : '#f2ce6b', 1);
      }
      if (Math.random() < dt * 3) this.particles.mote(rand(30, this.w - 30), rand(80, this.h - 60), 'rgba(255,220,150,.45)');
    }
  }

  extraDrawables() {
    const list = [];
    if (this.area === 'island') {
      for (const c of this.critters) {
        list.push({
          y: c.y,
          draw: (ctx) => drawCritter(ctx, this.assets, c.def, Math.round(c.x), Math.round(c.y), {
            flip: c.flip,
            bob: c.moving ? Math.sin(this.time * 10 + c.homeX) * 0.8 : Math.sin(this.time * 2.4 + c.homeX) * 0.7,
          }),
        });
      }
      for (const ch of this.chickens) {
        const def = this.assets.pet('chicken');
        list.push({
          y: ch.y,
          draw: (ctx) => drawPet(ctx, this.assets, def, Math.round(ch.x), Math.round(ch.y), ch.dir, animFrame(ch.animT, 7), {
            moving: ch.moving,
            scale: 1,
            bob: ch.moving ? 0 : Math.sin(this.time * 3 + ch.homeX) * 0.5,
          }),
        });
      }
    }
    return list;
  }

  drawForeground(ctx) {
    if (this.area === 'island') {
      // destellos de agua animada alrededor de la isla
      const night = this.cycle?.night || 0;
      const cam = this.camera;
      const vw = this.view.w;
      const vh = this.view.h;
      const visible = (x, y) => x > cam.x - 16 && x < cam.x + vw + 16 && y > cam.y - 16 && y < cam.y + vh + 16;
      for (const g of this.waterGlints) {
        if (!visible(g.x, g.y)) continue;
        const tw = Math.sin(this.time * g.speed + g.phase);
        if (tw < 0.45) continue;
        const a = (tw - 0.45) / 0.55;
        const x = Math.round(g.x + Math.sin(this.time * 0.7 + g.phase) * 1.5);
        const y = Math.round(g.y);
        ctx.save();
        ctx.globalAlpha = a * (0.42 + 0.24 * (1 - night));
        ctx.fillStyle = night > 0.55 ? '#bfe6ff' : '#efffe2';
        ctx.fillRect(x, y, g.size, g.size);
        if (g.size > 1 || a > 0.82) {
          ctx.globalAlpha *= 0.55;
          ctx.fillRect(x - 1, y, 1, 1);
          ctx.fillRect(x + g.size, y, 1, 1);
          ctx.fillRect(x, y - 1, 1, 1);
          ctx.fillRect(x, y + g.size, 1, 1);
        }
        ctx.restore();
      }
      // luciérnagas
      for (const f of this.fireflies) {
        if (!visible(f.x, f.y)) continue;
        const a = (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this.time * f.speed * 2 + f.phase))) * (0.45 + 0.55 * (this.cycle?.night || 0.5));
        const x = Math.round(f.x + Math.sin(this.time * f.speed + f.phase) * 8);
        const y = Math.round(f.y + Math.cos(this.time * f.speed * 0.7 + f.phase) * 5);
        ctx.save();
        ctx.globalAlpha = a * 0.85;
        ctx.fillStyle = '#f2ce6b';
        ctx.fillRect(x, y, f.size, f.size);
        ctx.globalAlpha = a * 0.18;
        ctx.fillStyle = '#ffd98a';
        ctx.fillRect(x - 2, y - 2, f.size + 4, f.size + 4);
        ctx.restore();
      }
      // humo de la cabaña
      this.drawSmoke?.(ctx);
      // dibujar cosechas encima del suelo
      for (let slot = 0; slot < this.plotCount(); slot++) this.drawCrop(ctx, slot);
    } else {
      // fuego
      const fire = this.assets.img(`props/fire-${Math.floor(this.time * 9) % 6}.png`);
      if (fire) {
        ctx.drawImage(fire, this.firePos.x - 14, this.firePos.y - 10, 28, 26);
        ctx.save();
        ctx.globalAlpha = 0.1 + 0.04 * Math.sin(this.time * 7);
        ctx.fillStyle = '#ffb85c';
        ctx.beginPath();
        ctx.arc(this.firePos.x, this.firePos.y + 2, 52, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        this.particles.sparkle(this.firePos.x - 2, this.firePos.y - 20, '#f2ce6b', 1);
      }
    }
    // luz cálida dinámica de faroles, cristales y chimenea
    for (const g of this.glowSpots) {
      drawGlow(ctx, g.x, g.y, g.r, g.color || '255,196,100', g.alpha ?? 0.16, this.time);
    }
    // silueta/viñeta cálida
    ctx.save();
    ctx.globalAlpha = this.area === 'island' ? 0.05 : 0.07;
    ctx.fillStyle = '#3b2130';
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.restore();
    this.drawPlacementGhost(ctx);
  }

  drawNightLights(ctx, night) {
    if (night <= 0.02) return;
    const a = Math.min(1, night * 1.15);
    // ventanas iluminadas de la cabaña
    drawGlow(ctx, 356, 186, 20, '255,201,108', 0.2 * a, this.time);
    drawGlow(ctx, 382, 186, 20, '255,201,108', 0.2 * a, this.time);
    ctx.save();
    ctx.globalAlpha = 0.55 * a;
    ctx.fillStyle = '#ffd98a';
    ctx.fillRect(352, 181, 8, 7);
    ctx.fillRect(379, 181, 8, 7);
    ctx.fillStyle = '#b98a2f';
    ctx.fillRect(355, 181, 1, 7);
    ctx.fillRect(382, 181, 1, 7);
    ctx.restore();
    // antorchas, cristales y faroles más vivos de noche
    for (const g of this.glowSpots) {
      drawGlow(ctx, g.x, g.y, g.r * 1.25, g.color || '255,196,100', (g.alpha ?? 0.16) * (0.7 + a * 0.9), this.time);
    }
    // reflejos de las luciérnagas sobre el agua
    for (const f of this.fireflies.slice(0, 14)) {
      const x = Math.round(f.x + Math.sin(this.time * f.speed + f.phase) * 8);
      const y = Math.round(f.y + Math.cos(this.time * f.speed * 0.7 + f.phase) * 5);
      ctx.save();
      ctx.globalAlpha = 0.5 * a * (0.5 + 0.5 * Math.sin(this.time * 2 + f.phase));
      ctx.fillStyle = '#ffe9a6';
      ctx.fillRect(x, y, 1, 1);
      ctx.restore();
    }
  }

  drawPlacementGhost(ctx) {
    if (!this.placement) return;
    const item = this.placement.item;
    const img = this.assets.img(item.sprite);
    if (!img) return;
    const x = Math.round(this.placement.x / 4) * 4;
    const y = Math.round(this.placement.y / 4) * 4;
    const valid = this.validatePlacement(x, y);
    ctx.save();
    const sc = item.scale || 1;
    ctx.globalAlpha = 0.62;
    ctx.drawImage(img, Math.round(x - (item.w * sc) / 2), Math.round(y - item.h * sc), item.w * sc, item.h * sc);
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = valid ? '#a8c48a' : '#c15160';
    ctx.lineWidth = 2;
    const w = Math.max(10, item.w * sc * 0.62);
    const h = Math.max(6, Math.min(18, item.h * sc * 0.28));
    ctx.strokeRect(Math.round(x - w / 2), Math.round(y - h), Math.round(w), Math.round(h));
    ctx.restore();
  }

  onWorldTap(wx, wy) {
    if (this.placement) {
      return this.placeAt(wx, wy);
    }
    return false;
  }

  onPointerMoveWorld(wx, wy) {
    if (!this.placement) return;
    this.placement.x = wx;
    this.placement.y = wy;
    this.placement.valid = this.validatePlacement(wx, wy);
  }

  refreshStatsUI() {
    this.app.ui.refreshStats();
  }

  handleEscape() {
    if (this.placement) { this.cancelPlacement(); return true; }
    return false;
  }

  update(dt) {
    super.update(dt);
    if (this.area === 'island') {
      if (this.chestObj) this.chestObj.sprite = Save.chestReady() || this.chestAnim > 0 ? 'objects/chest-open.png' : 'objects/chest-closed.png';
    }
  }

  destroy() {
    this.waterFrames = null;
  }
}
