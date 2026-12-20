import { BaseScene } from '../base-scene.js';
import { Save } from '../../core/save.js';
import { sfx } from '../../core/audio.js';
import { clamp, dist, lerp, rand, seeded, hashInt } from '../../core/utils.js';
import { TILE_UNITS, RPG_TEX_SCALE as TEX_SCALE } from '../../shared/constants.js';
import {
  RPG_WORLD, RPG_ZONES, ZONE_BY_ID, zoneAt, RPG_ENEMIES, RPG_BOSSES,
  RPG_GEAR, CHEST_TIERS, RPG_CLASSES, RPG_COMPANIONS, RPG_TALENTS, talentPointsAvailable, playerStats, chestRewards, enemyDrop,
  bossChestTier, materialName, RPG_RARITIES,
} from '../../shared/rpg.js';
import { drawCharacter, drawGlow, nameTag, pixelShadow, animFrame, crisp, drawPet } from '../sprites.js';
import { buffForFood } from '../../shared/social.js';
import { WorldChunkCache, CHUNK_PX } from '../world/chunkCache.js';
import { sampleContinent, CONTINENT_ROADS } from '../world/continentMap.js';
import { buildOpenWorldProps, syncWorldGates, WORLD_LANDMARKS } from '../world/worldBuilder.js';
import { drawQuestHud, discoverNearbyLandmark, triggerCursedChestAmbush } from '../world/questTravel.js';
import { initSkillsAndEvents, updateSkillsAndEvents, drawSkillsAndProjectiles, drawSkillsHud } from '../world/combatSkillsAndEvents.js';

const T = TILE_UNITS;

/**
 * Los enemigos ahora usan renderScale explícito en sus definiciones.
 * snapEnemyScale se mantiene para compatibilidad con definiciones antiguas.
 */
function snapEnemyScale(v) { return Math.max(1, Math.round(v * 2) / 2); }

// Factor de tamaño visual de los jefes respecto al renderScale de sus datos.
// Un enemigo normal mide (64/4)*1.5 = 24 px; con este mult los jefes quedan
// aprox. 2x–2.5x el tamaño de un enemigo normal (imponentes, no pasan de 2.5x).
const BOSS_SIZE_MULT = 1.15;

/** Silueta blanca de una hoja de sprites (para el destello al recibir un golpe). */
const _whiteCache = new WeakMap();
function whiteSheet(img) {
  let c = _whiteCache.get(img);
  if (!c) {
    c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    _whiteCache.set(img, c);
  }
  return c;
}
const WORLD_W = RPG_WORLD.w;
const WORLD_H = RPG_WORLD.h;
const DIR_VEC = {
  left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, up: { x: 0, y: -1 }, down: { x: 0, y: 1 },
};
const ENEMY_COUNT = { pradera: 14, bosque: 16, ruinas: 16, tundra: 15, abismo: 15, cienaga: 15, volcan: 15, celestial: 14 };

function cloneRng(seed) {
  return seeded(hashInt(seed));
}

export class AdventureScene extends BaseScene {
  constructor(app, opts = {}) {
    // Spawn en el Campamento Seguro de Pradera - zona segura lejos de jefes y enemigos agresivos
    const spawn = opts.spawn || { x: 1480, y: 4720 };
    super(app, {
      key: 'adventure', w: WORLD_W, h: WORLD_H, speed: 88,
      spawn, zoom: opts.zoom ?? 2.0,
    });
    this.showPlayerName = true;
    this.cameraBias = 0.62;
    this.zoomDesktop = 2.0;
    this.mobileZoom = 1.75;
    this.room = opts.room || (app.net?.room?.mode === 'adventure' ? app.net.room : null);
    this.ownId = app.net?.youId || 'solo';
    this.hostId = this.room?.hostId || this.ownId;
    this.isHost = !app.net?.joined || this.hostId === this.ownId;
    this.remotes = new Map();
    this.netTimer = 0;
    this.snapshotTimer = 0;
    this.enemies = new Map();
    this.bosses = new Map();
    this.projectiles = [];
    this.chests = [];
    this.shrines = [];
    this.baseInteractables = [];
    this.fx = [];
    this.hp = 100;
    this.iframes = 0;
    this.hurtFlash = 0;
    this.dead = false;
    this.respawnAt = 0;
    this.attackT = 0;
    this.attackCd = 0;
    this.attackDir = 'down';
    this.combo = 0;
    this.comboTimer = 0;
    this.skillCd = 0;
    this.dashT = 0;
    this.dashCd = 0;
    this.dashDir = { x: 1, y: 0 };
    this.screenShake = 0;
    this.hitstop = 0;
    this.quickCd = 0;
    this.dodgeCancelT = 0;
    this.aimTargetId = null;
    this.aimAngle = 0;
    this.bufferedAttack = false;
    this.quickCds = [0, 0, 0, 0];
    this.zone = null;
    this.lastZoneId = null;
    this.bossBar = null;
    this.restCooldowns = new Map();
    this._uiTimer = 0;
    this._snapshotAccum = 0;
    this._lastChatAt = 0;
    this._tintCache = new Map();
    this._projectileImages = {};
    this.stats = Save.rpgStats();
    this.companionState = { x: spawn.x + 18, y: spawn.y + 8, dir: 'down', moving: false, animT: 0, cd: 0 };
    this.hp = this.stats.maxHp;
    this.chunkCache = new WorldChunkCache(this.assets, WORLD_W, WORLD_H);
    this.exploredChunks = new Set(Save.rpg().exploredChunks || Array.of());
    this.buildWorld();
    initSkillsAndEvents(this);
    this.spawnAll();
    this.syncRoom(this.room);
    this.enterZone(zoneAt(spawn.x, spawn.y), true);
    this._bindKeys();
    this.app.ui.showRpgHud?.(true);
    this.app.ui.setChatUI?.(false);
    this.app.ui.clearPrompt?.();
    this.app.ui.hideZoneBanner?.();
    this.app.ui.setAction?.({ label: 'Acción', icon: '✦', enabled: false });
    this.app.ui.setZone({
      kicker: this.zone.kicker, name: this.zone.name, sub: `${this.stats.level} · ${RPG_ZONES.find((z) => z.id === this.zone.id)?.description || ''}`,
    });
    this.app.ui.showZoneBanner?.('Mundo de Aventura', this.zone.name, this.zone.kicker, 3600);
    this.snapCamera();
    this.app.ui.syncRpgHud?.(this);
  }

  get zoneId() { return this.zone?.id || 'pradera'; }

  /* ------------------------------------------------------------------ */
  /* Construcción del mundo                                             */
  /* ------------------------------------------------------------------ */
  buildWorld() {
    const tw = Math.ceil(WORLD_W / T);
    const th = Math.ceil(WORLD_H / T);
    this.walkable = new Uint8Array(tw * th);
    for (let ty = 0; ty < th; ty++) {
      for (let tx = 0; tx < tw; tx++) {
        if (tx < 1 || ty < 1 || tx >= tw - 1 || ty >= th - 1) continue;
        this.walkable[ty * tw + tx] = 1;
      }
    }
    this.objects = [];
    this.solids = [];
    this.mapDecor = [];
    this.chests = [];
    this.shrines = [];
    this.baseInteractables = [];
    this.bosses.clear();

    this.buildProps();
    this.buildBossArenas();
    this.buildChestSpots();
    this.buildShrines();
    this.buildZoneSigns();
    this.buildReturnPortal();
  }

  propSprite(zone, kind, variant = 0) {
    if (zone === 'pradera') {
      if (kind === 'tree') return `rpg/props/tree-${variant % 4}.png`;
      if (kind === 'rock') return `rpg/props/rock-${variant % 4}.png`;
      if (kind === 'bush') return `objects/biome/${variant % 2 ? 'berry-bush' : 'bush'}.png`;
      if (kind === 'flower') return `objects/biome/${['flower-butter', 'daisy', 'pink-flower', 'rose'][variant % 4]}.png`;
    }
    if (zone === 'bosque') {
      if (kind === 'tree') return `rpg/props/dead-tree-${variant % 2}.png`;
      if (kind === 'rock') return `rpg/props/rock-${variant % 4}.png`;
      if (kind === 'bush') return `objects/biome/${variant % 2 ? 'berry-bush' : 'bush'}.png`;
      if (kind === 'flower') return `objects/biome/${['lantern-flower', 'sunflower', 'pink-flower'][variant % 3]}.png`;
      if (kind === 'log') return 'objects/biome/log-pile.png';
    }
    if (zone === 'ruinas') {
      if (kind === 'column') return variant % 2 ? 'rpg/props/column-wall.png' : 'rpg/props/column.png';
      if (kind === 'tomb') return `rpg/props/tombstone-${variant % 3}.png`;
      if (kind === 'skull') return 'rpg/props/skull.png';
      if (kind === 'crate') return 'rpg/props/crate.png';
      if (kind === 'tree') return 'rpg/props/dead-tree-0.png';
    }
    if (zone === 'tundra') {
      if (kind === 'tree') return `rpg/props/winter-tree-${variant % 4}.png`;
      if (kind === 'rock') return `rpg/props/rock-${variant % 4}.png`;
      if (kind === 'crystal') return `props/new/crystal-${['blue', 'purple', 'green'][variant % 3]}.png`;
      if (kind === 'tomb') return `rpg/props/tombstone-${variant % 3}.png`;
    }
    if (zone === 'abismo') {
      if (kind === 'column') return variant % 2 ? 'rpg/props/column-wall.png' : 'rpg/props/column.png';
      if (kind === 'skull') return 'rpg/props/skull.png';
      if (kind === 'tomb') return `rpg/props/tombstone-${variant % 3}.png`;
      if (kind === 'crystal') return `props/new/crystal-${['purple', 'blue', 'green'][variant % 3]}.png`;
      if (kind === 'tree') return 'rpg/props/dead-tree-1.png';
    }
    return 'rpg/props/rock-0.png';
  }

  addProp(sprite, x, y, opts = {}) {
    const scale = opts.scale ?? 2.4;
    const solid = opts.solid !== false;
    const obj = {
      sprite, x, y, scale, sortY: y, shadowW: opts.shadowW ?? 16,
      shadowAlpha: opts.shadowAlpha ?? 0.22, alpha: opts.alpha,
      draw: opts.tint ? (ctx) => this.drawTinted(ctx, sprite, x, y, scale, opts.tint, opts.tintAlpha ?? 0.35) : undefined,
    };
    this.objects.push(obj);
    if (solid) {
      const w = opts.solidW ?? 18;
      const h = opts.solidH ?? 8;
      this.solids.push({ x: x - w / 2, y: y - h + 2, w, h });
    }
    return obj;
  }

  addDecor(sprite, x, y, opts = {}) {
    this.mapDecor.push({
      sprite, x, y, scale: opts.scale ?? 2, sortY: y, alpha: opts.alpha ?? 0.92,
      sway: opts.sway,
    });
  }

  buildProps() {
    buildOpenWorldProps(this);
    // === 1. LAGO TRANQUILO EN EL INICIO (Pradera x: 180, y: 1060) ===
    this.mapDecor.push({
      sortY: -9996,
      draw: (ctx) => {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        // Orilla de arena suave y agua cristalina
        ctx.fillStyle = "#c2b280";
        ctx.beginPath(); ctx.ellipse(110, 1020, 74, 52, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#3b8ea5";
        ctx.beginPath(); ctx.ellipse(110, 1020, 64, 44, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#5bc0be";
        ctx.beginPath(); ctx.ellipse(106, 1016, 48, 30, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      },
    });
    // Nenufares y flores alrededor del lago
    this.addDecor("objects/biome/lilypad.png", 92, 1012, { scale: 1.4 });
    this.addDecor("objects/biome/lilypad-small.png", 132, 1028, { scale: 1.4 });
    this.addDecor("objects/biome/daisy.png", 150, 975, { scale: 1.4, sway: true });
    this.addDecor("objects/biome/pink-flower.png", 68, 1065, { scale: 1.4, sway: true });
    this.addProp("rpg/props/tree-0.png", 65, 955, { scale: 2.8, solidW: 16, solidH: 8 });
    this.addProp("rpg/props/tree-1.png", 265, 965, { scale: 2.8, solidW: 16, solidH: 8 });

    // === 2. MAZMORRA CLASICA ORDENADA (Columnas simetricas en pasillos de Ruinas y Abismo) ===
    for (let y = 160; y <= 1040; y += 160) {
      if (Math.abs(y - 240) > 90) {
        this.addProp("rpg/props/column.png", 1040, y, { scale: 2.4, solidW: 16, solidH: 8 });
        this.addProp("rpg/props/column.png", 1520, y, { scale: 2.4, solidW: 16, solidH: 8 });
      }
    }
    for (let y = 780; y <= 1320; y += 180) {
      if (Math.abs(y - 1180) > 100) {
        this.addProp("rpg/props/column-wall.png", 1680, y, { scale: 2.4, tint: "120,50,150", tintAlpha: 0.3, solidW: 16, solidH: 8 });
        this.addProp("rpg/props/column-wall.png", 2480, y, { scale: 2.4, tint: "120,50,150", tintAlpha: 0.3, solidW: 16, solidH: 8 });
      }
    }

    // === 3. DECORACION LIMPIA EN BORDES (Sin estorbar caminos ni arenas) ===
    for (const zone of RPG_ZONES) {
      const rnd = cloneRng(9200 + zone.zone * 73);
      const { rect } = zone;
      const count = zone.id === "ruinas" || zone.id === "abismo" ? 6 : 10;
      for (let i = 0; i < count; i++) {
        const edge = i % 2 === 0;
        const x = edge ? rect.x + 60 + rnd() * 110 : rect.x + rect.w - 170 + rnd() * 110;
        const y = rect.y + 80 + rnd() * (rect.h - 160);
        if (this.nearBossArena(x, y, 160)) continue;
        if (this.nearChestSpot(x, y, 65)) continue;
        if (dist(x, y, zone.spawn.x, zone.spawn.y) < 130) continue;
        if (zone.id === "pradera") this.addProp(this.propSprite(zone.id, "tree", i), x, y, { scale: 2.8, solidW: 16, solidH: 8 });
        else if (zone.id === "bosque") this.addProp(this.propSprite(zone.id, "tree", i), x, y, { scale: 2.7, tint: "150,92,40", tintAlpha: 0.24, solidW: 16, solidH: 8 });
        else if (zone.id === "ruinas") this.addProp(this.propSprite(zone.id, "tomb", i), x, y, { scale: 2.0, solidW: 14, solidH: 7 });
        else if (zone.id === "tundra") this.addProp(this.propSprite(zone.id, "tree", i), x, y, { scale: 2.8, solidW: 16, solidH: 8 });
        else this.addProp(this.propSprite(zone.id, "crystal", i), x, y, { scale: 2.2, solidW: 12, solidH: 7 });
      }
    }
  }

  nearBossArena(x, y, r = 120) {
    return RPG_ZONES.some((z) => dist(x, y, z.bossSpawn.x, z.bossSpawn.y) < r);
  }

  nearChestSpot(x, y, r = 50) {
    return [
      [180, 820], [650, 1050], [180, 120], [620, 520], [900, 250], [1220, 780],
      [1800, 550], [1450, 120], [1800, 1080], [1450, 760],
    ].some(([cx, cy]) => dist(x, y, cx, cy) < r);
  }

  buildBossArenas() {
    for (const zone of RPG_ZONES) {
      const b = zone.bossSpawn;
      this.mapDecor.push({
        sortY: -9995,
        draw: (ctx) => this.drawBossArena(ctx, b.x, b.y, zone),
      });
      // antorchas en las esquinas del círculo
      const torches = [[-58, -38], [58, -38], [-58, 38], [58, 38]];
      for (const [ox, oy] of torches) {
        this.objects.push({
          x: b.x + ox, y: b.y + oy, sortY: b.y + oy,
          draw: (ctx) => this.drawTorch(ctx, b.x + ox, b.y + oy, zone.accent),
        });
      }
      this.baseInteractables.push({
        id: `boss-altar-${zone.id}`, x: b.x, y: b.y + 8, radius: 56, priority: 14, icon: '☠',
        label: () => {
          const boss = this.bosses.get(zone.bossId);
          if (!boss) return `${RPG_BOSSES[zone.bossId].name} · en calma`;
          if (boss.state === 'dead') return `${boss.name} · derrotado`;
          if (boss.state === 'dormant') return `Desafiar a ${boss.name}`;
          return `${boss.name} · en combate`;
        },
        sub: () => {
          const def = RPG_BOSSES[zone.bossId];
          return `${def.hp} PV · ${def.dmg} daño · Cofre ${def.chestTier}`;
        },
        action: () => this.wakeBoss(zone.bossId),
      });
    }
  }

  drawBossArena(ctx, x, y, zone) {
    const t = this.time;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.imageSmoothingEnabled = false;
    // plataforma de piedra oscura (píxel duro, cacheada por zona)
    const BOX = { w: 168, h: 120, ox: 84, oy: 60 };
    const baseCol = zone.id === 'pradera' ? '#5d4b38' : zone.id === 'bosque' ? '#4f3428' : zone.id === 'tundra' ? '#5a6f80' : '#2c2038';
    const rimCol = zone.id === 'tundra' ? '#9bcbe2' : zone.id === 'abismo' ? '#7a3a92' : '#8b7a60';
    crisp(ctx, BOX, 0.9, (g) => { g.fillStyle = baseCol; g.beginPath(); g.ellipse(0, 0, 76, 52, 0, 0, Math.PI * 2); g.fill(); }, `arena-base-${zone.id}`);
    crisp(ctx, BOX, 0.5, (g) => { g.fillStyle = rimCol; g.beginPath(); g.ellipse(0, -5, 64, 43, 0, 0, Math.PI * 2); g.fill(); }, `arena-rim-${zone.id}`);
    // runas giratorias
    crisp(ctx, BOX, 0.34 + 0.16 * Math.sin(t * 2.4), (g) => {
      g.strokeStyle = zone.accent; g.lineWidth = 2; g.beginPath(); g.ellipse(0, -4, 52, 34, 0, 0, Math.PI * 2); g.stroke();
    }, `arena-ring-${zone.id}`);
    ctx.globalAlpha = 0.34 + 0.16 * Math.sin(t * 2.4);
    for (let i = 0; i < 8; i++) {
      const a = t * 0.25 + (i / 8) * Math.PI * 2;
      const rx = Math.cos(a) * 44;
      const ry = Math.sin(a) * 28;
      ctx.fillStyle = zone.accent;
      ctx.fillRect(Math.round(rx) - 1, Math.round(ry) - 1, 3, 3);
    }
    ctx.globalAlpha = 1;
    // grietas
    ctx.strokeStyle = 'rgba(20,14,26,.45)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 18, Math.sin(a) * 12);
      ctx.lineTo(Math.cos(a) * 54, Math.sin(a) * 36);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawTorch(ctx, x, y, color) {
    const fire = this.assets.img(`props/fire-${Math.floor(this.time * 8) % 6}.png`);
    ctx.save();
    ctx.globalAlpha = 0.24 + 0.08 * Math.sin(this.time * 7 + x);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(Math.round(x), Math.round(y - 14), 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    if (fire) ctx.drawImage(fire, Math.round(x - 7), Math.round(y - 24), 14, 13);
    ctx.fillStyle = '#3b2620';
    ctx.fillRect(Math.round(x) - 2, Math.round(y) - 12, 4, 10);
    ctx.fillStyle = '#8a5b3b';
    ctx.fillRect(Math.round(x) - 1, Math.round(y) - 12, 2, 9);
    ctx.restore();
  }

  buildChestSpots() {
    const spots = [
      ['pradera', 1, 235, 1030, true], ['pradera', 1, 180, 820], ['pradera', 2, 650, 1050],
      ['bosque', 1, 180, 120], ['bosque', 2, 620, 520],
      ['ruinas', 2, 900, 250], ['ruinas', 3, 1220, 780],
      ['tundra', 3, 1800, 550], ['tundra', 3, 1450, 120],
      ['abismo', 3, 1800, 1080], ['abismo', 4, 1450, 760],
      ['cienaga', 3, 180, 1280], ['cienaga', 4, 420, 1320],
      ['volcan', 4, 720, 1280], ['volcan', 5, 850, 1320],
      ['celestial', 4, 1240, 1280], ['celestial', 5, 1380, 1320],
    ];
    for (const [zone, tier, x, y, isCamp] of spots) {
      this.addChest({ id: `chest-${zone}-${tier}-${x}`, x, y, tier, world: true, respawn: isCamp ? 60 : 180 });
    }
  }

  addChest({ id, x, y, tier, world = false, respawn = 0, bossId = null }) {
    const z = zoneAt(x, y);
    tier = world && z ? Math.max(tier || 1, z.zone || 1) : (tier || 1);
    const chest = {
      id, x, y, tier, opened: false, openT: 0, openAt: 0,
      world, bossId, respawn, spawnAt: Date.now(),
    };
    this.chests.push(chest);
    return chest;
  }

  buildShrines() {
    for (const zone of RPG_ZONES) {
      let x = zone.spawn.x + 56, y = zone.spawn.y - 36;
      if (this.collidesAt(x, y, 12)) { x = zone.spawn.x - 56; y = zone.spawn.y - 36; }
      if (this.collidesAt(x, y, 12)) { x = zone.spawn.x; y = zone.spawn.y - 48; }
      this.shrines.push({ id: `shrine-${zone.id}`, x, y, zone: zone.id, readyAt: 0 });
      this.objects.push({
        x, y, sortY: y,
        draw: (ctx) => {
          const fire = this.assets.img(`props/fire-${Math.floor(this.time * 8) % 6}.png`);
          ctx.save();
          ctx.globalAlpha = 0.2 + 0.06 * Math.sin(this.time * 6 + x);
          ctx.fillStyle = '#ffc46b';
          ctx.beginPath(); ctx.arc(Math.round(x), Math.round(y - 12), 30, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#5b4636';
          ctx.fillRect(Math.round(x) - 9, Math.round(y) - 8, 18, 7);
          ctx.fillStyle = '#7a5b42';
          ctx.fillRect(Math.round(x) - 7, Math.round(y) - 7, 14, 4);
          if (fire) ctx.drawImage(fire, Math.round(x - 10), Math.round(y - 22), 20, 18);
          ctx.restore();
        },
      });
      this.solids.push({ x: x - 10, y: y - 7, w: 20, h: 7 });
    }
    // Santuario de curación en el Campamento Seguro
    this.shrines.push({ id: 'shrine-pradera-camp', x: 205, y: 1018, zone: 'pradera', readyAt: 0 });
    this.objects.push({
      x: 205, y: 1018, sortY: 1018,
      draw: (ctx) => {
        const fire = this.assets.img(`props/fire-${Math.floor(this.time * 8) % 6}.png`);
        ctx.save();
        ctx.globalAlpha = 0.2 + 0.06 * Math.sin(this.time * 6 + 180);
        ctx.fillStyle = '#66e88a';
        ctx.beginPath(); ctx.arc(Math.round(205), Math.round(1006), 30, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#2b462b';
        ctx.fillRect(Math.round(196), Math.round(1010), 18, 7);
        ctx.fillStyle = '#3a6b3a';
        ctx.fillRect(Math.round(198), Math.round(1011), 14, 4);
        if (fire) ctx.drawImage(fire, Math.round(195), Math.round(996), 20, 18);
        ctx.restore();
      },
    });
    this.solids.push({ x: 195, y: 1011, w: 20, h: 7 });
  }

  buildZoneSigns() {
    const signs = [
      ['pradera_campamento', 160, 1060, 'Campamento Seguro · Bienvenido a la Aventura', 'Tu base de operaciones. Portal a la Taberna, cofre de suministros y curación gratuita.'],
      ['pradera', 940, 690, 'Pradera Verde', 'Colinas suaves, setos y slimes adormilados bajo el sol.'],
      ['bosque', 740, 610, 'Bosque Otoñal', 'Hojas de cobre, duendes bomberos y orcos que no duermen.'],
      ['ruinas', 980, 100, 'Ruinas Malditas', 'Columnas rotas, ojos que flotan y un ejército de huesos.'],
      ['ruinas', 1580, 100, 'Ruinas Malditas', 'Columnas rotas, ojos que flotan y un ejército de huesos.'],
      ['tundra', 1620, 610, 'Tundra Helada', 'Viento gélido, lobos de escarcha y secretos bajo la nieve.'],
      ['abismo', 1620, 690, 'Abismo Oscuro', 'Profundidades sin luz, criaturas del vacío y tesoros malditos.'],
      ['cienaga', 180, 180, 'Ciénaga Fétida', 'Lodo venenoso, brujas del pantano y hongos gigantes.'],
      ['volcan', 180, 980, 'Volcán Ardiente', 'Ríos de lava, gólems de magma y el corazón del fuego.'],
      ['celestial', 1800, 180, 'Ciudadela Celestial', 'Nubes doradas, guardianes alados y la cima del mundo.'],
    ];
    for (const [zone, x, y, title, desc] of signs) {
      this.objects.push({ sprite: 'rpg/props/sign.png', x, y, scale: 2.1, sortY: y, shadowW: 10 });
      this.baseInteractables.push({
        id: `sign-${zone}-${x}`, x, y, radius: 34, priority: 8, icon: '➜',
        label: title, sub: desc,
        action: () => this.app.ui.openWorldMap(this),
      });
    }
  }

  buildReturnPortal() {
    // Portal en el Campamento Seguro de Pradera - zona de inicio
    this.returnPortal = { x: 1480, y: 4760 };
    this.objects.push({
      x: this.returnPortal.x, y: this.returnPortal.y, sortY: this.returnPortal.y,
      draw: (ctx) => this.drawPortal(ctx, this.returnPortal.x, this.returnPortal.y),
    });
    this.baseInteractables.push({
      id: 'return-portal', x: this.returnPortal.x, y: this.returnPortal.y - 8, radius: 42, priority: 15, icon: '⌂',
      label: 'Portal a la Taberna', sub: 'Volver a la Taberna Central con el botín.',
      action: () => this.app.ui.openAdventureExit(this),
    });
  }

  drawPortal(ctx, x, y) {
    const t = this.time;
    const BOX = { w: 60, h: 66, ox: 30, oy: 54 };
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    crisp(ctx, BOX, 0.3 + 0.14 * Math.sin(t * 2.5), (g) => { g.fillStyle = '#66d8e8'; g.beginPath(); g.ellipse(0, -18, 22, 30, 0, 0, Math.PI * 2); g.fill(); }, 'portal-glow');
    crisp(ctx, BOX, 0.9, (g) => { g.strokeStyle = '#a8f0ff'; g.lineWidth = 2; g.beginPath(); g.ellipse(0, -18, 15, 23, 0, 0, Math.PI * 2); g.stroke(); }, 'portal-ring');
    crisp(ctx, BOX, 0.75, (g) => {
      g.strokeStyle = '#e6ffff'; g.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        const a = t * 1.4 + (i / 4) * Math.PI * 2;
        g.beginPath(); g.ellipse(0, -18, 7 + i * 2, 15 + i * 3, a, 0, Math.PI * 1.2); g.stroke();
      }
    });
    ctx.fillStyle = '#2b1d3a';
    ctx.fillRect(-18, 0, 36, 6);
    ctx.fillStyle = '#4b3560';
    ctx.fillRect(-15, 1, 30, 3);
    ctx.restore();
  }

  /* ------------------------------------------------------------------ */
  /* Spawns y enemigos                                                  */
  /* ------------------------------------------------------------------ */
  spawnAll() {
    for (const zone of RPG_ZONES) {
      const def = RPG_BOSSES[zone.bossId];
      this.bosses.set(def.id, this.makeBoss(def, zone));
      this.spawnZoneEnemies(zone);
    }
  }

  spawnZoneEnemies(zone) {
    const types = zone.enemies;
    const count = ENEMY_COUNT[zone.id] || 6;
    const rnd = cloneRng(4100 + zone.zone * 113);
    // Safe camp area for Pradera (no enemies spawn here)
    const safeCamp = zone.id === 'pradera' ? { x: 820, y: 4420, w: 640, h: 560 } : null;
    for (let i = 0; i < count; i++) {
      const type = types[i % types.length];
      let x = zone.spawn.x + (rnd() - 0.5) * 1400, y = zone.spawn.y + (rnd() - 0.5) * 1400, tries = 0;
      while ((sampleContinent(x, y).zone.id !== zone.id || this.nearBossArena(x, y, 130) || this.collidesAt(x, y, 10) || dist(x, y, 1480, 4720) < 280) && tries++ < 80) {
        x = 140 + rnd() * (WORLD_W - 280); y = 140 + rnd() * (WORLD_H - 280);
      }
      const e = this.makeEnemy(type, x, y, `${zone.id}-${type}-${i}`);
      this.enemies.set(e.id, e);
    }
  }

  makeEnemy(type, x, y, id) {
    const def = RPG_ENEMIES[type];
    return {
      id, type, name: def.name, x, y, homeX: x, homeY: y,
      hp: def.hp, maxHp: def.hp, dmg: def.dmg, speed: def.speed,
      radius: def.radius, aggro: def.aggro, range: def.range,
      cooldown: def.cooldown, cd: rand(0.2, 1.2), kind: def.kind, projectile: def.projectile,
      def: def.defense || 0, xp: def.xp, coins: def.coins, materials: def.materials,
      color: def.color, state: 'idle', animT: rand(0, 3), moving: false,
      dir: 'down', attackT: 0, telegraph: null, target: { x, y },
      wanderT: rand(0.5, 2.5), dead: false, deathT: 0, lastHitBy: null,
      burn: null, slowUntil: 0, stunUntil: 0, hitFlash: 0,
      respawnAt: 0, seed: Math.random() * 999,
    };
  }

  makeBoss(def, zone) {
    return {
      id: def.id, type: def.id, name: def.name, zone: zone.id,
      x: zone.bossSpawn.x, y: zone.bossSpawn.y, homeX: zone.bossSpawn.x, homeY: zone.bossSpawn.y,
      hp: def.hp, maxHp: def.hp, dmg: def.dmg, speed: def.speed, radius: def.radius,
      coins: def.coins, chestTier: bossChestTier(def, def.final), xp: def.xp,
      color: def.color, accent: def.accent, attacks: def.attacks, enrageAt: def.enrage,
      state: 'dormant', stateT: 0, animT: 0, cd: 2.5, attack: null, telegraph: null,
      dead: false, deathT: 0, hitFlash: 0, dir: 'down', enraged: false,
      target: { x: zone.bossSpawn.x, y: zone.bossSpawn.y }, lastHitBy: null,
      respawnAt: 0, seed: Math.random() * 999,
    };
  }

  wakeBoss(id) {
    const boss = this.bosses.get(id);
    if (!boss || boss.state !== 'dormant' || boss.dead) {
      if (boss?.state === 'dead') this.app.ui.toast(`${boss.name} volverá a levantarse pronto.`, 'info');
      return;
    }
    boss.state = 'idle';
    boss.cd = 1.4;
    this.bossBar = boss;
    this.particles.confetti(boss.x, boss.y - 20, 28);
    this.app.ui.toast(`¡${boss.name} despierta! ${RPG_BOSSES[id].lore}`, 'warn', 5200);
    sfx.level?.();
    if (this.isHost) this.netEvent({ type: 'bossWake', bossId: id });
  }

  resetBoss(boss) {
    const def = RPG_BOSSES[boss.id];
    boss.hp = def.hp;
    boss.maxHp = def.hp;
    boss.state = 'dormant';
    boss.dead = false;
    boss.deathT = 0;
    boss.enraged = false;
    boss.cd = 2.5;
    boss.attack = null;
    boss.telegraph = null;
    boss.x = boss.homeX;
    boss.y = boss.homeY;
    boss.respawnAt = 0;
  }

  /* ------------------------------------------------------------------ */
  /* Red cooperativa                                                    */
  /* ------------------------------------------------------------------ */
  syncRoom(room) {
    if (!room || (room.mode && room.mode !== 'adventure')) return;
    this.room = room;
    this.ownId = this.app.net?.youId || 'solo';
    this.hostId = room.hostId || this.ownId;
    this.isHost = !this.app.net?.joined || this.hostId === this.ownId;
    const seen = new Set();
    for (const p of room.players || []) {
      if (p.id === this.ownId) continue;
      seen.add(p.id);
      let r = this.remotes.get(p.id);
      if (!r) {
        r = {
          id: p.id, name: p.name, char: p.char, pet: p.pet, petLevel: p.petLevel,
          x: p.x, y: p.y, tx: p.x, ty: p.y, dir: p.dir, moving: p.moving,
          animT: rand(0, 4), hp: 1, maxHp: 1, hpShown: 0, lastSeen: performance.now(),
          petX: p.x - 18, petY: p.y + 4, petDir: p.dir, petMoving: false, petAnim: 0,
        };
        this.remotes.set(p.id, r);
      } else {
        r.tx = p.x; r.ty = p.y; r.dir = p.dir; r.moving = p.moving;
        r.name = p.name; r.char = p.char; r.pet = p.pet; r.lastSeen = performance.now();
      }
      if (!this.syncedToMe) {
        const me = room.players.find((q) => q.id === this.ownId);
        if (me) {
          this.player.x = me.x; this.player.y = me.y;
          this.pet.x = me.x - 18; this.pet.y = me.y + 4;
          this.syncedToMe = true;
          this.snapCamera();
        }
      }
    }
    for (const id of [...this.remotes.keys()]) if (!seen.has(id)) this.remotes.delete(id);
  }

  setHost(hostId) {
    this.hostId = hostId;
    this.isHost = !this.app.net?.joined || hostId === this.ownId;
    this.app.ui.toast(this.isHost ? 'Ahora tú guías la aventura del grupo.' : 'El grupo sigue a otro aventurero.', 'info');
  }

  broadcastSnapshot(force = false) {
    if (!this.isHost || !this.app.net?.joined) return;
    this.app.net.rpgSnapshot?.(this.snapshot());
  }

  snapshot() {
    return {
      t: Date.now(),
      hostId: this.ownId,
      enemies: [...this.enemies.values()].map((e) => ({
        id: e.id, type: e.type, x: Math.round(e.x * 10) / 10, y: Math.round(e.y * 10) / 10,
        hp: Math.max(0, Math.round(e.hp)), maxHp: e.maxHp, dead: e.dead,
        state: e.state, dir: e.dir, attackT: e.attackT, telegraph: e.telegraph,
        burn: e.burn ? { until: e.burn.until, dps: e.burn.dps } : null,
        slowUntil: e.slowUntil, stunUntil: e.stunUntil,
      })),
      bosses: [...this.bosses.values()].map((b) => ({
        id: b.id, x: Math.round(b.x), y: Math.round(b.y), hp: Math.max(0, Math.round(b.hp)),
        maxHp: b.maxHp, state: b.state, dead: b.dead, enraged: b.enraged, dir: b.dir,
        attack: b.attack, telegraph: b.telegraph, stateT: b.stateT,
      })),
      projectiles: this.projectiles.map((p) => ({
        id: p.id, x: Math.round(p.x), y: Math.round(p.y), kind: p.kind, vx: p.vx, vy: p.vy,
      })),
      chests: this.chests.map((c) => ({
        id: c.id, x: c.x, y: c.y, tier: c.tier, opened: c.opened, openT: c.openT,
        world: c.world, bossId: c.bossId, respawn: c.respawn, spawnAt: c.spawnAt,
      })),
    };
  }

  applySnapshot(snap) {
    if (!snap || this.isHost) return;
    const now = Date.now();
    for (const s of snap.enemies || []) {
      let e = this.enemies.get(s.id);
      if (!e) {
        e = this.makeEnemy(s.type, s.x, s.y, s.id);
        this.enemies.set(s.id, e);
      }
      e.tx = s.x; e.ty = s.y;
      if (e.x == null || dist(e.x, e.y, s.x, s.y) > 180) { e.x = s.x; e.y = s.y; }
      e.hp = s.hp; e.maxHp = s.maxHp; e.dead = s.dead; e.state = s.state;
      e.dir = s.dir; e.attackT = s.attackT; e.telegraph = s.telegraph;
      e.burn = s.burn; e.slowUntil = s.slowUntil; e.stunUntil = s.stunUntil;
      e.lastSnap = now;
    }
    for (const id of [...this.enemies.keys()]) {
      if (!(snap.enemies || []).some((s) => s.id === id)) this.enemies.delete(id);
    }
    for (const s of snap.bosses || []) {
      let b = this.bosses.get(s.id);
      if (!b) continue;
      b.tx = s.x; b.ty = s.y;
      if (b.state === 'dormant' && s.state !== 'dormant') { b.x = s.x; b.y = s.y; }
      b.x = lerp(b.x, s.x, 0.35); b.y = lerp(b.y, s.y, 0.35);
      b.hp = s.hp; b.maxHp = s.maxHp; b.state = s.state; b.dead = s.dead;
      b.enraged = s.enraged; b.dir = s.dir; b.attack = s.attack; b.telegraph = s.telegraph; b.stateT = s.stateT;
      if (b.state !== 'dormant' && b.state !== 'dead') this.bossBar = b;
    }
    this.projectiles = (snap.projectiles || []).map((p) => ({ ...p, ttl: 1.2, radius: 6 }));
    for (const s of snap.chests || []) {
      let c = this.chests.find((x) => x.id === s.id);
      if (!c) { c = { ...s, openAt: 0 }; this.chests.push(c); }
      else Object.assign(c, s);
    }
    this.chests = this.chests.filter((c) => (snap.chests || []).some((s) => s.id === c.id));
  }

  handleRemoteAction(data) {
    if (!this.isHost || !data) return;
    const src = data.playerId || data.from;
    if (data.type === 'attack') this.resolveAttack(data, src);
    else if (data.type === 'skill') this.resolveSkill(data, src);
    else if (data.type === 'openChest') this.openChestById(data.chestId, src, true);
    else if (data.type === 'reflect') {
      const e = this.enemies.get(data.enemyId);
      const b = this.bosses.get(data.enemyId);
      if (e && !e.dead) this.damageEnemy(e, Math.max(1, Number(data.amount) || 1), src, { silent: true });
      else if (b && !b.dead) this.damageBoss(b, Math.max(1, Number(data.amount) || 1), src, {});
    }
  }

  handleEvent(data) {
    if (!data) return;
    if (data.type === 'playerHit') {
      if (data.to === this.ownId) this.applyLocalDamage(data.amount, data.enemyId || data.bossId);
    } else if (data.type === 'reward') {
      if (data.to === this.ownId) this.applyReward(data);
    } else if (data.type === 'loot') {
      if (data.to === this.ownId) this.applyLoot(data.loot, data.chestTier);
    } else if (data.type === 'bossDown') {
      this.onBossDown(data);
    } else if (data.type === 'bossWake') {
      const b = this.bosses.get(data.bossId);
      if (b && b.state === 'dormant') { b.state = 'idle'; this.bossBar = b; }
    } else if (data.type === 'chestOpened') {
      if (data.by !== this.ownId) this.app.ui.toast(`${data.name || 'Alguien'} abrió ${data.chestName}.`, 'info');
    } else if (data.type === 'toast') {
      this.app.ui.toast(data.text, data.kind || 'info');
    } else if (data.type === 'hitFx') {
      this.particles.float(data.x, data.y, data.text, data.color, { size: data.crit ? 11 : 8 });
      this.particles.impact(data.x, data.y - 4, data.crit ? '#fff3c9' : '#ffffff', !!data.crit);
      if (data.slash) this.spawnSlash(data.x, data.y, data.angle || 0, data.crit);
    }
  }

  netEvent(data) {
    if (!this.isHost || !this.app.net?.joined) return;
    this.app.net.rpgEvent?.(data);
  }

  sendAction(data) {
    if (!this.app.net?.joined || this.isHost) return;
    this.app.net.rpgAction?.({ ...data, playerId: this.ownId });
  }

  /* ------------------------------------------------------------------ */
  /* Movimiento y entrada                                               */
  /* ------------------------------------------------------------------ */
  collidesAt(x, y, r = 6) { return super.collidesAt(x, y, r) || !!sampleContinent(x, y).isWater || !!sampleContinent(x, y).isCliff; }
  speedMult() {
    const stats = this.stats || Save.rpgStats();
    return super.speedMult() * (stats.speed || 1) * (this.dashT > 0 ? 3.1 : 1);
  }

  updateMovement(dt) {
    if (this.dead) { this.player.moving = false; return; }
    if (this.dashT > 0) {
      this.dashT -= dt;
      const stats = this.stats;
      const sp = this.baseSpeed * 3.4;
      this.tryMove(this.player, this.dashDir.x * sp * dt, this.dashDir.y * sp * dt, this.player.radius ?? 6);
      this.player.moving = true;
      this.player.animT += dt;
      this.player.dir = Math.abs(this.dashDir.x) > Math.abs(this.dashDir.y)
        ? (this.dashDir.x > 0 ? 'right' : 'left')
        : (this.dashDir.y > 0 ? 'down' : 'up');
      if (Math.random() < dt * 30) this.particles.dust(this.player.x, this.player.y + 2, '#d8c49a');
      if (this.dashT <= 0) this.iframes = Math.max(this.iframes, 0.18);
      return;
    }
    super.updateMovement(dt);
  }

  shake(v) { this.screenShake = Math.max(this.screenShake || 0, v); }

  updateCamera(dt) {
    if (this.screenShake > 0) {
      this.screenShake = Math.max(0, this.screenShake - dt * 3);
    }
    super.updateCamera(dt);
  }

  enterZone(zone, silent = false) {
    if (!zone || this.zone?.id === zone.id) return;
    this.zone = zone;
    this.lastZoneId = zone.id;
    this.app.ui.setZone({
      kicker: zone.kicker, name: zone.name,
      sub: `${zone.description}`,
    });
    if (!silent) {
      this.app.ui.showZoneBanner?.(zone.kicker, zone.name, zone.description, 3800);
      sfx.level?.();
    }
    this.app.ui.syncRpgHud?.(this);
  }

  /* ------------------------------------------------------------------ */
  /* Combate del jugador                                                */
  /* ------------------------------------------------------------------ */
  _bindKeys() {
    this._keyHandler = (e) => {
      if (!this.app._canPlay?.() || this.app.ui?.modalOpen || this.app.ui?.chatOpen) return;
      const k = e.key.toLowerCase();
      if (e.code === 'Space' || k === 'j') { e.preventDefault(); if (!e.repeat) this.attack(); }
      else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || k === 'k') { e.preventDefault(); if (!e.repeat) this.dash(); }
      else if (k === 'f') { e.preventDefault(); if (!e.repeat) this.useSkill(); }
      else if (k === 'q') { e.preventDefault(); if (!e.repeat) this.quickHeal(); }
      else if (/^[1-5]$/.test(k)) { e.preventDefault(); if (!e.repeat) this.useQuickSlot(Number(k) - 1); }
      else if (k === 'm') { e.preventDefault(); this.app.ui.openWorldMap(this); }
      else if (k === 'i' || k === 'b') { e.preventDefault(); this.app.ui.openEquipment(this); }
      else if (k === 't') { e.preventDefault(); this.app.ui.openTalentTree(this); }
    };
    window.addEventListener('keydown', this._keyHandler);
  }

  findAimTarget(range = 140) {
    const p = this.player;
    let best = null;
    let bestScore = Infinity;
    for (const e of this.enemies.values()) {
      if (e.dead) continue;
      const d = dist(p.x, p.y, e.x, e.y);
      if (d > range) continue;
      const score = d - (e.state === 'idle' ? 0 : 6);
      if (score < bestScore) { bestScore = score; best = { id: e.id, x: e.x, y: e.y, radius: e.radius, boss: false }; }
    }
    for (const b of this.bosses.values()) {
      if (b.dead || b.state === 'dormant') continue;
      const d = dist(p.x, p.y, b.x, b.y);
      if (d > range + 18) continue;
      const score = d + 10;
      if (score < bestScore) { bestScore = score; best = { id: b.id, x: b.x, y: b.y, radius: b.radius, boss: true }; }
    }
    return best;
  }

  attack() {
    if (this.dead) return false;
    if (this.attackCd > 0) {
      // Buffer de entrada: si el jugador pulsa justo al final, el golpe sale solo.
      if (this.attackCd <= 0.14) this.bufferedAttack = true;
      return false;
    }
    this.stats = Save.rpgStats();
    const p = this.player;
    this.bufferedAttack = false;
    const inCombo = this.comboTimer > 0;
    this.combo = inCombo ? (this.combo + 1) % 3 : 0;
    this.comboTimer = 0.9;
    const mult = [1, 1.18, 1.55][this.combo];
    const range = this.combo === 2 ? 170 : 145;
    const target = this.findAimTarget(range);
    let angle;
    let aimX;
    let aimY;
    if (target) {
      const dx = target.x - p.x;
      const dy = (target.y - 4) - (p.y - 4);
      const d = Math.hypot(dx, dy) || 1;
      angle = Math.atan2(dy, dx);
      aimX = dx / d;
      aimY = dy / d;
      this.attackDir = Math.abs(aimX) > Math.abs(aimY) ? (aimX > 0 ? 'right' : 'left') : (aimY > 0 ? 'down' : 'up');
      this.aimTargetId = target.id;
    } else {
      this.attackDir = p.dir || 'down';
      const v = DIR_VEC[this.attackDir] || DIR_VEC.down;
      angle = Math.atan2(v.y, v.x);
      aimX = v.x;
      aimY = v.y;
      this.aimTargetId = null;
    }
    this.aimAngle = angle;
    this.attackCd = 0.3;
    this.attackT = 0.2;
    const reach = this.combo === 2 ? 26 : 23;
    const cx = p.x + aimX * reach;
    const cy = p.y - 4 + aimY * reach;
    const radius = this.combo === 2 ? 46 : 36;
    this.spawnSlash(cx, cy, angle, this.combo === 2);
    sfx.tap?.();
    const data = {
      x: p.x, y: p.y, cx, cy, radius, dir: this.attackDir, combo: this.combo,
      stats: this.stats, mult, ax: aimX, ay: aimY,
    };
    if (this.isHost) this.resolveAttack(data, this.ownId);
    else this.sendAction({ type: 'attack', ...data });
    return true;
  }

  resolveAttack(data, sourceId) {
    const stats = data.stats || Save.rpgStats();
    const mult = data.mult || [1, 1.18, 1.55][data.combo || 0];
    const cx = Number(data.cx), cy = Number(data.cy);
    const radius = Number(data.radius) || 34;
    const fallback = DIR_VEC[data.dir] || DIR_VEC.down;
    const ax = Number.isFinite(Number(data.ax)) ? Number(data.ax) : fallback.x;
    const ay = Number.isFinite(Number(data.ay)) ? Number(data.ay) : fallback.y;
    let hits = 0;
    for (const e of this.enemies.values()) {
      if (e.dead) continue;
      if (dist(cx, cy, e.x, e.y - 4) > radius + e.radius) continue;
      hits++;
      const crit = Math.random() < (stats.crit || 0.12);
      let dmg = (stats.atk || 10) * mult * (0.9 + Math.random() * 0.2);
      if (crit) dmg *= 2;
      dmg = Math.max(1, Math.round(dmg - (e.def || 0) * 0.5));
      this.damageEnemy(e, dmg, sourceId, { crit, stats, ax, ay, knock: 136 + (data.combo === 2 ? 54 : 0) });
      if (stats.weapon?.effect === 'burn' || stats.weapon?.effect === 'drain') {
        e.burn = { until: this.time + 4, dps: Math.max(1, (stats.atk || 10) * 0.22) };
      }
      if (stats.weapon?.effect === 'slow') e.slowUntil = this.time + 3;
      if (stats.weapon?.effect === 'stun' && data.combo === 2) e.stunUntil = this.time + 1.2;
      if (stats.lifesteal > 0) this.healPlayer(dmg * stats.lifesteal, false);
    }
    for (const b of this.bosses.values()) {
      if (b.dead || b.state === 'dormant') continue;
      if (dist(cx, cy, b.x, b.y - 10) > radius + b.radius) continue;
      hits++;
      const crit = Math.random() < (stats.crit || 0.12);
      let dmg = (stats.atk || 10) * mult * (0.9 + Math.random() * 0.2);
      if (crit) dmg *= 2;
      dmg = Math.max(1, Math.round(dmg * 0.9));
      this.damageBoss(b, dmg, sourceId, { crit, stats, ax, ay, knock: 42 });
      if (stats.lifesteal > 0) this.healPlayer(dmg * stats.lifesteal, false);
    }
    if (hits) this.hitstop = Math.max(this.hitstop, data.combo === 2 ? 0.075 : 0.045);
    return hits;
  }

  useSkill() {
    if (this.dead || this.skillCd > 0) return false;
    this.stats = Save.rpgStats();
    const p = this.player;
    const cls = this.stats.rpgClass || "knight";
    const effect = cls === "mage" ? "burn" : cls === "archer" ? "wind" : (this.stats.weapon?.effect || "stun");
    const cooldown = cls === "archer" ? 3.5 : cls === "mage" ? 4.5 : 5.0;
    this.skillCd = cooldown;
    const aim = this.findAimTarget(210);
    const v = aim ? { x: (aim.x - p.x) / (dist(p.x, p.y, aim.x, aim.y) || 1), y: (aim.y - p.y) / (dist(p.x, p.y, aim.x, aim.y) || 1) } : (DIR_VEC[p.dir] || DIR_VEC.down);
    const baseAng = Math.atan2(v.y, v.x);

    if (cls === "archer") {
      // Disparo triple de flechas rápidas a distancia
      for (const spread of [-0.22, 0, 0.22]) {
        const a = baseAng + spread;
        this.projectiles.push({
          from: "player", ownerId: this.ownId, x: p.x + Math.cos(a) * 14, y: p.y - 8 + Math.sin(a) * 14,
          vx: Math.cos(a) * 240, vy: Math.sin(a) * 240, r: 5,
          dmg: Math.max(4, Math.round(this.stats.atk * 1.15 * (this.stats.skillMult || 1))),
          color: "#a8e86b", t: 0, ttl: 0.9,
        });
      }
      this.particles.sparkle(p.x, p.y - 10, "#a8e86b", 10);
    } else if (cls === "mage") {
      // Orbe Arcano explosivo de largo alcance
      this.projectiles.push({
        from: "player", ownerId: this.ownId, x: p.x + Math.cos(baseAng) * 16, y: p.y - 10 + Math.sin(baseAng) * 16,
        vx: Math.cos(baseAng) * 195, vy: Math.sin(baseAng) * 195, r: 9,
        dmg: Math.max(6, Math.round(this.stats.atk * 1.65 * (this.stats.skillMult || 1))),
        color: "#c77dff", t: 0, ttl: 1.1,
      });
      this.fx.push({ kind: "ring", x: p.x, y: p.y - 6, t: 0, ttl: 0.45, r: 42, color: "#c77dff" });
      this.particles.sparkle(p.x, p.y - 10, "#c77dff", 14);
    } else {
      // Tajo Giratorio del Caballero en área
      this.fx.push({ kind: "ring", x: p.x, y: p.y - 6, t: 0, ttl: 0.6, r: 74, color: "#f2ce6b" });
      this.particles.confetti(p.x, p.y - 18, 16);
      this.particles.sparkle(p.x, p.y - 10, "#f2ce6b", 12);
    }
    sfx.level?.();
    const data = { type: "skill", x: p.x, y: p.y, effect, stats: this.stats, radius: cls === "knight" ? 84 : 45 };
    if (this.isHost) this.resolveSkill(data, this.ownId);
    else this.sendAction(data);
    return true;
  }

  resolveSkill(data, sourceId) {
    const stats = data.stats || Save.rpgStats();
    const p = { x: Number(data.x), y: Number(data.y) };
    const effect = data.effect || 'burst';
    const radius = data.radius || 78;
    const angles = [-0.5, 0, 0.5];
    for (const e of this.enemies.values()) {
      if (e.dead) continue;
      if (dist(p.x, p.y, e.x, e.y) > radius + e.radius) continue;
      let dmg = (stats.atk || 10) * (effect === 'stun' ? 1.8 : 1.3);
      dmg = Math.max(1, Math.round(dmg * (0.9 + Math.random() * 0.2)));
      this.damageEnemy(e, dmg, sourceId, { crit: false, stats, skill: true });
      if (effect === 'burn' || effect === 'drain') e.burn = { until: this.time + 5, dps: Math.max(1, stats.atk * 0.3) };
      if (effect === 'slow') e.slowUntil = this.time + 4;
      if (effect === 'stun') e.stunUntil = this.time + 2;
      if (effect === 'drain' && stats.lifesteal > 0) this.healPlayer(dmg * stats.lifesteal, false);
    }
    for (const b of this.bosses.values()) {
      if (b.dead || b.state === 'dormant') continue;
      if (dist(p.x, p.y, b.x, b.y) > radius + b.radius) continue;
      let dmg = (stats.atk || 10) * 1.35;
      dmg = Math.max(1, Math.round(dmg));
      this.damageBoss(b, dmg, sourceId, { crit: false, stats, skill: true });
      if (effect === 'burn') b.burn = { until: this.time + 4, dps: Math.max(1, stats.atk * 0.25) };
      if (effect === 'slow') b.slowUntil = this.time + 3;
      if (effect === 'stun') b.stunUntil = this.time + 1.2;
      if (stats.lifesteal > 0) this.healPlayer(dmg * stats.lifesteal, false);
    }
    // visual
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      this.particles.sparkle(p.x + Math.cos(a) * rand(10, radius), p.y + Math.sin(a) * rand(6, radius * 0.6), effect === 'burn' ? '#ff9a3c' : '#d68cff', 1);
    }
  }

  dash() {
    if (this.dead || this.dashCd > 0) return false;
    this.stats = Save.rpgStats();
    // Cancelación de recuperación: el esquive interrumpe la animación de ataque.
    const cancelsAttack = this.attackT > 0 || this.attackCd > 0.12;
    if (cancelsAttack) {
      this.attackT = 0;
      this.attackCd = 0;
      this.bufferedAttack = false;
      this.dodgeCancelT = 0.22;
      this.spawnSlash(this.player.x + 10, this.player.y - 10, -0.8, true);
      this.particles.sparkle(this.player.x, this.player.y - 14, '#f2ce6b', 7);
    }
    this.dashCd = this.stats.dashCd || 1.8;
    this.dashT = 0.18;
    this.iframes = Math.max(this.iframes, 0.42);
    const input = this.app.input.enabled ? this.app.input.vector : { x: 0, y: 0 };
    if (Math.abs(input.x) + Math.abs(input.y) > 0.1) {
      const len = Math.hypot(input.x, input.y);
      this.dashDir = { x: input.x / len, y: input.y / len };
    } else {
      const v = DIR_VEC[this.player.dir] || DIR_VEC.down;
      this.dashDir = { ...v };
    }
    this.player.dir = Math.abs(this.dashDir.x) > Math.abs(this.dashDir.y)
      ? (this.dashDir.x > 0 ? 'right' : 'left')
      : (this.dashDir.y > 0 ? 'down' : 'up');
    this.particles.dust(this.player.x, this.player.y + 2, '#e6d3a3');
    sfx.go?.();
    return true;
  }

  useQuickSlot(index) {
    if (this.dead) return false;
    if (index === 0) return this.useSkill();
    const slot = Math.max(0, Math.min(3, index - 1));
    if (this.quickCds[slot] > 0) {
      sfx.error?.();
      return false;
    }
    const entry = Save.hotbar()[slot];
    if (!entry) {
      this.app.ui.toast('Ranura rápida vacía. Asígnala desde Equipo y mochila (I).', 'info');
      return false;
    }
    let used = false;
    if (entry === 'potion') {
      const rpg = Save.rpg();
      if ((rpg.potions || 0) <= 0) {
        this.app.ui.toast('No te quedan pociones. Abre cofres o vence enemigos.', 'bad');
        sfx.error?.();
      } else {
        Save.usePotion();
        this.healPlayer(Math.round(Save.rpgStats().maxHp * 0.45), true);
        this.app.ui.toast('Poción rápida. +45% de vida.', 'good');
        used = true;
      }
    } else if (entry.startsWith('food:')) {
      const id = entry.slice(5);
      const food = (this.assets.manifest.food || []).find((f) => f.id === id);
      if (!food || Save.itemCount(id) <= 0) {
        this.app.ui.toast('Esa comida se acabó. Asigna otra en la mochila.', 'bad');
        sfx.error?.();
      } else {
        Save.takeItem(id, 1);
        const heal = 22 + (food.hearts || 8) * 2;
        this.healPlayer(heal, true);
        const buff = buffForFood(food);
        if (buff) this.app.useBuff(buff, food.name);
        this.app.ui.toast(`Comiste ${food.name}. +${heal} vida.`, 'good');
        used = true;
      }
    }
    if (used) {
      this.quickCds[slot] = 1.6;
      this.quickCd = 1.6;
      sfx.tap?.();
      this.app.ui.syncRpgHud?.(this);
    }
    return used;
  }

  quickHeal() {
    if (this.dead) return false;
    const stats = Save.rpgStats();
    const rpg = Save.rpg();
    if ((rpg.potions || 0) > 0) {
      Save.usePotion();
      this.healPlayer(Math.round(stats.maxHp * 0.45), true);
      this.app.ui.toast('Bebiste una poción. +45% de vida.', 'good');
      return true;
    }
    const food = (this.assets.manifest.food || [])
      .map((f) => ({ ...f, count: Save.itemCount(f.id) }))
      .filter((f) => f.count > 0)
      .sort((a, b) => (b.hearts || 0) - (a.hearts || 0))[0];
    if (!food) {
      this.app.ui.toast('No te queda comida ni pociones. Los cofres y enemigos sueltan pociones.', 'bad');
      sfx.error?.();
      return false;
    }
    Save.takeItem(food.id, 1);
    const heal = 22 + (food.hearts || 8) * 2;
    this.healPlayer(heal, true);
    const buff = buffForFood(food);
    if (buff) this.app.useBuff(buff, food.name);
    this.app.ui.toast(`Comiste ${food.name}. +${heal} vida${buff ? ' y un poder de comida' : ''}.`, 'good');
    return true;
  }

  healPlayer(amount, show = true) {
    const stats = Save.rpgStats();
    this.stats = stats;
    if (this.dead) return;
    const before = this.hp;
    this.hp = Math.min(stats.maxHp, this.hp + amount);
    const gained = Math.round(this.hp - before);
    if (gained > 0 && show) {
      this.particles.float(this.player.x, this.player.y - 34, `+${gained}`, '#8fe89a', { size: 8 });
      this.particles.hearts(this.player.x, this.player.y - 18);
    }
  }

  applyLocalDamage(amount, enemyId = null) {
    if (this.dead || this.iframes > 0) return;
    const stats = Save.rpgStats();
    this.stats = stats;
    const reduction = clamp((stats.def || 0) / 100, 0, 0.65);
    const dmg = Math.max(1, Math.round(amount * (1 - reduction)));
    this.hp -= dmg;
    if (stats.reflect > 0) {
      const reflected = Math.max(1, Math.round(dmg * stats.reflect));
      const boss = enemyId ? this.bosses.get(enemyId) : null;
      const enemy = enemyId ? this.enemies.get(enemyId) : null;
      if (this.isHost) {
        if (boss && !boss.dead) this.damageBoss(boss, reflected, this.ownId, {});
        else if (enemy && !enemy.dead) this.damageEnemy(enemy, reflected, this.ownId, { silent: true });
      } else if (enemyId) {
        this.sendAction({ type: 'reflect', enemyId, amount: reflected });
      }
      if (boss || enemy) this.particles.sparkle(this.player.x, this.player.y - 20, '#d68cff', 5);
    }
    this.hurtFlash = 0.45;
    this.screenShake = 0.32;
    this.particles.float(this.player.x, this.player.y - 34, `-${dmg}`, '#ff6b6b', { size: 9 });
    this.particles.sparkle(this.player.x, this.player.y - 14, '#e05a5a', 8);
    sfx.error?.();
    if (this.hp <= 0) this.die();
    this.app.ui.syncRpgHud?.(this);
  }

  damagePlayerFromEnemy(raw, enemyId) {
    if (this.isHost) this.applyLocalDamage(raw, enemyId);
    else this.netEvent({ type: 'playerHit', to: this.ownId, amount: raw, enemyId });
  }

  die() {
    if (this.dead) return;
    this.dead = true;
    this.hp = 0;
    this.respawnAt = this.time + 1.6;
    this.particles.confetti(this.player.x, this.player.y - 20, 26);
    this.app.ui.showZoneBanner?.('Has caído', 'La aventura no termina aquí', 'Volverás en el próximo latido.', 2200);
    this.app.ui.toast('Has caído. Reaparecerás en la entrada de la zona.', 'bad', 3600);
    sfx.lose?.();
    this.app.ui.syncRpgHud?.(this);
  }

  respawn() {
    const zone = this.zone || ZONE_BY_ID.pradera;
    this.player.x = zone.spawn.x;
    this.player.y = zone.spawn.y;
    this.pet.x = this.player.x - 18;
    this.pet.y = this.player.y + 4;
    this.hp = Save.rpgStats().maxHp;
    this.dead = false;
    this.iframes = 2.2;
    this.attackCd = 0;
    this.skillCd = 0;
    this.dashCd = 0;
    this.quickCd = 0;
    this.quickCds = [0, 0, 0, 0];
    this.hitstop = 0;
    this.snapCamera();
    this.particles.sparkle(this.player.x, this.player.y - 20, '#a8f0ff', 18);
    this.app.ui.syncRpgHud?.(this);
  }

  /* ------------------------------------------------------------------ */
  /* Daño a enemigos y jefes                                            */
  /* ------------------------------------------------------------------ */
  damageEnemy(e, amount, sourceId, opts = {}) {
    if (!e || e.dead) return;
    e.hp -= amount;
    e.hitFlash = 0.2;
    e.lastHitBy = sourceId || this.ownId;
    if (opts.knock) {
      const ax = Number.isFinite(opts.ax) ? opts.ax : 0;
      const ay = Number.isFinite(opts.ay) ? opts.ay : -1;
      e.knockX = ax * opts.knock;
      e.knockY = ay * opts.knock + 26;
      e.knockT = opts.crit ? 0.24 : 0.17;
    }
    if (!opts.silent) this.hitstop = Math.max(this.hitstop, opts.crit ? 0.07 : 0.032);
    if (opts.stats?.weapon?.effect === 'slow') e.slowUntil = this.time + 2.5;
    if (opts.stats?.weapon?.effect === 'stun') e.stunUntil = this.time + 0.8;
    const color = opts.crit ? '#ffd45e' : '#ff8a8a';
    const text = opts.crit ? `¡${amount}!` : `${amount}`;
    if (this.isHost && sourceId !== this.ownId) {
      this.netEvent({ type: 'hitFx', x: e.x, y: e.y - 28, text, color, crit: opts.crit, slash: !!opts.crit });
    } else {
      this.particles.float(e.x, e.y - 30, text, color, { size: opts.crit ? 11 : 8 });
      this.particles.sparkle(e.x, e.y - 12, color, opts.crit ? 7 : 3);
      this.particles.impact(e.x, e.y - 14, opts.crit ? '#fff3c9' : '#ffffff', !!opts.crit);
    }
    if (opts.crit && !opts.silent) this.shake(0.16);
    if (opts.crit) this.spawnSlash(e.x, e.y - 10, rand(-1.6, 1.6), true);
    if (e.hp <= 0) this.killEnemy(e, sourceId);
    if (this.isHost) this.snapshotTimer = 0;
    return amount;
  }

  killEnemy(e, sourceId) {
    if (e.dead) return;
    e.dead = true;
    e.deathT = 0;
    e.state = 'dead';
    const def = RPG_ENEMIES[e.type];
    const drop = enemyDrop(e.type);
    this.particles.shards(e.x, e.y - 10, [def.color || '#c94a5a', '#f3e9c6', '#2b2033', '#2b2033'], 14);
    this.particles.coins(e.x, e.y - 16, 5);
    this.shake(0.18);
    sfx.coin?.();
    if (sourceId === this.ownId) {
      Save.addRpgXp(def.xp);
      Save.addCoins(drop.coins);
      if (drop.material) Save.addMaterial(drop.material, drop.matAmount);
      Save.rpgRecordKill();
      this.stats = Save.rpgStats();
      this.app.ui.refreshStats?.();
      this.app.ui.toast(`${def.name} derrotado · +${def.xp} XP · +${drop.coins} monedas${drop.material ? ` · +${drop.matAmount} ${materialName(drop.material)}` : ''}.`, 'good');
    } else if (this.isHost) {
      this.netEvent({ type: 'reward', to: sourceId, kind: 'enemy', name: def.name, xp: def.xp, coins: drop.coins, material: drop.material, matAmount: drop.matAmount });
    }
    this.checkLevelUp();
    if (this.isHost) this.broadcastSnapshot();
  }

  applyReward(data) {
    if (!data) return;
    if (data.xp) Save.addRpgXp(data.xp);
    if (data.coins) Save.addCoins(data.coins);
    if (data.material) Save.addMaterial(data.material, data.matAmount || 1);
    if (data.gear) Save.addGear(data.gear);
    if (data.potions) Save.addPotion(data.potions);
    this.stats = Save.rpgStats();
    this.app.ui.refreshStats?.();
    this.checkLevelUp();
    this.app.ui.toast(`${data.name || 'Recompensa'} · +${data.coins || 0} monedas · +${data.xp || 0} XP.`, 'good');
  }

  checkLevelUp() {
    const stats = Save.rpgStats();
    if (stats.level > this.stats.level) {
      this.stats = stats;
      this.hp = stats.maxHp;
      this.particles.confetti(this.player.x, this.player.y - 24, 40);
      sfx.level?.();
      this.app.ui.showZoneBanner?.('Nivel de aventura', `¡Nivel ${stats.level}!`, `+HP, +ataque y +defensa. ${stats.maxHp} PV máximos.`, 3400);
      this.app.ui.toast(`Subiste al nivel ${stats.level}. Ataque ${stats.atk} · Defensa ${stats.def} · ${stats.maxHp} PV.`, 'good', 4200);
      this.app.ui.syncRpgHud?.(this);
    }
  }

  damageBoss(b, amount, sourceId, opts = {}) {
    if (!b || b.dead) return;
    if (b.state === 'dormant') this.wakeBoss(b.id);
    b.hp -= amount;
    b.hitFlash = 0.18;
    b.lastHitBy = sourceId || this.ownId;
    if (opts.knock) {
      const ax = Number.isFinite(opts.ax) ? opts.ax : 0;
      const ay = Number.isFinite(opts.ay) ? opts.ay : -1;
      b.knockX = ax * opts.knock;
      b.knockY = ay * opts.knock + 8;
      b.knockT = opts.crit ? 0.18 : 0.12;
    }
    if (!opts.silent) this.hitstop = Math.max(this.hitstop, opts.crit ? 0.085 : 0.04);
    b.state = b.state === 'dormant' ? 'idle' : b.state;
    this.bossBar = b;
    const crit = !!opts.crit;
    const color = crit ? '#ffd45e' : '#ff9a8a';
    if (this.isHost && sourceId !== this.ownId) {
      this.netEvent({ type: 'hitFx', x: b.x, y: b.y - 80, text: String(amount), color, crit, slash: crit });
    } else {
      this.particles.float(b.x, b.y - 78, crit ? `¡${amount}!` : String(amount), color, { size: crit ? 12 : 9 });
      this.particles.sparkle(b.x, b.y - 40, color, crit ? 9 : 4);
      this.particles.impact(b.x, b.y - 44, crit ? '#fff3c9' : '#ffffff', crit);
    }
    if (crit && !opts.silent) this.shake(0.2);
    if (b.hp <= 0) this.killBoss(b, sourceId);
    return amount;
  }

  killBoss(b, sourceId) {
    if (b.dead) return;
    b.dead = true;
    b.state = 'dead';
    b.deathT = 0;
    b.respawnAt = this.time + 120;
    this.particles.confetti(b.x, b.y - 30, 70);
    this.particles.coins(b.x, b.y - 20, 24);
    this.particles.sparkle(b.x, b.y - 40, '#f2ce6b', 24);
    this.screenShake = 0.8;
    sfx.win?.();
    const def = RPG_BOSSES[b.id];
    const chestTier = def.chestTier || 4;
    const chestX = b.x + 42;
    const chestY = b.y + 18;
    if (this.isHost) {
      this.bossChest = this.addChest({ id: `boss-${b.id}-${Date.now()}`, x: chestX, y: chestY, tier: chestTier, world: false, bossId: b.id, respawn: 0 });
      this.netEvent({
        type: 'bossDown', bossId: b.id, name: b.name, coins: def.coins, xp: def.xp,
        chestTier, chestX, chestY,
      });
      this.onBossDown({ bossId: b.id, name: b.name, coins: def.coins, xp: def.xp, chestTier, chestX, chestY });
    }
    this.bossBar = null;
    this.app.ui.syncRpgHud?.(this);
    this.broadcastSnapshot();
  }

  onBossDown(data) {
    const def = RPG_BOSSES[data.bossId];
    if (!def) return;
    Save.addCoins(data.coins || def.coins);
    Save.addRpgXp(data.xp || def.xp);
    const first = Save.unlockTrophy(data.bossId);
    if (data.bossId === 'nightborne') {
      Save.rpg().keys = Save.rpg().keys || {};
      Save.rpg().keys.guardianKey = true;
      Save.persist();
      this.app.ui.toast('¡Obtuviste la Llave del Guardián! El Paso de Montaña está abierto.', 'good', 5000);
    }
    this.stats = Save.rpgStats();
    this.app.ui.refreshStats?.();
    this.app.ui.showZoneBanner?.(
      'Jefe derrotado',
      data.name || def.name,
      first ? `Estatua desbloqueada en tu Sala de Trofeos · +${data.coins || def.coins} monedas` : `+${data.coins || def.coins} monedas · +${data.xp || def.xp} XP`,
      4200,
    );
    this.app.ui.toast(`¡${data.name || def.name} ha caído! Cofre de nivel ${data.chestTier || def.chestTier} en el altar.`, 'good', 4600);
    sfx.level?.();
    this.checkLevelUp();
  }

  /* ------------------------------------------------------------------ */
  /* Cofres                                                            */
  /* ------------------------------------------------------------------ */
  openChestById(id, sourceId, remote = false) {
    const chest = this.chests.find((c) => c.id === id);
    if (!chest || chest.opened) return false;
    if (!this.isHost) {
      this.sendAction({ type: 'openChest', chestId: id });
      this.app.ui.toast('Abriendo el cofre con el grupo…', 'info');
      return true;
    }
    chest.opened = true;
    chest.openT = 0;
    chest.openAt = this.time;
    const tier = Math.max(1, Math.min(4, chest.tier));
    let loot = chestRewards(tier);
    if (tier === 4) {
      const legendaries = Object.values(RPG_GEAR).filter((g) => g.rarity === 'legendario');
      const g = legendaries[Math.floor(Math.random() * legendaries.length)];
      loot = { ...loot, rarity: 'legendario', gear: g.id };
    }
    this.particles.coins(chest.x, chest.y - 16, 16);
    this.particles.confetti(chest.x, chest.y - 10, 26);
    this.particles.sparkle(chest.x, chest.y - 18, CHEST_TIERS[tier - 1].accent, 20);
    sfx.coin?.();
    const opener = sourceId || this.ownId;
    if (opener === this.ownId) {
      this.applyLoot(loot, tier);
    } else {
      this.netEvent({ type: 'loot', to: opener, loot, chestTier: tier });
    }
    if (this.app.net?.joined) {
      this.netEvent({ type: 'chestOpened', by: opener, name: this.remoteName(opener), chestName: CHEST_TIERS[tier - 1].name });
    }
    this.broadcastSnapshot();
    return true;
  }

  applyLoot(loot, tier) {
    if (!loot) return;
    const parts = [];
    if (loot.coins) { Save.addCoins(loot.coins); parts.push(`+${loot.coins} monedas`); }
    if (loot.material) { Save.addMaterial(loot.material, loot.matAmount || 1); parts.push(`+${loot.matAmount || 1} ${materialName(loot.material)}`); }
    if (loot.potions) { Save.addPotion(loot.potions); parts.push(`+${loot.potions} pociones`); }
    let gearText = '';
    if (loot.gear) {
      const res = Save.addGear(loot.gear);
      const g = RPG_GEAR[loot.gear];
      if (g) {
        const r = RPG_RARITIES[g.rarity] || { name: 'Común' };
        const where = res?.equipped ? ' (equipado)' : res?.sold ? ` (vendido por ${res.coins} monedas)` : ' (en la mochila)';
        gearText = `${r.name} · ${g.name}${where}`;
      }
    }
    this.stats = Save.rpgStats();
    Save.rpgRecordChest();
    this.app.ui.refreshStats?.();
    this.checkLevelUp();
    const title = CHEST_TIERS[(tier || 1) - 1]?.name || 'Cofre';
    this.app.ui.showChestReward?.({
      title, tier, blurb: CHEST_TIERS[(tier || 1) - 1]?.blurb,
      parts, gear: loot.gear ? RPG_GEAR[loot.gear] : null, loot,
    });
    this.app.ui.toast(`${title}: ${parts.join(' · ')}`, 'good', 4600);
    sfx.confetti?.();
  }

  remoteName(id) {
    if (id === this.ownId) return this.app.profileName();
    return this.remotes.get(id)?.name || 'Un aventurero';
  }

  /* ------------------------------------------------------------------ */
  /* Enemigos: IA                                                       */
  /* ------------------------------------------------------------------ */
  nearestPlayer(x, y) {
    let best = { x: this.player.x, y: this.player.y, id: this.ownId, local: true };
    let bd = dist(x, y, this.player.x, this.player.y);
    for (const r of this.remotes.values()) {
      const d = dist(x, y, r.x, r.y);
      if (d < bd) { bd = d; best = { x: r.x, y: r.y, id: r.id, local: false }; }
    }
    return { ...best, dist: bd };
  }

  updateCompanion(dt) {
    const compId = this.stats?.companion || Save.rpg().companion || "none";
    const cdef = RPG_COMPANIONS[compId];
    if (!cdef || compId === "none" || !this.companionState) return;
    const c = this.companionState; c.animT += dt; c.cd = Math.max(0, c.cd - dt);
    const tx = this.player.x + (this.player.dir === "left" ? 20 : -20), ty = this.player.y + 10;
    const dx = tx - c.x, dy = ty - c.y, d = Math.hypot(dx, dy);
    if (d > 260) { c.x = tx; c.y = ty; }
    else if (d > 10) {
      const sp = Math.min(140, this.baseSpeed * 1.35) * dt;
      c.x += (dx / d) * sp; c.y += (dy / d) * sp; c.moving = true;
      c.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up");
    } else { c.moving = false; c.dir = this.player.dir; }
    if (c.cd <= 0 && !this.dead) {
      let best = null, bestD = cdef.range;
      for (const e of this.enemies.values()) { if (!e.dead && dist(c.x, c.y, e.x, e.y) < bestD) { bestD = dist(c.x, c.y, e.x, e.y); best = e; } }
      if (best) {
        c.cd = cdef.cd;
        const dmg = Math.max(2, Math.round((this.stats?.atk || 10) * cdef.dmgMult));
        this.damageEnemy(best, dmg, this.ownId, { crit: false, stats: this.stats, ax: (best.x - c.x) / (bestD || 1), ay: (best.y - c.y) / (bestD || 1), knock: 40 });
        this.fx.push({ kind: "line", x: c.x, y: c.y - 10, x2: best.x, y2: best.y - 10, t: 0, ttl: 0.22, color: "#9ef0ff" });
        if (compId === "acolyte") this.healPlayer(2, false);
      }
    }
  }

  updateEnemies(dt) {
    if (!this.isHost) {
      for (const e of this.enemies.values()) {
        e.animT += dt;
        if (e.dead) e.deathT += dt;
        if (e.tx != null) {
          e.x = lerp(e.x, e.tx, Math.min(1, dt * 10));
          e.y = lerp(e.y, e.ty, Math.min(1, dt * 10));
        }
      }
      return;
    }
    const activeZone = this.zone;
    for (const e of this.enemies.values()) {
      // Solo actualizar enemigos de la zona activa: evita persecuciones y
      // ataques de enemigos que están en otra zona del mapa.
      if (activeZone && RPG_ENEMIES[e.type]?.zone !== activeZone.zone) continue;
      if (e.dead) {
        e.deathT += dt;
        if (e.deathT > 2.2 && e.respawnAt <= 0) {
          e.respawnAt = this.time + 14 + Math.random() * 12;
        }
        if (e.respawnAt > 0 && this.time >= e.respawnAt) {
          const zone = RPG_ZONES.find((z) => z.enemies.includes(e.type)) || this.zone;
          e.hp = e.maxHp; e.dead = false; e.deathT = 0; e.respawnAt = 0; e.state = 'idle';
          e.x = e.homeX; e.y = e.homeY;
        }
        continue;
      }
      e.animT += dt;
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.attackT = Math.max(0, e.attackT - dt);
      if (e.knockT > 0) {
        e.knockT = Math.max(0, e.knockT - dt);
        this.tryMove(e, (e.knockX || 0) * dt, (e.knockY || 0) * dt, e.radius);
        e.moving = true;
        if (e.knockT <= 0) { e.knockX = 0; e.knockY = 0; }
      }
      if (e.burn && e.burn.until > this.time) {
        e.burnTick = (e.burnTick || 0) + dt;
        if (e.burnTick >= 0.8) {
          e.burnTick = 0;
          this.damageEnemy(e, Math.max(1, Math.round(e.burn.dps * 0.8)), e.lastHitBy || this.ownId, { silent: true });
          if (e.dead) continue;
        }
      }
      const stunned = e.stunUntil > this.time;
      const slowed = e.slowUntil > this.time;
      const target = this.nearestPlayer(e.x, e.y);
      const d = target.dist;
      const aggro = e.aggro;
      let moving = false;
      const homeDist = dist(e.x, e.y, e.homeX, e.homeY);
      if (!stunned) {
        if (d < Math.min(aggro, 175) && homeDist < 210) {
          if (d > e.range) {
            const sp = e.speed * (slowed ? 0.55 : 1);
            const dx = (target.x - e.x) / d;
            const dy = (target.y - e.y) / d;
            this.tryMove(e, dx * sp * dt, dy * sp * dt, e.radius);
            moving = !e.blocked;
            e.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
          } else {
            e.cd -= dt;
            if (e.cd <= 0) {
              e.cd = e.cooldown * (0.85 + Math.random() * 0.3);
              e.attackT = 0.35;
              if (e.kind === 'ranged') this.spawnProjectile(e, target);
              else this.meleeEnemy(e, target);
            }
          }
        } else {
          e.wanderT -= dt;
          if (e.wanderT <= 0) {
            e.wanderT = 1.6 + Math.random() * 3;
            e.target = { x: e.homeX + rand(-45, 45), y: e.homeY + rand(-35, 35) };
          }
          const dx = e.target.x - e.x;
          const dy = e.target.y - e.y;
          const dd = Math.hypot(dx, dy);
          if (dd > 4) {
            const sp = e.speed * 0.32 * (slowed ? 0.55 : 1);
            this.tryMove(e, (dx / dd) * sp * dt, (dy / dd) * sp * dt, e.radius);
            moving = !e.blocked;
            e.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
          }
        }
      }
      e.moving = moving;
      if (moving) e.animT += dt * 0.4;
    }
  }

  meleeEnemy(e, target) {
    const raw = Math.max(1, Math.round(e.dmg * (0.9 + Math.random() * 0.2)));
    if (target.local) {
      // pequeño retardo de telegráfico: el golpe llega al terminar la animación
      e.pendingHit = { at: this.time + 0.28, amount: raw, targetId: target.id };
    } else {
      this.netEvent({ type: 'playerHit', to: target.id, amount: raw, enemyId: e.id });
    }
    this.particles.sparkle(target.x, target.y - 12, '#ff8a6b', 3);
  }

  spawnProjectile(e, target) {
    const dx = target.x - e.x;
    const dy = target.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    const speed = e.projectile === 'bomb' ? 120 : 145;
    this.projectiles.push({
      id: `p-${Date.now()}-${Math.random()}`,
      x: e.x, y: e.y - 10, vx: (dx / d) * speed, vy: (dy / d) * speed,
      dmg: e.dmg, kind: e.projectile || 'dark', owner: e.id, ownerType: 'enemy',
      ttl: 2.6, radius: 6,
    });
    sfx.tap?.();
  }

  updateProjectiles(dt) {
    if (!this.isHost) {
      for (const p of this.projectiles) { p.x += (p.vx || 0) * dt; p.y += (p.vy || 0) * dt; }
      this.projectiles = this.projectiles.filter((p) => (p.ttl -= dt) > 0);
      return;
    }
    for (const p of this.projectiles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.ttl -= dt;
      if (this.collidesAt(p.x, p.y, 2)) { p.ttl = 0; this.explodeProjectile(p); continue; }
      if (p.ownerType === 'enemy') {
        const hitLocal = dist(p.x, p.y, this.player.x, this.player.y) < 16 + p.radius;
        if (hitLocal) {
          this.damagePlayerFromEnemy(p.dmg, p.owner);
          p.ttl = 0;
          this.explodeProjectile(p);
          continue;
        }
        let hitRemote = null;
        for (const r of this.remotes.values()) {
          if (dist(p.x, p.y, r.x, r.y) < 16 + p.radius) { hitRemote = r; break; }
        }
        if (hitRemote) {
          this.netEvent({ type: 'playerHit', to: hitRemote.id, amount: p.dmg, enemyId: p.owner });
          p.ttl = 0;
          this.explodeProjectile(p);
        }
      } else {
        for (const e of this.enemies.values()) {
          if (!e.dead && dist(p.x, p.y, e.x, e.y) < 12 + e.radius) {
            this.damageEnemy(e, p.dmg, this.ownId, {});
            p.ttl = 0;
            this.explodeProjectile(p);
            break;
          }
        }
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.ttl > 0);
  }

  explodeProjectile(p) {
    if (p.kind === 'bomb') {
      this.fx.push({ kind: 'blast', x: p.x, y: p.y, t: 0, ttl: 0.5, r: 34, color: '#f0a24a' });
      this.particles.confetti(p.x, p.y, 14);
      if (dist(p.x, p.y, this.player.x, this.player.y) < 34) this.damagePlayerFromEnemy(Math.round(p.dmg * 0.6), p.owner);
      for (const r of this.remotes.values()) {
        if (dist(p.x, p.y, r.x, r.y) < 34) this.netEvent({ type: 'playerHit', to: r.id, amount: Math.round(p.dmg * 0.6), enemyId: p.owner });
      }
    } else {
      this.particles.sparkle(p.x, p.y, p.kind === 'fire' ? '#ff9a3c' : '#c58cff', 8);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Jefes: IA y ataques                                                */
  /* ------------------------------------------------------------------ */
  updateBosses(dt) {
    if (!this.isHost) {
      for (const b of this.bosses.values()) {
        b.animT += dt;
        if (b.dead) b.deathT += dt;
      }
      return;
    }
    const activeZone = this.zone;
    for (const b of this.bosses.values()) {
      // Solo procesar bosses de la zona activa.
      if (activeZone && RPG_BOSSES[b.id]?.zone !== activeZone.zone) continue;
      b.animT += dt;
      b.hitFlash = Math.max(0, b.hitFlash - dt);
      if (b.knockT > 0) {
        b.knockT = Math.max(0, b.knockT - dt);
        this.tryMove(b, (b.knockX || 0) * dt, (b.knockY || 0) * dt, b.radius);
        if (b.knockT <= 0) { b.knockX = 0; b.knockY = 0; }
      }
      if (b.dead) {
        b.deathT += dt;
        if (b.respawnAt > 0 && this.time >= b.respawnAt) this.resetBoss(b);
        continue;
      }
      if (b.state === 'dormant') {
        const near = this.nearestPlayer(b.x, b.y);
        if (near.dist < 135) this.wakeBoss(b.id);
        continue;
      }
      const target = this.nearestPlayer(b.x, b.y);
      const d = target.dist;
      const def = RPG_BOSSES[b.id];
      const rage = b.hp / b.maxHp <= (def.enrage ?? 0.3);
      if (rage && !b.enraged) {
        b.enraged = true;
        this.app.ui.toast(`¡${b.name} enfurece! Sus ataques son más rápidos y letales.`, 'warn', 4200);
        this.particles.confetti(b.x, b.y - 40, 30);
        this.screenShake = 0.5;
        sfx.level?.();
        this.netEvent({ type: 'toast', text: `¡${b.name} enfurece!`, kind: 'warn' });
      }
      if (b.state === 'idle') {
        b.cd -= dt;
        if (d < 340 && b.cd <= 0) {
          const attack = b.attacks[Math.floor(Math.random() * b.attacks.length)];
          this.startBossAttack(b, attack, target, rage);
        } else if (d > 70) {
          const sp = b.speed * (rage ? 1.25 : 1);
          const dx = (target.x - b.x) / d;
          const dy = (target.y - b.y) / d;
          this.tryMove(b, dx * sp * dt, dy * sp * dt, b.radius);
          b.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        }
      } else if (b.state === 'telegraph') {
        b.stateT -= dt;
        if (b.telegraph) b.telegraph.t = Math.max(0, (b.telegraph.maxT || 1) - Math.max(0, b.stateT));
        if (b.stateT <= 0) {
          this.executeBossAttack(b, target);
          b.state = 'recovery';
          b.stateT = rage ? 0.6 : 1.05;
        }
      } else if (b.state === 'recovery') {
        b.stateT -= dt;
        if (b.stateT <= 0) {
          b.state = 'idle';
          b.cd = rage ? 1.1 : 1.8;
        }
      }
    }
  }

  startBossAttack(b, attack, target, rage) {
    b.attack = attack;
    b.state = 'telegraph';
    b.stateT = 0.9;
    const dx = target.x - b.x;
    const dy = target.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    b.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
    const tx = target.x;
    const ty = target.y;
    if (attack === 'slam') {
      b.telegraph = { kind: 'circle', x: tx, y: ty, r: 72, t: 0, maxT: 0.9 };
    } else if (attack === 'darkBurst' || attack === 'iceWave' || attack === 'scythe') {
      b.telegraph = { kind: attack === 'scythe' ? 'arc' : 'circle', x: b.x, y: b.y, r: attack === 'iceWave' ? 120 : 96, t: 0, maxT: attack === 'scythe' ? 0.75 : 0.95, angle: Math.atan2(dy, dx) };
    } else if (attack === 'charge') {
      b.telegraph = { kind: 'line', x: b.x, y: b.y, x2: tx, y2: ty, r: 26, t: 0, maxT: 0.85 };
    } else if (attack === 'darkRay') {
      b.telegraph = { kind: 'line', x: b.x, y: b.y - 20, x2: tx, y2: ty, r: 22, t: 0, maxT: 0.9 };
    } else if (attack === 'abyssHands') {
      b.telegraph = { kind: 'hands', spots: [{ x: tx, y: ty }, { x: this.player.x, y: this.player.y }, ...[...this.remotes.values()].map((r) => ({ x: r.x, y: r.y }))], r: 38, t: 0, maxT: 1.1 };
    } else if (attack === 'teleport') {
      b.telegraph = { kind: 'circle', x: tx, y: ty, r: 48, t: 0, maxT: 0.65 };
    } else if (attack === 'summon') {
      b.telegraph = { kind: 'circle', x: b.x, y: b.y, r: 70, t: 0, maxT: 0.9 };
    } else if (attack === 'rocks') {
      const spots = [];
      for (let i = 0; i < 4; i++) {
        spots.push({ x: tx + rand(-52, 52), y: ty + rand(-44, 44) });
      }
      b.telegraph = { kind: 'rain', spots, r: 30, t: 0, maxT: 0.9 };
    }
    this.app.ui.toast?.(`${b.name} prepara ${this.attackName(b.id, attack)}…`, 'warn', 1800);
    sfx.tap?.();
    this.broadcastSnapshot();
  }

  attackName(bossId, attack) {
    const names = {
      slam: 'golpe sísmico', rocks: 'lluvia de rocas', charge: 'embestida', darkBurst: 'explosión oscura',
      darkRay: 'rayo oscuro', summon: 'invocación', iceWave: 'onda de hielo', scythe: 'guadaña',
      abyssHands: 'manos del abismo', teleport: 'salto abisal',
    };
    return names[attack] || attack;
  }

  executeBossAttack(b, target) {
    const def = RPG_BOSSES[b.id];
    const tel = b.telegraph;
    const rage = b.enraged;
    const dmgMul = rage ? 1.25 : 1;
    const hitPlayer = (x, y, r, amount = b.dmg) => {
      if (dist(x, y, this.player.x, this.player.y) < r) this.damagePlayerFromEnemy(Math.round(amount * dmgMul), b.id);
      for (const rp of this.remotes.values()) {
        if (dist(x, y, rp.x, rp.y) < r) this.netEvent({ type: 'playerHit', to: rp.id, amount: Math.round(amount * dmgMul), enemyId: b.id });
      }
    };
    if (b.attack === 'slam') {
      hitPlayer(tel.x, tel.y, tel.r + 8, b.dmg);
      this.fx.push({ kind: 'blast', x: tel.x, y: tel.y, t: 0, ttl: 0.7, r: tel.r, color: '#d6a34a' });
      this.screenShake = 0.7;
      this.particles.dust(tel.x, tel.y, '#d8c49a');
      sfx.go?.();
    } else if (b.attack === 'darkBurst') {
      hitPlayer(b.x, b.y, 98, b.dmg * 0.9);
      this.fx.push({ kind: 'blast', x: b.x, y: b.y, t: 0, ttl: 0.7, r: 100, color: '#9c58c8' });
      this.screenShake = 0.55;
    } else if (b.attack === 'iceWave') {
      for (let i = 0; i < 3; i++) {
        const r = 50 + i * 44;
        this.fx.push({ kind: 'ring', x: b.x, y: b.y, t: -i * 0.12, ttl: 0.6, r, color: '#a6e4ff' });
      }
      hitPlayer(b.x, b.y, 140, b.dmg * 0.7);
      this.screenShake = 0.55;
    } else if (b.attack === 'scythe') {
      const ang = tel.angle || 0;
      hitPlayer(b.x, b.y, 120, b.dmg);
      this.fx.push({ kind: 'arc', x: b.x, y: b.y, angle: ang, t: 0, ttl: 0.45, r: 120, color: '#e05aef' });
      this.screenShake = 0.65;
    } else if (b.attack === 'charge') {
      const dx = tel.x2 - b.x;
      const dy = tel.y2 - b.y;
      const d = Math.hypot(dx, dy) || 1;
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        const x = b.x + (dx / d) * (d / steps) * i;
        const y = b.y + (dy / d) * (d / steps) * i;
        hitPlayer(x, y, 34, b.dmg * 0.8);
        this.particles.dust(x, y, '#c58cff');
      }
      b.x += (dx / d) * Math.min(d, 130);
      b.y += (dy / d) * Math.min(d, 130);
      this.fx.push({ kind: 'line', x: tel.x, y: tel.y, x2: tel.x2, y2: tel.y2, t: 0, ttl: 0.35, color: '#c58cff' });
      this.screenShake = 0.45;
    } else if (b.attack === 'darkRay') {
      const dx = tel.x2 - tel.x;
      const dy = tel.y2 - tel.y;
      const d = Math.hypot(dx, dy) || 1;
      const steps = 12;
      for (let i = 0; i <= steps; i++) {
        const x = tel.x + (dx / d) * (d / steps) * i;
        const y = tel.y + (dy / d) * (d / steps) * i;
        hitPlayer(x, y, 26, b.dmg * 0.7);
      }
      this.fx.push({ kind: 'line', x: tel.x, y: tel.y, x2: tel.x2, y2: tel.y2, t: 0, ttl: 0.55, color: '#ce4a5a' });
      this.screenShake = 0.3;
    } else if (b.attack === 'abyssHands') {
      for (const s of tel.spots || []) {
        hitPlayer(s.x, s.y, 44, b.dmg * 0.75);
        this.fx.push({ kind: 'blast', x: s.x, y: s.y, t: 0, ttl: 0.6, r: 46, color: '#7a2a8a' });
        this.particles.sparkle(s.x, s.y - 10, '#e05aef', 10);
      }
      this.screenShake = 0.55;
    } else if (b.attack === 'summon') {
      const types = b.id === 'necromancer' ? ['skeleton', 'flyingEye'] : ['specter'];
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.random();
        const x = b.x + Math.cos(a) * 70;
        const y = b.y + Math.sin(a) * 50;
        const type = types[i % types.length];
        const e = this.makeEnemy(type, x, y, `summon-${b.id}-${Date.now()}-${i}`);
        e.homeX = x; e.homeY = y; e.state = 'idle';
        this.enemies.set(e.id, e);
        this.particles.sparkle(x, y - 10, '#ce4a5a', 8);
      }
      this.app.ui.toast(`${b.name} invoca secuaces.`, 'warn');
    } else if (b.attack === 'teleport') {
      const target = this.nearestPlayer(b.x, b.y);
      b.x = target.x - 50;
      b.y = target.y - 30;
      hitPlayer(b.x, b.y, 54, b.dmg * 0.6);
      this.fx.push({ kind: 'blast', x: b.x, y: b.y, t: 0, ttl: 0.45, r: 52, color: '#e05aef' });
      this.particles.sparkle(b.x, b.y - 20, '#e05aef', 16);
    } else if (b.attack === 'rocks') {
      const spots = tel.spots || [{ x: this.player.x, y: this.player.y }];
      for (let i = 0; i < spots.length; i++) {
        const spot = spots[i];
        const dx = spot.x - b.x;
        const dy = spot.y - b.y;
        const d = Math.hypot(dx, dy) || 1;
        this.projectiles.push({
          id: `rock-${Date.now()}-${i}`, x: b.x, y: b.y - 30,
          vx: (dx / d) * 110, vy: (dy / d) * 110, dmg: b.dmg * 0.55, kind: 'rock',
          owner: b.id, ownerType: 'enemy', ttl: 3, radius: 7,
        });
      }
      this.particles.dust(b.x, b.y, '#b7a58c');
      this.screenShake = 0.4;
    }
    b.telegraph = null;
    this.particles.float(b.x, b.y - 90, '¡GOLPE!', '#ff8a6a', { size: 9 });
    this.broadcastSnapshot();
  }

  /* ------------------------------------------------------------------ */
  /* Interacciones                                                     */
  /* ------------------------------------------------------------------ */
  getInteractables() {
    const list = [...this.baseInteractables];
    for (const c of this.chests) {
      if (c.opened) continue;
      const def = CHEST_TIERS[Math.max(0, Math.min(3, c.tier - 1))];
      list.push({
        id: `chest-${c.id}`, x: c.x, y: c.y - 8, radius: 30, priority: 13, icon: '◈',
        label: `Abrir ${def.name}`, sub: `${def.blurb}`,
        action: () => this.openChestById(c.id, this.ownId),
      });
    }
    for (const s of this.shrines) {
      const left = Math.max(0, (this.restCooldowns.get(s.id) || 0) - Date.now());
      list.push({
        id: `shrine-${s.id}`, x: s.x, y: s.y - 10, radius: 30, priority: 9, icon: '♨',
        label: 'Descansar junto a la fogata', sub: left > 0 ? `Se enciende de nuevo en ${Math.ceil(left / 1000)} s.` : 'Recupera el 50% de tu vida.',
        enabled: () => left <= 0,
        action: () => this.restAtShrine(s),
      });
    }
    return list;
  }

  restAtShrine(s) {
    const until = this.restCooldowns.get(s.id) || 0;
    if (Date.now() < until) return;
    this.restCooldowns.set(s.id, Date.now() + 25000);
    const stats = Save.rpgStats();
    const heal = Math.round(stats.maxHp * 0.5);
    this.healPlayer(heal, true);
    this.particles.confetti(s.x, s.y - 10, 16);
    this.particles.sparkle(s.x, s.y - 16, '#ffc46b', 12);
    sfx.pet?.();
    this.app.ui.toast(`Descansas junto al fuego. +${heal} vida.`, 'good');
  }

  /* ------------------------------------------------------------------ */
  /* Actualización principal                                            */
  /* ------------------------------------------------------------------ */
  update(dt) {
    this.time += dt;
    this.cycle?.update(dt);
    this.particles.update(dt);
    if (!this.paused) {
      if (this.hitstop > 0) {
        this.hitstop = Math.max(0, this.hitstop - dt);
        this.updateCamera(dt);
        this.updateFx(dt);
        this.syncHudTick(dt);
        return;
      }
      this.updateMovement(dt);
      this.updatePet(dt);
      this.updateCamera(dt);
      this.updateSweep(dt);
      this.refreshInteraction();
      this.tickCombat(dt);
      this.updateEnemies(dt);
      this.updateCompanion(dt);
      this.updateBosses(dt);
      this.updateProjectiles(dt);
      this.updateChests(dt);
      this.updateRemotes(dt);
      this.updateZone();
      this._saveFogTimer = (this._saveFogTimer || 0) + dt;
      if (this._saveFogTimer > 5) { this._saveFogTimer = 0; Save.persist(); }
      syncWorldGates(this);
      discoverNearbyLandmark(this);
      updateSkillsAndEvents(this, dt);
      const ecx = Math.floor(this.player.x / CHUNK_PX), ecy = Math.floor(this.player.y / CHUNK_PX);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const k = `${ecx + dx},${ecy + dy}`;
        if (!this.exploredChunks.has(k)) { this.exploredChunks.add(k); Save.rpg().exploredChunks = Array.from(this.exploredChunks); }
      }
      this.updateFx(dt);
      this.sendNetwork(dt);
      if (this.dead && this.time >= this.respawnAt) this.respawn();
      if (this.iframes > 0) this.iframes = Math.max(0, this.iframes - dt);
      if (this.attackCd > 0) this.attackCd = Math.max(0, this.attackCd - dt);
      if (this.skillCd > 0) this.skillCd = Math.max(0, this.skillCd - dt);
      if (this.dashCd > 0) this.dashCd = Math.max(0, this.dashCd - dt);
      if (this.quickCd > 0) this.quickCd = Math.max(0, this.quickCd - dt);
      for (let i = 0; i < this.quickCds.length; i++) this.quickCds[i] = Math.max(0, this.quickCds[i] - dt);
      if (this.dodgeCancelT > 0) this.dodgeCancelT = Math.max(0, this.dodgeCancelT - dt);
      if (this.comboTimer > 0) this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (this.attackT > 0) this.attackT = Math.max(0, this.attackT - dt);
      if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt);
      else if (!this.dead && this.hp < this.stats.maxHp && this.attackCd <= 0) {
        this._regenTimer = (this._regenTimer || 0) + dt;
        if (this._regenTimer >= 2.0) { this._regenTimer = 0; this.healPlayer(Math.max(1, Math.round(this.stats.maxHp * 0.03)), false); }
      }
      if (this.bufferedAttack && this.attackCd <= 0) this.attack();
      this.stats = Save.rpgStats();
    } else {
      this.updateCamera(dt);
    }
    this.syncHudTick(dt);
  }

  syncHudTick(dt) {
    this._uiTimer += dt;
    if (this._uiTimer > 0.08) {
      this._uiTimer = 0;
      this.app.ui.syncRpgHud?.(this);
    }
  }

  tickCombat(dt) {
    const z = this.zone;
    // golpes pendientes de enemigos cuerpo a cuerpo (solo zona activa)
    for (const e of this.enemies.values()) {
      if (!e.pendingHit) continue;
      if (z && RPG_ENEMIES[e.type]?.zone !== z.zone) continue;
      if (this.time >= e.pendingHit.at) {
        const ph = e.pendingHit;
        e.pendingHit = null;
        if (dist(e.x, e.y, this.player.x, this.player.y) <= e.range + 6) {
          this.damagePlayerFromEnemy(ph.amount, e.id);
        }
      }
    }
    // Golpes de boss solo de la zona activa (evita bosses lejanos que pegan desde fuera de pantalla)
    for (const b of this.bosses.values()) {
      if (z && RPG_BOSSES[b.id]?.zone !== z.zone) continue;
      if (b.burn && b.burn.until > this.time && !b.dead) {
        b.burnTick = (b.burnTick || 0) + dt;
        if (b.burnTick >= 0.9) {
          b.burnTick = 0;
          this.damageBoss(b, Math.max(1, Math.round(b.burn.dps * 0.9)), b.lastHitBy || this.ownId, { silent: true });
        }
      }
    }
  }

  updateChests(dt) {
    for (const c of this.chests) {
      if (c.opened) c.openT = Math.min(1, (c.openT || 0) + dt * 1.6);
      if (c.world && c.opened && c.respawn > 0 && this.time - (c.openAt || 0) > c.respawn) {
        c.opened = false; c.openT = 0; c.openAt = 0; c.spawnAt = Date.now();
      }
    }
  }

  updateRemotes(dt) {
    for (const r of this.remotes.values()) {
      const k = Math.min(1, dt * 10);
      const nx = lerp(r.x, r.tx, k);
      const ny = lerp(r.y, r.ty, k);
      r.moving = Math.hypot(nx - r.x, ny - r.y) > 0.25;
      r.x = nx; r.y = ny;
      r.animT += dt;
      const side = r.dir === 'left' ? 18 : r.dir === 'right' ? -18 : (r.petX < r.x ? -16 : 16);
      const tx = r.x + side;
      const ty = r.y + 2;
      const pd = Math.hypot(tx - r.petX, ty - r.petY);
      if (pd > 2) {
        r.petX = lerp(r.petX, tx, Math.min(1, dt * 6));
        r.petY = lerp(r.petY, ty, Math.min(1, dt * 6));
        r.petMoving = pd > 5;
        r.petAnim += dt;
        r.petDir = Math.abs(tx - r.petX) > Math.abs(ty - r.petY) ? (tx > r.petX ? 'right' : 'left') : (ty > r.petY ? 'down' : 'up');
      } else {
        r.petMoving = false;
        r.petDir = (r.dir === 'left' || r.dir === 'right') ? r.dir : (r.petDir || 'right');
      }
    }
  }

  updateZone() {
    const z = zoneAt(this.player.x, this.player.y);
    if (z && z.id !== this.zone?.id) this.enterZone(z);
  }

  updateFx(dt) {
    for (const f of this.fx) f.t += dt;
    this.fx = this.fx.filter((f) => f.t < f.ttl);
    // boss bar activo
    if (this.bossBar) {
      if (this.bossBar.dead || this.bossBar.state === 'dormant' || this.bossBar.state === 'dead') {
        this.bossBar = null;
      }
    }
  }

  sendNetwork(dt) {
    if (!this.app.net?.joined) return;
    this.netTimer += dt;
    if (this.netTimer > 0.06) {
      this.netTimer = 0;
      this.app.net.sendMove(this.player.x, this.player.y, this.player.dir, this.player.moving);
    }
    if (this.isHost) {
      this.snapshotTimer += dt;
      if (this.snapshotTimer > 0.12) {
        this.snapshotTimer = 0;
        this.broadcastSnapshot();
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Dibujo                                                            */
  /* ------------------------------------------------------------------ */
  tintCanvas(path, color, alpha) {
    const key = `${path}|${color}|${alpha}`;
    if (this._tintCache.has(key)) return this._tintCache.get(key);
    const img = this.assets.img(path);
    if (!img) return null;
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = alpha;
    g.fillStyle = `rgb(${color})`;
    g.fillRect(0, 0, c.width, c.height);
    this._tintCache.set(key, c);
    return c;
  }

  drawTinted(ctx, path, x, y, scale, color, alpha) {
    const img = this.tintCanvas(path, color, alpha);
    if (!img) return;
    const w = (img.width / TEX_SCALE) * scale;
    const h = (img.height / TEX_SCALE) * scale;
    pixelShadow(ctx, x, y, Math.max(10, w * 0.55), 0.18);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, Math.round(x - w / 2), Math.round(y - h + 2), w, h);
    ctx.restore();
  }

  drawTerrain(ctx) {
    const camX = Math.floor(this.camera.x), camY = Math.floor(this.camera.y);
    const cx0 = Math.max(0, Math.floor(camX / CHUNK_PX));
    const cy0 = Math.max(0, Math.floor(camY / CHUNK_PX));
    const cx1 = Math.min(Math.ceil(WORLD_W / CHUNK_PX) - 1, Math.floor((camX + this.view.w) / CHUNK_PX));
    const cy1 = Math.min(Math.ceil(WORLD_H / CHUNK_PX) - 1, Math.floor((camY + this.view.h) / CHUNK_PX));
    ctx.imageSmoothingEnabled = false;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const chunk = this.chunkCache.getChunk(cx, cy);
        if (chunk) ctx.drawImage(chunk, cx * CHUNK_PX, cy * CHUNK_PX);
      }
    }
  }

  isPathTile(tx, ty) {
    const x = tx * T;
    const y = ty * T;
    // Caminos principales entre zonas (rectángulos anchos).
    if (x > 300 && x < 460 && y > 580 && y < 700) return true;
    if (x > 720 && x < 820 && y > 240 && y < 420) return true;
    if (x > 720 && x < 820 && y > 780 && y < 960) return true;
    if (x > 1300 && x < 1420 && y > 240 && y < 420) return true;
    if (x > 1300 && x < 1420 && y > 780 && y < 960) return true;
    // caminos internos suaves
    const z = zoneAt(x + 8, y + 8);
    const cx = z.spawn?.x || 0;
    const cy = z.spawn?.y || 0;
    if (Math.abs(x - cx) < 14 && y > Math.min(cy, z.bossSpawn.y) && y < Math.max(cy, z.bossSpawn.y)) return true;
    if (Math.abs(y - cy) < 14 && x > Math.min(cx, z.bossSpawn.x) && x < Math.max(cx, z.bossSpawn.x)) return true;
    return false;
  }

  collectDrawables() {
    const list = super.collectDrawables();
    const cam = this.camera; const view = this.view;
    const inView = (x, y, m = 130) => x >= cam.x - m && x <= cam.x + view.w + m && y >= cam.y - m - 60 && y <= cam.y + view.h + m;
    for (const e of this.enemies.values()) {
      if (!inView(e.x, e.y)) continue;
      list.push({ y: e.y, draw: (ctx) => this.drawEnemy(ctx, e) });
    }
    for (const b of this.bosses.values()) {
      if (!inView(b.x, b.y, 260)) continue;
      list.push({ y: b.y, draw: (ctx) => this.drawBoss(ctx, b) });
    }
    for (const c of this.chests) {
      if (!inView(c.x, c.y)) continue;
      list.push({ y: c.y, draw: (ctx) => this.drawChest(ctx, c) });
    }
    for (const p of this.projectiles) {
      if (!inView(p.x, p.y)) continue;
      list.push({ y: p.y, draw: (ctx) => this.drawProjectile(ctx, p) });
    }
    for (const r of this.remotes.values()) {
      list.push({ y: r.y, draw: (ctx) => this.drawRemote(ctx, r) });
    }
    return list;
  }

  drawEnemy(ctx, e) {
    const def = RPG_ENEMIES[e.type];
    if (!def) return;
    const anim = e.dead ? 'death' : e.attackT > 0 ? 'attack' : e.moving ? 'walk' : 'idle';
    const meta = this.enemyAnimMeta(e.type, anim);
    const img = meta ? this.assets.img(meta.sheet) : null;
    // Fallback temporal: si falta el sprite o los metadatos, dibujamos una
    // silueta de color para que el enemigo nunca sea invisible.
    if (!img) {
      this.drawEnemyFallback(ctx, e, def);
      return;
    }
    const cols = Math.max(1, Math.round(img.width / meta.frameW));
    const rows = Math.max(1, Math.round(img.height / meta.frameH));
    const totalFrames = meta.frames > 0 ? Math.min(meta.frames, cols * rows) : cols * rows;
    const idx = Math.floor(e.animT * (meta.fps || 6)) % totalFrames;
    const sx = (idx % cols) * meta.frameW;
    const sy = Math.floor(idx / cols) * meta.frameH;
    // Use explicit renderScale from enemy definition (with elite scaling)
    const baseScale = def.renderScale || 1.5;
    // Elite enemies (higher tier zones) get 1.5x scale
    const isElite = def.zone >= 4 || (def.zone === 3 && (e.type === 'skeleton' || e.type === 'flyingEye'));
    const scale = baseScale * (isElite ? 1.5 : 1.0);
    const rawDw = (meta.frameW / TEX_SCALE) * scale; const rawDh = (meta.frameH / TEX_SCALE) * scale; const fit = rawDh > 64 ? 64 / rawDh : 1; const dw = Math.round(rawDw * fit); const dh = Math.round(rawDh * fit);
    const alpha = e.dead ? Math.max(0, 1 - e.deathT / 1.8) : 1;
    const phase = this.time * (e.moving ? 11 : 4.2) + (e.seed || 0);
    // Squash & stretch + rebote de paso + inclinación orgánica
    let sxScale = 1, syScale = 1, hopY = 0, tilt = 0, shakeX = 0;
    if (!e.dead) {
      if (e.hitFlash > 0) {
        shakeX = Math.sin(this.time * 55) * 2.2;
        sxScale = 1.12; syScale = 0.88;
      } else if (e.attackT > 0) {
        const lunge = Math.sin(Math.min(1, e.attackT * 4) * Math.PI);
        sxScale = 1 + lunge * 0.16; syScale = 1 - lunge * 0.1;
        tilt = lunge * 0.14;
      } else if (e.moving) {
        const stride = Math.abs(Math.sin(phase));
        hopY = -stride * 2.8;
        sxScale = 1 + (0.5 - stride) * 0.1;
        syScale = 1 - (0.5 - stride) * 0.1;
        tilt = Math.sin(phase) * 0.075 + 0.04;
      } else {
        const breath = Math.sin(phase);
        sxScale = 1 + breath * 0.045;
        syScale = 1 - breath * 0.045;
      }
    }
    pixelShadow(ctx, e.x, e.y + 1, Math.max(8, dw * (isElite ? 0.6 : 0.5) * sxScale), isElite ? 0.3 : 0.24);
    ctx.save();
    ctx.globalAlpha = alpha;
    const flash = e.dead ? 0 : e.hitFlash > 0.13 ? 0.95 : e.hitFlash > 0.07 ? 0.5 : 0;
    const white = flash ? whiteSheet(img) : null;
    const flipX = e.dir === 'left' ? -1 : 1;
    ctx.translate(Math.round(e.x + shakeX), Math.round(e.y + 3 + hopY));
    ctx.scale(flipX * sxScale, syScale);
    if (tilt) ctx.rotate(tilt);
    ctx.drawImage(img, sx, sy, meta.frameW, meta.frameH, Math.round(-dw / 2), Math.round(-dh), dw, dh);
    if (white) { ctx.globalAlpha = alpha * flash; ctx.drawImage(white, sx, 0, meta.frameW, meta.frameH, Math.round(-dw / 2), Math.round(-dh), dw, dh); }
    ctx.restore();
    if (e.dead) return;
    // Elite visual indicator (glowing outline)
    if (isElite) {
      ctx.save();
      ctx.globalAlpha = 0.3 + 0.2 * Math.sin(this.time * 4);
      ctx.strokeStyle = def.color || '#f2ce6b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(e.x, e.y - dh * 0.3, dw * 0.55, dh * 0.3, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    // Barra de vida flotante nítida, con marco pixelado y muescas.
    const showHp = e.hp < e.maxHp || e.burn || e.hitFlash > 0 || e.attackT > 0 || this.aimTargetId === e.id;
    if (showHp) {
      const w = Math.max(22, Math.round(dw * 0.72));
      const bx = Math.round(e.x - w / 2);
      const by = Math.round(e.y - dh - 7);
      const ratio = Math.max(0, Math.min(1, e.hp / e.maxHp));
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = 'rgba(12,8,16,.9)';
      ctx.fillRect(bx - 2, by - 2, w + 4, 7);
      ctx.fillStyle = 'rgba(48,32,40,.95)';
      ctx.fillRect(bx, by, w, 3);
      ctx.fillStyle = e.slowUntil > this.time ? '#7fd8ff' : e.burn ? '#ff9a3c' : '#e05a5a';
      ctx.fillRect(bx, by, Math.max(0, Math.round(w * ratio)), 3);
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      ctx.fillRect(bx, by, Math.max(0, Math.round(w * ratio)), 1);
      // muescas cada 25%
      ctx.fillStyle = 'rgba(12,8,16,.6)';
      for (let m = 1; m < 4; m++) ctx.fillRect(bx + Math.round((w * m) / 4), by, 1, 3);
      ctx.restore();
    }
    if (e.burn) this.drawBurn(ctx, e.x, e.y - dh * 0.5, e);
    // Indicadores de estado elemental sobre la barra.
    const statuses = [];
    if (e.burn && e.burn.until > this.time) statuses.push({ icon: 'F', color: '#ff9a3c' });
    if (e.slowUntil > this.time) statuses.push({ icon: '❄', color: '#8fe8ff' });
    if (e.stunUntil > this.time) statuses.push({ icon: '✦', color: '#f2ce6b' });
    if (statuses.length) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.font = '7px "Jersey 10", sans-serif';
      ctx.textAlign = 'center';
      let sx = Math.round(e.x - (statuses.length - 1) * 5);
      const sy = Math.round(e.y - dh - 14);
      for (const st of statuses) {
        ctx.fillStyle = 'rgba(12,8,16,.88)';
        ctx.fillRect(sx - 4, sy - 6, 9, 9);
        ctx.fillStyle = st.color;
        ctx.fillText(st.icon, sx, sy + 1);
        sx += 10;
      }
      ctx.restore();
    }
    if (e.stunUntil > this.time) {
      ctx.save();
      ctx.fillStyle = '#f2ce6b';
      ctx.globalAlpha = 0.85;
      const cx = Math.round(e.x);
      const cy = Math.round(e.y - dh - 22);
      ctx.fillRect(cx - 3, cy, 2, 2); ctx.fillRect(cx + 1, cy - 1, 2, 2); ctx.fillRect(cx + 5, cy, 2, 2);
      ctx.restore();
    }
  }

  enemyAnimMeta(type, anim) {
    const entry = this.assets.manifest.rpg?.enemies?.find((e) => e.id === type);
    if (!entry) return null;
    return entry.animations[anim] || entry.animations.idle;
  }

  bossAnimMeta(type, anim) {
    const entry = this.assets.manifest.rpg?.bosses?.find((e) => e.id === type);
    if (!entry) return null;
    return entry.animations[anim] || entry.animations.idle;
  }

  /** Silueta temporal de enemigo: cuerpo de color + ojos + barra de vida.
   *  Garantiza que el enemigo sea visible aunque falte su sprite. */
  drawEnemyFallback(ctx, e, def) {
    const color = def.color || '#c47a55';
    const scale = def.renderScale || 1.5;
    const dw = 18 * scale, dh = 22 * scale;
    const alpha = e.dead ? Math.max(0, 1 - e.deathT / 1.8) : 1;
    const x = Math.round(e.x), y = Math.round(e.y);
    pixelShadow(ctx, x, y + 1, dw * 0.6, 0.24);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(x - dw / 2, y - dh, dw, dh);
    ctx.fillStyle = '#2b1d26';
    ctx.fillRect(x - dw / 2, y - dh, dw, 2);
    // Ojos
    ctx.fillStyle = '#fff6d5';
    ctx.fillRect(x - 4, y - dh + 5, 3, 3);
    ctx.fillRect(x + 1, y - dh + 5, 3, 3);
    ctx.restore();
    if (!e.dead && (e.hp < e.maxHp || e.attackT > 0 || this.aimTargetId === e.id)) {
      const w = Math.max(22, Math.round(dw * 0.72));
      const bx = Math.round(x - w / 2), by = Math.round(y - dh - 7);
      ctx.fillStyle = 'rgba(12,8,16,.9)';
      ctx.fillRect(bx - 1, by - 1, w + 2, 5);
      ctx.fillStyle = '#e05a5a';
      ctx.fillRect(bx, by, Math.max(0, Math.round(w * (e.hp / e.maxHp))), 3);
    }
  }

  /** Silueta temporal de boss: cuerpo grande de color + barra de vida + nombre. */
  drawBossFallback(ctx, b, def) {
    const color = def.color || '#9c76c8';
    const dw = 44, dh = 52;
    const alpha = b.dead ? Math.max(0, 1 - b.deathT / 3) : 1;
    const x = Math.round(b.x), y = Math.round(b.y);
    pixelShadow(ctx, x, y + 2, dw * 0.65, 0.35);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(x - dw / 2, y - dh, dw, dh);
    ctx.fillStyle = '#2b1d26';
    ctx.fillRect(x - dw / 2, y - dh, dw, 3);
    ctx.fillStyle = '#fff6d5';
    ctx.fillRect(x - 6, y - dh + 8, 5, 5);
    ctx.fillRect(x + 1, y - dh + 8, 5, 5);
    ctx.restore();
    if (!b.dead) {
      const w = Math.max(80, dw * 0.75);
      const bx = Math.round(x - w / 2), by = Math.round(y - dh - 12);
      ctx.fillStyle = 'rgba(0,0,0,.6)';
      ctx.fillRect(bx - 2, by - 2, w + 4, 10);
      ctx.fillStyle = b.enraged ? '#e05aef' : '#c94a5a';
      ctx.fillRect(bx, by, Math.max(0, Math.round(w * (b.hp / b.maxHp))), 6);
      ctx.fillStyle = def.accent || '#f3e9c6';
      ctx.font = '9px "Jersey 10", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(b.name, x, by - 6);
    }
  }

  drawBoss(ctx, b) {
    const def = RPG_BOSSES[b.id];
    if (!def) return;
    const anim = b.dead ? 'death' : b.state === 'telegraph' ? 'attack' : b.state === 'idle' && b.moving ? 'walk' : 'idle';
    const meta = this.bossAnimMeta(b.id, anim);
    const img = meta ? this.assets.img(meta.sheet) : null;
    // Fallback temporal si el sprite del boss no está disponible.
    if (!img) {
      this.drawBossFallback(ctx, b, def);
      return;
    }
    // Recorte de frame: calcular columnas/filas reales de la hoja para no
    // dibujar nunca el spritesheet completo ni saltar fuera de la imagen.
    const cols = Math.max(1, Math.round(img.width / meta.frameW));
    const rows = Math.max(1, Math.round(img.height / meta.frameH));
    const totalFrames = meta.frames > 0 ? Math.min(meta.frames, cols * rows) : cols * rows;
    const idx = Math.floor(b.animT * (meta.fps || 6)) % totalFrames;
    const sx = (idx % cols) * meta.frameW;
    const sy = Math.floor(idx / cols) * meta.frameH;
    const scale = (def.renderScale || 1) * BOSS_SIZE_MULT;
    const rawDw = (meta.frameW / TEX_SCALE) * scale; const rawDh = (meta.frameH / TEX_SCALE) * scale; const fit = rawDh > 64 ? 64 / rawDh : 1; const dw = Math.round(rawDw * fit); const dh = Math.round(rawDh * fit);
    const alpha = b.dead ? Math.max(0, 1 - b.deathT / 3) : 1;
    const isMoving = b.state === 'idle' && b.moving;
    const phase = this.time * (isMoving ? 7.5 : 3.2) + (b.seed || 0);
    let sxScale = 1, syScale = 1, hopY = 0, tilt = 0, shakeX = 0;
    if (!b.dead) {
      if (b.hitFlash > 0) {
        shakeX = Math.sin(this.time * 50) * 2.5;
        sxScale = 1.08; syScale = 0.92;
      } else if (b.state === 'telegraph') {
        const charge = Math.sin(this.time * 18);
        sxScale = 1.1 + charge * 0.05; syScale = 0.9 - charge * 0.05;
        tilt = -0.08;
      } else if (isMoving) {
        const stomp = Math.abs(Math.sin(phase));
        hopY = -stomp * 3.5;
        sxScale = 1 + (0.5 - stomp) * 0.08;
        syScale = 1 - (0.5 - stomp) * 0.08;
        tilt = Math.sin(phase) * 0.055;
      } else {
        const breath = Math.sin(phase);
        sxScale = 1 + breath * 0.04;
        syScale = 1 - breath * 0.04;
      }
    }
    pixelShadow(ctx, b.x, b.y + 2, dw * 0.65 * sxScale, 0.35);
    if (b.enraged && !b.dead) drawGlow(ctx, b.x, b.y - dh * 0.5, dw * 0.65, '224,90,239', 0.22, this.time);
    ctx.save();
    ctx.globalAlpha = alpha;
    const flash = b.dead ? 0 : b.hitFlash > 0.12 ? 0.75 : b.hitFlash > 0.06 ? 0.35 : 0;
    const white = flash ? whiteSheet(img) : null;
    const flipX = b.dir === 'left' ? -1 : 1;
    ctx.translate(Math.round(b.x + shakeX), Math.round(b.y + 4 + hopY));
    ctx.scale(flipX * sxScale, syScale);
    if (tilt) ctx.rotate(tilt);
    ctx.drawImage(img, sx, sy, meta.frameW, meta.frameH, Math.round(-dw / 2), Math.round(-dh), dw, dh);
    if (white) { ctx.globalAlpha = alpha * flash; ctx.drawImage(white, sx, sy, meta.frameW, meta.frameH, Math.round(-dw / 2), Math.round(-dh), dw, dh); }
    ctx.restore();
    if (b.dead) return;
    // Epic boss bar with wider shadow and more presence
    const w = Math.max(80, dw * 0.75);
    const bx = Math.round(b.x - w / 2);
    const by = Math.round(b.y - dh - 12);
    ctx.save();
    // Shadow behind boss bar
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(bx - 2, by - 2, w + 4, 10);
    ctx.fillStyle = 'rgba(20,14,26,.9)';
    ctx.fillRect(bx - 1, by - 1, w + 2, 8);
    ctx.fillStyle = b.enraged ? '#e05aef' : '#c94a5a';
    ctx.fillRect(bx, by, Math.max(0, Math.round(w * (b.hp / b.maxHp))), 6);
    // Highlight on boss bar
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(bx, by, Math.max(0, Math.round(w * (b.hp / b.maxHp))), 2);
    // Boss name with accent color
    ctx.fillStyle = def.accent || '#f3e9c6';
    ctx.font = '9px "Jersey 10", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(b.name, Math.round(b.x), by - 6);
    ctx.restore();
    if (b.telegraph) this.drawTelegraph(ctx, b.telegraph, b);
  }

  drawBurn(ctx, x, y, e) {
    const n = 2;
    for (let i = 0; i < n; i++) {
      const px = Math.round(x + Math.sin(this.time * 7 + i * 2) * 7);
      const py = Math.round(y + Math.cos(this.time * 5 + i) * 8);
      ctx.save();
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = i % 2 ? '#ffcf6b' : '#ff7a3c';
      ctx.fillRect(px, py, 2, 3);
      ctx.restore();
    }
  }

  drawChest(ctx, c) {
    const manifest = this.assets.manifest.rpg;
    const def = manifest?.chests?.[Math.max(0, Math.min(3, c.tier - 1))];
    if (!def) return;
    const img = this.assets.img(def.sheet);
    if (!img) return;
    const total = def.frames || 6;
    let frame = 0;
    if (c.opened) frame = Math.min(total - 1, 1 + Math.floor((c.openT || 0) * (total - 1)));
    const scale = 1.55;
    const dw = (def.frameW / TEX_SCALE) * scale;
    const dh = (def.frameH / TEX_SCALE) * scale;
    const sx = frame * def.frameW;
    const dx = Math.round(c.x - dw / 2);
    const dy = Math.round(c.y - dh + 4);
    pixelShadow(ctx, c.x, c.y + 2, dw * 0.52, 0.24);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (!c.opened) {
      const pulse = 0.42 + 0.18 * Math.sin(this.time * 3 + c.x);
      drawGlow(ctx, c.x, c.y - 10, 28, c.tier >= 3 ? '255,206,107' : '210,180,120', pulse * 0.5, this.time);
    }
    ctx.drawImage(img, sx, 0, def.frameW, def.frameH, dx, dy, dw, dh);
    ctx.restore();
    if (!c.opened) {
      ctx.save();
      ctx.fillStyle = CHEST_TIERS[c.tier - 1]?.accent || '#f2ce6b';
      ctx.font = '6px "Jersey 10", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`Nv. ${c.tier}`, Math.round(c.x), Math.round(c.y - dh - 3));
      ctx.restore();
    }
  }

  drawProjectile(ctx, p) {
    ctx.save();
    if (p.kind === 'bomb') {
      const img = this.assets.img('rpg/props/bomb.png');
      if (img) ctx.drawImage(img, Math.round(p.x - 8), Math.round(p.y - 8), 16, 16);
    } else if (p.kind === 'rock') {
      const img = this.assets.img('rpg/props/rock-1.png');
      if (img) ctx.drawImage(img, Math.round(p.x - 9), Math.round(p.y - 9), 18, 18);
    } else {
      drawGlow(ctx, p.x, p.y, 12, p.kind === 'fire' ? '255,150,70' : '188,110,230', 0.5, this.time);
      ctx.fillStyle = p.kind === 'fire' ? '#ffc46b' : '#d68cff';
      ctx.fillRect(Math.round(p.x) - 2, Math.round(p.y) - 2, 4, 4);
    }
    ctx.restore();
  }

  drawRemote(ctx, r) {
    const def = this.assets.character(r.char || 'sprout');
    const baseScale = 1.35; // Player/pet scale multiplier
    drawCharacter(ctx, this.assets, def, Math.round(r.x), Math.round(r.y), r.dir, animFrame(r.animT, 9), {
      moving: r.moving,
      bob: r.moving ? 0 : Math.sin(this.time * 2 + r.x) * 0.4,
      scale: baseScale,
    });
    const petDef = this.assets.pet(r.pet || 'cat-orange-0');
    if (petDef) {
      // pequeño compañero
      ctx.save();
      ctx.globalAlpha = 0.95;
      const px = Math.round(r.petX);
      const py = Math.round(r.petY);
      drawPet(ctx, this.assets, petDef, px, py, 'down', 0, { scale: baseScale, moving: false });
      ctx.restore();
    }
    nameTag(ctx, r.name, r.x, r.y - 42 * baseScale, '#bfe9ff', this.bubbleBounds());
    if (r.hp < r.maxHp) {
      const w = 26;
      ctx.save();
      ctx.fillStyle = 'rgba(20,14,26,.7)';
      ctx.fillRect(Math.round(r.x - w / 2), Math.round(r.y - 50 * baseScale), w, 3);
      ctx.fillStyle = '#6fd48a';
      ctx.fillRect(Math.round(r.x - w / 2), Math.round(r.y - 50 * baseScale), Math.max(0, Math.round(w * (r.hp / r.maxHp))), 3);
      ctx.restore();
    }
  }

  drawTelegraph(ctx, tel, boss) {
    if (!tel) return;
    const maxT = tel.maxT || 1;
    const prog = clamp((tel.t || 0) / maxT, 0, 1);
    const pulse = 0.24 + 0.18 * Math.sin(this.time * 16);
    const red = '#ff3b4e';
    const bright = '#ffb0a0';
    const ground = (x, y, rx, ry) => {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      // Relleno rojo translúcido: el suelo avisa antes del golpe.
      ctx.globalAlpha = 0.22 + pulse * 0.42;
      ctx.fillStyle = red;
      ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      // La zona se "cierra" conforme llega el impacto.
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = '#ff8a74';
      ctx.beginPath(); ctx.ellipse(x, y, Math.max(1, rx * prog), Math.max(1, ry * prog), 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = bright;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.lineDashOffset = -this.time * 14;
      ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      // marcas cardinales pixeladas
      ctx.fillStyle = red;
      ctx.fillRect(Math.round(x - 1), Math.round(y - ry - 3), 2, 3);
      ctx.fillRect(Math.round(x - 1), Math.round(y + ry), 2, 3);
      ctx.fillRect(Math.round(x - rx - 3), Math.round(y - 1), 3, 2);
      ctx.fillRect(Math.round(x + rx), Math.round(y - 1), 3, 2);
      ctx.restore();
    };
    if (tel.kind === 'circle') {
      ground(tel.x, tel.y, tel.r, tel.r * 0.66);
    } else if (tel.kind === 'line') {
      const dx = tel.x2 - tel.x;
      const dy = tel.y2 - tel.y;
      const d = Math.hypot(dx, dy) || 1;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = 0.24 + pulse * 0.42;
      ctx.strokeStyle = red;
      ctx.lineWidth = tel.r * 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(tel.x, tel.y); ctx.lineTo(tel.x2, tel.y2); ctx.stroke();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = bright;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.lineDashOffset = -this.time * 16;
      ctx.beginPath(); ctx.moveTo(tel.x, tel.y); ctx.lineTo(tel.x2, tel.y2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = red;
      ctx.beginPath(); ctx.arc(tel.x + (dx / d) * d * prog, tel.y + (dy / d) * d * prog, 4, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else if (tel.kind === 'arc') {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = 0.26 + pulse * 0.5;
      ctx.strokeStyle = red;
      ctx.lineWidth = 15;
      ctx.beginPath(); ctx.arc(tel.x, tel.y, tel.r, tel.angle - 1.1, tel.angle + 1.1); ctx.stroke();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = bright;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(tel.x, tel.y, tel.r, tel.angle - 1.1, tel.angle + 1.1); ctx.stroke();
      ctx.restore();
    } else if (tel.kind === 'hands' || tel.kind === 'rain') {
      for (const s of tel.spots || []) {
        ground(s.x, s.y, tel.r, tel.r * 0.66);
        if (tel.kind === 'hands') {
          ctx.save();
          ctx.globalAlpha = 0.92;
          ctx.fillStyle = '#e05aef';
          ctx.fillRect(Math.round(s.x) - 2, Math.round(s.y) - 10, 2, 10);
          ctx.fillRect(Math.round(s.x) + 2, Math.round(s.y) - 7, 2, 7);
          ctx.restore();
        }
      }
    }
    // Aviso flotante sobre la zona principal.
    const px = tel.kind === 'line' ? (tel.x + tel.x2) / 2 : tel.kind === 'hands' || tel.kind === 'rain' ? (tel.spots?.[0]?.x ?? tel.x) : tel.x;
    const py = tel.kind === 'line' ? (tel.y + tel.y2) / 2 : tel.kind === 'hands' || tel.kind === 'rain' ? (tel.spots?.[0]?.y ?? tel.y) : tel.y;
    ctx.save();
    ctx.globalAlpha = 0.55 + 0.45 * Math.sin(this.time * 18);
    ctx.fillStyle = '#1b0e14';
    ctx.fillRect(Math.round(px) - 6, Math.round(py) - 34, 12, 12);
    ctx.fillStyle = bright;
    ctx.fillRect(Math.round(px) - 5, Math.round(py) - 33, 10, 10);
    ctx.fillStyle = '#3b0810';
    ctx.font = '700 9px "Jersey 10", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', Math.round(px), Math.round(py) - 25);
    ctx.restore();
  }

  drawAimReticle(ctx) {
    if (!this.aimTargetId) return;
    const e = this.enemies.get(this.aimTargetId);
    const b = this.bosses.get(this.aimTargetId);
    const target = e && !e.dead ? e : b && !b.dead ? b : null;
    if (!target) { this.aimTargetId = null; return; }
    const d = dist(this.player.x, this.player.y, target.x, target.y);
    if (d > 180) return;
    const alpha = this.attackT > 0 ? 0.9 : 0.34;
    const r = (target.radius || 8) + 8;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = '#f2ce6b';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(Math.round(target.x), Math.round(target.y + 1), r, r * 0.48, 0, 0, Math.PI * 2);
    ctx.stroke();
    const tick = 3;
    ctx.fillStyle = '#f2ce6b';
    ctx.fillRect(Math.round(target.x - r) - tick, Math.round(target.y), tick, 1);
    ctx.fillRect(Math.round(target.x + r), Math.round(target.y), tick, 1);
    ctx.fillRect(Math.round(target.x), Math.round(target.y - r * 0.48) - tick, 1, tick);
    ctx.fillRect(Math.round(target.x), Math.round(target.y + r * 0.48), 1, tick);
    ctx.restore();
  }

  spawnSlash(x, y, angle, crit = false) {
    if (!this._slashT) this._slashT = [];
    const manifest = this.assets.manifest.rpg?.slashes;
    const idx = Math.floor(Math.random() * (manifest?.count || 16));
    this._slashT.push({ x, y, angle, t: 0, ttl: 0.24, idx, crit });
    if (this._slashT.length > 18) this._slashT.shift();
  }

  drawSlashes(ctx) {
    if (!this._slashT?.length) return;
    const manifest = this.assets.manifest.rpg?.slashes;
    if (!manifest) return;
    const img = this.assets.img(manifest.sheet);
    if (!img) return;
    for (const s of this._slashT) {
      const a = Math.max(0, 1 - s.t / s.ttl);
      const col = s.idx % manifest.cols;
      const row = Math.floor(s.idx / manifest.cols);
      const size = (s.crit ? 46 : 36);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(Math.round(s.x), Math.round(s.y));
      ctx.rotate(s.angle + (s.crit ? Math.PI / 2 : 0));
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, col * manifest.frameW, row * manifest.frameH, manifest.frameW, manifest.frameH, -size / 2, -size / 2, size, size);
      ctx.restore();
    }
    for (const s of this._slashT) s.t += 1 / 60;
    this._slashT = this._slashT.filter((s) => s.t < s.ttl);
  }

  drawOverlays(ctx) {
    this.drawAimReticle(ctx);
    this.drawSlashes(ctx);
    for (const f of this.fx) {
      const a = Math.max(0, 1 - f.t / f.ttl);
      ctx.save();
      ctx.globalAlpha = a * 0.7;
      if (f.kind === 'ring') {
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(f.x, f.y, f.r * (0.5 + f.t / f.ttl), f.r * 0.62 * (0.5 + f.t / f.ttl), 0, 0, Math.PI * 2); ctx.stroke();
      } else if (f.kind === 'blast') {
        ctx.fillStyle = f.color;
        ctx.beginPath(); ctx.ellipse(f.x, f.y, f.r * (0.4 + f.t / f.ttl * 0.8), f.r * 0.66 * (0.4 + f.t / f.ttl * 0.8), 0, 0, Math.PI * 2); ctx.fill();
      } else if (f.kind === 'line') {
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x2, f.y2); ctx.stroke();
      } else if (f.kind === 'arc') {
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 8;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.6 + f.t / f.ttl * 0.5), f.angle - 1.1, f.angle + 1.1); ctx.stroke();
      }
      ctx.restore();
    }
    // viñeta de daño
    if (this.hurtFlash > 0) {
      const { ctx: c } = this;
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = this.hurtFlash * 0.5;
      c.fillStyle = '#a01830';
      c.fillRect(0, 0, this.canvas.width, this.canvas.height);
      c.restore();
    }
    // nieve/brasas ambientales
    this.drawWeather(ctx);
  }

  drawWeather(ctx) {
    if (this.zone?.id === 'tundra') {
      if (Math.random() < 0.7) {
        const x = this.camera.x + Math.random() * this.view.w;
        const y = this.camera.y + Math.random() * this.view.h;
        ctx.save();
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = '#eaf8ff';
        ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
        ctx.restore();
      }
    } else if (this.zone?.id === 'abismo') {
      if (Math.random() < 0.5) {
        const x = this.camera.x + Math.random() * this.view.w;
        const y = this.camera.y + this.view.h - Math.random() * 30;
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = Math.random() > 0.5 ? '#e05aef' : '#7d47a3';
        ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
        ctx.restore();
      }
    } else if (this.zone?.id === 'volcan' && Math.random() < 0.6) {
      ctx.save(); ctx.globalAlpha = 0.7; ctx.fillStyle = Math.random() > 0.4 ? '#ff6a3a' : '#ffd45e';
      ctx.fillRect(Math.round(this.camera.x + Math.random() * this.view.w), Math.round(this.camera.y + Math.random() * this.view.h), 2, 2); ctx.restore();
    } else if ((this.zone?.id === 'pradera' || this.zone?.id === 'cienaga') && Math.random() < 0.35) {
      ctx.save(); ctx.globalAlpha = 0.65; ctx.fillStyle = this.zone.id === 'cienaga' ? '#8fe89a' : '#fff8a0';
      ctx.fillRect(Math.round(this.camera.x + Math.random() * this.view.w), Math.round(this.camera.y + Math.random() * this.view.h), 2, 2); ctx.restore();
    } else if (this.zone?.id === 'celestial' && Math.random() < 0.45) {
      ctx.save(); ctx.globalAlpha = 0.75; ctx.fillStyle = '#fff8d8';
      ctx.fillRect(Math.round(this.camera.x + Math.random() * this.view.w), Math.round(this.camera.y + Math.random() * this.view.h), 2, 2); ctx.restore();
    } else if (this.zone?.id === 'bosque') {
      if (Math.random() < 0.25) {
        const x = this.camera.x + Math.random() * this.view.w;
        const y = this.camera.y + Math.random() * this.view.h;
        ctx.save();
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = Math.random() > 0.5 ? '#d68a3c' : '#b25a2c';
        ctx.fillRect(Math.round(x), Math.round(y), 2, 1);
        ctx.restore();
      }
    }
  }

  drawMinimap(ctx, w, h, big = false) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    const sx = w / WORLD_W;
    const sy = h / WORLD_H;
    ctx.fillStyle = '#141020';
    ctx.fillRect(0, 0, w, h);
    if (!this._cm || this._cm.w !== w) { const mc = document.createElement("canvas"); mc.width = w; mc.height = h; const mg = mc.getContext("2d"); for (let py = 0; py < h; py += 2) for (let px = 0; px < w; px += 2) { const c = sampleContinent((px / w) * WORLD_W, (py / h) * WORLD_H); mg.fillStyle = c.isOcean ? "#183a54" : c.isWater ? "#2b7fa3" : c.zone.color; mg.fillRect(px, py, 2, 2); } this._cm = { w, h, canvas: mc }; } ctx.drawImage(this._cm.canvas, 0, 0);
    // caminos
    ctx.strokeStyle = 'rgba(230,220,190,.35)';
    ctx.lineWidth = big ? 5 : 2;
    ctx.beginPath();
    ctx.moveTo(380 * sx, 1010 * sy);
    ctx.lineTo(380 * sx, 500 * sy);
    ctx.lineTo(1060 * sx, 820 * sy);
    ctx.lineTo(1060 * sx, 620 * sy);
    ctx.lineTo(1640 * sx, 570 * sy);
    ctx.lineTo(1640 * sx, 300 * sy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(1060 * sx, 820 * sy);
    ctx.lineTo(1640 * sx, 1080 * sy);
    ctx.stroke();
    // cofres: pequeño icono dorado de cofre cerrado
    const chestIcon = this.assets.img('rpg/icons/chest.png');
    for (const c of this.chests) {
      if (c.opened) continue;
      const s = big ? 12 : 7;
      const bx = Math.round(c.x * sx - s / 2);
      const by = Math.round(c.y * sy - s / 2);
      if (chestIcon) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(chestIcon, bx, by, s, s);
      } else {
        ctx.fillStyle = CHEST_TIERS[c.tier - 1]?.accent || '#f2ce6b';
        ctx.fillRect(bx, by, s / 2, s / 2);
      }
    }
    // enemigos
    ctx.fillStyle = '#ff5a5a';
    for (const e of this.enemies.values()) {
      if (e.dead) continue;
      const s = big ? 2 : 1.5;
      ctx.fillRect(Math.round(e.x * sx), Math.round(e.y * sy), s, s);
    }
    // jefes activos: calavera brillante
    for (const b of this.bosses.values()) {
      if (b.dead || b.state === 'dormant') continue;
      const bx = Math.round(b.x * sx);
      const by = Math.round(b.y * sy);
      const pulse = 0.6 + 0.4 * Math.sin(this.time * 6);
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#fff3c9';
      const s = big ? 10 : 6;
      // pequeño dibujo de calavera
      ctx.fillRect(bx - s / 2, by - s / 2, s, s * 0.7);
      ctx.fillRect(bx - s / 3, by + s * 0.2, s / 3, s * 0.3);
      ctx.fillRect(bx + s / 6 - 1, by + s * 0.2, s / 3, s * 0.3);
      ctx.fillStyle = '#1b1424';
      ctx.fillRect(bx - s / 3, by - s / 6, 2, 2);
      ctx.fillRect(bx + s / 6, by - s / 6, 2, 2);
      ctx.globalAlpha = 0.2 * pulse;
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(bx, by, s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // jugadores
    for (const r of this.remotes.values()) {
      ctx.fillStyle = '#66e0a0';
      const s = big ? 5 : 3;
      ctx.fillRect(Math.round(r.x * sx - s / 2), Math.round(r.y * sy - s / 2), s, s);
    }
    ctx.fillStyle = '#eaf8ff';
    const ps = big ? 6 : 4;
    ctx.fillRect(Math.round(this.player.x * sx - ps / 2), Math.round(this.player.y * sy - ps / 2), ps, ps);
    ctx.strokeStyle = '#1b1424';
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(this.player.x * sx - ps / 2), Math.round(this.player.y * sy - ps / 2), ps, ps);
    if (this.exploredChunks && this.exploredChunks.size > 0) {
      const cols = Math.ceil(WORLD_W / CHUNK_PX), rows = Math.ceil(WORLD_H / CHUNK_PX);
      const cw = (CHUNK_PX / WORLD_W) * w, ch = (CHUNK_PX / WORLD_H) * h;
      ctx.fillStyle = "rgba(12, 10, 20, 0.86)";
      for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
        if (!this.exploredChunks.has(cx + "," + cy)) ctx.fillRect(cx * cw, cy * ch, cw + 0.5, ch + 0.5);
      }
    }
    // brújula
    ctx.fillStyle = 'rgba(243,233,198,.8)';
    ctx.font = `${big ? 9 : 6}px "Jersey 10", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('N', 3, big ? 11 : 7);
    ctx.restore();
  }

  destroy() {
    if (this._keyHandler) window.removeEventListener('keydown', this._keyHandler);
    this.app.ui.showRpgHud?.(false);
    this.app.ui.closeWorldMap?.();
    this.remotes?.clear?.();
    this.enemies?.clear?.();
    this.bosses?.clear?.();
    this.projectiles = [];
    this.chests = [];
    this.fx = [];
    this.bossBar = null;
    this.aimTargetId = null;
  }
}
