import { BaseScene } from '../base-scene.js';
import { Save } from '../../core/save.js';
import { sfx } from '../../core/audio.js';
import { clamp, dist, lerp, rand } from '../../core/utils.js';
import { buildRoomGround, drawWallPanels, drawBeams, makeCanvas } from '../terrain.js';
import { TILE_UNITS } from '../../shared/constants.js';
import { BUFF_DEFS, THROW_DEFS } from '../../shared/social.js';
import { drawCharacter, drawPet, animFrame, nameTag, speechBubble, pixelShadow, drawSprite, drawGlow, drawCrown } from '../sprites.js';

const T = TILE_UNITS;
const W = 640;
const H = 384;

export class TavernScene extends BaseScene {
  constructor(app, room) {
    super(app, { key: 'tavern', w: W, h: H, speed: 76, spawn: { x: 320, y: 238 }, zoom: 2.5 });
    this.showPlayerName = true;
    this.cameraBias = 0.72;
    this.zoomDesktop = 2.5;
    this.mobileZoom = 3;
    this.room = room || { players: [], code: '—', hostId: null };
    this.ownId = app.net.youId || null;
    this.remotes = new Map();
    this.netTimer = 0;
    this.syncedToMe = false;
    this.doorCooldown = Date.now() + 800;
    this.candleSpots = [];
    this.chandeliers = [];
    this.glowSpots = [];
    this.bubbles = new Map();
    this.tavernGlow = 0;
    this.dustTimer = 0;
    this.ambientTimer = 0;
    this.champion = room?.champion || null;
    this.smokeTimer = 0;
    this.remoteBuffs = new Map();
    this.throws = [];
    this.splats = new Map();
    this.pinata = room?.pinata || null;
    this.pinataBounce = 0;
    this.jukebox = room?.jukebox || 'tavern';
    this.roomPublic = !!room?.public;
    this.buildTavern();
    this.syncRoom(this.room);
    this.app.ui.setChatUI(true);
    this.app.ui.setZone({ kicker: 'Zona 2', name: 'La Taberna Central', sub: 'Sala privada · chimenea y juego' });
    this.snapCamera();
  }

  buildTavern() {
    const tw = Math.ceil(W / T);
    const th = Math.ceil(H / T);
    this.walkable = new Uint8Array(tw * th);
    for (let ty = 0; ty < th; ty++) {
      for (let tx = 0; tx < tw; tx++) {
        if (tx >= 1 && tx <= tw - 2 && ty >= 4 && ty <= 21) this.walkable[ty * tw + tx] = 1;
      }
    }
    this.ground = buildRoomGround(this.assets, W, H, { wallTiles: 3, sideWalls: true, stoneBorder: false });
    const g = this.ground.getContext('2d');
    // ventanas / paneles del fondo
    drawWallPanels(g, this.assets, W, 0, 1);
    drawBeams(g, W, 46);
    // franja de piedra junto a la barra
    g.fillStyle = 'rgba(129,139,131,0.18)';
    g.fillRect(16, 64, W - 32, 120);

    // Decoración de suelo - centrada y simétrica
    this.mapDecor.push({ sprite: 'props/dancefloor.png', x: 320, y: 220, sortY: -9999, shadow: false });
    this.mapDecor.push({ sprite: 'props/rug-red.png', x: 180, y: 290, sortY: -9998 });
    this.mapDecor.push({ sprite: 'props/rug-green.png', x: 460, y: 290, sortY: -9997 });

    // Barra - AL LADO IZQUIERDO (x: 80-180), vertical
    this.objects.push({ sprite: 'props/bar.png', x: 108, y: 164, sortY: 164, shadowW: 90, shadowAlpha: 0.18, scale: 0.85 });
    this.solids.push({ x: 48, y: 110, w: 120, h: 108 });
    this.candleSpots.push({ x: 64, y: 100 }, { x: 108, y: 100 }, { x: 152, y: 100 });
    // taburetes a la derecha de la barra
    for (const y of [140, 170, 200, 230, 260]) {
      this.objects.push({ sprite: 'objects/furniture/furn-stool.png', x: 172, y, sortY: y, shadowW: 8 });
      this.solids.push({ x: 164, y: y - 6, w: 16, h: 8 });
    }

    // Chimenea y alfombra - CENTRO IZQUIERDA
    this.objects.push({ sprite: 'props/fireplace.png', x: 120, y: 280, sortY: 280, shadowW: 44 });
    this.solids.push({ x: 90, y: 262, w: 60, h: 18 });
    this.objects.push({ sprite: 'objects/furniture/furn-plant-tall.png', x: 56, y: 330, sortY: 330, shadowW: 9 });
    this.solids.push({ x: 50, y: 324, w: 12, h: 6 });
    this.firePos = { x: 120, y: 252 };

    // MESAS ORGANIZADAS - zona derecha (barra izquierda) y centro
    // Fila superior: 2 mesas de juego
    this.addTable(320, 160, false);    // Mesa 1 - Dados del Mentiroso
    this.addTable(480, 160, false);    // Mesa 2 - Dibuja y Adivina
    // Fila central: mesa de cartas + 2 mesas regulares
    this.addTable(280, 250, true);     // Mesa de cartas (centro)
    this.addTable(440, 250, false);    // Mesa regular
    this.addTable(560, 250, false);    // Mesa regular
    // Fila inferior: 2 mesas regulares + Blackjack
    this.addTable(200, 330, false);    // Mesa regular
    this.addTable(440, 330, false);    // Mesa regular
    this.addTable(560, 330, false);    // Blackjack

    // Cartelitos de minijuegos nuevos (pixel art signage)
    this.objects.push({
      draw: (ctx) => {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = '#2b1d26';
        ctx.fillRect(302, 138, 36, 22);
        ctx.fillStyle = '#6b422b';
        ctx.fillRect(304, 140, 32, 18);
        ctx.fillStyle = '#8a5b3b';
        ctx.fillRect(305, 141, 30, 16);
        ctx.fillStyle = '#f2ce6b';
        ctx.font = '7px "Jersey 10", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('DADOS', 320, 151);
        ctx.fillText('MENTIROSO', 320, 159);
        ctx.restore();
      },
      x: 320, y: 136, sortY: 136, shadowW: 10,
    });
    this.solids.push({ x: 312, y: 132, w: 16, h: 8 });

    this.objects.push({
      draw: (ctx) => {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = '#2b1d26';
        ctx.fillRect(462, 138, 36, 22);
        ctx.fillStyle = '#6b422b';
        ctx.fillRect(464, 140, 32, 18);
        ctx.fillStyle = '#8a5b3b';
        ctx.fillRect(465, 141, 30, 16);
        ctx.fillStyle = '#f2ce6b';
        ctx.font = '7px "Jersey 10", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('DIBUJA', 480, 151);
        ctx.fillText('Y ADIVINA', 480, 159);
        ctx.restore();
      },
      x: 480, y: 136, sortY: 136, shadowW: 10,
    });
    this.solids.push({ x: 472, y: 132, w: 16, h: 8 });

    // Cartel de la carrera (cerca de la chimenea)
    this.objects.push({ sprite: 'props/race-board.png', x: 240, y: 280, sortY: 280, shadowW: 26 });
    this.solids.push({ x: 230, y: 274, w: 20, h: 8 });
    // Cajas y barriles decorativos
    for (const [sprite, x, y, sw] of [
      ['props/barrel.png', 30, 130, 12],
      ['props/barrel.png', 30, 160, 12],
      ['props/crate.png', 30, 190, 12],
      ['props/crate.png', 610, 130, 12],
      ['props/barrel.png', 610, 160, 12],
      ['props/barrel.png', 610, 190, 12],
    ]) {
      this.objects.push({ sprite, x, y, sortY: y, shadowW: sw });
      this.solids.push({ x: x - 7, y: y - 7, w: 14, h: 8 });
    }
    // Plantas en esquinas
    for (const [x, y] of [[36, 366], [604, 340], [36, 74], [604, 74]]) {
      this.objects.push({ sprite: 'objects/furniture/furn-plant-leaf.png', x, y, sortY: y, shadowW: 10 });
      if (y > 300) this.solids.push({ x: x - 6, y: y - 6, w: 12, h: 6 });
    }

    // Decoración nueva: caldero, pociones, cristales, libreros, alfombras y antorchas.
    const newDecor = [
      ['props/new/cauldron-big.png', 220, 180, 14, true],
      ['props/new/potion-shelf.png', 580, 100, 10, true],
      ['props/new/bookshelf-tall.png', 540, 100, 10, true],
      ['props/new/crystal-blue.png', 200, 220, 6, false],
      ['props/new/crystal-purple.png', 240, 220, 6, false],
      ['props/new/crystal-green.png', 220, 250, 6, false],
      ['props/new/torch-stand.png', 280, 180, 8, true],
      ['props/new/torch-stand.png', 580, 220, 8, true],
      ['props/new/lantern-stand.png', 620, 300, 8, true],
      ['props/new/large-plant.png', 46, 314, 6, false],
      ['props/new/table-map.png', 320, 100, 16, true],
      ['props/new/rug-purple.png', 380, 220, 18, false],
      ['props/new/rug-blue.png', 520, 170, 18, false],
    ];
    for (const [sprite, x, y, sw, solid] of newDecor) {
      this.objects.push({ sprite, x, y, sortY: y, shadowW: sw, shadowAlpha: 0.18 });
      if (solid) this.solids.push({ x: x - 7, y: y - 6, w: 14, h: 6 });
      if (/torch|lantern|cauldron|crystal/.test(sprite)) {
        this.glowSpots.push({
          x, y: y - (/torch-stand/.test(sprite) ? 20 : /lantern/.test(sprite) ? 16 : 8),
          r: /cauldron/.test(sprite) ? 34 : /crystal/.test(sprite) ? 18 : 24,
          alpha: /cauldron/.test(sprite) ? 0.22 : 0.16,
        });
      }
    }
    // árboles decorativos en las esquinas del fondo
    this.objects.push({ sprite: 'props/new/tree-birch.png', x: 62, y: 98, sortY: 98, shadowW: 18 });
    this.objects.push({ sprite: 'props/new/bush-0.png', x: 620, y: 360, sortY: 360, shadowW: 12 });

    // Tablón del ranking global (interactivo) - PARED NORTE CENTRO
    this.rankingPos = { x: 320, y: 96 };
    this.objects.push({
      x: 320, y: 96, sortY: 96, shadowW: 44, shadowAlpha: 0.12,
      draw: (ctx) => {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = '#2b1d26';
        ctx.fillRect(276, 38, 88, 58);
        ctx.fillStyle = '#6b422b';
        ctx.fillRect(279, 41, 82, 52);
        ctx.fillStyle = '#8a5b3b';
        ctx.fillRect(281, 43, 78, 48);
        ctx.fillStyle = '#4a2d22';
        for (let i = 0; i < 5; i++) ctx.fillRect(284, 48 + i * 8, 72, 1);
        ctx.fillStyle = '#f2ce6b';
        ctx.font = '8px "Jersey 10", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('TOP 10', 320, 53);
        ctx.fillStyle = '#f3e9c6';
        ctx.font = '6px "Jersey 10", sans-serif';
        ['1  ★', '2  ★', '3  ★', '4  ·', '5  ·'].forEach((line, i) => ctx.fillText(line, 320, 64 + i * 6));
        ctx.fillStyle = '#e6bd63';
        ctx.fillRect(291, 36, 58, 2);
        ctx.restore();
      },
    });

    // Tablón de misiones diarias - PARED NORTE CENTRO (a la derecha del ranking)
    this.missionsPos = { x: 440, y: 96 };
    this.objects.push({
      x: 440, y: 96, sortY: 96, shadowW: 44, shadowAlpha: 0.12,
      draw: (ctx) => {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = '#2b1d26';
        ctx.fillRect(396, 38, 88, 58);
        ctx.fillStyle = '#6b422b';
        ctx.fillRect(399, 41, 82, 52);
        ctx.fillStyle = '#8a5b3b';
        ctx.fillRect(401, 43, 78, 48);
        ctx.fillStyle = '#4a2d22';
        for (let i = 0; i < 3; i++) ctx.fillRect(404, 48 + i * 12, 72, 1);
        ctx.fillStyle = '#f2ce6b';
        ctx.font = '8px "Jersey 10", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('MISIONES', 440, 53);
        ctx.fillStyle = '#f3e9c6';
        ctx.font = '6px "Jersey 10", sans-serif';
        const missions = Save.missionList?.() || [];
        missions.slice(0, 3).forEach((m, i) => {
          const txt = m.claimed ? '✓ ' + m.name.slice(0, 8) : m.progress >= m.target ? '★ ' + m.name.slice(0, 8) : m.name.slice(0, 10);
          ctx.fillText(txt, 440, 64 + i * 12);
        });
        ctx.fillStyle = '#e6bd63';
        ctx.fillRect(411, 36, 58, 2);
        ctx.restore();
      },
    });

    // Rockola interactiva - ESQUINA DERECHA ABAJO
    this.jukeboxPos = { x: 602, y: 332 };
    this.objects.push({
      x: 602, y: 332, sortY: 332, shadowW: 18,
      draw: (ctx) => this.drawJukebox(ctx, 602, 332),
    });
    this.solids.push({ x: 592, y: 326, w: 20, h: 8 });

    // Puerta de salida al fondo - CENTRO ABAJO
    this.objects.push({
      draw: (ctx) => {
        ctx.fillStyle = '#2b1d26';
        ctx.fillRect(288, 344, 64, 40);
        ctx.fillStyle = '#4a2d22';
        ctx.fillRect(294, 350, 52, 34);
        ctx.fillStyle = '#6b422b';
        ctx.fillRect(298, 354, 44, 30);
        ctx.fillStyle = '#3a2832';
        ctx.fillRect(316, 362, 8, 3);
        ctx.fillStyle = '#f2ce6b';
        ctx.fillRect(334, 370, 3, 3);
        ctx.fillStyle = '#f3e9c6';
        ctx.font = '7px "Jersey 10", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('SALIDA', 320, 375);
      },
      sortY: 388,
    });

    // Luces colgantes - simétricas
    this.chandeliers = [{ x: 240, y: 58 }, { x: 400, y: 58 }, { x: 560, y: 58 }];
    this.candleSpots.push({ x: 320, y: 234 }, { x: 480, y: 234 }, { x: 280, y: 314 }, { x: 440, y: 314 }, { x: 560, y: 314 });

    // NPC tabernero - detrás de la barra
    this.bartender = { x: 108, y: 90, char: 'oro', name: 'Rufián' };
    this.tables = [
      { x: 320, y: 160, kind: 'dice' },
      { x: 480, y: 160, kind: 'draw' },
      { x: 280, y: 250, kind: 'cards' },
      { x: 440, y: 250, kind: 'table' },
      { x: 560, y: 250, kind: 'table' },
      { x: 200, y: 330, kind: 'table' },
      { x: 440, y: 330, kind: 'table' },
      { x: 560, y: 330, kind: 'blackjack' },
    ];

    this.glowSpots.push(
      { x: this.firePos.x, y: this.firePos.y + 2, r: 58, alpha: 0.24 },
      { x: 240, y: 84, r: 42, alpha: 0.18 },
      { x: 400, y: 84, r: 42, alpha: 0.18 },
      { x: 560, y: 84, r: 42, alpha: 0.18 },
    );
    for (const c of this.candleSpots) this.glowSpots.push({ x: c.x, y: c.y, r: 18, alpha: 0.12 });

    this.interactables = [
      {
        id: 'pet', x: () => this.pet.x, y: () => this.pet.y, dynamic: true, radius: 30, priority: 1, icon: '♥',
        label: `Acariciar a ${this.app.petName()}`,
        sub: () => Save.canPet() ? 'La taberna entera sonríe.' : 'Está muy a gusto entre la gente.',
        action: () => this.petPet(),
      },
      {
        id: 'bar', x: 108, y: 164, radius: 44, priority: 3, icon: '♪',
        label: 'Pedir algo en la barra', sub: 'Rufián sirve bebidas y comidas con poderes.',
        action: () => this.app.ui.openBarMenu(this),
      },
      {
        id: 'ranking', x: 320, y: 112, radius: 38, priority: 3, icon: '★',
        label: 'Tablón del Ranking Global', sub: 'Top 10 de la taberna · toca para verlo.',
        action: () => this.app.ui.openRanking(),
      },
      {
        id: 'missions', x: 440, y: 112, radius: 38, priority: 3, icon: '✦',
        label: 'Tablón de Misiones Diarias', sub: '3 misiones nuevas cada día · recompensas.',
        action: () => this.app.ui.openMissions(),
      },
      {
        id: 'jukebox', x: 602, y: 335, radius: 34, priority: 3, icon: '♫',
        label: 'Rockola de la taberna', sub: () => `Suena: ${this.app.ui.jukeboxName?.(this.jukebox) || 'Taberna de pueblo'}`,
        action: () => this.app.ui.openJukebox(),
      },
      {
        id: 'pinata', x: 120, y: 200, radius: 40, priority: 6, icon: '★', dynamic: true,
        hidden: () => !this.pinata,
        label: 'Golpear la piñata de monedas', sub: () => this.pinata ? `Entre todos · ${this.pinata.hp}/${this.pinata.maxHp} golpes` : 'Aparece cada pocos minutos.',
        action: () => this.hitPinataLocal(),
      },
      {
        id: 'table-cards', x: 280, y: 244, radius: 38, priority: 4, icon: '⚔',
        label: 'Mesa de cartas', sub: 'Duelo de reflejos · Conecta 4 Rápido · apuestas opcionales.',
        action: () => this.app.ui.openTableMenu(this),
      },
      {
        id: 'impostor', x: 440, y: 244, radius: 36, priority: 3, icon: '?',
        label: 'El Impostor de la Taberna', sub: '3 a 12 jugadores · pistas, secretos y calabozo.',
        action: () => this.app.ui.openBoardLobby(this, 'impostor'),
      },
      {
        id: 'rps', x: 560, y: 244, radius: 36, priority: 3, icon: '✦',
        label: 'Piedra, Papel, Tijera o Hechizo', sub: '2 jugadores · mejor de 3 con cartas y apuesta.',
        action: () => this.app.ui.openBoardLobby(this, 'rps'),
      },
      {
        id: 'blackjack', x: 560, y: 324, radius: 36, priority: 3, icon: '♥',
        label: 'Blackjack del Tabernero', sub: '1 a 6 jugadores contra Rufián · apuesta monedas.',
        action: () => this.app.ui.openBoardLobby(this, 'blackjack'),
      },
      {
        id: 'race', x: 240, y: 272, radius: 40, priority: 4, icon: '➜',
        label: 'Apuntarse a la carrera de mascotas', sub: '2 a 8 jugadores · gana quien más rápido toque.',
        action: () => this.app.ui.openRaceLobby(this),
      },
      {
        id: 'fire', x: 120, y: 280, radius: 38, priority: 2, icon: '♨',
        label: 'Calentarse junto a la chimenea', sub: 'El fuego crepita y la madera huele a bosque.',
        action: () => this.warmUp(),
      },
      {
        id: 'door', x: 320, y: 354, radius: 32, priority: 3, icon: '➜',
        label: 'Salir de la taberna', sub: 'Volver a tu isla.',
        action: () => this.app.ui.confirmLeaveRoom(),
      },
    ];
    this.buildPetSpawn();
    this.setupLitter({
      max: 6,
      initial: 2,
      minEvery: 6,
      maxEvery: 11,
      types: [['jar', 4], ['stain', 3], ['coin', 1], ['lost-item', 1]],
    });
  }

  litterAllowedAt(x, y) {
    if (x < 30 || x > this.w - 30 || y < 78 || y > this.h - 40) return false;
    // la trastienda de la barra no es accesible
    if (x > 34 && x < 180 && y < 180) return false;
    return !this.collidesAt(x, y, 5);
  }

  addTable(x, y, cards) {
    this.objects.push({
      sprite: cards ? 'props/table-cards.png' : 'props/table.png',
      x, y, sortY: y, shadowW: cards ? 40 : 30,
    });
    const w = cards ? 46 : 34;
    this.solids.push({ x: x - w / 2, y: y - 15, w, h: 15 });
    this.objects.push({ sprite: 'objects/furniture/furn-chair-a.png', x: x - 32, y: y + 2, sortY: y + 2, shadowW: 8 });
    this.objects.push({ sprite: 'objects/furniture/furn-chair-b.png', x: x + 32, y: y + 2, sortY: y + 2, shadowW: 8 });
    this.solids.push({ x: x - 39, y: y - 2, w: 12, h: 5 });
    this.solids.push({ x: x + 27, y: y - 2, w: 12, h: 5 });
    this.candleSpots.push({ x: x - 3, y: y - 24 });
  }

  buildPetSpawn() {
    const spawn = this.app.net.spawn || { x: 320, y: 238 };
    this.player.x = spawn.x;
    this.player.y = spawn.y;
    this.pet.x = spawn.x - 18;
    this.pet.y = spawn.y + 4;
    this.pet.dir = 'right';
  }

  /* ------------------------------------------------------------------ */
  /* Red                                                                */
  /* ------------------------------------------------------------------ */
  syncRoom(room) {
    this.room = room;
    this.ownId = this.app.net.youId;
    this.champion = room.champion || null;
    this.roomPublic = !!room.public;
    this.pinata = room.pinata || null;
    if (room.jukebox) this.jukebox = room.jukebox;
    const seen = new Set();
    if (!this.syncedToMe) {
      const me = room.players?.find((p) => p.id === this.ownId);
      if (me) {
        this.player.x = me.x;
        this.player.y = me.y;
        this.pet.x = me.x - 18;
        this.pet.y = me.y + 4;
        this.syncedToMe = true;
        this.snapCamera();
      }
    }
    for (const p of room.players || []) {
      if (p.id === this.ownId) continue;
      seen.add(p.id);
      let r = this.remotes.get(p.id);
      if (!r) {
        r = {
          id: p.id, profileId: p.profileId || null, name: p.name, char: p.char, petId: p.pet, petLevel: p.petLevel,
          x: p.x, y: p.y, tx: p.x, ty: p.y, dir: p.dir, moving: p.moving,
          animT: rand(0, 4), bubble: null, buff: p.buff || null,
          petX: p.x - 18, petY: p.y + 4, petDir: p.dir, petMoving: false, petAnim: rand(0, 4),
          lastSeen: performance.now(),
        };
        this.remotes.set(p.id, r);
      } else {
        r.tx = p.x;
        r.ty = p.y;
        r.dir = p.dir;
        r.moving = p.moving;
        r.name = p.name;
        r.char = p.char;
        r.petId = p.pet;
        r.petLevel = p.petLevel;
        r.profileId = p.profileId || null;
        r.buff = p.buff || null;
        r.lastSeen = performance.now();
        if (p.bubble) {
          if (!r.bubble || r.bubble.ts !== p.bubble.ts) r.bubble = { text: p.bubble.text, ts: performance.now() / 1000 };
        }
      }
      if (p.buff) this.remoteBuffs.set(p.id, p.buff);
      else this.remoteBuffs.delete(p.id);
      if (p.splat) {
        const existing = this.splats.get(p.id);
        if (!existing || existing.ts !== p.splat.ts) this.splats.set(p.id, { ...p.splat, ts: p.splat.ts });
      }
    }
    for (const id of [...this.remotes.keys()]) {
      if (!seen.has(id)) {
        this.remotes.delete(id);
        this.remoteBuffs.delete(id);
        this.splats.delete(id);
      }
    }
    this.app.ui.setRoom({ code: room.code, count: room.players?.length || 1, max: room.max || 8, hostId: room.hostId, public: !!room.public });
    this.app.ui.refreshPlayersCount?.();
  }

  applyBuff(playerId, buff, until) {
    if (!playerId || !BUFF_DEFS[buff]) return;
    this.remoteBuffs.set(playerId, { id: buff, until });
    if (this.remotes.has(playerId)) this.remotes.get(playerId).buff = { id: buff, until };
  }

  onPinataSpawn(data) {
    this.pinata = data ? { ...data } : null;
    this.pinataBounce = 1;
    if (data) this.particles.confetti(120, 170, 24);
  }

  onPinataHit(data) {
    if (!this.pinata) return;
    this.pinata.hp = data.hp;
    this.pinataBounce = 1;
    this.particles.coins(120, 186, 5);
    this.particles.sparkle(120, 180, '#f2ce6b', 6);
    sfx.tap?.();
  }

  onPinataBreak() {
    this.pinata = null;
    this.particles.confetti(120, 180, 70);
    this.particles.coins(120, 190, 16);
    this.particles.sparkle(120, 180, '#f2ce6b', 20);
    sfx.pinata?.();
  }

  hitPinataLocal() {
    if (!this.pinata) return;
    this.app.net.pinataHit();
    this.pinataBounce = 1;
    this.particles.sparkle(120, 184, '#f2ce6b', 4);
  }

  onThrowLanded(data) {
    if (!data) return;
    const from = data.fromId === this.ownId ? this.player : this.remotes.get(data.fromId);
    const to = data.toId === this.ownId ? this.player : this.remotes.get(data.toId);
    const fx = from?.x ?? 120;
    const fy = from?.y ?? 220;
    const tx = to?.x ?? 120;
    const ty = to?.y ?? 220;
    this.throws.push({ kind: data.kind || 'cake', fx, fy, tx, ty, t: 0, dur: 0.62 });
    this.splats.set(data.toId, { kind: data.kind, fromName: data.fromName, ts: Date.now() });
    sfx.throw?.();
    if (data.toId === this.ownId) sfx.splat?.();
  }


  updateExtra(dt) {
    this.pinataBounce = Math.max(0, this.pinataBounce - dt * 3.2);
    for (const th of this.throws) th.t += dt;
    this.throws = this.throws.filter((th) => th.t < th.dur + 0.25);
    const nowTs = Date.now();
    for (const [id, splat] of this.splats) {
      if (nowTs - splat.ts > 4200) this.splats.delete(id);
    }
    for (const [id, buff] of this.remoteBuffs) {
      if (!buff || buff.until <= nowTs) this.remoteBuffs.delete(id);
    }
    for (const r of this.remotes.values()) {
      const k = Math.min(1, dt * 12);
      const dx = r.tx - r.x;
      const dy = r.ty - r.y;
      const moving = Math.hypot(dx, dy) > 0.4 || r.moving;
      r.x += dx * k;
      r.y += dy * k;
      r.moving = moving;
      if (moving) r.animT += dt;
      else r.animT += dt * 0.5;
      // mascota acompañante derivada
      const side = r.dir === 'left' ? 18 : r.dir === 'right' ? -18 : (r.petX < r.x ? -16 : 16);
      const tx = r.x + side;
      const ty = r.y + 2;
      const pd = Math.hypot(tx - r.petX, ty - r.petY);
      if (pd > 2) {
        r.petX = lerp(r.petX, tx, Math.min(1, dt * 6));
        r.petY = lerp(r.petY, ty, Math.min(1, dt * 6));
        r.petMoving = pd > 6;
        r.petAnim += dt;
        r.petDir = Math.abs(tx - r.petX) > Math.abs(ty - r.petY) ? (tx > r.petX ? 'right' : 'left') : (ty > r.petY ? 'down' : 'up');
        if (r.petMoving && this.time - (r.petStep || 0) > 0.45) {
          r.petStep = this.time;
          this.particles.dust(r.petX, r.petY + 2, '#d6bd88');
        }
      } else {
        r.petMoving = false;
        r.petDir = (r.dir === 'left' || r.dir === 'right') ? r.dir : (r.petDir || 'right');
      }
      const rbuff = this.remoteBuffs.get(r.id);
      if (rbuff) {
        if (rbuff.id === 'turbo' && (moving || r.moving) && Math.random() < dt * 16) {
          this.particles.fire(r.x - (r.dir === 'left' ? -6 : 6), r.y - 8, 1);
        } else if (rbuff.id === 'drunk' && Math.random() < dt * 4) {
          this.particles.bubble(r.x + rand(-6, 6), r.y - 20, 1);
        } else if (rbuff.id === 'lucky' && Math.random() < dt * 6) {
          this.particles.sparkle(r.x + rand(-10, 10), r.y - rand(6, 26), '#f2ce6b', 1);
        }
      }
    }
    // red
    this.netTimer += dt;
    if (this.netTimer > 0.05 && this.app.net.joined) {
      this.netTimer = 0;
      this.app.net.sendMove(this.player.x, this.player.y, this.player.dir, this.player.moving);
      this.app.net.hasMoved = true;
    }
    // brasas y polvo
    if (Math.random() < dt * 10) {
      this.particles.sparkle(this.firePos.x - 10 + rand(-8, 8), this.firePos.y + 18, Math.random() > 0.5 ? '#e9a73c' : '#f2ce6b', 1);
    }
    if (Math.random() < dt * 1.1) {
      this.particles.spawnBurst('spark', rand(40, W - 40), rand(90, H - 60), { count: 1, speedMin: 1, speedMax: 4, ttlMin: 0.6, ttlMax: 1.4, gravity: -2, color: 'rgba(255,220,150,.5)' });
    }
    // polvo dorado flotando entre las vigas
    this.dustTimer += dt;
    if (this.dustTimer > 0.22) {
      this.dustTimer = 0;
      this.particles.mote(rand(30, W - 30), rand(80, H - 70), 'rgba(255,222,150,.5)');
    }
    if (Math.random() < dt * 0.5) {
      this.particles.leaves(rand(30, W - 30), 70, 1);
    }
    // humo pixelado que sube de la chimenea
    this.smokeTimer += dt;
    if (this.smokeTimer > 0.7) {
      this.smokeTimer = 0;
      this.particles.smoke(124, 198, 1);
    }
    // mantener orden de la lista de jugadores
    if (this._uiTimer == null) this._uiTimer = 0;
    this._uiTimer += dt;
    if (this._uiTimer > 0.5) {
      this._uiTimer = 0;
      this.app.ui.refreshPlayersCount?.();
    }
  }

  extraDrawables() {
    const list = [];
    for (const r of this.remotes.values()) {
      list.push({
        y: r.y,
        draw: (ctx) => {
          const def = this.assets.character(r.char);
          const buff = this.remoteBuffs.get(r.id);
          const bdef = buff ? BUFF_DEFS[buff.id] : null;
          const scale = bdef?.scale || 1;
          if (bdef?.aura) drawGlow(ctx, r.x, r.y - 14 * scale, 26, '255,214,106', 0.32, this.time);
          if (bdef?.id === 'turbo') drawGlow(ctx, r.x, r.y - 10, 20, '240,138,60', 0.24, this.time);
          drawCharacter(ctx, this.assets, def, Math.round(r.x), Math.round(r.y), r.dir, animFrame(r.animT, 9), {
            moving: r.moving,
            bob: r.moving ? 0 : Math.sin(this.time * 2 + r.x) * 0.4,
            scale,
          });
          nameTag(ctx, r.name, r.x, r.y - 40 - (scale - 1) * 16, '#f3e9c6', this.bubbleBounds());
          if (this.champion?.id === r.id) drawCrown(ctx, r.x, r.y - 56 - (scale - 1) * 16, this.time, 1);
          const splat = this.splats.get(r.id);
          if (splat) this.drawSplat(ctx, r.x, r.y - 42 - (scale - 1) * 16, splat);
          if (r.bubble) {
            const age = performance.now() / 1000 - r.bubble.ts;
            if (age < 7) speechBubble(ctx, r.bubble.text, r.x, r.y - 44 - (scale - 1) * 16, 26, this.bubbleBounds());
            else r.bubble = null;
          }
        },
      });
      const petDef = this.assets.pet(r.petId);
      list.push({
        y: r.petY,
        draw: (ctx) => {
          const buff = this.remoteBuffs.get(r.id);
          const scale = buff ? BUFF_DEFS[buff.id]?.scale || 1 : 1;
          drawPet(ctx, this.assets, petDef, Math.round(r.petX), Math.round(r.petY), r.petDir, animFrame(r.petAnim, r.petMoving ? 9 : 4), {
            moving: r.petMoving,
            bob: r.petMoving ? 0 : Math.sin(this.time * 2.2 + r.petX) * 0.5,
            scale,
          });
          if (r.petLevel > 1) {
            ctx.save();
            ctx.globalAlpha = 0.8;
            ctx.fillStyle = '#f2ce6b';
            ctx.fillRect(Math.round(r.petX) - 1, Math.round(r.petY) - 28 * scale, 3, 2);
            ctx.restore();
          }
        },
      });
    }
    if (this.pinata) {
      list.push({
        y: 196,
        draw: (ctx) => this.drawPinata(ctx, 120, 196, this.pinata, this.pinataBounce, this.time),
      });
    }
    if (this.bartender) {
      list.push({
        y: this.bartender.y + 6,
        draw: (ctx) => {
          const def = this.assets.character(this.bartender.char);
          drawCharacter(ctx, this.assets, def, Math.round(this.bartender.x), Math.round(this.bartender.y), 'down', 0, { moving: false, bob: Math.sin(this.time * 1.8) * 0.3, shadowW: 16 });
          nameTag(ctx, this.bartender.name, this.bartender.x, this.bartender.y - 48, '#f2ce6b');
        },
      });
    }
    return list;
  }

  drawPlayer(ctx) {
    super.drawPlayer(ctx);
    const scale = Save.buffScale();
    if (this.champion?.id === this.ownId) {
      drawCrown(ctx, this.player.x, this.player.y - 56 - (scale - 1) * 16, this.time, 1);
    }
    const splat = this.splats.get(this.ownId);
    if (splat) this.drawSplat(ctx, this.player.x, this.player.y - 48 - (scale - 1) * 16, splat);
  }

  drawSplat(ctx, x, y, splat) {
    const def = THROW_DEFS[splat.kind] || THROW_DEFS.cake;
    const age = (Date.now() - (splat.ts || 0)) / 1000;
    const alpha = Math.max(0, 1 - age / 4.2);
    const bob = Math.round(Math.sin(this.time * 3 + x) * 1.2);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = def.color;
    ctx.fillRect(Math.round(x - 5), Math.round(y + bob), 10, 4);
    ctx.fillStyle = def.splat;
    ctx.fillRect(Math.round(x - 3), Math.round(y + 1 + bob), 5, 2);
    ctx.fillRect(Math.round(x - 1), Math.round(y + 4 + bob), 3, 2);
    ctx.fillStyle = '#fff3c9';
    ctx.fillRect(Math.round(x - 4), Math.round(y + bob), 2, 1);
    ctx.restore();
  }

  drawPinata(ctx, x, y, pinata, bounce, t) {
    const swing = Math.sin(t * 1.8) * 3 + bounce * Math.sin(t * 26) * 5;
    const cx = Math.round(x + swing);
    const cy = Math.round(y + bounce * 2);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    // cuerda
    ctx.strokeStyle = '#c9a27a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(120, 48);
    ctx.lineTo(cx, cy - 18);
    ctx.stroke();
    // cuerpo del burrito piñata
    ctx.fillStyle = '#1b1424';
    ctx.fillRect(cx - 16, cy - 15, 32, 20);
    ctx.fillStyle = '#c15160';
    ctx.fillRect(cx - 14, cy - 16, 28, 19);
    ctx.fillStyle = '#e97d8c';
    ctx.fillRect(cx - 14, cy - 16, 28, 3);
    ctx.fillStyle = '#f2ce6b';
    for (let i = 0; i < 5; i++) {
      ctx.fillRect(cx - 12 + i * 6, cy - 9, 3, 3);
      ctx.fillRect(cx - 9 + i * 6, cy - 2, 3, 3);
    }
    // cabeza y orejas
    ctx.fillStyle = '#c15160';
    ctx.fillRect(cx + 13, cy - 13, 9, 12);
    ctx.fillRect(cx + 14, cy - 20, 3, 8);
    ctx.fillStyle = '#f2ce6b';
    ctx.fillRect(cx + 18, cy - 9, 3, 3);
    // patas
    ctx.fillStyle = '#8f2f3f';
    ctx.fillRect(cx - 11, cy + 4, 4, 7);
    ctx.fillRect(cx + 7, cy + 4, 4, 7);
    // rabo con borlas
    ctx.strokeStyle = '#f2ce6b';
    ctx.beginPath();
    ctx.moveTo(cx - 14, cy - 10);
    ctx.lineTo(cx - 22, cy - 18);
    ctx.stroke();
    ctx.fillStyle = '#7fbfb0';
    ctx.fillRect(cx - 24, cy - 20, 3, 3);
    ctx.fillStyle = '#e4556f';
    ctx.fillRect(cx - 22, cy - 24, 3, 3);
    // vida
    const pct = Math.max(0, pinata.hp / Math.max(1, pinata.maxHp));
    ctx.fillStyle = '#1b1424';
    ctx.fillRect(cx - 18, cy - 30, 36, 5);
    ctx.fillStyle = pct > 0.5 ? '#a8c48a' : pct > 0.25 ? '#f2ce6b' : '#e4556f';
    ctx.fillRect(cx - 17, cy - 29, Math.round(34 * pct), 3);
    ctx.fillStyle = '#f3e9c6';
    ctx.font = '7px "Jersey 10", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`PIÑATA · ${pinata.hp}/${pinata.maxHp}`, cx, cy - 34);
    ctx.restore();
  }

  drawJukebox(ctx, x, y) {
    const playing = this.jukebox !== 'tavern';
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#1b1424';
    ctx.fillRect(x - 13, y - 34, 26, 36);
    ctx.fillStyle = '#6b422b';
    ctx.fillRect(x - 12, y - 33, 24, 34);
    ctx.fillStyle = '#8a5b3b';
    ctx.fillRect(x - 10, y - 31, 20, 10);
    const glow = playing ? 1 : 0.45;
    ctx.fillStyle = `rgba(242,206,107,${glow})`;
    ctx.fillRect(x - 8, y - 29, 16, 6);
    ctx.fillStyle = '#3a2832';
    ctx.fillRect(x - 8, y - 18, 16, 10);
    ctx.fillStyle = playing ? '#7fbfb0' : '#c9b48e';
    for (let i = 0; i < 3; i++) ctx.fillRect(x - 6 + i * 5, y - 16, 3, 2);
    ctx.fillStyle = '#f2ce6b';
    ctx.fillRect(x - 2, y - 34, 4, 2);
    ctx.fillStyle = '#e6bd63';
    ctx.font = '6px "Jersey 10", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(playing ? '♪ ON' : 'ROCKOLA', x, y + 5);
    ctx.restore();
  }

  drawThrows(ctx) {
    for (const th of this.throws) {
      const p = Math.min(1, th.t / th.dur);
      const x = th.fx + (th.tx - th.fx) * p;
      const y = th.fy - 18 + (th.ty - th.fy) * p - Math.sin(p * Math.PI) * 48;
      const def = THROW_DEFS[th.kind] || THROW_DEFS.cake;
      ctx.save();
      ctx.fillStyle = def.color;
      ctx.fillRect(Math.round(x) - 2, Math.round(y) - 2, 5, 5);
      ctx.fillStyle = def.splat;
      ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = '#f3e9c6';
      ctx.fillRect(Math.round(x) - 4, Math.round(y) + 2, 2, 1);
      ctx.restore();
    }
  }

  drawThrowsOverlay(ctx) {
    this.drawThrows(ctx);
    if (this.splats.get('you')) this.drawSplat(ctx, this.player.x, this.player.y - 50, this.splats.get('you'));
  }

  emoteTargets() {
    const list = [{ id: 'you', x: this.player.x, y: this.player.y - 46 }];
    for (const r of this.remotes.values()) list.push({ id: r.id, x: r.x, y: r.y - 46 });
    return list;
  }

  drawNightLights(ctx, night) {
    if (night <= 0.02) return;
    const a = Math.min(1, night * 1.12);
    // ventanas del fondo encendidas
    for (const x of [116, 320, 520]) {
      drawGlow(ctx, x, 34, 26, '255,196,100', 0.18 * a, this.time);
      ctx.save();
      ctx.globalAlpha = 0.4 * a;
      ctx.fillStyle = '#ffd98a';
      ctx.fillRect(x - 8, 22, 16, 18);
      ctx.fillStyle = '#b98a2f';
      ctx.fillRect(x - 1, 22, 1, 18);
      ctx.fillRect(x - 8, 30, 16, 1);
      ctx.restore();
    }
    // velas, candelabros y antorchas: los halos base ya se dibujan abajo;
    // de noche solo reforzamos las ventanas y las dos lámparas grandes.
    for (const c of this.chandeliers) {
      drawGlow(ctx, c.x, c.y + 26, 58, '255,201,108', 0.2 * a, this.time);
    }
    // polvo dorado de la taberna de noche
    ctx.save();
    ctx.globalAlpha = 0.32 * a;
    ctx.fillStyle = '#ffe9a6';
    for (let i = 0; i < 10; i++) {
      const x = Math.round((i * 67 + this.time * 3) % W);
      const y = Math.round(90 + ((i * 43 + Math.sin(this.time + i) * 12) % 240));
      ctx.fillRect(x, y, 1, 1);
    }
    ctx.restore();
  }

  drawOverlays(ctx) {
    super.drawOverlays(ctx);
    this.drawThrows(ctx);
  }

  drawForeground(ctx) {
    // letreros flotantes de los minijuegos
    ctx.save();
    ctx.font = '8px "Jersey 10", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(23,18,30,0.86)';
    ctx.fillRect(284, 116, 74, 13);
    ctx.fillStyle = '#f2ce6b';
    ctx.fillText('MESA DE DUELO', 321, 125);
    ctx.fillStyle = 'rgba(23,18,30,0.86)';
    ctx.fillRect(444, 116, 78, 13);
    ctx.fillStyle = '#f2ce6b';
    ctx.fillText('CARRERA', 483, 125);
    ctx.fillStyle = 'rgba(23,18,30,0.86)';
    ctx.fillRect(404, 206, 78, 12);
    ctx.fillStyle = '#f2ce6b';
    ctx.fillText('IMPOSTOR', 443, 215);
    ctx.fillStyle = 'rgba(23,18,30,0.86)';
    ctx.fillRect(524, 206, 74, 12);
    ctx.fillStyle = '#f2ce6b';
    ctx.fillText('CARTAS', 561, 215);
    ctx.fillStyle = 'rgba(23,18,30,0.86)';
    ctx.fillRect(164, 286, 74, 12);
    ctx.fillStyle = '#f2ce6b';
    ctx.fillText('BLACKJACK', 201, 295);
    ctx.fillStyle = 'rgba(23,18,30,0.86)';
    ctx.fillRect(286, 42, 52, 11);
    ctx.fillStyle = '#f2ce6b';
    ctx.fillText('RANKING', 312, 50);
    ctx.fillStyle = 'rgba(23,18,30,0.86)';
    ctx.fillRect(406, 42, 52, 11);
    ctx.fillStyle = '#f2ce6b';
    ctx.fillText('MISIONES', 432, 50);
    ctx.restore();
    // fuego
    const fire = this.assets.img(`props/fire-${Math.floor(this.time * 9) % 6}.png`);
    if (fire) {
      ctx.drawImage(fire, this.firePos.x - 14, this.firePos.y - 10, 28, 26);
      this.warmGlow(ctx, this.firePos.x, this.firePos.y + 2, 54, 0.033);
    }
    // chimeneas de luz y velas
    for (const c of this.chandeliers) {
      drawSprite(ctx, this.assets.img('props/chandelier.png'), c.x, c.y, { scale: 1 });
      this.warmGlow(ctx, c.x, c.y + 26, 64, 0.024);
    }
    for (const c of this.candleSpots) {
      this.warmGlow(ctx, c.x, c.y, 22, 0.03);
    }
    // halos dinámicos de antorchas, calderos y cristales
    for (const g of this.glowSpots) {
      drawGlow(ctx, g.x, g.y, g.r, g.color || '255,196,100', g.alpha ?? 0.16, this.time);
    }
    // pista de baile
    this.warmGlow(ctx, 320, 260, 74, 0.012);
    ctx.save();
    ctx.globalAlpha = 0.018;
    ctx.fillStyle = '#ffb65c';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  warmGlow(ctx, x, y, r, alpha) {
    const sprite = this.warmGlowSprite(r);
    ctx.save();
    ctx.globalAlpha = alpha * (0.85 + 0.15 * Math.sin(this.time * 4 + x));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sprite, Math.round(x - r), Math.round(y - r), Math.round(r * 2), Math.round(r * 2));
    ctx.restore();
  }

  warmGlowSprite(r) {
    if (!this._warmCache) this._warmCache = new Map();
    const key = Math.max(8, Math.round(r / 8) * 8);
    const hit = this._warmCache.get(key);
    if (hit) return hit;
    const blocks = Math.max(1, Math.round(key / 8));
    const size = blocks * 2 + 1;
    const { canvas, ctx } = makeCanvas(size, size);
    const layers = [
      { b: blocks, a: 0.42 },
      { b: Math.max(1, Math.round(blocks * 0.66)), a: 0.176 },
      { b: Math.max(1, Math.round(blocks * 0.33)), a: 0.074 },
    ];
    const cx = blocks;
    const cy = blocks;
    for (const layer of layers) {
      ctx.fillStyle = `rgba(255,217,138,${layer.a})`;
      for (let yy = -layer.b; yy <= layer.b; yy++) {
        const span = Math.round(Math.sqrt(Math.max(0, layer.b * layer.b - yy * yy)));
        ctx.fillRect(cx - span, cy + yy, span * 2 + 1, 1);
      }
    }
    this._warmCache.set(key, canvas);
    return canvas;
  }

  orderDrink() {
    if (this._drinkCooldown > this.time) return;
    this._drinkCooldown = this.time + 20;
    this.particles.sparkle(108, 132, '#f2ce6b', 10);
    this.particles.float(108, 120, '¡Salud!', '#f2ce6b');
    this.particles.hearts(this.pet.x, this.pet.y - 12);
    sfx.feed();
    const lines = [
      'Rufián te sirve una sidra tibia. «Invita la casa», dice.',
      'Rufián deja una jarra en la barra. «Cuida de esa mascota», sonríe.',
      'Un brindis por la taberna. El fuego chisporrotea.',
    ];
    this.app.ui.toast(lines[Math.floor(Math.random() * lines.length)], 'good');
  }

  warmUp() {
    if (this._warmCooldown > this.time) return;
    this._warmCooldown = this.time + 40;
    this.particles.hearts(this.pet.x, this.pet.y - 12);
    this.app.ui.toast('Tu mascota se tumba junto al fuego y suspira.', 'good');
    sfx.pet();
  }

  onWorldTap(wx, wy) {
    // tocar a otro jugador
    let hit = null;
    let bd = 24;
    for (const r of this.remotes.values()) {
      const d = dist(wx, wy - 10, r.x, r.y - 14);
      if (d < bd) { bd = d; hit = r; }
    }
    if (hit) {
      this.app.ui.openProfileCard({
        id: hit.profileId || null,
        name: hit.name,
        char: hit.char,
        pet: hit.petId,
        petLevel: hit.petLevel,
        remoteId: hit.id,
        online: true,
      });
      return true;
    }
    return false;
  }

  refreshInteraction() {
    super.refreshInteraction();
  }

  handleEscape() {
    return false;
  }

  updateHUD() {
    super.updateHUD();
    if (this.remotes.size + 1 !== this._lastCount) {
      this._lastCount = this.remotes.size + 1;
      this.app.ui.refreshPlayersCount?.();
    }
  }

  destroy() {
    this.remotes.clear();
  }
}