import { clamp, dist, lerp, rand, seeded } from '../core/utils.js';
import { Save } from '../core/save.js';
import { sfx } from '../core/audio.js';
import { AmbientCycle, starField } from '../core/daycycle.js';
import { Particles } from './particles.js';
import { animFrame, drawCharacter, drawPet, drawCritter, nameTag, speechBubble, pixelShadow, drawEmote, drawGlow } from './sprites.js';
import { LitterSystem, litterSprite } from './litter.js';
import { TILE_UNITS, TEX_SCALE } from '../shared/constants.js';
import { BUFF_DEFS, buffForFood } from '../shared/social.js';

export const PLAYER_RADIUS = 5.6;
export const PET_RADIUS = 3.6;

export class BaseScene {
  constructor(app, opts = {}) {
    this.app = app;
    this.key = opts.key || 'island';
    this.w = opts.w || 640;
    this.h = opts.h || 480;
    this.baseSpeed = opts.speed || 64;
    this.zoomDesktop = opts.zoom ?? 4;
    this.objects = [];
    this.solids = [];
    this.interactables = [];
    this.decor = [];
    this.particles = new Particles();
    this.camera = { x: 0, y: 0 };
    this.view = { w: 480, h: 270, cssW: 1440, cssH: 900, zoom: 4, dpr: 1 };
    this.player = {
      x: opts.spawn?.x ?? this.w / 2,
      y: opts.spawn?.y ?? this.h / 2,
      dir: 'down', moving: false, animT: 0, clickTarget: null, pending: null,
    };
    this.pet = { x: this.player.x - 18, y: this.player.y + 6, dir: 'down', moving: false, animT: 0, bob: 0 };
    this.remotePets = new Map();
    this.time = 0;
    this.lastStepTime = 0;
    this.interaction = null;
    this.interactionChanged = true;
    this.paused = false;
    this.bubbles = new Map();
    this.mapDecor = [];
    this.snow = null;
    this.emotes = new Map();
    this.litterSystem = null;
    this.sweep = null;
    this.cycle = new AmbientCycle({ period: 180, start: 0.33 });
    this.stars = starField(1949, 36);
    this._cycleLabel = '';
  }

  get canvas() { return this.app.canvas; }
  get ctx() { return this.app.ctx; }
  get assets() { return this.app.assets; }

  resize(cssW, cssH, dpr) {
    // Zoom según el ALTO de pantalla: así un celular en horizontal ve más mundo
    const isTouch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    const targetViewH = isTouch ? 210 : 225; // píxeles de juego visibles en vertical
    let zoom = Math.round((cssH / targetViewH) * 2) / 2; // pasos de 0.5 para mantener nitidez
    if (isTouch && this.mobileZoom) {
      zoom = Math.min(zoom, this.mobileZoom);
    } else {
      zoom = Math.min(zoom, this.zoomDesktop);
    }
    zoom = Math.max(1.5, zoom);
    this.view.cssW = cssW;
    this.view.cssH = cssH;
    this.view.dpr = dpr;
    this.view.zoom = zoom;
    this.view.w = cssW / zoom;
    this.view.h = cssH / zoom;
    this.canvas.width = Math.max(1, Math.round(cssW * dpr));
    this.canvas.height = Math.max(1, Math.round(cssH * dpr));
    this.ctx.imageSmoothingEnabled = false;
    this.buildGround?.();
    this.snapCamera();
  }

  snapCamera() {
    const maxX = Math.max(0, this.w - this.view.w);
    const maxY = Math.max(0, this.h - this.view.h);
    this.camera.x = this.view.w >= this.w ? (this.w - this.view.w) / 2 : clamp(this.player.x - this.view.w / 2, 0, maxX);
    this.camera.y = this.view.h >= this.h ? (this.h - this.view.h) / 2 : clamp(this.player.y - this.view.h * 0.62, 0, maxY);
  }

  screenToWorld(nx, ny) {
    return {
      x: this.camera.x + nx * this.view.w,
      y: this.camera.y + ny * this.view.h,
    };
  }

  worldToScreen(x, y) {
    return {
      x: (x - this.camera.x) / this.view.w,
      y: (y - this.camera.y) / this.view.h,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Movimiento y colisiones                                            */
  /* ------------------------------------------------------------------ */
  isWalkableTile(tx, ty) {
    const tw = Math.ceil(this.w / TILE_UNITS);
    const th = Math.ceil(this.h / TILE_UNITS);
    if (tx < 0 || ty < 0 || tx >= tw || ty >= th) return false;
    return this.walkable?.[ty * tw + tx] !== 0;
  }

  /** ¿Choca un círculo (x, y, r) con el terreno o algún sólido? */
  collidesAt(x, y, r = PLAYER_RADIUS) {
    if (x < r + 1 || y < r + 2 || x > this.w - r - 1 || y > this.h - r - 1) return true;
    if (!this.isWalkableTile(Math.floor(x / TILE_UNITS), Math.floor(y / TILE_UNITS))) return true;
    // Muestreo del perímetro: evita colar la cabeza por esquinas de tile.
    const samples = 10;
    const rr = r * 0.92;
    for (let i = 0; i < samples; i++) {
      const a = (i / samples) * Math.PI * 2;
      const px = x + Math.cos(a) * rr;
      const py = y + Math.sin(a) * rr;
      if (!this.isWalkableTile(Math.floor(px / TILE_UNITS), Math.floor(py / TILE_UNITS))) return true;
    }
    for (const s of this.solids) {
      if (s.disabled) continue;
      const cx = clamp(x, s.x, s.x + s.w);
      const cy = clamp(y, s.y, s.y + s.h);
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy < r * r) return true;
    }
    return false;
  }

  isBlockedAt(x, y, r = PLAYER_RADIUS) {
    return this.collidesAt(x, y, r);
  }

  /** Movimiento con deslizamiento suave: resuelve X e Y por separado con
   *  subpasos para no atravesar muebles a velocidad alta. */
  tryMove(entity, dx, dy, radius) {
    const r = radius ?? entity.radius ?? PLAYER_RADIUS;
    const len = Math.hypot(dx, dy);
    if (len < 0.0001) return;
    const steps = Math.min(10, Math.max(1, Math.ceil(len / 2.5)));
    const mx = dx / steps;
    const my = dy / steps;
    let blockedX = false;
    let blockedY = false;
    for (let i = 0; i < steps; i++) {
      if (!this.collidesAt(entity.x + mx, entity.y, r)) entity.x += mx;
      else blockedX = true;
      if (!this.collidesAt(entity.x, entity.y + my, r)) entity.y += my;
      else blockedY = true;
      if (blockedX && blockedY) break;
    }
    entity.x = clamp(entity.x, r + 1.5, this.w - r - 1.5);
    entity.y = clamp(entity.y, r + 2, this.h - r - 1.5);
    entity.blocked = blockedX || blockedY;
    if (blockedX) entity.blockedX = true;
    if (blockedY) entity.blockedY = true;
  }

  updateMovement(dt) {
    const p = this.player;
    p.blocked = false;
    p.blockedX = false;
    p.blockedY = false;
    let vx = this.app.input.enabled ? this.app.input.vector.x : 0;
    let vy = this.app.input.enabled ? this.app.input.vector.y : 0;
    if (vx || vy) { p.clickTarget = null; p.pending = null; }
    if (!vx && !vy && p.clickTarget) {
      const dx = p.clickTarget.x - p.x;
      const dy = p.clickTarget.y - p.y;
      const d = Math.hypot(dx, dy);
      // Si el destino queda dentro de un sólido, basta con estar cerca.
      if (p.pending) {
        const px = typeof p.pending.x === 'function' ? p.pending.x() : p.pending.x;
        const py = typeof p.pending.y === 'function' ? p.pending.y() : p.pending.y;
        if (dist(p.x, p.y, px, py) <= (p.pending.radius ?? 30)) {
          p.clickTarget = null;
          const pend = p.pending;
          p.pending = null;
          this.doAction(pend);
          return;
        }
      }
      if (d < 3) {
        p.clickTarget = null;
        if (p.pending) {
          const pend = p.pending;
          p.pending = null;
          this.doAction(pend);
        }
      } else {
        vx = dx / d;
        vy = dy / d;
      }
    }
    const len = Math.hypot(vx, vy);
    if (len > 0.001) {
      const buff = Save.activeBuff();
      if (buff?.id === 'drunk') {
        // zigzag: gira la dirección de avance un poco a cada lado
        const wob = Math.sin(this.time * 5.2) * 0.5;
        const nx = vx / len;
        const ny = vy / len;
        vx = nx * Math.cos(wob) - ny * Math.sin(wob);
        vy = nx * Math.sin(wob) + ny * Math.cos(wob);
      }
      const speed = this.baseSpeed * this.speedMult();
      this.tryMove(p, (vx / len) * speed * dt, (vy / len) * speed * dt);
      if (buff?.id === 'turbo' && Math.random() < dt * 22) {
        this.particles.fire(p.x - vx * 7, p.y - 6 - vy * 4, 1);
      } else if (buff?.id === 'drunk' && Math.random() < dt * 7) {
        this.particles.bubble(p.x + rand(-6, 6), p.y - 20, 1);
      } else if (buff?.id === 'lucky' && Math.random() < dt * 9) {
        this.particles.sparkle(p.x + rand(-10, 10), p.y - rand(6, 28), '#f2ce6b', 1);
      }
      if (p.blocked && p.clickTarget) {
        p.stuckT = (p.stuckT || 0) + dt;
        if (p.stuckT > 0.45) {
          p.stuckT = 0;
          p.clickTarget = null;
        }
      } else p.stuckT = 0;
      const wasMoving = p.moving;
      p.moving = true;
      p.animT += dt;
      if (Math.abs(vx) > Math.abs(vy)) p.dir = vx > 0 ? 'right' : 'left';
      else p.dir = vy > 0 ? 'down' : 'up';
      if (!wasMoving || this.time - this.lastStepTime > 0.36) {
        this.lastStepTime = this.time;
        sfx.step();
        this.particles.dust(p.x + (p.dir === 'left' ? 5 : p.dir === 'right' ? -5 : 0), p.y + 2, '#cbb17f');
      }
    } else {
      p.moving = false;
      if (!p.clickTarget) p.animT = 0;
    }
  }

  /** Arranca la animación de barrido/recogida mirando hacia el objetivo. */
  startSweep(x, y) {
    const p = this.player;
    const dx = x - p.x;
    const dy = y - p.y;
    if (Math.abs(dx) > Math.abs(dy)) p.dir = dx > 0 ? 'right' : 'left';
    else p.dir = dy > 0 ? 'down' : 'up';
    this.sweep = { x, y, t: 0, dur: 0.62, hit: false };
    p.moving = false;
    p.animT = 0;
  }

  updateSweep(dt) {
    if (!this.sweep) return;
    this.sweep.t += dt;
    const s = this.sweep;
    if (!s.hit && s.t >= 0.18) {
      s.hit = true;
      this.particles.dust(s.x, s.y, '#d8c49a');
      this.particles.leaves(s.x, s.y - 3, 3);
      this.particles.sparkle(s.x, s.y - 5, '#f2ce6b', 4);
      sfx.harvest?.();
    }
    if (s.t >= s.dur) this.sweep = null;
  }

  speedMult() {
    return Save.speedMult() * (this.key === 'island' ? 1 : 1.06) * Save.buffMult() * (this.buffSpeedMult || 1);
  }

  updatePet(dt) {
    const p = this.player;
    const pet = this.pet;
    pet.blocked = false;
    const back = p.dir === 'left' ? 20 : p.dir === 'right' ? -20 : p.dir === 'up' ? 8 : -8;
    const tx = p.x + (p.dir === 'up' || p.dir === 'down' ? (pet.x < p.x ? -18 : 18) : back);
    const ty = p.y + (p.dir === 'down' ? -2 : p.dir === 'up' ? 6 : 2);
    const d = dist(pet.x, pet.y, tx, ty);
    const beforeX = pet.x;
    const beforeY = pet.y;
    if (d > 6) {
      const sp = Math.min(180, this.baseSpeed * 1.65) * dt;
      this.tryMove(pet, ((tx - pet.x) / d) * sp, ((ty - pet.y) / d) * sp, PET_RADIUS);
      pet.stuck = pet.blocked ? (pet.stuck || 0) + dt : 0;
      // Si se queda atascado muy lejos, reaparece cerca sin atravesar muebles.
      if (pet.stuck > 1.4 && d > 46) {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const nx = p.x + Math.cos(a) * 18;
          const ny = p.y + Math.sin(a) * 18;
          if (!this.collidesAt(nx, ny, PET_RADIUS)) { pet.x = nx; pet.y = ny; break; }
        }
        pet.stuck = 0;
      }
      pet.moving = dist(beforeX, beforeY, pet.x, pet.y) > 0.2;
      pet.animT += dt;
      if (pet.moving) {
        pet.dir = Math.abs(tx - pet.x) > Math.abs(ty - pet.y) ? (tx > pet.x ? 'right' : 'left') : (ty > pet.y ? 'down' : 'up');
      }
      if (pet.moving && this.time - (this.lastPetStep || 0) > 0.4) {
        this.lastPetStep = this.time;
        this.particles.dust(pet.x, pet.y + 2, '#d6bd88');
      }
    } else {
      pet.moving = false;
      pet.animT += dt * 0.4;
      if (p.dir) pet.dir = p.dir;
      this.tryMove(pet, (tx - pet.x) * Math.min(1, 2 * dt), (ty - pet.y) * Math.min(1, 2 * dt), PET_RADIUS);
    }
    pet.bob = pet.moving ? 0 : Math.sin(this.time * 2.2) * 0.6;
  }

  updateCamera(dt) {
    const p = this.player;
    const maxX = Math.max(0, this.w - this.view.w);
    const maxY = Math.max(0, this.h - this.view.h);
    const tx = this.view.w >= this.w ? (this.w - this.view.w) / 2 : clamp(p.x - this.view.w / 2 + (p.dir === 'left' ? -10 : p.dir === 'right' ? 10 : 0), 0, maxX);
    const ty = this.view.h >= this.h ? (this.h - this.view.h) / 2 : clamp(p.y - this.view.h * (this.cameraBias ?? 0.64), 0, maxY);
    this.camera.x = lerp(this.camera.x, tx, Math.min(1, dt * 7));
    this.camera.y = lerp(this.camera.y, ty, Math.min(1, dt * 7));
  }

  /* ------------------------------------------------------------------ */
  /* Interacción                                                        */
  /* ------------------------------------------------------------------ */
  getInteractables() {
    const system = this.litterSystem;
    if (!system || !system.items.length) return this.interactables;
    const extra = [];
    for (const l of system.items) if (!l.dead) extra.push(l.interact);
    return extra.length ? this.interactables.concat(extra) : this.interactables;
  }

  /* ------------------------------------------------------------------ */
  /* Limpieza y recogida                                                */
  /* ------------------------------------------------------------------ */
  setupLitter(config) {
    this.litterSystem = new LitterSystem(this, config);
    this.litterSystem.start();
    this.refreshInteractables?.();
    return this.litterSystem;
  }

  litterAllowedAt() {
    return true;
  }

  updateLitter(dt) {
    this.litterSystem?.update(dt);
  }

  collectLitter(item) {
    if (!item || item.dead) return false;
    const def = item.def;
    item.dead = true;
    this.startSweep(item.x, item.y);
    // La limpieza paga solo 1 moneda: la aventura es la fuente principal.
    const baseCoins = 1;
    const coinMult = Save.buffCoinMult();
    const coins = Math.max(1, Math.round(baseCoins * coinMult));
    Save.addCoins(coins);
    const res = Save.addCleanXp(def.xp);
    Save.missionProgress('clean');
    Save.data.stats.litter = (Save.data.stats.litter || 0) + 1;
    Save.persist();
    this.particles.dust(item.x, item.y + 1, def.kind === 'jar' ? '#c9b48e' : '#d8c49a');
    this.particles.leaves(item.x, item.y - 4, def.kind === 'leaf-pile' ? 5 : 2);
    this.particles.coins(item.x, item.y - 6, 4);
    this.particles.sparkle(item.x, item.y - 10, '#f2ce6b', 5);
    this.particles.float(item.x, item.y - 14, `+${coins}`, '#f2ce6b');
    this.particles.float(item.x, item.y - 31, `+${res.gained} limpieza`, '#a8c48a');
    sfx.harvest?.();
    this.app.ui.toast(
      `${this.cleanVerb(def)}${def.name} · +${coins} monedas y +${res.gained} limpieza.`,
      'good',
    );
    if (res.levelUps > 0) {
      this.particles.confetti(item.x, item.y - 14, 20);
      sfx.level?.();
      this.app.ui.toast(`¡Limpieza nivel ${res.level}! Tus barridos valen más.`, 'good');
    }
    this.app.ui.refreshStats();
    const system = this.litterSystem;
    if (system) system.items = system.items.filter((l) => !l.dead);
    this.interaction = null;
    return true;
  }

  cleanVerb(def) {
    if (def.kind === 'stain') return 'Fregaste la ';
    if (def.kind === 'coin' || def.kind === 'lost-item') return 'Recogiste la ';
    return 'Limpiaste las ';
  }

  drawLitter(ctx, l) {
    const [uw, uh] = l.def.units;
    const img = litterSprite(l.kind);
    if (!img) return;
    const bob = l.def.flat ? 0 : Math.round(Math.sin(this.time * 2.2 + l.seed) * (l.kind === 'coin' ? 1 : 0.5));
    const x = Math.round(l.x);
    const y = Math.round(l.y);
    if (!l.def.flat) pixelShadow(ctx, x, y, uw * 0.7, 0.18);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, Math.round(x - uw / 2), Math.round(y - uh + bob), uw, uh);
    if (l.kind === 'coin' || l.kind === 'lost-item') {
      const tw = Math.sin(this.time * 4 + l.seed);
      if (tw > 0.55) {
        ctx.globalAlpha = (tw - 0.55) / 0.45;
        ctx.fillStyle = '#fff6d5';
        const gx = Math.round(x + (l.kind === 'coin' ? 3 : -4));
        const gy = Math.round(y - uh + bob + 2);
        ctx.fillRect(gx, gy, 1, 1);
        ctx.fillRect(gx - 1, gy + 1, 1, 1);
        ctx.fillRect(gx + 1, gy + 1, 1, 1);
      }
    }
    ctx.restore();
  }

  refreshInteraction() {
    if (this.paused) return;
    const p = this.player;
    let best = null;
    let bestScore = -Infinity;
    const candidates = this.getInteractables();
    for (const it of candidates) {
      if (it.hidden && it.hidden()) continue;
      if (it.enabled && !it.enabled()) continue;
      const ix = typeof it.x === 'function' ? it.x() : it.x;
      const iy = typeof it.y === 'function' ? it.y() : it.y;
      const d = dist(p.x, p.y, ix, iy);
      const r = it.radius ?? 30;
      if (d <= r) {
        const score = (it.priority ?? 0) * 100 - d;
        if (score > bestScore) { bestScore = score; best = it; }
      }
    }
    if (best !== this.interaction) {
      this.interaction = best;
      const ui = this.app.ui;
      if (best) {
        ui.setPrompt({
          label: typeof best.label === 'function' ? best.label() : best.label,
          sub: typeof best.sub === 'function' ? best.sub() : best.sub,
          key: best.key ?? 'E',
          icon: best.icon || '✦',
          onAct: () => this.doAction(best),
        });
        ui.setAction({
          label: typeof best.actionLabel === 'function' ? best.actionLabel() : (best.actionLabel || best.label),
          icon: best.icon || '✦',
          enabled: true,
        });
      } else {
        ui.clearPrompt();
        ui.setAction({ label: 'Acción', icon: '✦', enabled: false });
      }
    } else if (best) {
      // refrezca subtítulo dinámico (crecimiento, cooldowns)
      this.app.ui.updatePromptSub(typeof best.sub === 'function' ? best.sub() : best.sub);
    }
  }

  doAction(target = this.interaction) {
    if (this.paused || !target) return false;
    const p = this.player;
    const tx = typeof target.x === 'function' ? target.x() : target.x;
    const ty = typeof target.y === 'function' ? target.y() : target.y;
    const d = dist(p.x, p.y, tx, ty);
    if (d > (target.radius ?? 30)) {
      p.clickTarget = { x: tx, y: ty + 6 };
      p.pending = target;
      return false;
    }
    target.action?.(target);
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Toque / clic                                                       */
  /* ------------------------------------------------------------------ */
  onTap(nx, ny) {
    if (this.paused) return;
    const w = this.screenToWorld(nx, ny);
    if (this.onWorldTap?.(w.x, w.y)) return;
    const hit = this.findTapInteractable(w.x, w.y);
    if (hit) {
      if (dist(this.player.x, this.player.y, hit.x, hit.y) <= (hit.radius ?? 30)) {
        this.doAction(hit);
      } else {
        this.player.clickTarget = { x: hit.x, y: hit.y + 8 };
        this.player.pending = hit;
      }
      return;
    }
    // tocar a la mascota
    if (dist(w.x, w.y - 10, this.pet.x, this.pet.y - 12) < 18) {
      this.petPet();
      return;
    }
    if (!this.isBlockedAt(w.x, w.y)) {
      this.player.clickTarget = { x: w.x, y: w.y };
      this.player.pending = null;
      this.particles.dust(w.x, w.y + 2);
    }
  }

  findTapInteractable(wx, wy) {
    let best = null;
    let bd = 26;
    for (const it of this.getInteractables()) {
      if (it.hidden?.() || it.enabled?.() === false) continue;
      const ix = typeof it.x === 'function' ? it.x() : it.x;
      const iy = typeof it.y === 'function' ? it.y() : it.y;
      const d = dist(wx, wy, ix, iy - 6);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }

  /* ------------------------------------------------------------------ */
  /* Mascota                                                            */
  /* ------------------------------------------------------------------ */
  petPet() {
    const levelBefore = Save.petLevel();
    if (!Save.canPet()) {
      this.app.ui.toast('Tu mascota aún está disfrutando del último cariño.', 'info');
      sfx.error();
      return;
    }
    Save.markPet();
    const res = Save.addPetXp(5, 'pet');
    Save.missionProgress('pet');
    this.particles.hearts(this.pet.x, this.pet.y - 12);
    this.particles.float(this.pet.x, this.pet.y - 28, '+5 ♥', '#e97d8c');
    sfx.pet();
    this.app.ui.refreshStats();
    this.checkLevelUp(levelBefore, res);
    this.onPetted?.();
  }

  feedPet() {
    const cost = 6;
    if (!Save.spend(cost)) {
      this.app.ui.toast('Te faltan monedas para comprar comida. Cosecha o abre el cofre.', 'bad');
      sfx.error();
      return;
    }
    const levelBefore = Save.petLevel();
    const res = Save.addPetXp(18, 'feed');
    Save.missionProgress('feed');
    this.particles.hearts(this.pet.x, this.pet.y - 12);
    this.particles.sparkle(this.pet.x, this.pet.y - 20, '#f2ce6b', 8);
    this.particles.float(this.pet.x, this.pet.y - 30, '+18 ♥', '#f2ce6b');
    sfx.feed();
    this.app.ui.refreshStats();
    this.checkLevelUp(levelBefore, res);
    this.onFed?.();
  }

  bestFood() {
    const owned = (this.assets.manifest.food || [])
      .map((f) => ({ ...f, count: Save.itemCount(f.id) }))
      .filter((f) => f.count > 0)
      .sort((a, b) => (b.hearts || 0) - (a.hearts || 0));
    return owned[0] || null;
  }

  feedPetWith(foodId) {
    const food = this.assets.food(foodId);
    if (!food) return false;
    if (Save.itemCount(foodId) <= 0) {
      this.app.ui.toast('Esa comida ya no está en la mochila.', 'info');
      sfx.error();
      return false;
    }
    if (!Save.takeItem(foodId, 1)) return false;
    const levelBefore = Save.petLevel();
    const res = Save.addPetXp(food.hearts || 8, 'feed');
    Save.missionProgress('feed');
    this.particles.hearts(this.pet.x, this.pet.y - 12);
    this.particles.sparkle(this.pet.x, this.pet.y - 22, '#f2ce6b', 10);
    this.particles.float(this.pet.x, this.pet.y - 32, `+${res.gained} ♥`, '#e97d8c');
    sfx.feed();
    this.app.ui.refreshStats();
    this.app.ui.toast(`${this.app.petName()} devora ${food.name} · +${res.gained} corazones.`, 'good');
    const buff = buffForFood(food);
    if (buff) {
      this.app.useBuff(buff, food.name);
      this.particles.confetti(this.player.x, this.player.y - 20, 14);
    }
    this.checkLevelUp(levelBefore, res);
    this.onFed?.();
    return true;
  }

  checkLevelUp(before, res) {
    if (res.levelUps > 0) {
      this.app.ui.toast(`¡${this.app.petName()} sube al nivel ${res.level}! Se siente más veloz.`, 'good');
      this.particles.confetti(this.pet.x, this.pet.y - 20, 26);
      sfx.level();
      this.app.ui.refreshStats();
      this.app.ui.showPetCelebration?.(res.level);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Burbujas                                                           */
  /* ------------------------------------------------------------------ */
  showBubble(id, text) {
    this.bubbles.set(id, { text, ts: performance.now() / 1000 });
    if (this.bubbles.size > 14) {
      const first = this.bubbles.keys().next().value;
      this.bubbles.delete(first);
    }
  }

  activeBubble(id) {
    const b = this.bubbles.get(id);
    if (!b) return null;
    if (performance.now() / 1000 - b.ts > 7) {
      this.bubbles.delete(id);
      return null;
    }
    return b.text;
  }

  /* ------------------------------------------------------------------ */
  /* Render                                                             */
  /* ------------------------------------------------------------------ */
  drawBackground() {
    const { ctx } = this;
    if (this.drawTerrain) {
      this.drawTerrain(ctx);
      return;
    }
    if (this.ground) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this.ground, 0, 0, this.w, this.h);
    }
  }

  collectDrawables() {
    const list = [];
    const cam = this.camera;
    const view = this.view;
    const margin = 110;
    const inView = (x, y) => x >= cam.x - margin && x <= cam.x + view.w + margin && y >= cam.y - margin - 40 && y <= cam.y + view.h + margin;
    for (const obj of this.objects) {
      if (obj.hidden?.()) continue;
      if (!inView(obj.x, obj.y)) continue;
      list.push({
        y: obj.sortY ?? obj.y,
        draw: (c) => this.drawObject(c, obj),
      });
    }
    for (const d of this.mapDecor) {
      if (d.x != null && !inView(d.x, d.y)) continue;
      list.push({ y: d.sortY ?? d.y, draw: (c) => this.drawDecor(c, d) });
    }
    if (this.litterSystem) {
      for (const l of this.litterSystem.items) {
        if (l.dead || !inView(l.x, l.y)) continue;
        list.push({ y: l.def.flat ? -9990 : l.y, draw: (c) => this.drawLitter(c, l) });
      }
    }
    return list;
  }

  drawObject(ctx, obj) {
    if (obj.draw) { obj.draw(ctx, this); return; }
    const img = this.assets.img(obj.sprite);
    if (!img) return;
    const scale = obj.scale ?? 1;
    const tex = obj.texScale ?? TEX_SCALE;
    const w = obj.drawW ?? (img.width / tex) * scale;
    const h = obj.drawH ?? (img.height / tex) * scale;
    const x = Math.round(obj.x - w / 2);
    const y = Math.round(obj.y - h);
    if (obj.shadow !== false) pixelShadow(ctx, obj.x, obj.y, obj.shadowW ?? Math.max(10, w * 0.62), obj.shadowAlpha ?? 0.2);
    ctx.save();
    if (obj.alpha != null) ctx.globalAlpha = obj.alpha;
    if (obj.flip) {
      ctx.translate(Math.round(obj.x), 0);
      ctx.scale(-1, 1);
      ctx.drawImage(img, Math.round(-w / 2), y, w, h);
    } else {
      ctx.drawImage(img, x, y, w, h);
    }
    ctx.restore();
  }

  drawDecor(ctx, d) {
    const sway = this.swayOffset(d);
    ctx.save();
    if (sway) ctx.translate(sway, 0);
    if (d.draw) { d.draw(ctx, this); ctx.restore(); return; }
    const img = this.assets.img(d.sprite);
    if (!img) { ctx.restore(); return; }
    const scale = d.scale ?? 1;
    const tex = d.texScale ?? TEX_SCALE;
    const w = (img.width / tex) * scale;
    const h = (img.height / tex) * scale;
    if (d.alpha != null) ctx.globalAlpha = d.alpha;
    ctx.drawImage(img, Math.round(d.x - w / 2), Math.round(d.y - h), w, h);
    ctx.restore();
  }

  /** Desplazamiento pixelado de hierba/flores al paso del personaje o mascota. */
  swayOffset(d) {
    if (!d.sway) return 0;
    const near = Math.min(dist(d.x, d.y, this.player.x, this.player.y), dist(d.x, d.y, this.pet.x, this.pet.y));
    const influence = clamp(1 - near / 48, 0, 1);
    const breeze = Math.sin(this.time * 2.1 + d.x * 0.13 + d.y * 0.07) * (d.swayAmp ?? 1) * 0.55;
    const push = influence > 0.01 ? Math.sign((this.player.x - d.x) || 1) * influence * 1.9 : 0;
    return Math.round(breeze + push);
  }

  /* ------------------------------------------------------------------ */
  /* Emotes                                                             */
  /* ------------------------------------------------------------------ */
  showEmote(id, emote) {
    if (!id || !emote) return;
    this.emotes.set(id, { emote, ts: performance.now() / 1000 });
    if (this.emotes.size > 16) {
      const first = this.emotes.keys().next().value;
      if (first !== id) this.emotes.delete(first);
    }
  }

  emoteTargets() {
    return [{ id: 'you', x: this.player.x, y: this.player.y - 46 }];
  }

  drawEmotes(ctx) {
    const now = performance.now() / 1000;
    const targets = this.emoteTargets();
    for (const [id, e] of [...this.emotes.entries()]) {
      const age = now - e.ts;
      if (age > 2.5) { this.emotes.delete(id); continue; }
      const target = targets.find((t) => t.id === id);
      if (!target) continue;
      const pop = age < 0.18 ? 0.55 + (age / 0.18) * 0.45 : 1;
      const rise = Math.min(14, age * 12);
      const bob = Math.sin(age * 7 + target.x * 0.1) * 1.2;
      const alpha = age > 1.9 ? Math.max(0, 1 - (age - 1.9) / 0.6) : 1;
      drawEmote(ctx, e.emote, target.x, target.y - rise + bob, pop, alpha, age);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Ciclo día / atardecer / noche                                      */
  /* ------------------------------------------------------------------ */
  drawAmbient(ctx) {
    const cycle = this.cycle;
    if (!cycle) return;
    if (cycle.sunset > 0.01) {
      ctx.save();
      ctx.globalAlpha = 0.1 * cycle.sunset;
      ctx.fillStyle = '#ff9a3c';
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.globalAlpha = 0.06 * cycle.sunset;
      ctx.fillStyle = '#ffcf6b';
      ctx.fillRect(0, 0, this.w, this.h * 0.46);
      ctx.restore();
    }
    if (cycle.night > 0.01) {
      ctx.save();
      ctx.globalAlpha = 0.42 * cycle.night;
      ctx.fillStyle = '#111a3c';
      ctx.fillRect(0, 0, this.w, this.h);
      // estrellas pixeladas
      ctx.globalAlpha = 0.75 * cycle.night;
      for (const s of this.stars) {
        const twinkle = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(this.time * s.speed + s.phase));
        ctx.globalAlpha = 0.7 * cycle.night * twinkle;
        ctx.fillStyle = s.size > 1 ? '#fff3c9' : '#dce7ff';
        ctx.fillRect(Math.round(s.x * this.w), Math.round(s.y * this.h), s.size, s.size);
        if (s.size > 1 && twinkle > 0.82) {
          ctx.fillRect(Math.round(s.x * this.w) - 1, Math.round(s.y * this.h), 1, 1);
          ctx.fillRect(Math.round(s.x * this.w) + 2, Math.round(s.y * this.h), 1, 1);
        }
      }
      ctx.restore();
    }
    this.drawNightLights?.(ctx, cycle.night, cycle.sunset);
  }

  drawNightLights() {}

  setCycle(normalized) {
    this.cycle?.set(normalized);
  }


  drawPetSprite(ctx, petX, petY, dir, moving, animT, bubble, name, level, isLocal) {
    const def = this.assets.pet(Save.data.profile?.pet || 'cat-orange-0');
    const frame = animFrame(animT, moving ? 9 : 4);
    const baseScale = 1.35; // Player/pet scale multiplier
    drawPet(ctx, this.assets, def, petX, petY, dir, frame, {
      moving,
      bob: isLocal ? this.pet.bob : 0,
      scale: baseScale,
    });
    if (level > 1) {
      ctx.save();
      ctx.fillStyle = '#f2ce6b';
      ctx.globalAlpha = 0.8;
      const lx = Math.round(petX);
      const ly = Math.round(petY - 28 * baseScale);
      ctx.fillRect(lx - 1, ly, 3, 2);
      ctx.fillRect(lx - 2, ly + 1, 5, 2);
      ctx.fillRect(lx - 1, ly + 3, 3, 1);
      ctx.restore();
    }
    if (name) nameTag(ctx, name, petX, petY - 30 * baseScale, '#f2ce6b', this.bubbleBounds());
    if (bubble) speechBubble(ctx, bubble, petX, petY - 34 * baseScale, 26, this.bubbleBounds());
  }

  drawLocalPet(ctx) {
    const def = this.assets.pet(Save.data.profile?.pet || 'cat-orange-0');
    const frame = animFrame(this.pet.animT, this.pet.moving ? 9 : 4);
    const baseScale = 1.35; // Player/pet scale multiplier
    const scale = (Save.buffScale() || 1) * baseScale;
    drawPet(ctx, this.assets, def, Math.round(this.pet.x), Math.round(this.pet.y), this.pet.dir, frame, {
      moving: this.pet.moving, bob: this.pet.bob, scale,
    });
    if (Save.petLevel() > 1) {
      ctx.save();
      ctx.globalAlpha = 0.85;
      for (let i = 0; i < Math.min(3, Math.floor(Save.petLevel() / 3)); i++) {
        ctx.fillStyle = '#f2ce6b';
        ctx.fillRect(Math.round(this.pet.x) - 3 + i * 3, Math.round(this.pet.y) - 28, 2, 2);
      }
      ctx.restore();
    }
  }

  bubbleBounds() {
    return { minX: Math.round(this.camera.x) + 5, maxX: Math.round(this.camera.x + this.view.w) - 5 };
  }

  render() {
    const { ctx } = this;
    const z = this.view.zoom * this.view.dpr;
    const camX = Math.round(this.camera.x);
    const camY = Math.round(this.camera.y);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.imageSmoothingEnabled = false;
    // Temblor de pantalla en pasos de medio píxel de arte (nunca difumina).
    let shX = 0, shY = 0;
    if (this.screenShake > 0) {
      const amp = Math.min(3, this.screenShake * 4);
      shX = Math.round((Math.random() * 2 - 1) * amp * 2) / 2;
      shY = Math.round((Math.random() * 2 - 1) * amp * 2) / 2;
    }
    ctx.setTransform(z, 0, 0, z, (-camX + shX) * z, (-camY + shY) * z);

    this.drawBackground();

    const list = this.collectDrawables();
    list.push({
      y: this.player.y,
      draw: (c) => this.drawPlayer(c),
    });
    list.push({
      y: this.pet.y,
      draw: (c) => this.drawLocalPet(c),
    });
    for (const d of this.extraDrawables?.() || []) list.push(d);
    list.sort((a, b) => a.y - b.y);
    for (const item of list) item.draw(ctx);

    this.drawForeground?.(ctx);
    this.drawAmbient(ctx);
    this.particles.draw(ctx);
    this.drawOverlays?.(ctx);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  drawOverlays(ctx) {
    this.drawEmotes(ctx);
  }

  drawBroom(ctx) {
    const s = this.sweep;
    if (!s) return;
    const p = this.player;
    const prog = Math.min(1, s.t / s.dur);
    const swing = Math.sin(prog * Math.PI);
    const dir = p.dir === 'left' ? -1 : p.dir === 'right' ? 1 : 0;
    const ox = Math.round(p.x + dir * (5 + swing * 9));
    const oy = Math.round(p.y - 10 + (p.dir === 'down' ? 3 : 0));
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(dir * (0.5 - swing * 1.0));
    ctx.fillStyle = '#6b422b';
    ctx.fillRect(-1, -4, 2, 16);
    ctx.fillStyle = '#a06a47';
    ctx.fillRect(-1, -4, 1, 16);
    ctx.fillStyle = '#d6a34a';
    ctx.fillRect(-5, 11, 10, 3);
    ctx.fillStyle = '#b57e32';
    ctx.fillRect(-5, 14, 10, 1);
    ctx.fillStyle = '#f2ce6b';
    ctx.fillRect(-4, 11, 2, 1);
    ctx.restore();
    if (prog > 0.15 && prog < 0.75) {
      ctx.save();
      ctx.globalAlpha = 0.5 * (1 - prog);
      ctx.strokeStyle = '#e6d3a3';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(Math.round(p.x), Math.round(p.y - 2), 10 + swing * 6, -0.2, Math.PI + 0.2);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawPlayer(ctx) {
    const p = this.player;
    const def = this.assets.character(Save.data.profile?.char || 'sprout');
    const frame = animFrame(p.animT, 9);
    const buff = Save.activeBuff();
    const bdef = buff ? BUFF_DEFS[buff.id] : null;
    const baseScale = 1.35; // Player/pet scale multiplier
    const scale = (bdef?.scale || 1) * baseScale;
    if (bdef?.aura) {
      drawGlow(ctx, p.x, p.y - 14 * scale, 26, '255,214,106', 0.34, this.time);
    }
    if (bdef?.id === 'turbo') {
      drawGlow(ctx, p.x, p.y - 10, 22, '240,138,60', 0.26, this.time);
    }
    drawCharacter(ctx, this.assets, def, Math.round(p.x), Math.round(p.y), p.dir, frame, {
      moving: p.moving,
      bob: p.moving ? 0 : Math.sin(this.time * 2) * 0.4,
      scale,
    });
    this.drawBroom(ctx);
    if (this.showPlayerName !== false) {
      const b = this.activeBubble('you');
      if (b) {
        speechBubble(ctx, b, p.x, p.y - 44 - (scale - 1) * 16, 26, this.bubbleBounds());
      } else {
        nameTag(ctx, this.app.profileName(), p.x, p.y - 40 - (scale - 1) * 16, '#f3e9c6', this.bubbleBounds());
      }
    }
  }

  update(dt) {
    this.time += dt;
    this.cycle?.update(dt);
    this.particles.update(dt);
    if (!this.paused) {
      this.updateMovement(dt);
      this.updatePet(dt);
      this.updateCamera(dt);
      this.updateSweep(dt);
      this.updateLitter?.(dt);
      this.refreshInteraction();
      this.updateExtra?.(dt);
    } else {
      this.updateCamera(dt);
    }
    this.updateHUD?.();
  }

  updateHUD() {
    this.app.ui.tickNearby?.(this);
    if (this.cycle && this.cycle.label !== this._cycleLabel) {
      this._cycleLabel = this.cycle.label;
      this.app.ui.setCycle?.(this.cycle.label, this.cycle.icon);
    }
  }

  destroy() {}
}
