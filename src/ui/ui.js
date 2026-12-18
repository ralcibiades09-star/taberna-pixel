import { Save } from '../core/save.js';
import { sfx } from '../core/audio.js';
import { sfxRetro } from '../core/sound.js';
import { escapeHTML, formatCoins, cssUrl } from '../core/utils.js';
import { drawCharacter, drawPet, drawEmote, EMOTES } from '../game/sprites.js';
import { BUFF_DEFS, BAR_MENU, THROW_DEFS, JUKEBOX_TRACKS, buffForFood } from '../shared/social.js';
import { RPG_GEAR, RPG_RARITIES, RPG_ZONES, CHEST_TIERS, playerStats, xpNeeded, RPG_BOSSES, forgeCost, MATERIALS, RPG_MAX_LEVEL, RPG_GEAR_SLOTS, RPG_INVENTORY_SIZE, gearValue , RPG_CLASSES, RPG_COMPANIONS, RPG_TALENTS, talentPointsAvailable } from '../shared/rpg.js';
import { stepped } from '../core/pixelgrad.js';

// === SECCIÓN: Constantes y configuración UI ===

const PET_BLURB = {
  cat: 'Ronronea cuando le rascas la barbilla.',
  chicken: 'Pequeño, valiente y siempre con hambre.',
  cow: 'Lenta para caminar, rapidísima para querer.',
};

const TABLE_UI = {
  race: { name: 'Carrera de Mascotas', icon: '➜', min: 2, max: 8, hint: 'Todos tocan su botón para correr. Gana la primera mascota que cruce la meta.' },
  duel: { name: 'Duelo de Reflejos', icon: '⚔', min: 2, max: 2, hint: 'Pulsa cuando suene la señal. Mejor de 3 rondas.' },
  connect4: { name: 'Conecta 4 Rápido', icon: '●', min: 2, max: 2, hint: 'Dos jugadores por turnos de 20 segundos. Conecta cuatro en línea.' },
  rps: { name: 'Piedra, Papel, Tijera o Hechizo', icon: '✦', min: 2, max: 2, hint: 'Dos jugadores al mejor de 3. El hechizo vence a piedra y tijera; el papel lo absorbe.' },
  blackjack: { name: 'Blackjack del Tabernero', icon: '♥', min: 1, max: 6, hint: 'De 1 a 6 jugadores contra Rufián. Pide cartas, plántate y acerca al 21.' },
  impostor: { name: 'El Impostor de la Taberna', icon: '?', min: 3, max: 12, hint: 'De 3 a 12 jugadores. Una palabra secreta, pistas por turno y una votación al calabozo.' },
  liarsDice: { name: 'Dados del Mentiroso', icon: '🎲', min: 2, max: 6, hint: 'De 2 a 6 jugadores. Apuesta la cantidad de dados con una cara. ¡Duda o sube la apuesta!' },
  pixelDrawing: { name: 'Dibuja y Adivina', icon: '🎨', min: 3, max: 10, hint: 'De 3 a 10 jugadores. Uno dibuja en pixel art, los demás adivinan la palabra.' },
  barrelRain: { name: 'Lluvia de Barriles', icon: '🛢️', min: 2, max: 8, hint: 'De 2 a 8 jugadores. Esquiva barriles que caen del techo. ¡El último en pie gana!' },
};

const GAME_ORDER = ['race', 'duel', 'connect4', 'rps', 'blackjack', 'impostor', 'liarsDice', 'pixelDrawing', 'barrelRain'];

export class UI {
  constructor(app) {
    this.app = app;
    this.el = {};
    this.modalOpen = false;
    this.modalCleanup = null;
    this.currentPrompt = null;
    this.lastZone = null;
    this.chatOpen = false;
    this.fadeEl = null;
    this._bindEls();
    this._bindEvents();
  }

  _bindEls() {
    const ids = [
      'boot', 'boot-status', 'boot-error', 'creator', 'menu', 'game', 'menu-canvas', 'preview-canvas',
      'char-grid', 'pet-grid', 'name-input', 'title-input', 'bio-input', 'creator-enter', 'creator-back', 'preview-char', 'preview-pet', 'creator-note',
      'profile-char-portrait', 'profile-pet-portrait', 'profile-name', 'profile-sub', 'profile-edit', 'profile-card-open',
      'enter-island', 'open-tavern', 'public-tavern', 'join-tavern', 'how-to-btn', 'credits-btn', 'server-pill',
      'friends-btn', 'friends-badge', 'ranking-btn',
      'zone-kicker', 'zone-name', 'zone-sub', 'room-plaque', 'room-code', 'room-count', 'copy-room', 'room-leave',
      'coin-chip', 'coins', 'pet-chip', 'pet-level', 'pet-xp-fill', 'hud-pet-portrait', 'players-btn', 'players-count', 'menu-btn',
      'act-btn', 'act-icon', 'act-label', 'pet-btn', 'bag-btn', 'chat-btn', 'context-prompt', 'context-float-btn',
      'joystick', 'joystick-knob', 'key-hint', 'chat-bar', 'chat-log', 'chat-input', 'chat-form', 'chat-close',
      'toast-layer', 'invite-layer', 'modal-layer', 'minigame-layer', 'zone-banner', 'zone-banner-kicker',
      'zone-banner-title', 'zone-banner-sub', 'room-banner', 'game-canvas',
      'missions-btn', 'missions-count', 'missions-link', 'sound-btn', 'emote-bar', 'cycle-chip', 'clean-chip', 'buff-chip',
      'room-label', 'rpg-hud', 'rpg-minimap', 'rpg-minimap-wrap', 'rpg-zone-mini', 'rpg-level',
      'rpg-hp-fill', 'rpg-hp-text', 'rpg-xp-fill', 'rpg-xp-text', 'rpg-potions', 'rpg-gear-row',
      'rpg-boss-bar', 'rpg-boss-name', 'rpg-boss-fill', 'rpg-boss-hp', 'rpg-boss-status', 'rpg-boss-attack',
      'rpg-status-row', 'rpg-hotbar',
      'rpg-attack', 'rpg-dash', 'rpg-skill', 'rpg-heal', 'rpg-equip', 'rpg-map', 'adventure-link',
    ];
    for (const id of ids) this.el[id] = document.getElementById(id);
    this.el.zoneBannerTimer = null;
  }

  _bindEvents() {
    const { el } = this;
    el['menu-btn'].addEventListener('click', () => { sfxRetro.ui(); this.app.openPauseMenu(); });
    el['bag-btn'].addEventListener('click', () => {
      sfxRetro.ui();
      if (this.app.scene?.key === 'adventure') this.openEquipment(this.app.scene);
      else this.openInventory(this.app.scene);
    });
    el['pet-btn'].addEventListener('click', () => { sfxRetro.ui(); this.openPetPanel(this.app.scene); });
    el['act-btn'].addEventListener('click', () => {
      if (el['act-btn'].disabled || !this.app._canPlay()) return;
      sfxRetro.ui();
      this.app.scene?.doAction();
    });
    el['pet-chip'].addEventListener('click', () => { sfxRetro.ui(); this.openPetPanel(this.app.scene); });
    el['coin-chip'].addEventListener('click', () => { sfxRetro.ui(); this.openWallet(); });
    el['players-btn'].addEventListener('click', () => { sfxRetro.ui(); this.openPlayers(this.app.scene); });
    el['copy-room'].addEventListener('click', () => this.copyRoomCode());
    el['room-leave'].addEventListener('click', () => { sfxRetro.ui(); this.confirmLeaveRoom(); });
    el['chat-btn'].addEventListener('click', () => { this.toggleChat(true); });
    el['chat-close'].addEventListener('click', () => { this.toggleChat(false); });
    el['chat-toggle-hud']?.addEventListener('click', () => {
      sfxRetro.ui();
      this.chatHidden = !this.chatHidden;
      this.el['chat-log']?.classList.toggle('hidden', this.chatHidden);
      if (this.chatHidden) this.toggleChat(false);
      const btn = this.el['chat-toggle-hud'];
      if (btn) { btn.style.opacity = this.chatHidden ? "0.45" : "1"; btn.title = this.chatHidden ? "Mostrar chat" : "Ocultar chat"; }
    });
    el['chat-form'].addEventListener('submit', (e) => {
      e.preventDefault();
      const text = el['chat-input'].value.trim();
      if (!text) return;
      this.app.sendChat(text);
      el['chat-input'].value = '';
      el['chat-input'].focus();
    });
    this.el['chat-bar'].querySelectorAll('[data-quick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.app.sendChat(btn.dataset.quick);
        this.el['chat-input'].focus();
      });
    });
    el['modal-layer'].addEventListener('click', (e) => {
      if (e.target === el['modal-layer']) this.closeModal();
    });
    el['missions-btn']?.addEventListener('click', () => { sfxRetro.ui(); this.openMissions(); });
    el['missions-link']?.addEventListener('click', () => { sfxRetro.ui(); this.openMissions(); });
    el['friends-btn']?.addEventListener('click', () => { sfxRetro.ui(); this.openFriends(); });
    el['ranking-btn']?.addEventListener('click', () => { sfxRetro.ui(); this.openRanking(); });
    el['profile-card-open']?.addEventListener('click', () => { sfxRetro.ui(); this.openProfileCard(this.app.net?.friends?.me || Save.profileSnapshot()); });
    el['adventure-link']?.addEventListener('click', () => { sfxRetro.ui(); this.openAdventureDialog(); });
    el['public-tavern']?.addEventListener('click', () => { sfxRetro.ui(); this.app.publicTavern(); });
    el['sound-btn']?.addEventListener('click', () => {
      const muted = Save.toggleMute();
      this.app.setMuted(muted);
      sfxRetro.syncMute();
      this.syncSound();
    });

    // Enlace táctil instantáneo para todos los botones del RPG (móvil y PC).
    // Se enlazan al construir la UI (no dependen del botón de sonido) y usan
    // pointerdown para responder al primer toque sin doble disparo por el
    // click retardado del navegador. stopPropagation evita que el joystick o
    // el canvas reciban el evento.
    const bindRpgBtn = (id, fn) => {
      const btn = document.getElementById(id);
      if (!btn || btn.dataset.rpgWired) return;
      btn.dataset.rpgWired = "1";
      let last = 0;
      const run = (e) => {
        e.stopPropagation();
        const now = performance.now();
        if (now - last < 150) return;
        last = now;
        const sc = this.app?.scene;
        if (!sc || sc.key !== "adventure") return;
        fn(sc);
      };
      btn.addEventListener("pointerdown", run, { passive: false });
    };
    bindRpgBtn("rpg-tree", (sc) => this.openTalentTree(sc));
    bindRpgBtn("rpg-attack", (sc) => sc.attack?.());
    bindRpgBtn("rpg-dash", (sc) => sc.dash?.());
    bindRpgBtn("rpg-skill", (sc) => sc.useSkill?.());
    bindRpgBtn("rpg-heal", (sc) => sc.quickHeal?.());
    bindRpgBtn("rpg-equip", (sc) => this.openEquipment(sc));
    bindRpgBtn("rpg-map", (sc) => this.openWorldMap(sc));

    // Hotbar RPG: los botones data-hotbar llaman a useQuickSlot (antes no tenían listener).
    const hotbar = document.getElementById('rpg-hotbar');
    if (hotbar && !hotbar.dataset.rpgWired) {
      hotbar.dataset.rpgWired = '1';
      hotbar.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        const btn = e.target.closest('[data-hotbar]');
        if (!btn) return;
        const sc = this.app?.scene;
        if (!sc || sc.key !== 'adventure') return;
        sc.useQuickSlot?.(Number(btn.dataset.hotbar));
      }, { passive: false });
    }

    // Minimapa RPG: abrir el mapa completo al tocar el minimapa (antes solo #rpg-map lo abría).
    const minimap = document.getElementById('rpg-minimap-wrap');
    if (minimap && !minimap.dataset.rpgWired) {
      minimap.dataset.rpgWired = '1';
      minimap.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        const sc = this.app?.scene;
        if (!sc || sc.key !== 'adventure') return;
        this.openWorldMap(sc);
      }, { passive: false });
    }

    // Zoom y pantalla completa: un único listener por botón.
    // (Antes se registraban dos veces, lo que duplicaba el zoom y hacía que
    // pantalla completa se activara y desactivara en el mismo toque.)
    const zLvl = document.getElementById("zoom-level");
    const fsBtn = document.getElementById("fullscreen-btn");
    if (zLvl) this.el["zoom-level"] = zLvl;
    if (fsBtn) this.el["fullscreen-btn"] = fsBtn;
    const bindOnce = (id, fn) => {
      const btn = document.getElementById(id);
      if (!btn || btn.dataset.wired) return;
      btn.dataset.wired = "1";
      btn.addEventListener("click", (e) => { e.stopPropagation(); sfxRetro.ui(); fn(); });
    };
    bindOnce("zoom-in-btn", () => this.adjustZoom(0.25));
    bindOnce("zoom-out-btn", () => this.adjustZoom(-0.25));
    bindOnce("fullscreen-btn", () => this.toggleFullscreen());

    this.syncSound();
  }

  /* ------------------------------------------------------------------ */
  /* Enlace de elementos y eventos                                      */
  /* ------------------------------------------------------------------ */

  /* ------------------------------------------------------------------ */
  /* Emotes rápidos                                                     */
  /* ------------------------------------------------------------------ */
  buildEmoteBar() {
    const bar = this.el['emote-bar'];
    if (!bar || bar.dataset.built) return;
    bar.dataset.built = '1';
    bar.innerHTML = EMOTES.map((e, i) => `
      <button class="emote-btn" type="button" data-emote="${e.id}" title="${escapeHTML(e.name)} · tecla ${i + 1}" aria-label="Emote ${escapeHTML(e.name)}">
        <canvas width="26" height="26" aria-hidden="true"></canvas>
      </button>
    `).join('');
    bar.querySelectorAll('canvas').forEach((canvas, i) => {
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      drawEmote(ctx, EMOTES[i].id, 13, 13, 1.25, 1, 0);
    });
    bar.querySelectorAll('[data-emote]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.app.sendEmote(btn.dataset.emote);
      });
    });
  }

  setEmoteUI(enabled) {
    this.el['emote-bar']?.classList.toggle('hidden', !enabled);
  }

  syncSound() {
    const btn = this.el['sound-btn'];
    if (!btn) return;
    const muted = !!Save.data.muted;
    btn.classList.toggle('muted', muted);
    btn.setAttribute('aria-label', muted ? 'Activar sonido' : 'Silenciar sonido');
    btn.title = muted ? 'Activar sonido' : 'Silenciar sonido';
    btn.innerHTML = `<span class="sound-icon" aria-hidden="true">${muted ? '♪' : '♫'}</span>`;
    btn.dataset.sound = muted ? 'off' : 'on';
    sfxRetro.syncMute();
  }

  adjustZoom(delta) {
    const scene = this.app.scene;
    if (!scene || !scene.view) return;
    const base = scene.baseZoom || scene.view.zoom || 1.5;
    const next = Math.max(0.75, Math.min(3.5, Math.round((scene.view.zoom + delta) * 4) / 4));
    scene.userZoom = next;
    scene.view.zoom = next;
    scene.view.w = scene.view.cssW / next;
    scene.view.h = scene.view.cssH / next;
    scene.snapCamera();
    this.updateZoomDisplay(next, base);
  }

  updateZoomDisplay(zoom, base) {
    const el = this.el["zoom-level"];
    if (el) {
      const ref = base || this.app.scene?.baseZoom || 1.5;
      const pct = Math.round((zoom / ref) * 100);
      el.textContent = pct + "%";
    }
  }

  toggleFullscreen() {
    const btn = this.el["fullscreen-btn"];
    const root = document.documentElement;
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      const req = root.requestFullscreen || root.webkitRequestFullscreen;
      if (req) req.call(root).catch(() => {});
      if (btn) { btn.dataset.fullscreen = "true"; btn.title = "Salir de pantalla completa"; }
    } else {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) exit.call(document).catch(() => {});
      if (btn) { btn.dataset.fullscreen = "false"; btn.title = "Pantalla completa"; }
    }
  }

  setCycle(label, icon = '☀') {
    const chip = this.el['cycle-chip'];
    if (!chip) return;
    const text = `${icon} ${label}`;
    if (chip.textContent === text) return;
    chip.textContent = text;
    chip.dataset.phase = label.toLowerCase();
  }

  /* ------------------------------------------------------------------ */
  /* Pantallas                                                          */
  /* ------------------------------------------------------------------ */
  // === SECCIÓN: Pantallas y navegación ===

  setBootProgress(done, total) {
    const pct = total ? done / total : 0;
    const candles = this.el.boot.querySelectorAll('.candles i');
    candles.forEach((c, i) => c.classList.toggle('on', pct >= (i + 1) / candles.length - 0.01));
    if (this.el['boot-status']) {
      this.el['boot-status'].textContent = done < total ? `Encendiendo las velas… ${Math.round(pct * 100)}%` : 'Ya huele a pan y a madera.';
    }
  }

  showBootError(message) {
    this.el['boot-error'].classList.remove('hidden');
    this.el['boot-error'].textContent = message;
    this.el['boot-status'].textContent = 'Algo apagó las velas.';
  }

  showBoot() { this._screen('boot'); }
  showCreator(editing = false) { this._screen('creator'); this.renderCreator(editing); }
  showMenu() { this._screen('menu'); this.renderMenu(); }
  showGame() { this._screen('game'); }

  _screen(name) {
    ['boot', 'creator', 'menu', 'game'].forEach((s) => {
      this.el[s].classList.toggle('hidden', s !== name);
    });
    if (this.app.isTouch && this.el['joystick']) {
      this.el['joystick'].classList.toggle('hidden', name !== 'game');
    }
    this.app.onScreenChange?.(name);
  }

  renderCreator(editing = false) {
    const app = this.app;
    const data = Save.data;
    const state = app.creator || {};
    if (!state.char) state.char = data.profile?.char || 'sprout';
    if (!state.pet) state.pet = data.profile?.pet || 'cat-orange-0';
    if (state.name == null) state.name = data.profile?.name || '';
    if (state.bio == null) state.bio = data.profile?.bio || '';
    if (state.title == null) state.title = data.profile?.title || 'Habitual de la taberna';
    app.creator = state;
    this.el['creator-back'].classList.toggle('hidden', !Save.hasProfile());

    const chars = app.assets.manifest.characters;
    const pets = app.assets.manifest.pets;
    const cgrid = this.el['char-grid'];
    cgrid.innerHTML = chars.map((c) => `
      <button class="portrait-card ${state.char === c.id ? 'active' : ''}" data-char="${c.id}" type="button" role="option" aria-selected="${state.char === c.id}">
        <img src="${cssUrl(c.portrait)}" alt="${escapeHTML(c.name)}" loading="lazy" />
        <span>${escapeHTML(c.name)}</span>
      </button>
    `).join('');
    const pgrid = this.el['pet-grid'];
    pgrid.innerHTML = pets.map((p) => `
      <button class="portrait-card ${state.pet === p.id ? 'active' : ''}" data-pet="${p.id}" type="button" role="option" aria-selected="${state.pet === p.id}">
        <img src="${cssUrl(p.portrait)}" alt="${escapeHTML(p.name)}" loading="lazy" />
        <span>${escapeHTML(p.name)}</span>
      </button>
    `).join('');
    cgrid.querySelectorAll('[data-char]').forEach((b) => b.addEventListener('click', () => {
      state.char = b.dataset.char;
      sfxRetro.ui();
      this.renderCreator(editing);
    }));
    pgrid.querySelectorAll('[data-pet]').forEach((b) => b.addEventListener('click', () => {
      state.pet = b.dataset.pet;
      sfxRetro.ui();
      this.renderCreator(editing);
    }));

    const charDef = app.assets.character(state.char);
    const petDef = app.assets.pet(state.pet);
    this.el['preview-char'].textContent = charDef.name;
    this.el['preview-pet'].textContent = petDef.name;
    this.el['name-input'].value = state.name || '';
    this.el['name-input'].placeholder = this._randomName();
    if (this.el['bio-input']) this.el['bio-input'].value = state.bio || '';
    if (this.el['title-input']) this.el['title-input'].value = state.title || '';
    this.el['creator-note'].textContent = `${petDef.blurb || PET_BLURB[petDef.kind] || 'Una compañía inseparable.'}`;
    this.el['creator-enter'].innerHTML = Save.hasProfile() ? 'Guardar y volver a la taberna <span class="arr" aria-hidden="true">→</span>' : 'Abrir mi carta y entrar <span class="arr" aria-hidden="true">→</span>';
    if (!this._creatorBound) {
      this._creatorBound = true;
      this.el['name-input'].addEventListener('input', (e) => { app.creator.name = e.target.value.slice(0, 18); });
      this.el['bio-input']?.addEventListener('input', (e) => { app.creator.bio = e.target.value.slice(0, 90); });
      this.el['title-input']?.addEventListener('input', (e) => { app.creator.title = e.target.value.slice(0, 28); });
      this.el['creator-enter'].addEventListener('click', () => this.submitCreator());
      this.el['creator-back'].addEventListener('click', () => { sfxRetro.ui(); this.app.backFromCreator(); });
      document.querySelectorAll('.choice-tab').forEach((tab) => tab.addEventListener('click', () => {
        document.querySelectorAll('.choice-tab').forEach((t) => {
          t.classList.toggle('active', t === tab);
          t.setAttribute('aria-selected', t === tab);
        });
        document.querySelectorAll('.choice-panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === tab.dataset.tab));
        sfxRetro.ui();
      }));
    }
    this.startPreview();
  }

  _randomName() {
    const names = ['Tilo', 'Nube', 'Rumí', 'Aedo', 'Alba', 'Faro', 'Miel', 'Ceniza', 'Lirio', 'Taza', 'Brasa', 'Musgo'];
    return names[Math.floor(Math.random() * names.length)];
  }

  submitCreator() {
    const app = this.app;
    const state = app.creator;
    const name = (this.el['name-input'].value || '').trim() || this._randomName();
    const bio = (this.el['bio-input']?.value || '').trim();
    const title = (this.el['title-input']?.value || '').trim() || 'Habitual de la taberna';
    Save.setProfile({ name, char: state.char, pet: state.pet, bio, title });
    Save.initializeWorld();
    sfxRetro.ui();
    this.stopPreview();
    app.afterCreator();
    app.net?.registerProfile?.();
  }

  startPreview() {
    if (this._previewRAF) cancelAnimationFrame(this._previewRAF);
    const canvas = this.el['preview-canvas'];
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const app = this.app;
    const start = performance.now();
    const draw = (now) => {
      if (this.el.creator.classList.contains('hidden')) { this._previewRAF = null; return; }
      const t = (now - start) / 1000;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      // fondo de taberna
      ctx.fillStyle = '#241a2c';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#2f2136';
      ctx.fillRect(0, h * 0.62, w, h * 0.38);
      ctx.fillStyle = '#3a2832';
      for (let y = h * 0.62; y < h; y += 18) ctx.fillRect(0, y, w, 2);
      for (let i = 0; i < 20; i++) {
        const x = (i * 97) % w;
        ctx.fillStyle = i % 3 ? '#31233a' : '#38273f';
        ctx.fillRect(x, h * 0.62, 30, h * 0.38);
      }
      // halo
      const grd = stepped(ctx.createRadialGradient(w / 2, h * 0.55, 8, w / 2, h * 0.55, w * 0.45), [[0, 'rgba(255, 196, 99, 0.2)'], [1, 'rgba(255, 196, 99, 0)']], 5);
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, w, h);
      // polvo
      for (let i = 0; i < 14; i++) {
        const x = (i * 67 + Math.sin(t * 0.4 + i) * 10) % w;
        const y = (h * 0.5 + Math.sin(t * 0.7 + i * 2.1) * 50) % h;
        ctx.globalAlpha = 0.18 + 0.13 * Math.sin(t * 2 + i);
        ctx.fillStyle = '#ffd98a';
        ctx.fillRect(x, y, 2, 2);
      }
      ctx.globalAlpha = 1;
      // pedestal
      ctx.fillStyle = '#1b1424';
      ctx.fillRect(w * 0.22, h * 0.8, w * 0.56, 10);
      ctx.fillStyle = '#4a2d22';
      ctx.fillRect(w * 0.25, h * 0.8, w * 0.5, 5);
      const charDef = app.assets.character(app.creator.char);
      const petDef = app.assets.pet(app.creator.pet);
      drawCharacter(ctx, app.assets, charDef, w * 0.43, h * 0.8, 'down', 0, { moving: false, scale: 4, bob: Math.sin(t * 2) * 1.2, shadowW: 24 });
      drawPet(ctx, app.assets, petDef, w * 0.64, h * 0.81, 'down', Math.floor(t * 2) % 4, {
        moving: false, scale: 4, bob: Math.sin(t * 2.2 + 1) * 1, shadowW: 18,
      });
      // corazones
      if (Math.floor(t * 2) % 5 === 0) {
        ctx.fillStyle = '#e97d8c';
        ctx.fillRect(w * 0.63 + 14, h * 0.63, 2, 2);
        ctx.fillRect(w * 0.63 + 16, h * 0.62, 2, 2);
      }
      this._previewRAF = requestAnimationFrame(draw);
    };
    this._previewRAF = requestAnimationFrame(draw);
  }

  stopPreview() {
    if (this._previewRAF) cancelAnimationFrame(this._previewRAF);
    this._previewRAF = null;
  }

  renderMenu() {
    const app = this.app;
    const charDef = app.assets.character(Save.data.profile?.char || 'sprout');
    const petDef = app.assets.pet(Save.data.profile?.pet || 'cat-orange-0');
    this.el['profile-char-portrait'].src = cssUrl(charDef.portrait);
    this.el['profile-pet-portrait'].src = cssUrl(petDef.portrait);
    this.el['profile-name'].textContent = Save.data.profile?.name || 'Tabernero';
    this.el['profile-sub'].textContent = `${Save.profileId()} · ${Save.data.profile?.title || 'Habitual de la taberna'}`;
    this.refreshStats();
    this.refreshFriendsBadge();
    this.el['enter-island'].onclick = () => { sfxRetro.ui(); app.enterIsland(); };
    this.el['open-tavern'].onclick = () => { sfxRetro.ui(); this.openTavernDialog(); };
    this.el['public-tavern'].onclick = () => { sfxRetro.ui(); app.publicTavern(); };
    this.el['join-tavern'].onclick = () => { sfxRetro.ui(); this.openJoinDialog(); };
    this.el['profile-edit'].onclick = () => { sfxRetro.ui(); app.editProfile(); };
    this.el['how-to-btn'].onclick = () => { sfxRetro.ui(); this.openHowTo(); };
    this.el['credits-btn'].onclick = () => { sfxRetro.ui(); this.openCredits(); };
    const claimable = Save.missionsClaimableCount();
    if (this.el['missions-link']) {
      this.el['missions-link'].textContent = claimable > 0 ? `Misiones diarias · ${claimable} lista${claimable === 1 ? '' : 's'}` : 'Misiones diarias';
    }
  }

  setServerPill(text) {
    if (this.el['server-pill']) this.el['server-pill'].textContent = text;
  }

  /* ------------------------------------------------------------------ */
  /* HUD                                                                */
  /* ------------------------------------------------------------------ */
  // === SECCIÓN: HUD general ===

  setZone({ kicker, name, sub }) {
    this.el['zone-kicker'].textContent = kicker;
    this.el['zone-name'].textContent = name;
    this.el['zone-sub'].textContent = sub;
    // En celular el panel se contrae solo a los 4 s para no tapar el mapa
    const plaque = document.querySelector('.zone-plaque');
    if (plaque) {
      plaque.classList.remove('collapsed');
      clearTimeout(this._zoneTimer);
      if (window.matchMedia?.('(pointer: coarse)').matches) {
        this._zoneTimer = setTimeout(() => plaque.classList.add('collapsed'), 4000);
        plaque.onclick = () => {
          plaque.classList.toggle('collapsed');
          clearTimeout(this._zoneTimer);
        };
      }
    }
  }

  setRoom({ code, count, max, hostId, public: isPublic, mode }) {
    this.el['room-plaque'].classList.remove('hidden');
    this.el['room-code'].textContent = code;
    this.el['room-count'].textContent = `${count} / ${max}`;
    this.el['room-label'].textContent = mode === 'adventure' ? 'Aventura cooperativa' : isPublic ? 'Taberna pública' : 'Sala privada';
    this.el['players-btn'].classList.remove('hidden');
    this.el['players-count'].textContent = count;
    this.el['players-btn'].title = `${count} jugadores`;
  }

  hideRoom() {
    this.el['room-plaque'].classList.add('hidden');
    this.el['players-btn'].classList.add('hidden');
  }

  refreshPlayersCount() {
    const scene = this.app.scene;
    const n = scene?.remotes ? scene.remotes.size + 1 : 1;
    this.el['players-count'].textContent = n;
    if (!this.el['room-count'].classList.contains('hidden')) {
      this.el['room-count'].textContent = `${n} / ${scene?.room?.max || 8}`;
    }
  }

  refreshStats() {
    const coins = formatCoins(Save.data.coins);
    document.querySelectorAll('[data-coins]').forEach((el) => { el.textContent = coins; });
    const level = Save.petLevel();
    this.el['pet-level'].textContent = level;
    const need = Save.petXpNeeded();
    const fill = Math.max(0, Math.min(1, Save.petXp() / need));
    this.el['pet-xp-fill'].style.width = `${fill * 100}%`;
    const petDef = this.app.assets.pet(Save.data.profile?.pet || 'cat-orange-0');
    if (petDef) this.el['hud-pet-portrait'].src = cssUrl(petDef.portrait);
    this.el['pet-chip'].title = `${petDef?.name || 'Mascota'} · Nivel ${level} · ${Save.petXp()}/${need} ♥`;
    const claimable = Save.missionsClaimableCount();
    if (this.el['missions-count']) {
      this.el['missions-count'].textContent = claimable;
      this.el['missions-count'].classList.toggle('hidden', claimable <= 0);
    }
    if (this.el['missions-btn']) {
      this.el['missions-btn'].title = claimable > 0 ? `${claimable} misiones listas para reclamar` : 'Misiones diarias';
      this.el['missions-btn'].classList.toggle('has-reward', claimable > 0);
    }
    const cleanChip = this.el['clean-chip'];
    if (cleanChip) {
      const lvl = Save.cleanLevel();
      const text = `🧹 Nv. ${lvl}`;
      if (cleanChip.textContent !== text) cleanChip.textContent = text;
      cleanChip.dataset.level = String(lvl);
      cleanChip.title = `Limpieza nivel ${lvl} · ${Math.round(Save.cleanProgress() * 100)}% para el siguiente`;
    }
    this.syncSound();
    this.syncBuffChip();
  }

  /* ------------------------------------------------------------------ */
  /* Buffs de comida                                                    */
  /* ------------------------------------------------------------------ */
  // === SECCIÓN: Buffs de comida ===

  buffDef(id) { return BUFF_DEFS[id] || null; }

  buffDuration(id) { return (BUFF_DEFS[id]?.duration || 30) * 1000; }

  syncBuffChip() {
    const chip = this.el['buff-chip'];
    if (!chip) return;
    const buff = Save.activeBuff();
    if (!buff) {
      chip.classList.add('hidden');
      chip.textContent = '';
      return;
    }
    const def = BUFF_DEFS[buff.id];
    if (!def) { chip.classList.add('hidden'); return; }
    const left = Math.max(0, Math.ceil((buff.until - Date.now()) / 1000));
    chip.classList.remove('hidden');
    chip.textContent = `${def.icon} ${def.short} · ${left}s`;
    chip.style.setProperty('--buff-color', def.color);
    chip.title = `${def.label}: ${def.desc}`;
  }

  /* ------------------------------------------------------------------ */
  /* HUD de aventura                                                    */
  /* ------------------------------------------------------------------ */
  // === SECCIÓN: HUD de aventura (RPG) ===

  showRpgHud(on) {
    const game = document.getElementById('game');
    game?.classList.toggle('rpg-mode', !!on);
    this.el['rpg-hud']?.classList.toggle('hidden', !on);
    if (on) {
      this.el['rpg-minimap-wrap']?.classList.remove('hidden');
      this._rpgGearSig = null;
      this._hotbarSig = null;
    }
  }

  syncRpgHud(scene) {
    if (!scene || scene.key !== 'adventure' || !this.el['rpg-hud'] || this.el['rpg-hud'].classList.contains('hidden')) return;
    const stats = scene.stats || Save.rpgStats();
    const rpg = Save.rpg();
    const maxHp = Math.max(1, stats.maxHp || 1);
    const hp = Math.max(0, Math.round(scene.hp ?? maxHp));
    this.el['rpg-level'].textContent = stats.level;
    this.el['rpg-hp-fill'].style.width = `${Math.max(0, Math.min(100, (hp / maxHp) * 100))}%`;
    this.el['rpg-hp-text'].textContent = `${hp} / ${maxHp} PV`;
    const need = Save.rpgXpNeeded();
    const xp = Save.rpgXp();
    this.el['rpg-xp-fill'].style.width = `${Math.max(0, Math.min(100, (xp / Math.max(1, need)) * 100))}%`;
    this.el['rpg-xp-text'].textContent = `${xp} / ${need} XP`;
    this.el['rpg-potions'].textContent = rpg.potions || 0;
    this.el['rpg-zone-mini'].textContent = scene.zone?.short || scene.zone?.name || '—';

    const sig = RPG_GEAR_SLOTS.map((slot) => `${slot}:${rpg.gear[slot] || ''}`).join('|') + `|w${rpg.forge.weapon}|a${rpg.forge.armor}`;
    if (this._rpgGearSig !== sig) {
      this._rpgGearSig = sig;
      this.el['rpg-gear-row'].innerHTML = RPG_GEAR_SLOTS.map((slot) => {
        const id = rpg.gear[slot];
        const g = RPG_GEAR[id];
        const label = this._rpgSlotLabel(slot);
        if (!g) return `<span class="rpg-gear-icon empty" title="Sin ${label}"></span>`;
        const forge = slot === 'weapon' || slot === 'armor' ? rpg.forge[slot] : 0;
        return `<img class="rpg-gear-icon" data-rarity="${g.rarity}" src="${cssUrl(g.icon)}" alt="${escapeHTML(g.name)}" title="${escapeHTML(label)}: ${escapeHTML(g.name)}${forge ? ` +${forge}` : ''} · ${RPG_RARITIES[g.rarity].name}" />`;
      }).join('');
    }

    const statusChips = [];
    if (stats.weapon?.effectText) statusChips.push(`<span class="rpg-status-chip weapon">✦ ${escapeHTML(stats.weapon.effectText)}</span>`);
    const buff = Save.activeBuff();
    if (buff) {
      const def = BUFF_DEFS[buff.id];
      if (def) {
        const left = Math.max(1, Math.ceil((buff.until - Date.now()) / 1000));
        statusChips.push(`<span class="rpg-status-chip buff" style="--chip:${def.color || '#f2ce6b'}">${def.icon || '✦'} ${escapeHTML(def.short || def.label)} · ${left}s</span>`);
      }
    }
    if (scene.dodgeCancelT > 0) statusChips.push('<span class="rpg-status-chip dodge">➜ Esquiva encadenada</span>');
    this.el['rpg-status-row'].innerHTML = statusChips.join('');
    this._syncHotbar(scene, stats, rpg);

    const boss = scene.bossBar;
    if (boss && !boss.dead && boss.state !== 'dormant' && boss.state !== 'dead') {
      this.el['rpg-boss-bar'].classList.remove('hidden');
      this.el['rpg-boss-bar'].classList.toggle('enraged', !!boss.enraged);
      this.el['rpg-boss-name'].textContent = boss.name;
      this.el['rpg-boss-hp'].textContent = `${Math.max(0, Math.round(boss.hp))} / ${boss.maxHp}`;
      this.el['rpg-boss-fill'].style.width = `${Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100))}%`;
      const bossStatus = [];
      if (boss.enraged) bossStatus.push('ENFURECIDO');
      if (boss.burn && boss.burn.until > scene.time) bossStatus.push('QUEMADURA');
      if (boss.slowUntil > scene.time) bossStatus.push('ESCARCHA');
      if (boss.stunUntil > scene.time) bossStatus.push('ATURDIDO');
      this.el['rpg-boss-status'].textContent = bossStatus.join(' · ');
      const tel = boss.telegraph;
      if (boss.state === 'telegraph' && tel) {
        const name = this._bossAttackName(boss.attack);
        this.el['rpg-boss-attack'].textContent = `⚠ ${name} · ${Math.max(0, Number(boss.stateT) || 0).toFixed(1)}s`;
        this.el['rpg-boss-attack'].classList.add('danger');
      } else if (boss.state === 'recovery') {
        this.el['rpg-boss-attack'].textContent = 'Recuperándose…';
        this.el['rpg-boss-attack'].classList.remove('danger');
      } else {
        this.el['rpg-boss-attack'].textContent = '';
        this.el['rpg-boss-attack'].classList.remove('danger');
      }
    } else {
      this.el['rpg-boss-bar'].classList.add('hidden');
    }

    const skillCooling = scene.skillCd > 0;
    this.el['rpg-skill'].classList.toggle('cooling', skillCooling);
    this.el['rpg-skill'].style.setProperty('--cool', skillCooling ? `${Math.min(100, (scene.skillCd / 8) * 100)}%` : '0%');
    this.el['rpg-skill'].title = skillCooling ? `Habilidad en ${scene.skillCd.toFixed(1)} s` : `Habilidad: ${stats.weapon?.effectText || 'golpe especial'}`;
    const dashCooling = scene.dashCd > 0;
    this.el['rpg-dash'].classList.toggle('cooling', dashCooling);
    this.el['rpg-dash'].style.setProperty('--cool', dashCooling ? `${Math.min(100, (scene.dashCd / (stats.dashCd || 1.8)) * 100)}%` : '0%');
    this.el['rpg-dash'].title = dashCooling ? `Esquive en ${scene.dashCd.toFixed(1)} s` : 'Esquive con invulnerabilidad · cancela la recuperación del ataque';
    this.el['rpg-attack'].classList.toggle('cooling', scene.dead);
    this.el['rpg-heal'].title = `Poción o comida (${rpg.potions || 0} pociones)`;

    const canvas = this.el['rpg-minimap'];
    if (canvas) {
      if (canvas.width !== 368) { canvas.width = 368; canvas.height = 220; }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      scene.drawMinimap(ctx, 184, 110, false);
    }
  }

  _rpgSlotLabel(slot) {
    return { weapon: 'Arma principal', armor: 'Armadura', helmet: 'Casco', boots: 'Botas', ring: 'Anillo' }[slot] || slot;
  }

  _bossAttackName(attack) {
    return {
      slam: 'golpe sísmico', rocks: 'lluvia de rocas', charge: 'embestida', darkBurst: 'explosión oscura',
      darkRay: 'rayo oscuro', summon: 'invocación', iceWave: 'onda de hielo', scythe: 'guadaña',
      abyssHands: 'manos del abismo', teleport: 'salto abisal',
    }[attack] || attack || 'ataque';
  }

  _hotbarEntryInfo(entry) {
    if (!entry) return { icon: '', name: 'Vacío', count: 0, empty: true };
    if (entry === 'potion') {
      return { icon: 'rpg/icons/potion.png', name: 'Poción', count: Save.rpg().potions || 0, empty: false };
    }
    if (entry.startsWith('food:')) {
      const id = entry.slice(5);
      const food = (this.app.assets.manifest.food || []).find((f) => f.id === id);
      return { icon: food?.sprite || 'props/food/food-apple.png', name: food?.name || 'Comida', count: Save.itemCount(id), empty: false };
    }
    return { icon: '', name: 'Vacío', count: 0, empty: true };
  }

  _syncHotbar(scene, stats, rpg) {
    const bar = this.el['rpg-hotbar'];
    if (!bar) return;
    const entries = Save.hotbar();
    const sig = [stats.weapon?.id || '', stats.weapon?.effectText || '', rpg.potions || 0, ...entries.map((e) => {
      if (!e) return '';
      if (e === 'potion') return `p${rpg.potions || 0}`;
      return `${e}:${Save.itemCount(e.slice(5))}`;
    })].join('|');
    if (this._hotbarSig !== sig) {
      this._hotbarSig = sig;
      bar.querySelectorAll('[data-hotbar]').forEach((btn) => {
        const index = Number(btn.dataset.hotbar);
        const icon = btn.querySelector('.rpg-hotbar-icon');
        const small = btn.querySelector('small');
        if (index === 0) {
          const weapon = stats.weapon;
          icon.innerHTML = weapon ? `<img src="${cssUrl(weapon.icon)}" alt="" data-rarity="${weapon.rarity}" />` : '';
          small.textContent = weapon?.effectText ? 'Habilidad' : 'Arma';
          btn.title = weapon ? `${weapon.name} · ${weapon.effectText || 'sin habilidad especial'}` : 'Sin arma';
          btn.classList.toggle('empty', !weapon);
        } else {
          const info = this._hotbarEntryInfo(entries[index - 1]);
          icon.innerHTML = info.icon ? `<img src="${cssUrl(info.icon)}" alt="" />` : '<span class="rpg-hotbar-plus">+</span>';
          small.textContent = info.empty ? 'Vacío' : info.name;
          btn.classList.toggle('empty', info.empty);
          btn.classList.toggle('depleted', !info.empty && info.count <= 0);
          btn.title = info.empty ? 'Asigna un consumible desde la mochila (I)' : `${info.name} · ${info.count} restantes`;
          const count = btn.querySelector('.rpg-hotbar-count');
          if (count) count.remove();
          if (!info.empty && info.count > 0) {
            const badge = document.createElement('b');
            badge.className = 'rpg-hotbar-count';
            badge.textContent = info.count > 99 ? '99' : info.count;
            btn.appendChild(badge);
          }
        }
      });
    }
    bar.querySelectorAll('[data-hotbar]').forEach((btn) => {
      const index = Number(btn.dataset.hotbar);
      const cd = index === 0 ? scene.skillCd || 0 : scene.quickCds?.[index - 1] || 0;
      btn.classList.toggle('cooling', cd > 0);
      const max = index === 0 ? 8 : 1.6;
      btn.style.setProperty('--hot-cool', `${Math.min(100, (cd / max) * 100)}%`);
    });
  }

  openWorldMap(scene) {
    if (!scene || scene.key !== 'adventure') return;
    sfxRetro.ui();
    const legend = RPG_ZONES.map((z) => {
      const boss = RPG_BOSSES[z.bossId];
      return `<article class="world-zone" style="--zone-color:${z.color};--zone-accent:${z.accent}">
        <span class="world-zone-num">${z.zone}</span>
        <div><strong>${escapeHTML(z.name)}</strong><small>${escapeHTML(z.kicker)}</small>
        <p>${escapeHTML(z.description)}</p>
        <span class="world-zone-boss">☠ ${escapeHTML(boss.name)} · ${boss.hp} PV</span></div>
      </article>`;
    }).join('');
    const { body } = this.openModal({
      kicker: 'Mapa de aventura', title: 'Cinco zonas, cinco jefes', wide: true,
      sub: 'La calavera brillante marca al jefe despierto. Los puntos rojos son enemigos y el oro, cofres.',
      body: `<div class="world-map-layout">
        <div class="world-map-frame"><canvas id="world-map-canvas" width="720" height="432"></canvas></div>
        <div class="world-map-legend">${legend}</div>
      </div>`,
      actions: [{ label: '+ Invitar amigo', kind: 'secondary', onClick: () => this.openGameInviteFriends(game) }, { label: 'Cerrar', kind: 'ghost', close: true }],
    });
    const canvas = body.querySelector('#world-map-canvas');
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      scene.drawMinimap(ctx, canvas.width, canvas.height, true);
      // nombres de zona
      const sx = canvas.width / 1920;
      const sy = canvas.height / 1152;
      for (const z of RPG_ZONES) {
        const cx = (z.rect.x + z.rect.w / 2) * sx;
        const cy = (z.rect.y + z.rect.h / 2) * sy;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = '700 18px "Karla", sans-serif';
        const label = z.name;
        const wLabel = Math.max(ctx.measureText(label).width, 180) + 18;
        ctx.fillStyle = 'rgba(20,14,26,.68)';
        ctx.fillRect(Math.round(cx - wLabel / 2), Math.round(cy - 22), Math.round(wLabel), 44);
        ctx.fillStyle = '#f3e9c6';
        ctx.fillText(label, cx, cy);
        ctx.font = '13px "Karla", sans-serif';
        ctx.fillStyle = '#e6dcc4';
        ctx.fillText(`Nv. ${z.level[0]}–${z.level[1]} · ${RPG_BOSSES[z.bossId].name}`, cx, cy + 18);
        ctx.restore();
      }
    }
    this._worldMapScene = scene;
  }

  closeWorldMap() {
    if (this._worldMapScene) {
      this._worldMapScene = null;
    }
  }

  // === SECCIÓN: Paneles RPG (forja, trofeos, equipo, inventario) ===

  openForge(scene) {
    sfxRetro.ui();
    const rpg = Save.rpg();
    const stats = playerStats(rpg);
    const slotCard = (slot) => {
      const gear = RPG_GEAR[rpg.gear[slot]];
      const level = rpg.forge[slot] || 0;
      const cost = forgeCost(rpg, slot);
      const mat = MATERIALS[cost.material];
      const maxed = level >= 5;
      const can = !maxed && Save.materialCount(cost.material) >= cost.amount && Save.data.coins >= cost.coins;
      return `<article class="forge-slot" data-rarity="${gear?.rarity || 'comun'}">
        <div class="forge-slot-head">
          ${gear ? `<img src="${cssUrl(gear.icon)}" alt="" />` : ''}
          <div><strong>${escapeHTML(gear?.name || (slot === 'weapon' ? 'Sin arma' : 'Sin armadura'))}</strong>
          <span class="equip-rarity" style="color:${RPG_RARITIES[gear?.rarity || 'comun'].color}">${RPG_RARITIES[gear?.rarity || 'comun'].name}</span></div>
          <span class="forge-level">${level ? `+${level}` : '—'}</span>
        </div>
        <div class="forge-pips">${Array.from({ length: 5 }, (_, i) => `<i class="${i < level ? 'on' : ''}"></i>`).join('')}</div>
        ${maxed
          ? '<p class="forge-max">Reforzado al máximo. Reluce como una reliquia.</p>'
          : `<p class="forge-cost"><img src="${cssUrl(mat.icon)}" alt="" /> ${cost.amount} ${escapeHTML(mat.name)} · <img src="/assets/props/coin.png" alt="" /> ${cost.coins} monedas</p>
             <button class="btn ${can ? 'btn-primary' : 'btn-ghost'} btn-small" data-forge="${slot}" ${can ? '' : 'disabled'}>Reforjar a +${cost.next}</button>`}
      </article>`;
    };
    const { body } = this.openModal({
      kicker: 'Forja y yunque', title: 'Templar el acero', wide: true,
      sub: `Ataque ${stats.atk} · Defensa ${stats.def} · ${stats.maxHp} PV. Cada refuerzo añade un 10% al equipo.`,
      body: `<div class="forge-grid">${slotCard('weapon')}${slotCard('armor')}</div>
        <div class="equip-materials"><strong>Materiales en la mochila</strong><div>${Object.entries(MATERIALS).map(([id, m]) => `<span class="equip-mat">${escapeHTML(m.name)} · ${Save.materialCount(id)}</span>`).join('')}</div></div>
        <p class="shop-hint">Consigue minerales, esencias y esquirlas abisales de enemigos y cofres. Los cofres Míticos dan equipo legendario garantizado.</p>`,
      actions: [{ label: 'Cerrar', kind: 'ghost', close: true }],
    });
    body.querySelectorAll('[data-forge]').forEach((btn) => btn.addEventListener('click', () => {
      const res = Save.forgeGear(btn.dataset.forge);
      if (!res.ok) this.toast(res.error, 'bad');
      else {
        sfxRetro.level();
        this.toast(`Equipo reforzado a +${res.level}.`, 'good');
        this.refreshStats();
        this.app.scene && (this.app.scene.stats = Save.rpgStats());
        this.syncRpgHud(this.app.scene);
        this.closeModal();
        setTimeout(() => this.openForge(scene), 120);
      }
    }));
  }

  openTrophyRoom(scene) {
    sfxRetro.ui();
    const trophies = Save.rpg().trophies || {};
    const cards = Object.values(RPG_BOSSES).map((boss, i) => {
      const unlocked = !!trophies[boss.id];
      return `<article class="trophy-card ${unlocked ? 'unlocked' : 'locked'}" style="--boss-color:${boss.color};--boss-accent:${boss.accent}">
        <div class="trophy-art"><canvas data-boss="${boss.id}" width="96" height="96"></canvas>${unlocked ? '' : '<span class="trophy-lock">?</span>'}</div>
        <div class="trophy-copy">
          <span class="trophy-zone">Zona ${boss.zone} · ${unlocked ? 'Derrotado' : 'Sin derrotar'}</span>
          <strong>${escapeHTML(boss.name)}</strong>
          <p>${escapeHTML(boss.lore)}</p>
          <small>${boss.hp} PV · ${boss.dmg} daño · Cofre ${boss.chestTier}</small>
        </div>
      </article>`;
    }).join('');
    const { body } = this.openModal({
      kicker: 'Sala de Trofeos', title: 'Los cinco que cayeron', wide: true,
      sub: `${Object.values(trophies).filter(Boolean).length} de 5 estatuas desbloqueadas. Cada jefe derrotado deja su estatua en la cabaña.`,
      body: `<div class="trophy-grid">${cards}</div>`,
      actions: [{ label: 'Cerrar', kind: 'ghost', close: true }],
    });
    const manifest = this.app.assets.manifest.rpg;
    body.querySelectorAll('canvas[data-boss]').forEach((canvas) => {
      const bossId = canvas.dataset.boss;
      const def = manifest?.bosses?.find((b) => b.id === bossId);
      if (!def) return;
      const img = this.app.assets.img(def.animations.idle.sheet);
      if (!img) return;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      const meta = def.animations.idle;
      ctx.drawImage(img, 0, 0, meta.frameW, meta.frameH, 0, 0, canvas.width, canvas.height);
      if (!trophies[bossId]) {
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = 'rgba(20,14,26,.82)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
    });
  }

  openCoinFlipGame() {
    sfxRetro.ui();
    let bet = 10, msg = "Elige tu apuesta y lanza la moneda dorada.", lastCoin = "🪙";
    const { body } = this.openModal({
      kicker: "Mesa de la Taberna · Azar Real",
      title: "🪙 Cara o Cruz",
      sub: "Acierta el lado de la moneda y gana el doble (x2).",
      body: "<div></div>",
      actions: [{ label: "Salir de la mesa", kind: "ghost", close: true }],
    });
    const render = () => {
      const coins = Save.data.coins;
      const bets = new Array(0, 10, 25, 50);
      body.innerHTML = `
        <div style="text-align:center;padding:12px;background:rgba(20,14,28,0.88);border:2px solid #f2ce6b;color:#f3e9c6;margin-bottom:10px;">
          <div style="font-size:48px;line-height:1.1;">${lastCoin}</div>
          <p style="margin:6px 0 0;color:#ffe07d;font-weight:700;">${escapeHTML(msg)}</p>
          <small>Tus monedas: <b>${formatCoins(coins)}</b></small>
        </div>
        <div style="display:flex;gap:6px;justify-content:center;margin-bottom:10px;flex-wrap:wrap;">
          ${bets.map(b => `<button type="button" class="btn ${bet===b?"btn-primary":"btn-secondary"}" data-cf-bet="${b}">${b===0?"Gratis":b+" 🪙"}</button>`).join("")}
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button type="button" class="btn btn-primary" data-cf-pick="Cara" style="padding:12px;font-size:16px;">👑 CARA</button>
          <button type="button" class="btn btn-primary" data-cf-pick="Cruz" style="padding:12px;font-size:16px;">⚔️ CRUZ</button>
        </div>`;
      body.querySelectorAll("[data-cf-bet]").forEach(b => b.addEventListener("click", () => { bet = Number(b.dataset.cfBet); sfxRetro.ui(); render(); }));
      body.querySelectorAll("[data-cf-pick]").forEach(b => b.addEventListener("click", () => {
        if (bet > 0 && !Save.spend(bet)) { this.toast("No tienes suficientes monedas.", "bad"); return; }
        const pick = b.dataset.cfPick;
        const result = Math.random() < 0.5 ? "Cara" : "Cruz";
        const won = pick === result;
        lastCoin = result === "Cara" ? "👑" : "⚔️";
        if (won) {
          const prize = bet > 0 ? bet * 2 : 5;
          Save.addCoins(prize);
          sfx.win?.();
          msg = `¡Salió ${result}! Ganaste +${prize} monedas.`;
        } else {
          sfx.lose?.();
          msg = `Salió ${result}. ¡Inténtalo de nuevo!`;
        }
        Save.addStat("boardGames", 1);
        if (won) Save.addStat("wins", 1);
        this.refreshStats?.();
        render();
      }));
    };
    render();
  }

  openHighLowGame() {
    sfxRetro.ui();
    let bet = 10, msg = "Predice la suma de los 2 dados de Rufián.", diceTxt = "🎲 🎲";
    const { body } = this.openModal({
      kicker: "Mesa de Dados · Rufián",
      title: "🎲 Mayor o Menor",
      sub: "Menor (2–6) paga x2 · Mayor (8–12) paga x2 · Siete (7) paga x4.",
      body: "<div></div>",
      actions: [{ label: "Salir de la mesa", kind: "ghost", close: true }],
    });
    const render = () => {
      const coins = Save.data.coins;
      const bets = new Array(0, 10, 25, 50);
      body.innerHTML = `
        <div style="text-align:center;padding:12px;background:rgba(20,14,28,0.88);border:2px solid #f2ce6b;color:#f3e9c6;margin-bottom:10px;">
          <div style="font-size:38px;letter-spacing:6px;">${diceTxt}</div>
          <p style="margin:6px 0 0;color:#ffe07d;font-weight:700;">${escapeHTML(msg)}</p>
          <small>Tus monedas: <b>${formatCoins(coins)}</b></small>
        </div>
        <div style="display:flex;gap:6px;justify-content:center;margin-bottom:10px;flex-wrap:wrap;">
          ${bets.map(b => `<button type="button" class="btn ${bet===b?"btn-primary":"btn-secondary"}" data-hl-bet="${b}">${b===0?"Gratis":b+" 🪙"}</button>`).join("")}
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">
          <button type="button" class="btn btn-secondary" data-hl-pick="low" style="padding:10px;">⬇ Menor<br><small>(2–6 · x2)</small></button>
          <button type="button" class="btn btn-primary" data-hl-pick="seven" style="padding:10px;">★ Siete<br><small>(7 · x4)</small></button>
          <button type="button" class="btn btn-secondary" data-hl-pick="high" style="padding:10px;">⬆ Mayor<br><small>(8–12 · x2)</small></button>
        </div>`;
      body.querySelectorAll("[data-hl-bet]").forEach(b => b.addEventListener("click", () => { bet = Number(b.dataset.hlBet); sfxRetro.ui(); render(); }));
      body.querySelectorAll("[data-hl-pick]").forEach(b => b.addEventListener("click", () => {
        if (bet > 0 && !Save.spend(bet)) { this.toast("No tienes suficientes monedas.", "bad"); return; }
        const d1 = 1 + Math.floor(Math.random() * 6);
        const d2 = 1 + Math.floor(Math.random() * 6);
        const sum = d1 + d2;
        diceTxt = `[${d1}] + [${d2}] = ${sum}`;
        const pick = b.dataset.hlPick;
        const won = (pick === "low" && sum <= 6) || (pick === "seven" && sum === 7) || (pick === "high" && sum >= 8);
        if (won) {
          const mult = pick === "seven" ? 4 : 2;
          const prize = bet > 0 ? bet * mult : 5 * mult;
          Save.addCoins(prize);
          sfx.win?.();
          msg = `¡Suma ${sum}! Ganaste +${prize} monedas.`;
        } else {
          sfx.lose?.();
          msg = `Salió ${sum}. ¡Casi la aciertas!`;
        }
        Save.addStat("boardGames", 1);
        if (won) Save.addStat("wins", 1);
        this.refreshStats?.();
        render();
      }));
    };
    render();
  }

  openTalentTree(scene) {
    scene = scene || this.app?.scene;
    sfxRetro.ui();
    const { body } = this.openModal({
      kicker: `Nivel ${Save.rpg().level || 1} / 60 · Progresión RPG`,
      title: "Árbol de Niveles, Clases y Aliados",
      sub: "Elige tu clase, reparte puntos de nivel y recluta un compañero.",
      wide: true,
      body: "<div></div>",
      actions: [
        { label: "Inventario / Equipo", kind: "secondary", onClick: () => this.openEquipment(scene) },
        { label: "Cerrar", kind: "ghost", close: true },
      ],
    });
    const render = () => {
      const rpg = Save.rpg(), pts = talentPointsAvailable(rpg), curC = rpg.rpgClass || "knight", curA = rpg.companion || "none", tal = rpg.talents || {};
      let h = `<p style="margin:0 0 6px;font-weight:800;">1. Clase de Combate:</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:6px;margin-bottom:10px;">`;
      for (const c of Object.values(RPG_CLASSES)) h += `<button type="button" data-pcls="${c.id}" style="cursor:pointer;text-align:left;padding:7px;border:2px solid ${curC===c.id?"var(--gold-deep)":"var(--ink)"};background:${curC===c.id?"#fff1c7":"var(--paper-2)"};"><strong>${c.icon} ${escapeHTML(c.name)} ${curC===c.id?"✓":""}</strong><br><small>${escapeHTML(c.desc)}</small></button>`;
      h += `</div><p style="margin:0 0 6px;font-weight:800;">2. Árbol de Niveles (Puntos disponibles: <b style="color:#2e7d32;">${pts}</b>):</p><div class="shop-grid" style="margin-bottom:10px;">`;
      for (const t of RPG_TALENTS) {
        const rk = Number(tal[t.id]) || 0, unl = (rpg.level || 1) >= t.reqLevel, can = unl && pts > 0 && rk < t.max;
        h += `<div class="shop-item"><div class="shop-copy"><strong>${t.icon} ${escapeHTML(t.name)} (Nv.${rk}/${t.max})</strong><p>${escapeHTML(t.desc)} ${!unl?`<em>[Req. Nv.${t.reqLevel}]</em>`:""}</p></div><button class="btn ${can?"btn-primary":"btn-ghost"}" type="button" data-utal="${t.id}" data-max="${t.max}" ${can?"":"disabled"}>${rk>=t.max?"MAX":"+1"}</button></div>`;
      }
      h += `</div><p style="margin:0 0 6px;font-weight:800;">3. Compañero que te sigue en el RPG:</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:6px;">`;
      for (const cp of Object.values(RPG_COMPANIONS)) h += `<button type="button" data-pcmp="${cp.id}" style="cursor:pointer;text-align:left;padding:7px;border:2px solid ${curA===cp.id?"var(--gold-deep)":"var(--ink)"};background:${curA===cp.id?"#e3f6ff":"var(--paper-2)"};"><strong>${cp.icon} ${escapeHTML(cp.name)} ${curA===cp.id?"✓":""}</strong><br><small>${escapeHTML(cp.desc)}</small></button>`;
      h += `</div>`;
      body.innerHTML = h;
      body.querySelectorAll("[data-pcls]").forEach(b => b.addEventListener("click", () => {
        Save.setRpgClass(b.dataset.pcls);
        if (scene?.key === "adventure") { scene.stats = Save.rpgStats(); this.syncRpgHud?.(scene); }
        sfxRetro.ui(); render();
      }));
      body.querySelectorAll("[data-utal]").forEach(b => b.addEventListener("click", () => {
        if (Save.upgradeTalent(b.dataset.utal, Number(b.dataset.max))) {
          if (scene?.key === "adventure") { scene.stats = Save.rpgStats(); scene.hp = Math.min(scene.stats.maxHp, scene.hp + 35); this.syncRpgHud?.(scene); }
          sfxRetro.level(); render();
        }
      }));
      body.querySelectorAll("[data-pcmp]").forEach(b => b.addEventListener("click", () => {
        Save.setRpgCompanion(b.dataset.pcmp);
        if (scene?.key === "adventure") { scene.stats = Save.rpgStats(); }
        sfxRetro.ui(); render();
      }));
    };
    render();
  }

  openEquipment(scene) {
    sfxRetro.ui();
    const isAdventure = scene?.key === 'adventure';
    let filter = 'todo';
    let selected = null;
    const filters = [
      { id: 'todo', label: 'Todo' },
      { id: 'armas', label: 'Armas' },
      { id: 'armaduras', label: 'Armaduras' },
      { id: 'comida', label: 'Comida y pociones' },
      { id: 'materiales', label: 'Materiales' },
    ];
    const matchFilter = (item) => {
      if (filter === 'todo') return true;
      if (filter === 'armas') return item.kind === 'gear' && item.gear.type === 'weapon';
      if (filter === 'armaduras') return item.kind === 'gear' && ['armor', 'helmet', 'boots', 'ring'].includes(item.gear.type);
      if (filter === 'comida') return item.kind === 'food' || item.kind === 'potion';
      if (filter === 'materiales') return item.kind === 'material';
      return true;
    };
    const modRow = (label, next, current, suffix = '') => {
      const delta = next - current;
      const cls = delta > 0 ? 'up' : delta < 0 ? 'down' : 'same';
      const sign = delta > 0 ? `+${delta}` : `${delta}`;
      return `<div class="cmp-row"><span>${label}</span><b>${next > 0 ? `+${next}` : '—'}${suffix}</b><em>vs ${current > 0 ? `+${current}` : '—'}${suffix}</em><i class="${cls}">${cls === 'same' ? '=' : sign}${suffix}</i></div>`;
    };
    const render = () => {
      const rpg = Save.rpg();
      const stats = (isAdventure && scene.stats) || playerStats(rpg);
      const items = this._rpgInventoryItems();
      const filtered = items.filter(matchFilter);
      const usage = Save.bagUsage();
      const capacity = RPG_INVENTORY_SIZE;
      const slots = [];
      for (let i = 0; i < capacity; i++) slots.push(filtered[i] || null);
      const slotHTML = (slot) => {
        const id = rpg.gear[slot];
        const g = RPG_GEAR[id];
        const label = this._rpgSlotLabel(slot);
        const forge = slot === 'weapon' || slot === 'armor' ? rpg.forge[slot] : 0;
        const active = selected?.kind === 'equipped' && selected.slot === slot ? ' selected' : '';
        return `<button type="button" class="paper-slot${active}${g ? '' : ' empty'}" data-pick-kind="equipped" data-pick-slot="${slot}" data-rarity="${g?.rarity || ''}" aria-label="${label}">
          <span class="paper-slot-label">${label}</span>
          <span class="paper-slot-art">${g ? `<img src="${cssUrl(g.icon)}" alt="" />` : '<b>+</b>'}</span>
          <span class="paper-slot-name">${g ? `${escapeHTML(g.name)}${forge ? ` <em>+${forge}</em>` : ''}` : 'Vacío'}</span>
        </button>`;
      };
      const bagHTML = slots.map((item, i) => {
        if (!item) return `<span class="bag-cell empty" aria-hidden="true">${i + 1}</span>`;
        const active = selected && selected.kind === item.kind && selected.uid === item.uid && selected.id === item.id ? ' selected' : '';
        const count = item.count > 1 ? `<b class="bag-count">${item.count}</b>` : '';
        return `<button type="button" class="bag-cell${active}" data-pick-kind="${item.kind}" data-pick-uid="${item.uid || ''}" data-pick-id="${escapeHTML(item.id)}" data-rarity="${item.rarity || ''}" title="${escapeHTML(item.name)}">
          <img src="${cssUrl(item.icon)}" alt="" />${count}<span>${escapeHTML(item.name)}</span>
        </button>`;
      }).join('');
      const equipped = selected?.kind === 'equipped' ? RPG_GEAR[rpg.gear[selected.slot]] : null;
      const item = selected?.kind === 'gear'
        ? items.find((it) => it.kind === 'gear' && it.uid === selected.uid)
        : selected?.kind && selected.kind !== 'equipped'
          ? items.find((it) => it.kind === selected.kind && it.id === selected.id)
          : null;
      let detail = '<div class="item-detail-empty"><strong>Selecciona un objeto</strong><p>Toca cualquier pieza de la mochila o del muñeco para ver su tarjeta comparativa. Equipar, desequipar y vender sin salir del combate no interrumpe la aventura.</p></div>';
      if (equipped) {
        const cur = RPG_GEAR[rpg.gear[selected.slot]];
        const r = RPG_RARITIES[cur.rarity] || RPG_RARITIES.comun;
        const forge = selected.slot === 'weapon' || selected.slot === 'armor' ? rpg.forge[selected.slot] : 0;
        const attrs = [
          cur.atk ? `+${cur.atk} ATK` : '', cur.def ? `+${cur.def} DEF` : '', cur.hp ? `+${cur.hp} PV` : '',
          cur.speed ? `+${Math.round(cur.speed * 100)}% VEL` : '', cur.crit ? `+${Math.round(cur.crit * 100)}% CRIT` : '',
        ].filter(Boolean).join(' · ');
        detail = `<article class="item-card" data-rarity="${cur.rarity}">
          <div class="item-card-art"><img src="${cssUrl(cur.icon)}" alt="" /></div>
          <div class="item-card-copy">
            <div class="item-card-head"><strong>${escapeHTML(cur.name)}${forge ? ` <em>+${forge}</em>` : ''}</strong><span class="equip-rarity" style="color:${r.color}">${r.name}</span></div>
            <span class="item-tag">Equipado · ${this._rpgSlotLabel(selected.slot)}</span>
            <p>${escapeHTML(cur.blurb || '')}</p>
            <div class="cmp-grid">${attrs || '<div class="cmp-row"><span>Sin modificadores</span></div>'}</div>
            <div class="cmp-ability"><span>Habilidad especial</span><b>${cur.effectText ? `✦ ${escapeHTML(cur.effectText)}` : 'Golpe básico'}</b></div>
            <div class="item-actions">
              <button type="button" class="btn btn-primary btn-small" data-action="unequip" data-slot="${selected.slot}">Desequipar</button>
              <button type="button" class="btn btn-ghost btn-small" data-close-inv>Volver al combatir</button>
            </div>
          </div>
        </article>`;
      } else if (item && item.kind === 'gear') {
        const g = item.gear;
        const cur = RPG_GEAR[rpg.gear[g.type]] || null;
        const r = RPG_RARITIES[g.rarity] || RPG_RARITIES.comun;
        const speedPct = Math.round((g.speed || 0) * 100);
        const curSpeed = Math.round((cur?.speed || 0) * 100);
        const compare = [
          modRow('Ataque', g.atk || 0, cur?.atk || 0),
          modRow('Defensa', g.def || 0, cur?.def || 0),
          modRow('Vida', g.hp || 0, cur?.hp || 0),
          modRow('Velocidad', speedPct, curSpeed, '%'),
          modRow('Crítico', Math.round((g.crit || 0) * 100), Math.round((cur?.crit || 0) * 100), '%'),
        ].join('');
        detail = `<article class="item-card" data-rarity="${g.rarity}">
          <div class="item-card-art"><img src="${cssUrl(g.icon)}" alt="" /></div>
          <div class="item-card-copy">
            <div class="item-card-head"><strong>${escapeHTML(g.name)}</strong><span class="equip-rarity" style="color:${r.color}">${r.name}</span></div>
            <span class="item-tag">${this._rpgSlotLabel(g.type)} · en la mochila</span>
            <p>${escapeHTML(g.blurb || '')}</p>
            <div class="cmp-grid">${compare}</div>
            <div class="cmp-ability"><span>Habilidad especial</span><b>${g.effectText ? `✦ ${escapeHTML(g.effectText)}` : 'Golpe básico'}</b><em>Actual: ${cur?.effectText ? escapeHTML(cur.effectText) : 'sin habilidad'}</em></div>
            <div class="item-actions">
              <button type="button" class="btn btn-primary btn-small" data-action="equip" data-uid="${item.uid}">Equipar</button>
              <button type="button" class="btn btn-secondary btn-small" data-action="sell" data-uid="${item.uid}">Vender · ${item.value} 🪙</button>
            </div>
          </div>
        </article>`;
      } else if (item && (item.kind === 'food' || item.kind === 'potion')) {
        const entry = item.kind === 'potion' ? 'potion' : `food:${item.id}`;
        const hotbar = Save.hotbar();
        const assign = hotbar.map((e, i) => `<button type="button" class="btn ${e === entry ? 'btn-primary' : 'btn-ghost'} btn-small" data-action="assign" data-entry="${entry}" data-hotslot="${i}">Barra ${i + 2}</button>`).join('');
        detail = `<article class="item-card" data-rarity="${item.kind === 'potion' ? 'oro' : 'comun'}">
          <div class="item-card-art"><img src="${cssUrl(item.icon)}" alt="" /></div>
          <div class="item-card-copy">
            <div class="item-card-head"><strong>${escapeHTML(item.name)}</strong><span class="item-tag">x${item.count}</span></div>
            <p>${item.kind === 'potion' ? 'Bebida de recuperación rápida. Cura el 45% de tu vida máxima.' : `${item.hearts} corazones de comida. Da vida y un buff temporal a tu mascota y a ti.`}</p>
            <div class="cmp-ability"><span>Barra rápida</span><b>${hotbar.includes(entry) ? 'Ya asignado' : 'Sin asignar'}</b></div>
            <div class="item-actions wrap">${assign}
              <button type="button" class="btn btn-secondary btn-small" data-action="sell-stack" data-kind="${item.kind}" data-id="${item.id}" data-qty="1">Vender 1 · ${item.value} 🪙</button>
              <button type="button" class="btn btn-ghost btn-small" data-action="sell-stack" data-kind="${item.kind}" data-id="${item.id}" data-qty="${item.count}">Vender todo</button>
            </div>
          </div>
        </article>`;
      } else if (item && item.kind === 'material') {
        detail = `<article class="item-card" data-rarity="hierro">
          <div class="item-card-art"><img src="${cssUrl(item.icon)}" alt="" /></div>
          <div class="item-card-copy">
            <div class="item-card-head"><strong>${escapeHTML(item.name)}</strong><span class="item-tag">x${item.count}</span></div>
            <p>Material de forja y trueque. La forja de tu cabaña lo usa para reforzar armas y armaduras.</p>
            <div class="item-actions">
              <button type="button" class="btn btn-secondary btn-small" data-action="sell-stack" data-kind="material" data-id="${item.id}" data-qty="1">Vender 1 · ${item.value} 🪙</button>
              <button type="button" class="btn btn-ghost btn-small" data-action="sell-stack" data-kind="material" data-id="${item.id}" data-qty="${item.count}">Vender todo</button>
            </div>
          </div>
        </article>`;
      }
      const hotbarHTML = Save.hotbar().map((entry, i) => {
        const info = this._hotbarEntryInfo(entry);
        return `<div class="hotbar-config-slot${info.empty ? ' empty' : ''}">
          <span class="hotbar-config-key">${i + 2}</span>
          <span class="hotbar-config-icon">${info.icon ? `<img src="${cssUrl(info.icon)}" alt="" />` : '+'}</span>
          <span class="hotbar-config-name">${info.empty ? 'Vacío' : escapeHTML(info.name)}</span>
          ${info.empty ? '' : `<button type="button" data-action="clear-hotbar" data-hotslot="${i}" aria-label="Quitar">×</button>`}
        </div>`;
      }).join('');
      const tabsHTML = filters.map((f) => `<button type="button" class="inv-filter${filter === f.id ? ' active' : ''}" data-filter="${f.id}">${f.label}</button>`).join('');
      const { body } = this.openModal({
        kicker: 'Mochila de aventura', title: `${this.app.profileName()} · Equipo y mochila`,
        sub: `ATK ${stats.atk} · DEF ${stats.def} · ${stats.maxHp} PV · VEL ${Math.round((stats.speed || 1) * 100)}% · Crítico ${Math.round(stats.crit * 100)}%`,
        wide: true,
        body: `<div class="rpg-inv-layout">
          <section class="paper-doll-panel">
            <div class="panel-head"><span>EQUIPO</span><b>${RPG_GEAR_SLOTS.filter((s) => rpg.gear[s]).length}/5</b></div>
            <div class="paper-doll">${RPG_GEAR_SLOTS.map(slotHTML).join('')}</div>
            <div class="paper-doll-stats">
              <span><b>${stats.atk}</b> ATK</span><span><b>${stats.def}</b> DEF</span><span><b>${stats.maxHp}</b> PV</span>
              <span><b>${Math.round(stats.crit * 100)}%</b> CRIT</span><span><b>${Math.round((stats.speed || 1) * 100)}%</b> VEL</span>
            </div>
            <p class="shop-hint">Toca una pieza equipada para ver su tarjeta y desequiparla en cualquier momento.</p>
          </section>
          <section class="bag-panel">
            <div class="panel-head"><span>MOCHILA</span><b class="bag-counter${usage > capacity ? ' full' : ''}">${Math.min(usage, capacity)}/${capacity}</b></div>
            <div class="inv-filters">${tabsHTML}</div>
            <div class="rpg-bag-grid">${bagHTML}</div>
            ${usage > capacity ? `<p class="bag-warning">Mochila llena (${usage}/${capacity}). Vende objetos repetidos para liberar espacio.</p>` : ''}
          </section>
        </div>
        <section class="item-detail-panel">${detail}</section>
        <section class="hotbar-config">
          <div class="panel-head"><span>BARRA RÁPIDA</span><b>Teclas 1–5</b></div>
          <div class="hotbar-config-row">
            <div class="hotbar-config-slot weapon"><span class="hotbar-config-key">1</span><span class="hotbar-config-icon"><img src="${cssUrl(stats.weapon?.icon || 'rpg/icons/sword-basic.png')}" alt="" /></span><span class="hotbar-config-name">${escapeHTML(stats.weapon?.name || 'Arma')}</span></div>
            ${hotbarHTML}
          </div>
          <p class="shop-hint">La ranura 1 lanza la habilidad especial del arma. Las ranuras 2–5 usan pociones o comida al instante durante el combate.</p>
        </section>`,
        actions: [
          ...(isAdventure ? [{ label: 'Abrir mapa', kind: 'secondary', close: true, onClick: () => this.openWorldMap(scene) }] : []),
          { label: '🌳 Árbol y Clases', kind: 'secondary', onClick: () => this.openTalentTree(scene) },
        { label: 'Cerrar', kind: 'ghost', close: true },
        ],
      });
      body.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => {
        filter = b.dataset.filter;
        sfxRetro.ui();
        render();
      }));
      body.querySelectorAll('[data-pick-kind]').forEach((b) => b.addEventListener('click', () => {
        sfxRetro.ui();
        selected = {
          kind: b.dataset.pickKind,
          uid: b.dataset.pickUid || null,
          id: b.dataset.pickId || null,
          slot: b.dataset.pickSlot || null,
        };
        render();
      }));
      body.querySelectorAll('[data-action]').forEach((b) => b.addEventListener('click', () => {
        const action = b.dataset.action;
        let msg = null;
        if (action === 'equip') {
          const res = Save.equipGear(b.dataset.uid);
          if (!res.ok) msg = res.error;
          else { msg = `${res.gear.name} equipado${res.previous ? ` · ${RPG_GEAR[res.previous]?.name || 'pieza anterior'} a la mochila` : ''}.`; sfxRetro.level(); }
        } else if (action === 'unequip') {
          const res = Save.unequipGear(b.dataset.slot);
          if (!res.ok) msg = res.error;
          else { msg = `${res.gear.name} desequipado y guardado en la mochila.`; sfxRetro.ui(); }
        } else if (action === 'sell') {
          const res = Save.sellBagGear(b.dataset.uid);
          if (!res.ok) msg = res.error;
          else { msg = `${res.gear.name} vendido por ${res.coins} monedas.`; sfxRetro.coin(); selected = null; }
        } else if (action === 'sell-stack') {
          const qty = Number(b.dataset.qty) || 1;
          const kind = b.dataset.kind;
          const itemDef = this._rpgInventoryItems().find((it) => it.kind === kind && it.id === b.dataset.id);
          const price = itemDef ? itemDef.value * qty : 0;
          let res;
          if (kind === 'food') res = Save.sellFood(b.dataset.id, qty, price);
          else if (kind === 'material') res = Save.sellMaterial(b.dataset.id, qty, price);
          else res = Save.sellPotion(qty, price);
          if (!res.ok) msg = res.error;
          else { msg = `Vendidos ${res.qty} por ${res.coins} monedas.`; sfxRetro.coin(); }
          const list = this._rpgInventoryItems();
          const still = list.find((it) => it.kind === kind && it.id === b.dataset.id);
          if (!still) selected = null;
        } else if (action === 'assign') {
          Save.assignHotbar(Number(b.dataset.hotslot), b.dataset.entry);
          msg = `Asignado a la ranura rápida ${Number(b.dataset.hotslot) + 2}.`;
          sfxRetro.ui();
        } else if (action === 'clear-hotbar') {
          Save.clearHotbarSlot(Number(b.dataset.hotslot));
          msg = 'Ranura rápida vaciada.';
          sfxRetro.ui();
        }
        this._refreshAdventureEquipment(scene);
        if (msg) this.toast(msg, action.includes('sell') ? 'good' : 'info');
        render();
      }));
      body.querySelectorAll('[data-close-inv]').forEach((b) => b.addEventListener('click', () => this.closeModal()));
    };
    render();
  }

  openRpgInventory(scene) {
    return this.openEquipment(scene);
  }

  _rpgInventoryItems() {
    const items = [];
    for (const it of Save.bagGear()) {
      const g = RPG_GEAR[it.id];
      if (!g) continue;
      items.push({
        kind: 'gear', uid: it.uid, id: it.id, gear: g, name: g.name, icon: g.icon,
        rarity: g.rarity, type: g.type, count: 1, value: gearValue(g, 0.5),
      });
    }
    const foodDefs = this.app.assets.manifest.food || [];
    for (const [id, n] of Object.entries(Save.data.inventory || {})) {
      if (!n || !String(id).startsWith('food-')) continue;
      const f = foodDefs.find((x) => x.id === id);
      // Si el catálogo no conoce el id, se muestra igual para que el contador
      // de la mochila nunca esconda objetos.
      items.push({
        kind: 'food', id,
        name: f?.name || id.replace(/^food-/, '').replace(/-/g, ' '),
        icon: f?.sprite || 'rpg/icons/heart.png',
        count: n,
        hearts: f?.hearts || 0,
        value: Math.max(1, Math.round((f?.price || 10) * 0.4)),
      });
    }
    const rpg = Save.rpg();
    if ((rpg.potions || 0) > 0) {
      items.push({ kind: 'potion', id: 'potion', name: 'Poción de curación', icon: 'rpg/icons/potion.png', count: rpg.potions, value: 12 });
    }
    const matValues = { hierro: 6, oro: 12, esencia: 16, hueso: 5, hielo: 14, abisal: 30 };
    for (const [id, n] of Object.entries(rpg.materials || {})) {
      if (!n) continue;
      const m = MATERIALS[id];
      items.push({
        kind: 'material', id,
        name: m?.name || id,
        icon: m?.icon || 'rpg/icons/gem.png',
        count: n,
        value: matValues[id] || 5,
      });
    }
    return items;
  }

  _refreshAdventureEquipment(scene) {
    const stats = Save.rpgStats();
    if (scene?.key === 'adventure') {
      scene.stats = stats;
      if (scene.hp != null) scene.hp = Math.min(scene.hp, stats.maxHp);
      this.syncRpgHud(scene);
    }
    this.refreshStats();
  }

  openAdventureExit(scene) {
    sfxRetro.ui();
    this.openModal({
      kicker: 'Portal de regreso', title: '¿Volver a casa?', narrow: true,
      sub: 'El botín y los trofeos se guardan. Los enemigos volverán a levantarse.',
      body: `<p class="shop-hint">Puedes volver a la aventura desde el menú o desde el cartel de tu isla. La forja y la Sala de Trofeos te esperan en la cabaña.</p>`,
      actions: [
        { label: 'Ir a mi isla', kind: 'primary', close: true, onClick: () => this.app.exitAdventure('island') },
        { label: 'Volver al menú', kind: 'secondary', close: true, onClick: () => this.app.exitAdventure('menu') },
        { label: 'Seguir explorando', kind: 'ghost', close: true },
      ],
    });
  }

  // === SECCIÓN: Diálogos de aventura, cofres, misiones, perfil, amigos, ranking ===

  openAdventureDialog() {
    sfxRetro.ui();
    const bosses = RPG_ZONES.map((z) => `<li><b>${escapeHTML(z.name)}</b> · ${escapeHTML(z.kicker)} · ☠ ${escapeHTML(RPG_BOSSES[z.bossId].name)}</li>`).join('');
    this.openModal({
      kicker: 'Mundo de aventura', title: 'Cinco zonas, un mundo enorme', wide: true,
      sub: 'Combate en tiempo real, equipo legendario, cofres por niveles y cooperativo con tus amigos.',
      body: `<div class="adventure-split">
        <div><p class="shop-hint">Sal de la taberna con tu personaje y tu mascota. Los enemigos sueltan monedas, materiales, XP y equipo. Cada jefe guarda un cofre de nivel 2–4; el Bringer of Death garantiza un Cofre Mítico.</p>
        <ul class="adventure-zone-list">${bosses}</ul></div>
        <div class="adventure-note"><strong>Controles</strong><p>Espacio / J: combo de 3 cortes con auto-apuntado suave.</p><p>Shift / K: esquive que cancela la recuperación del ataque.</p><p>F: habilidad del arma.</p><p>Q: poción o comida · 1–5: barra rápida.</p><p>M: mapa · I: equipo, mochila de 40 y desequipar.</p></div>
      </div>`,
      actions: [
        { label: 'Aventura en solitario', kind: 'primary', close: true, onClick: () => this.app.startAdventure(false) },
        { label: 'Aventura cooperativa', kind: 'secondary', close: true, onClick: () => this.app.startAdventure(true) },
        { label: 'Cancelar', kind: 'ghost', close: true },
      ],
    });
  }

  showChestReward({ title, tier, blurb, parts, gear }) {
    if (!gear && (!parts || !parts.length)) return;
    const r = gear ? RPG_RARITIES[gear.rarity] : null;
    const icon = gear ? `<img class="chest-reward-icon" src="${cssUrl(gear.icon)}" alt="" data-rarity="${gear.rarity}" />` : `<span class="chest-reward-icon chest-reward-tier">${tier}</span>`;
    this.openModal({
      kicker: 'Cofre abierto', title, narrow: true,
      sub: blurb || 'El botín brilla entre la paja.',
      body: `<div class="chest-reward-card" data-rarity="${gear?.rarity || ''}">
        ${icon}
        <div class="chest-reward-copy">
          ${gear ? `<strong style="color:${r.color}">${escapeHTML(gear.name)}</strong><span class="equip-rarity" style="color:${r.color}">${r.name}</span><p>${escapeHTML(gear.blurb || '')}</p>` : ''}
          <ul>${(parts || []).map((p) => `<li>${escapeHTML(p)}</li>`).join('')}</ul>
        </div>
      </div>`,
      actions: [{ label: 'Guardar en la mochila', kind: 'primary', close: true }],
    });
  }

  setPrompt({ label, sub, key = this.app.isTouch ? 'TOCA' : 'E', icon = '✦', onAct }) {
    key = this.app.isTouch ? 'TOCA' : key;
    this.currentPrompt = { label, sub, key, icon, onAct };
    const isMobile = window.matchMedia?.('(pointer: coarse)').matches;
    const el = this.el['context-prompt'];
    if (!isMobile) {
      // Desktop: show center prompt
      el.classList.remove('hidden');
      el.innerHTML = `<span class="prompt-icon" aria-hidden="true">${escapeHTML(icon)}</span><span><b>${escapeHTML(label)}</b>${sub ? ` <span class="prompt-sub">${escapeHTML(sub)}</span>` : ''}</span><span class="key">${escapeHTML(key)}</span>`;
      el.onclick = () => { sfxRetro.ui(); onAct?.(); };
    } else {
      // Mobile: hide center prompt, show floating button
      el.classList.add('hidden');
      this.setContextFloatBtn({ icon, label, onAct });
    }
  }

  updatePromptSub(sub) {
    if (!this.currentPrompt) return;
    this.currentPrompt.sub = sub;
    const el = this.el['context-prompt'].querySelector('.prompt-sub');
    if (el) el.textContent = sub || '';
  }

  clearPrompt() {
    this.currentPrompt = null;
    this.el['context-prompt'].classList.add('hidden');
    this.el['context-prompt'].innerHTML = '';
    // Also hide floating button
    this.setContextFloatBtn(null);
  }

  /** Set contextual floating action button (mobile replacement for center prompt) */
  setContextFloatBtn(opts) {
    const btn = this.el['context-float-btn'];
    if (!btn) return;
    if (!opts || (!opts.icon && !opts.onAct)) {
      btn.classList.add('hidden');
      btn.classList.remove('has-notification');
      btn.onclick = null;
      return;
    }
    const { icon = '✦', label = '', onAct, showNotification = false } = opts;
    btn.textContent = icon;
    btn.title = label;
    btn.classList.remove('hidden');
    btn.classList.toggle('has-notification', showNotification);
    btn.onclick = () => { sfxRetro.ui(); onAct?.(); };
  }

  /** Show/hide new message indicator on chat button */
  setChatNotification(show) {
    const btn = this.el['chat-btn'];
    if (!btn) return;
    btn.classList.toggle('has-notification', show);
    if (show && !this.chatOpen) {
      // Add visual indicator if not already present
      if (!btn.querySelector('.chat-notif-dot')) {
        const dot = document.createElement('span');
        dot.className = 'chat-notif-dot';
        dot.style.cssText = 'position:absolute;top:-4px;right:-4px;width:12px;height:12px;border-radius:50%;background:#e05a5a;border:2px solid #140b07;animation:pulse-dot 1.5s ease-in-out infinite;';
        btn.style.position = 'relative';
        btn.appendChild(dot);
      }
    } else {
      const dot = btn.querySelector('.chat-notif-dot');
      if (dot) dot.remove();
    }
  }

  setAction({ label, icon = '✦', enabled = true }) {
    this.el['act-label'].textContent = label || 'Acción';
    this.el['act-icon'].textContent = icon;
    this.el['act-btn'].disabled = !enabled;
  }

  toggleChat(open) {
    if (!this.app.isInTavern()) return;
    this.chatOpen = open;
    const isMobile = window.matchMedia?.('(pointer: coarse)').matches;
    if (isMobile) {
      this.el['chat-bar'].classList.toggle('open', open);
      this.el['chat-bar'].classList.remove('hidden');
    } else {
      this.el['chat-bar'].classList.toggle('hidden', !open);
    }
    if (open) {
      this.app.input?.setEnabled(false);
      setTimeout(() => this.el['chat-input'].focus(), 30);
    } else {
      this.el['chat-input'].blur();
      this.app.syncInputState?.();
    }
    // Hide new message indicator when chat opens
    if (open) this.setChatNotification(false);
  }

  setChatUI(enabled) {
    this.el['chat-log'].classList.toggle('hidden', !enabled || !!this.chatHidden);
    this.el['chat-toggle-hud']?.classList.toggle('hidden', !enabled);
    this.el['chat-btn'].classList.toggle('hidden', !enabled);
    if (enabled) this.buildEmoteBar();
    this.setEmoteUI(enabled);
    if (!enabled) {
      this.el['chat-bar'].classList.add('hidden');
      this.chatOpen = false;
    }
  }

  addChatLine(name, text, system = false) {
    const log = this.el['chat-log'];
    if (!log) return;
    const line = document.createElement('div');
    line.className = `chat-line${system ? ' system' : ''}`;
    line.innerHTML = system ? escapeHTML(text) : `<b>${escapeHTML(name)}</b> ${escapeHTML(text)}`;
    log.appendChild(line);
    while (log.children.length > 3) log.firstElementChild.remove();
  }

  addChatSystem(text) { this.addChatLine('', text, true); }

  clearChat() {
    const log = this.el['chat-log'];
    if (log) log.innerHTML = '';
    const input = this.el['chat-input'];
    if (input) { input.value = ''; input.blur(); }
    this.el['chat-bar']?.classList.add('hidden');
    this.chatOpen = false;
  }

  clearInvites() {
    const layer = this.el['invite-layer'];
    if (layer) layer.innerHTML = '';
  }

  hideZoneBanner() {
    clearTimeout(this.el.zoneBannerTimer);
    this.el['zone-banner']?.classList.add('hidden');
  }

  showZoneBanner(kicker, title, sub, ms = 3200) {
    const el = this.el['zone-banner'];
    this.el['zone-banner-kicker'].textContent = kicker || '';
    this.el['zone-banner-title'].textContent = title || '';
    this.el['zone-banner-sub'].textContent = sub || '';
    el.classList.remove('hidden');
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    clearTimeout(this.el.zoneBannerTimer);
    this.el.zoneBannerTimer = setTimeout(() => el.classList.add('hidden'), ms);
  }

  copyRoomCode() {
    const code = this.el['room-code'].textContent;
    if (!code || code === '—') return;
    const done = () => {
      this.toast(`Código ${code} copiado. Compártelo con quien quieras.`, 'good');
      sfxRetro.coin();
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(code).then(done).catch(() => this._fallbackCopy(code, done));
    } else {
      this._fallbackCopy(code, done);
    }
  }

  _fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch { this.toast(`El código es ${text}`, 'info'); }
    ta.remove();
  }

  showRoomBanner(html) {
    const el = this.el['room-banner'];
    el.innerHTML = html;
    el.classList.remove('hidden');
    clearTimeout(this._roomBannerTimer);
    this._roomBannerTimer = setTimeout(() => el.classList.add('hidden'), 3500);
  }

  /* ------------------------------------------------------------------ */
  /* Toasts                                                             */
  /* ------------------------------------------------------------------ */
  // === SECCIÓN: Toasts y notificaciones ===

  toast(text, type = 'info', duration = 3400) {
    const layer = this.el['toast-layer'];
    if (!layer) return;
    const el = document.createElement('div');
    el.className = `toast ${type === 'bad' ? 'bad' : type === 'good' ? 'good' : type === 'warn' ? 'warn' : ''}`;
    const icon = type === 'bad' ? '✕' : type === 'good' ? '✓' : type === 'warn' ? '!' : '✦';
    el.innerHTML = `<span class="toast-icon">${icon}</span><span>${escapeHTML(text)}</span>`;
    layer.appendChild(el);
    while (layer.children.length > 3) layer.firstElementChild.remove();
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 240);
    }, duration);
  }

  /* ------------------------------------------------------------------ */
  /* Modales                                                            */
  /* ------------------------------------------------------------------ */
  openModal(opts = {}) {
    this.closeModal();
    this._profileCardRender = null;
    this._friendsOpen = false;
    this._friendsRender = null;
    this._rankingRender = null;
    this.modalOpen = true;
    this.app.onModalOpen?.(true);
    const layer = this.el['modal-layer'];
    layer.classList.remove('hidden');
    const widthClass = opts.wide ? 'modal-wide' : opts.narrow ? 'modal-narrow' : '';
    layer.innerHTML = `
      <div class="modal ${widthClass}" role="document">
        <button class="modal-close" type="button" aria-label="Cerrar">×</button>
        <header class="modal-head">
          <div class="modal-head-copy">
            ${opts.kicker ? `<p class="modal-kicker">${escapeHTML(opts.kicker)}</p>` : ''}
            <h2 class="modal-title" id="modal-title">${escapeHTML(opts.title || '')}</h2>
            ${opts.sub ? `<p class="modal-sub">${escapeHTML(opts.sub)}</p>` : ''}
          </div>
        </header>
        <div class="modal-body"></div>
        <footer class="modal-foot"></footer>
      </div>
    `;
    const modal = layer.querySelector('.modal');
    modal.setAttribute('aria-labelledby', 'modal-title');
    const body = modal.querySelector('.modal-body');
    if (opts.body instanceof HTMLElement) body.appendChild(opts.body);
    else if (typeof opts.body === 'string') body.innerHTML = opts.body;
    const foot = modal.querySelector('.modal-foot');
    const actions = opts.actions || [{ label: 'Cerrar', kind: 'secondary', close: true }];
    for (const a of actions) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn ${a.kind === 'primary' ? 'btn-primary' : a.kind === 'ghost' ? 'btn-ghost' : 'btn-secondary'}`;
      b.innerHTML = a.label;
      b.disabled = !!a.disabled;
      b.addEventListener('click', () => {
        sfxRetro.ui();
        if (a.onClick) a.onClick({ modal, body, foot, close: () => this.closeModal() });
        if (a.close) this.closeModal();
      });
      foot.appendChild(b);
    }
    if (!actions.length) foot.remove();
    modal.querySelector('.modal-close').addEventListener('click', () => { sfxRetro.ui(); this.closeModal(); });
    if (opts.onClose) this.modalCleanup = opts.onClose;
    setTimeout(() => {
      const focusable = modal.querySelector('input, button, [tabindex]');
      focusable?.focus({ preventScroll: true });
    }, 40);
    return { modal, body, foot, close: () => this.closeModal() };
  }

  closeModal() {
    if (!this.modalOpen) return;
    this.modalOpen = false;
    const layer = this.el['modal-layer'];
    layer.classList.add('hidden');
    layer.innerHTML = '';
    try { this.modalCleanup?.(); } catch {}
    this.modalCleanup = null;
    this.app.onModalOpen?.(false);
  }

  /* ------------------------------------------------------------------ */
  /* Tienda, mochila, mascota, jugadores                                 */
  /* ------------------------------------------------------------------ */
  // === SECCIÓN: Tienda, inventario, mascota, jugadores ===

  openFairyShop(scene) {
    const fairy = scene?.fairyNpc;
    const quotes = fairy?.quotes || ["¡Bienvenido a mi rincón mágico!"];
    let quote = quotes[Math.floor(Math.random() * quotes.length)];
    const items = [
      { id: "potion1", name: "Poción de Vida", desc: "Restaura salud al instante en combate.", price: 25, buy: () => { Save.addPotion(1); } },
      { id: "potion3", name: "Pack 3 Pociones", desc: "Ahorra monedas para explorar la caverna.", price: 65, buy: () => { Save.addPotion(3); } },
      { id: "heal", name: "Bendición del Hada", desc: "Cura toda tu vida ahora mismo.", price: 40, buy: () => { if (scene) { scene.hp = scene.stats.maxHp; this.syncRpgHud?.(scene); } } },
      { id: "xp", name: "Polvo de Estrellas (+150 XP)", desc: "Experiencia pura para subir de nivel RPG.", price: 85, buy: () => { Save.addRpgXp(150); scene && (scene.stats = Save.rpgStats()); this.syncRpgHud?.(scene); } },
      { id: "iron", name: "Lingote de Hierro (x2)", desc: "Material para reforzar equipo en la forja.", price: 50, buy: () => { Save.addMaterial("iron", 2); } },
      { id: "gold", name: "Cristal Dorado (x1)", desc: "Material raro para mejoras avanzadas.", price: 95, buy: () => { Save.addMaterial("gold", 1); } },
    ];
    const render = () => {
      const coins = Save.data.coins;
      let html = `
        <div style="display:flex;gap:12px;align-items:center;background:rgba(43,32,51,0.08);padding:10px;border:2px solid var(--ink);margin-bottom:10px;">
          <div style="width:48px;height:48px;overflow:hidden;border:2px solid var(--ink);background:#1f2838;flex-shrink:0;position:relative;">
            <img src="${cssUrl("rpg/fairy-npc.png")}" alt="Hada Lumina" style="width:192px;height:192px;max-width:none;image-rendering:pixelated;position:absolute;left:0;top:0;" />
          </div>
          <div>
            <strong style="color:var(--wine);">Hada Lumina dice:</strong>
            <p style="margin:3px 0 0;font-style:italic;">"${escapeHTML(quote)}"</p>
          </div>
        </div>
        <div class="shop-grid">`;
      for (const it of items) {
        const can = coins >= it.price;
        html += `
          <div class="shop-item">
            <div class="shop-copy">
              <strong>${escapeHTML(it.name)}</strong>
              <p>${escapeHTML(it.desc)}</p>
            </div>
            <button class="btn ${can ? "btn-primary" : "btn-ghost"}" type="button" data-fairy-buy="${it.id}" ${can ? "" : "disabled"}>${it.price} 🪙</button>
          </div>`;
      }
      html += `</div>`;
      const { body } = this.openModal({
        kicker: "Taberna · NPC",
        title: "Tienda Mágica de Lumina",
        sub: `Tienes ${formatCoins(coins)} monedas · Pociones: ${Save.rpg().potions || 0}`,
        wide: true,
        body: html,
        actions: [
          { label: "🌳 Árbol y Clases", kind: "primary", onClick: () => this.openTalentTree(scene) },
          { label: "Otra charla", kind: "secondary", onClick: () => { quote = quotes[(quotes.indexOf(quote) + 1) % quotes.length]; sfxRetro.ui(); render(); } },
          { label: "Cerrar", kind: "ghost", close: true },
        ],
      });
      body.querySelectorAll("[data-fairy-buy]").forEach((btn) => btn.addEventListener("click", () => {
        const it = items.find((x) => x.id === btn.dataset.fairyBuy);
        if (!it || !Save.spend(it.price)) return;
        it.buy();
        sfx.coin?.();
        this.refreshStats?.();
        this.toast(`¡Compraste ${it.name}!`, "good");
        render();
      }));
    };
    render();
  }

  openShop(scene) {
    const app = this.app;
    let tab = 'furniture';
    const render = () => {
      const coins = Save.data.coins;
      const shop = app.assets.manifest.shop;
      const food = app.assets.manifest.food || [];
      const upgrades = app.assets.manifest.upgrades;
      let bodyHTML = `<div class="tabs">
        <button class="tab ${tab === 'furniture' ? 'active' : ''}" data-tab="furniture" type="button">Muebles</button>
        <button class="tab ${tab === 'magic' ? 'active' : ''}" data-tab="magic" type="button">Magia</button>
        <button class="tab ${tab === 'food' ? 'active' : ''}" data-tab="food" type="button">Comida</button>
        <button class="tab ${tab === 'upgrades' ? 'active' : ''}" data-tab="upgrades" type="button">Mejoras del hogar</button>
      </div>`;
      if (tab === 'furniture' || tab === 'magic') {
        const magic = tab === 'magic';
        const list = shop.filter((item) => (item.category === 'Magia') === magic);
        bodyHTML += `<div class="shop-grid">`;
        for (const item of list) {
          const owned = Save.itemCount(item.id);
          const can = coins >= item.price;
          bodyHTML += `
            <div class="shop-item" data-item="${item.id}">
              <div class="shop-thumb"><img src="${cssUrl(item.sprite)}" alt="" loading="lazy" /></div>
              <div class="shop-copy">
                <strong>${escapeHTML(item.name)}</strong>
                <span>${escapeHTML(item.blurb || '')}</span>
                <span class="shop-price"><img src="/assets/props/coin.png" alt="" />${item.price}${owned ? ` · tienes ${owned}` : ''}</span>
              </div>
              <button class="shop-buy" type="button" data-buy="${item.id}" ${can ? '' : 'disabled'}>Comprar</button>
            </div>`;
        }
        bodyHTML += `</div><p class="shop-hint">${magic ? 'Calderos, pociones, cristales y antorchas: la decoración que hace que una taberna parezca mágica.' : 'Los muebles van a tu mochila. Ábrela y pulsa «Colocar» para ponerlos en tu isla o cabaña.'}</p>`;
      } else if (tab === 'food') {
        bodyHTML += `<div class="shop-grid">`;
        for (const item of food) {
          const owned = Save.itemCount(item.id);
          const can = coins >= item.price;
          bodyHTML += `
            <div class="shop-item food-item" data-item="${item.id}">
              <div class="shop-thumb food-thumb"><img src="${cssUrl(item.sprite)}" alt="" loading="lazy" /></div>
              <div class="shop-copy">
                <strong>${escapeHTML(item.name)} <span class="food-tag">${escapeHTML(item.category || 'Comida')}</span></strong>
                <span>${escapeHTML(item.blurb || '')}</span>
                <span class="shop-price"><img src="/assets/props/coin.png" alt="" />${item.price} · +${item.hearts || 8} ♥${owned ? ` · tienes ${owned}` : ''}</span>
              </div>
              <button class="shop-buy" type="button" data-buy-food="${item.id}" ${can ? '' : 'disabled'}>Comprar</button>
            </div>`;
        }
        bodyHTML += `</div><p class="shop-hint">Compra comida y bebida para tu mascota. Cuantos más corazones, más rápido sube de nivel. Se guarda en la mochila.</p>`;
      } else {
        bodyHTML += `<div class="upgrade-list">`;
        for (const up of upgrades) {
          const lvl = Save.upgradeLevel(up.id);
          const max = Save.upgradeMax(up.id);
          const cost = Save.upgradeCost(up.id);
          const can = coins >= cost;
          const pips = Array.from({ length: max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
          bodyHTML += `
            <div class="upgrade-row" data-upgrade="${up.id}">
              <div class="upgrade-icon"><img src="${cssUrl(up.icon)}" alt="" /></div>
              <div class="upgrade-copy">
                <strong>${escapeHTML(up.name)} <span class="pips" aria-label="Nivel ${lvl} de ${max}">${pips}</span></strong>
                <p>${escapeHTML(up.blurb || '')}</p>
                <span class="owned-tag">${lvl > 0 ? `Nivel ${lvl} · activo` : 'Aún no mejorado'}</span>
              </div>
              <div class="upgrade-action">
                ${lvl >= max ? `<span class="upgrade-max">Máximo</span>` : `<span class="shop-price"><img src="/assets/props/coin.png" alt="" />${cost}</span><button class="shop-buy" type="button" data-upgrade-buy="${up.id}" ${can ? '' : 'disabled'}>Mejorar</button>`}
              </div>
            </div>`;
        }
        bodyHTML += `</div><p class="shop-hint">Las mejoras son permanentes y se guardan en tu mochila. Cada nivel suma su efecto al anterior.</p>`;
      }
      const { body } = this.openModal({
        kicker: 'La mercader de la isla',
        title: 'Tienda de la taberna',
        sub: `Tienes ${formatCoins(coins)} monedas. Compra con cabeza y decora con el corazón.`,
        wide: true,
        body: bodyHTML,
        actions: [
          { label: 'Abrir mochila', kind: 'secondary', onClick: () => this.openInventory(scene) },
          { label: 'Cerrar', kind: 'ghost', close: true },
        ],
      });
      body.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; sfxRetro.ui(); render(); }));
      body.querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', () => {
        const item = shop.find((s) => s.id === b.dataset.buy);
        if (!item) return;
        if (!Save.spend(item.price)) { sfxRetro.notify(); this.toast('No tienes suficientes monedas.', 'bad'); return; }
        Save.addItem(item.id, 1);
        sfxRetro.coin();
        this.refreshStats();
        this.toast(`${item.name} añadido a tu mochila.`, 'good');
        render();
      }));
      body.querySelectorAll('[data-buy-food]').forEach((b) => b.addEventListener('click', () => {
        const item = food.find((f) => f.id === b.dataset.buyFood);
        if (!item) return;
        if (!Save.spend(item.price)) { sfxRetro.notify(); this.toast('No tienes suficientes monedas.', 'bad'); return; }
        Save.addItem(item.id, 1);
        sfxRetro.coin();
        this.refreshStats();
        this.toast(`${item.name} guardado en la mochila. +${item.hearts} ♥ al alimentar.`, 'good');
        render();
      }));
      body.querySelectorAll('[data-upgrade-buy]').forEach((b) => b.addEventListener('click', () => {
        const id = b.dataset.upgradeBuy;
        const res = Save.buyUpgrade(id);
        if (!res.ok) { sfxRetro.notify(); this.toast(res.error, 'bad'); return; }
        sfxRetro.level();
        this.refreshStats();
        const up = app.assets.manifest.upgrades.find((u) => u.id === id);
        this.toast(`«${up?.name}» sube a nivel ${res.level}.`, 'good');
        if (id === 'garden') scene?.rebuildPlotInteractions?.();
        render();
      }));
    };
    render();
  }

  openInventory(scene) {
    if (scene?.key === 'adventure') return this.openEquipment(scene);
    const app = this.app;
    let tab = 'items';
    const render = () => {
      const inv = Save.data.inventory;
      const shop = app.assets.manifest.shop;
      const food = app.assets.manifest.food || [];
      const upgrades = app.assets.manifest.upgrades;
      const zone = scene?.area || 'island';
      const placed = Save.placed(zone);
      let bodyHTML = `<div class="tabs">
        <button class="tab ${tab === 'items' ? 'active' : ''}" data-tab="items" type="button">Muebles</button>
        <button class="tab ${tab === 'food' ? 'active' : ''}" data-tab="food" type="button">Despensa</button>
        <button class="tab ${tab === 'upgrades' ? 'active' : ''}" data-tab="upgrades" type="button">Mejoras</button>
        <button class="tab ${tab === 'placed' ? 'active' : ''}" data-tab="placed" type="button">Colocados</button>
      </div>`;
      if (tab === 'items') {
        const keys = Object.keys(inv).filter((k) => inv[k] > 0 && shop.some((s) => s.id === k));
        bodyHTML += `<div class="inv-grid">`;
        if (!keys.length) bodyHTML += `<div class="inv-empty">Tu mochila está vacía. La mercader de la isla tiene muebles preciosos.</div>`;
        for (const id of keys) {
          const item = shop.find((s) => s.id === id) || { name: id, sprite: 'props/crate.png' };
          bodyHTML += `<div class="inv-cell"><img src="${cssUrl(item.sprite)}" alt="" /><span>${escapeHTML(item.name)}</span><b>${inv[id]}</b>${scene?.beginPlacement && (scene.area === 'island' || scene.area === 'cabin') ? `<button type="button" data-place="${id}">Colocar</button>` : ''}</div>`;
        }
        bodyHTML += `</div><p class="shop-hint">En tu isla o cabaña puedes colocar muebles desde aquí. También puedes recogerlos acercándote y usando la acción.</p>`;
      } else if (tab === 'food') {
        const keys = Object.keys(inv).filter((k) => inv[k] > 0 && food.some((f) => f.id === k));
        bodyHTML += `<div class="inv-grid food-inv-grid">`;
        if (!keys.length) bodyHTML += `<div class="inv-empty">La despensa está vacía. Compra comida y bebida en la tienda para alimentar a tu mascota.</div>`;
        for (const id of keys) {
          const item = food.find((f) => f.id === id);
          if (!item) continue;
          bodyHTML += `<div class="inv-cell food-cell"><img src="${cssUrl(item.sprite)}" alt="" /><span>${escapeHTML(item.name)}</span><b>+${item.hearts} ♥ · x${inv[id]}</b>${scene?.feedPetWith ? `<button type="button" data-eat-food="${id}">Dar de comer</button>` : ''}</div>`;
        }
        bodyHTML += `</div><p class="shop-hint">Los corazones alimentan a tu mascota y la hacen subir de nivel más rápido. También puedes darle de comer desde su ficha.</p>`;
      } else if (tab === 'upgrades') {
        bodyHTML += `<div class="upgrade-list">`;
        for (const up of upgrades) {
          const lvl = Save.upgradeLevel(up.id);
          const max = Save.upgradeMax(up.id);
          const pips = Array.from({ length: max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
          bodyHTML += `<div class="upgrade-row">
            <div class="upgrade-icon"><img src="${cssUrl(up.icon)}" alt="" /></div>
            <div class="upgrade-copy"><strong>${escapeHTML(up.name)} <span class="pips">${pips}</span></strong><p>${escapeHTML(up.blurb || '')}</p><span class="owned-tag">${lvl > 0 ? `Nivel ${lvl} · ${this._upgradeEffect(up.id, lvl)}` : 'Sin mejorar'}</span></div>
            <div class="upgrade-action"><span class="upgrade-max">${lvl}/${max}</span></div>
          </div>`;
        }
        bodyHTML += `</div><p class="shop-hint">Estas son tus mejoras permanentes. Puedes subirlas en la tienda de la isla.</p>`;
      } else {
        bodyHTML += `<p class="shop-hint">${placed.length} de ${Save.furnitureCap()} muebles colocados en ${zone === 'cabin' ? 'la cabaña' : 'la isla'}.</p><div class="player-list">`;
        if (!placed.length) bodyHTML += `<div class="inv-empty">Aún no has colocado ningún mueble aquí.</div>`;
        for (const p of placed) {
          const item = shop.find((s) => s.id === p.itemId);
          if (!item) continue;
          bodyHTML += `<div class="player-row"><img src="${cssUrl(item.sprite)}" alt="" /><div class="pcopy"><strong>${escapeHTML(item.name)}</strong><span>Colocado en tu ${zone === 'cabin' ? 'cabaña' : 'isla'}</span></div><button class="btn btn-secondary" type="button" data-pickup="${p.uid}">Recoger</button></div>`;
        }
        bodyHTML += `</div>`;
      }
      const { body } = this.openModal({
        kicker: 'Tu mochila de cuero',
        title: 'Mochila y mejoras',
        sub: `${formatCoins(Save.data.coins)} monedas · ${Save.petLevel()} niveles de mascota · ${Object.values(inv).reduce((a, b) => a + b, 0)} muebles guardados.`,
        wide: true,
        body: bodyHTML,
        actions: [
          { label: 'Ir a la tienda', kind: 'secondary', onClick: () => this.openShop(scene) },
          { label: 'Cerrar', kind: 'ghost', close: true },
        ],
      });
      body.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; sfxRetro.ui(); render(); }));
      body.querySelectorAll('[data-place]').forEach((b) => b.addEventListener('click', () => {
        scene?.beginPlacement(b.dataset.place);
        this.closeModal();
      }));
      body.querySelectorAll('[data-pickup]').forEach((b) => b.addEventListener('click', () => {
        scene?.pickupPlaced(b.dataset.pickup);
      }));
      body.querySelectorAll('[data-eat-food]').forEach((b) => b.addEventListener('click', () => {
        scene?.feedPetWith(b.dataset.eatFood);
        render();
      }));
    };
    render();
  }

  _upgradeEffect(id, lvl) {
    switch (id) {
      case 'garden': return `${4 + lvl} parcelas`;
      case 'forage': return `+${lvl * 25}% cariño`;
      case 'boots': return `+${lvl * 8}% velocidad`;
      case 'lucky': return `+${lvl * 20}% monedas al cosechar`;
      case 'room': return `${6 + lvl * 6} muebles por zona`;
      case 'chest': return `+${lvl * 15} monedas del cofre`;
      default: return '';
    }
  }

  openPetPanel(scene) {
    const petDef = this.app.assets.pet(Save.data.profile?.pet || 'cat-orange-0');
    const render = () => {
      const level = Save.petLevel();
      const xp = Save.petXp();
      const need = Save.petXpNeeded();
      const ownedFood = (this.app.assets.manifest.food || []).filter((f) => Save.itemCount(f.id) > 0);
      const foodHTML = ownedFood.length
        ? `<div class="pet-food-grid">${ownedFood.map((f) => `
            <button class="pet-food" type="button" data-feed-food="${f.id}" title="${escapeHTML(f.blurb || '')}">
              <img src="${cssUrl(f.sprite)}" alt="" />
              <span>${escapeHTML(f.name)}</span>
              <b>+${f.hearts} ♥ · x${Save.itemCount(f.id)}</b>
            </button>`).join('')}</div>`
        : `<p class="shop-hint">No llevas comida encima. La mercader de la isla vende manzanas, pan, tartas, cerveza y mucho más.</p>`;
      const bodyHTML = `
        <div class="pet-panel">
          <div class="pet-portrait-big"><img src="${cssUrl(petDef.portrait)}" alt="${escapeHTML(petDef.name)}" /></div>
          <div class="pet-stats">
            <h3>${escapeHTML(petDef.name)}</h3>
            <p>${escapeHTML(petDef.blurb || PET_BLURB[petDef.kind] || 'Tu compañía inseparable.')}</p>
            <div class="xp-track"><i style="width:${Math.min(100, (xp / need) * 100)}%"></i></div>
            <div class="xp-caption"><span>Nivel ${level}</span><span>${xp} / ${need} ♥</span></div>
            <div class="pet-actions">
              <button class="btn btn-secondary" type="button" id="pet-pat">Acariciar <span aria-hidden="true">♥</span></button>
              <button class="btn btn-primary" type="button" id="pet-feed">Dar de comer · 6 <img src="/assets/props/coin.png" alt="" style="width:11px;height:11px;vertical-align:-1px" /></button>
            </div>
          </div>
        </div>
        <h4 class="pet-food-title">Despensa de la mascota</h4>
        ${foodHTML}
        <div class="pet-note"><b>Bonus de velocidad:</b> +${Math.round((Save.petSpeedBonus() - 1) * 100)}% en la carrera. <b>Cariño:</b> +${Math.round((Save.forageMult() - 1) * 100)}% con la mochila de forraje. La comida rica da muchos más corazones.</div>
      `;
      const { modal, body } = this.openModal({
        kicker: 'Tu mascota',
        title: 'Compañía de aventuras',
        sub: 'Acaríciala con cariño o dale algo rico. Las mascotas también corren en la taberna.',
        body: bodyHTML,
        actions: [{ label: 'Cerrar', kind: 'ghost', close: true }],
      });
      body.querySelector('#pet-pat').addEventListener('click', () => { scene.petPet(); render(); });
      body.querySelector('#pet-feed').addEventListener('click', () => { scene.feedPet(); render(); });
      body.querySelectorAll('[data-feed-food]').forEach((b) => b.addEventListener('click', () => {
        scene.feedPetWith(b.dataset.feedFood);
        render();
      }));
      if (modal) this.refreshStats();
    };
    render();
  }

  openWallet() {
    const body = `<p class="credits-copy">Tienes <b>${formatCoins(Save.data.coins)} monedas</b>. Cosecha tu huerto, abre el cofre, acaricia a los animalitos del bosque y gana carreras o duelos en la taberna.</p>
      <div class="shop-hint">Las monedas se guardan en tu navegador. No se pierden al cerrar la pestaña.</div>`;
    this.openModal({ kicker: 'Bolsillo', title: 'Tus monedas', body, actions: [{ label: 'Cerrar', kind: 'ghost', close: true }] });
  }

  // === SECCIÓN: Misiones, perfil social, amigos, ranking ===

  openMissions() {
    const render = () => {
      const missions = Save.missionList();
      const claimable = missions.filter((m) => m.claimable).length;
      const done = missions.filter((m) => m.claimed).length;
      const cards = missions.map((m) => {
        const stateClass = m.claimed ? 'claimed' : m.claimable ? 'ready' : '';
        const action = m.claimed
          ? `<span class="mission-done">✓ Reclamada</span>`
          : m.claimable
            ? `<button class="btn btn-primary mission-claim" type="button" data-claim="${m.id}">Reclamar</button>`
            : `<span class="mission-progress">${m.progress} / ${m.goal}</span>`;
        return `<article class="mission-card ${stateClass}" data-mission="${m.id}">
          <div class="mission-icon"><img src="${cssUrl(m.icon)}" alt="" /></div>
          <div class="mission-copy">
            <span class="mission-tag">${escapeHTML(m.tag)}</span>
            <strong>${escapeHTML(m.name)}</strong>
            <p>${escapeHTML(m.desc)}</p>
            <div class="mission-bar" aria-label="${m.progress} de ${m.goal}"><i style="width:${m.percent}%"></i></div>
          </div>
          <div class="mission-side">
            <span class="mission-reward"><img src="/assets/props/coin.png" alt="" />${m.reward}</span>
            ${action}
          </div>
        </article>`;
      }).join('');
      const { body } = this.openModal({
        kicker: 'Tablero de la taberna',
        title: 'Misiones diarias',
        sub: claimable > 0
          ? `${claimable} recompensa${claimable === 1 ? '' : 's'} esperando. Vuelve cada día por tres encargos nuevos.`
          : `Tres encargos nuevos cada día. ${done}/3 completadas hoy.`,
        wide: true,
        body: `<div class="missions-summary">
          <span class="meta-chip"><img src="/assets/props/coin.png" alt="" /> <b>${formatCoins(Save.data.coins)}</b> monedas</span>
          <span class="missions-reset">Se renuevan a medianoche</span>
        </div>
        <div class="missions-grid">${cards}</div>
        <p class="shop-hint">Las misiones se reinician cada día y sus monedas se guardan al instante. Juega en la isla y en la taberna para completarlas todas.</p>`,
        actions: [
          { label: 'Ir a la taberna', kind: 'secondary', onClick: () => { this.closeModal(); this.app.openTavernDialog?.(); } },
          { label: 'Cerrar', kind: 'ghost', close: true },
        ],
      });
      body.querySelectorAll('[data-claim]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const res = Save.claimMission(btn.dataset.claim);
          if (!res.ok) { sfxRetro.notify(); this.toast(res.error, 'bad'); return; }
          sfxRetro.level();
          this.refreshStats();
          this.toast(`¡Misión completada! +${res.reward} monedas.`, 'good');
          render();
        });
      });
    };
    render();
  }

  /* ------------------------------------------------------------------ */
  /* Carta de perfil, amigos, ranking, barra y rockola                  */
  /* ------------------------------------------------------------------ */
  // === SECCIÓN: Carta de perfil, amigos, ranking, barra y rockola ===

  openProfileCard(base, opts = {}) {
    const app = this.app;
    if (!base) return;
    let current = { ...base };
    let bodyEl = null;
    const render = (p) => {
      current = p || current;
      const charDef = app.assets.character(current.char || 'sprout');
      const petDef = app.assets.pet(current.pet || 'cat-orange-0');
      const isMe = !current.id || current.id === Save.profileId();
      const friends = app.net?.friends || { friends: [], incoming: [], outgoing: [] };
      const relation = isMe ? 'me'
        : friends.friends.some((f) => f.id === current.id) ? 'friend'
        : friends.outgoing.some((f) => f.id === current.id) ? 'outgoing'
        : friends.incoming.some((f) => f.id === current.id) ? 'incoming' : 'none';
      const sameRoom = current.roomCode && current.roomCode === app.net?.roomCode;
      const remote = app.scene?.remotes?.get?.(current.remoteId)
        || [...(app.scene?.remotes?.values?.() || [])].find((r) => r.profileId === current.id);
      const actions = [];
      if (isMe) {
        actions.push(`<button class="btn btn-primary" type="button" data-pc-edit>Editar mi carta</button>`);
      } else {
        if (relation === 'none') actions.push(`<button class="btn btn-primary" type="button" data-pc-friend>＋ Agregar amigo</button>`);
        if (relation === 'incoming') actions.push(`<button class="btn btn-primary" type="button" data-pc-accept>✓ Aceptar amistad</button>`);
        if (relation === 'friend') actions.push(`<span class="pc-friend-tag">✓ Amigos</span>`);
        if (current.id) actions.push(`<button class="btn btn-primary" type="button" data-pc-invite>✉ Invitar a Jugar</button>`);
        if (current.roomCode && !sameRoom) actions.push(`<button class="btn btn-secondary" type="button" data-pc-join>Unirse a su sala</button>`);
        if (sameRoom && remote) actions.push(`<button class="btn btn-secondary" type="button" data-pc-duel>⚔ Invitar a duelo</button>`);
        if (relation === 'friend') actions.push(`<button class="btn btn-secondary" type="button" data-pc-gift>🎁 Visitar su isla · regalo diario</button>`);
        actions.push(`<button class="btn btn-ghost" type="button" data-pc-cake>🎂 Pastelazo</button>`);
        actions.push(`<button class="btn btn-ghost" type="button" data-pc-tomato>🍅 Tomatazo</button>`);
      }
      const html = `
        <div class="profile-card" data-profile-card>
          <div class="pc-banner">
            <span class="pc-status ${current.online ? 'online' : ''}">${current.online ? '● en línea' : isMe ? '● tú' : '○ desconectado'}</span>
            <span class="pc-title">${escapeHTML(current.title || 'Habitual de la taberna')}</span>
          </div>
          <div class="pc-main">
            <div class="pc-avatar">
              <img src="${cssUrl(charDef.portrait)}" alt="" />
              <span class="pc-pet"><img src="${cssUrl(petDef.portrait)}" alt="" /></span>
            </div>
            <div class="pc-copy">
              <h3>${escapeHTML(current.name || 'Tabernero')}${isMe ? ' <span class="you-tag">TÚ</span>' : ''}</h3>
              <p class="pc-id" data-pc-id>${escapeHTML(current.id || Save.profileId())}</p>
              <p class="pc-bio">${escapeHTML(current.bio || 'Sin bio todavía. Un tabernero de pocas palabras.')}</p>
            </div>
          </div>
          <div class="pc-stats">
            <div><span>Victorias</span><b>${Number(current.wins) || 0}</b></div>
            <div><span>Partidas</span><b>${Number(current.games) || 0}</b></div>
            <div><span>Mascota</span><b>Nv. ${Number(current.petLevel) || 1}</b></div>
            <div><span>Monedas</span><b>${formatCoins(Number(current.coins) || 0)}</b></div>
          </div>
          <div class="pc-actions">${actions.join('')}</div>
        </div>`;
      bodyEl.innerHTML = html;
      bodyEl.querySelector('[data-pc-edit]')?.addEventListener('click', () => { this.closeModal(); app.editProfile(); });
      bodyEl.querySelector('[data-pc-invite]')?.addEventListener('click', () => {
        this.openGamePickerForFriend(current);
      });
      bodyEl.querySelector('[data-pc-friend]')?.addEventListener('click', async () => {
        const res = await app.net.friendRequest(current.id);
        if (res?.ok) this.toast(res.accepted ? `¡Ahora ${current.name} es tu amigo!` : 'Solicitud enviada.', 'good');
        else this.toast(res?.error || 'No pude enviar la solicitud.', 'bad');
        if (res?.accepted) app.net.getProfile(current.id);
        render(current);
      });
      bodyEl.querySelector('[data-pc-accept]')?.addEventListener('click', async () => {
        const res = await app.net.friendRespond(current.id, true);
        this.toast(res?.ok ? '¡Amistad aceptada!' : res?.error || 'No pude aceptar.', res?.ok ? 'good' : 'bad');
        render(current);
      });
      bodyEl.querySelector('[data-pc-join]')?.addEventListener('click', () => {
        this.closeModal();
        app.net.joinRoom(current.roomCode);
      });
      bodyEl.querySelector('[data-pc-duel]')?.addEventListener('click', () => {
        if (remote) { this.closeModal(); app.invitePlayer(remote.id, 'duel'); }
        else this.toast('Toca su personaje en la taberna para retarlo.', 'info');
      });
      bodyEl.querySelector('[data-pc-gift]')?.addEventListener('click', () => {
        this.visitFriendIsland(current);
      });
      bodyEl.querySelector('[data-pc-cake]')?.addEventListener('click', () => {
        if (!remote) return this.toast('Solo puedes lanzar cosas a quien esté en tu taberna.', 'info');
        app.net.throwAt(remote.id, 'cake');
        this.toast(`Pastelazo en camino a ${current.name}.`, 'info');
      });
      bodyEl.querySelector('[data-pc-tomato]')?.addEventListener('click', () => {
        if (!remote) return this.toast('Solo puedes lanzar cosas a quien esté en tu taberna.', 'info');
        app.net.throwAt(remote.id, 'tomato');
      });
    };
    const { body } = this.openModal({
      kicker: 'Carta de la taberna',
      title: 'Perfil público',
      sub: 'Nombre, título, bio y estadísticas reales de esta taberna.',
      narrow: true,
      body: '<div class="profile-card-loading">Abriendo la carta…</div>',
      actions: (base.id && base.id !== Save.profileId())
        ? [
            { label: 'Invitar a jugar', kind: 'secondary', close: true, onClick: () => { const r = [...(this.app.scene?.remotes?.values?.() || [])].find((x) => x.profileId === current.id); if (r) this.app.ui.openPlayerActions(this.app.scene, r); } },
            { label: 'Cerrar', kind: 'ghost', close: true },
          ]
        : [{ label: 'Cerrar', kind: 'ghost', close: true }],
    });
    bodyEl = body;
    render(current);
    this._profileCardRender = render;
    if (current.id && !current.statsLoaded) {
      app.net?.getProfile?.(current.id).then((p) => { if (p && this.modalOpen) render(p); });
    }
  }

  updateProfileCard(profile) {
    if (!this.modalOpen || !this._profileCardRender || !profile) return;
    this._profileCardRender(profile);
  }

  visitFriendIsland(friend) {
    if (!friend) return;
    const app = this.app;
    const charDef = app.assets.character(friend.char || 'sprout');
    const petDef = app.assets.pet(friend.pet || 'cat-orange-0');
    this.openModal({
      kicker: 'Visita entre islas',
      title: `La isla de ${friend.name}`,
      sub: 'Solo puedes dejar un regalo diario a cada amigo.',
      body: `<div class="profile-card">
        <div class="pc-banner"><span class="pc-status ${friend.online ? 'online' : ''}">${friend.online ? '● en línea' : '○ desconectado'}</span><span class="pc-title">${escapeHTML(friend.title || 'Habitual de la taberna')}</span></div>
        <div class="pc-main">
          <div class="pc-avatar"><img src="${cssUrl(charDef.portrait)}" alt="" /><span class="pc-pet"><img src="${cssUrl(petDef.portrait)}" alt="" /></span></div>
          <div class="pc-copy"><h3>${escapeHTML(friend.name)}</h3><p class="pc-id">${escapeHTML(friend.id)}</p><p class="pc-bio">${escapeHTML(friend.bio || 'Su isla huele a pan recién hecho y a hierba mojada.')}</p></div>
        </div>
        <p class="shop-hint">Deja una bolsita de 20 monedas junto a su puerta. Se la encontrará la próxima vez que entre.</p>
      </div>`,
      actions: [
        { label: '🎁 Dejar regalo diario', kind: 'primary', onClick: async () => {
          const res = await app.net.friendGift(friend.id);
          this.toast(res?.ok ? `Dejaste 20 monedas en la isla de ${friend.name}.` : res?.error || 'No pude dejar el regalo.', res?.ok ? 'good' : 'bad');
          if (res?.ok) sfxRetro.coin();
        } },
        { label: 'Cerrar', kind: 'ghost', close: true },
      ],
    });
  }

  openFriends(tab = 'friends') {
    const app = this.app;
    let bodyEl = null;
    this._friendsTab = tab;
    this._friendsOpen = true;
    const render = () => {
      if (!this._friendsOpen) return;
      const state = app.net?.friends || { friends: [], incoming: [], outgoing: [] };
      const tabNow = this._friendsTab || 'friends';
      let bodyHTML = `<div class="tabs friends-tabs">
        <button class="tab ${tabNow === 'friends' ? 'active' : ''}" data-ftab="friends" type="button">Amigos (${state.friends.length})</button>
        <button class="tab ${tabNow === 'requests' ? 'active' : ''}" data-ftab="requests" type="button">Solicitudes (${state.incoming.length})</button>
        <button class="tab ${tabNow === 'search' ? 'active' : ''}" data-ftab="search" type="button">Buscar</button>
      </div>`;
      if (tabNow === 'friends') {
        bodyHTML += `<p class="shop-hint">Tus amigos en línea. Puedes unirte a su sala, invitarlos a un duelo o visitar su isla para dejarles un regalo diario.</p>`;
        bodyHTML += `<div class="friends-list">`;
        if (!state.friends.length) bodyHTML += `<div class="inv-empty">Aún no tienes amigos. Busca a alguien por su #TP-XXXX y envía una solicitud.</div>`;
        for (const f of state.friends) {
          bodyHTML += `<div class="friend-row">
            <img src="${cssUrl(app.assets.character(f.char).portrait)}" alt="" />
            <div class="friend-copy"><strong>${escapeHTML(f.name)} <span class="friend-id">${escapeHTML(f.id)}</span></strong><span>${escapeHTML(f.title || '')} · ${f.online ? '<b class="online-dot">● en línea</b>' : 'desconectado'}${f.roomCode ? ` · sala ${escapeHTML(f.roomCode)}` : ''}</span></div>
            <div class="friend-actions">
              ${f.online ? `<button class="btn btn-primary btn-small" type="button" data-finvite="${escapeHTML(f.id)}">✉ Invitar a Jugar</button>` : ''}
              ${f.online && f.roomCode && f.roomCode !== app.net?.roomCode ? `<button class="btn btn-secondary btn-small" type="button" data-fjoin="${escapeHTML(f.id)}">Unirse</button>` : ''}
              ${f.online && f.roomCode && f.roomCode === app.net?.roomCode ? `<button class="btn btn-primary btn-small" type="button" data-fduel="${escapeHTML(f.id)}">Invitar</button>` : ''}
              <button class="btn btn-ghost btn-small" type="button" data-fgift="${escapeHTML(f.id)}">🎁 Isla</button>
              <button class="btn btn-ghost btn-small" type="button" data-fprofile="${escapeHTML(f.id)}">Carta</button>
            </div>
          </div>`;
        }
        bodyHTML += `</div>`;
      } else if (tabNow === 'requests') {
        bodyHTML += `<div class="friends-list">`;
        if (!state.incoming.length) bodyHTML += `<div class="inv-empty">No tienes solicitudes pendientes.</div>`;
        for (const f of state.incoming) {
          bodyHTML += `<div class="friend-row">
            <img src="${cssUrl(app.assets.character(f.char).portrait)}" alt="" />
            <div class="friend-copy"><strong>${escapeHTML(f.name)} <span class="friend-id">${escapeHTML(f.id)}</span></strong><span>quiere ser tu amigo</span></div>
            <div class="friend-actions">
              <button class="btn btn-primary btn-small" type="button" data-faccept="${escapeHTML(f.id)}">Aceptar</button>
              <button class="btn btn-ghost btn-small" type="button" data-freject="${escapeHTML(f.id)}">Rechazar</button>
            </div>
          </div>`;
        }
        if (state.outgoing.length) {
          bodyHTML += `<p class="shop-hint">Solicitudes enviadas</p>`;
          for (const f of state.outgoing) {
            bodyHTML += `<div class="friend-row muted"><img src="${cssUrl(app.assets.character(f.char).portrait)}" alt="" /><div class="friend-copy"><strong>${escapeHTML(f.name)} <span class="friend-id">${escapeHTML(f.id)}</span></strong><span>esperando respuesta…</span></div></div>`;
          }
        }
        bodyHTML += `</div>`;
      } else {
        bodyHTML += `<form class="friend-search" data-fsearch-form>
          <input class="join-input" data-fsearch-input maxlength="12" placeholder="#TP-XXXX o nombre" autocomplete="off" />
          <button class="btn btn-primary" type="submit">Buscar</button>
        </form>
        <div class="friends-list" data-fsearch-results><div class="inv-empty">Escribe el #TP de tu amigo o su nombre.</div></div>`;
      }
      bodyEl.innerHTML = bodyHTML;
      bodyEl.querySelectorAll('[data-ftab]').forEach((b) => b.addEventListener('click', () => { this._friendsTab = b.dataset.ftab; render(); }));
      bodyEl.querySelectorAll('[data-fjoin]').forEach((b) => b.addEventListener('click', () => { this.closeModal(); app.net.joinRoom(app.net.friends.friends.find((f) => f.id === b.dataset.fjoin)?.roomCode); }));
      bodyEl.querySelectorAll('[data-finvite]').forEach((b) => b.addEventListener('click', () => {
        const f = app.net.friends.friends.find((x) => x.id === b.dataset.finvite);
        if (f) this.openGamePickerForFriend(f);
      }));
      bodyEl.querySelectorAll('[data-fduel]').forEach((b) => b.addEventListener('click', () => {
        const f = app.net.friends.friends.find((x) => x.id === b.dataset.fduel);
        const remote = [...(app.scene?.remotes?.values?.() || [])].find((r) => r.profileId === f?.id);
        if (remote) { this.closeModal(); app.invitePlayer(remote.id, 'duel'); }
        else this.toast('Ese amigo no está en tu sala ahora mismo.', 'info');
      }));
      bodyEl.querySelectorAll('[data-fgift]').forEach((b) => b.addEventListener('click', () => {
        const f = app.net.friends.friends.find((x) => x.id === b.dataset.fgift);
        if (f) this.visitFriendIsland(f);
      }));
      bodyEl.querySelectorAll('[data-fprofile]').forEach((b) => b.addEventListener('click', () => {
        const f = app.net.friends.friends.find((x) => x.id === b.dataset.fprofile);
        if (f) this.openProfileCard(f);
      }));
      bodyEl.querySelectorAll('[data-faccept]').forEach((b) => b.addEventListener('click', async () => {
        const res = await app.net.friendRespond(b.dataset.faccept, true);
        this.toast(res?.ok ? '¡Amistad aceptada!' : res?.error || 'No pude aceptar.', res?.ok ? 'good' : 'bad');
        render();
      }));
      bodyEl.querySelectorAll('[data-freject]').forEach((b) => b.addEventListener('click', async () => {
        await app.net.friendRespond(b.dataset.freject, false);
        this.toast('Solicitud rechazada.', 'info');
        render();
      }));
      const form = bodyEl.querySelector('[data-fsearch-form]');
      form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = form.querySelector('[data-fsearch-input]');
        const q = input.value.trim();
        if (!q) return;
        const res = await app.net.friendSearch(q);
        const results = res?.results || [];
        const box = bodyEl.querySelector('[data-fsearch-results]');
        if (!box) return;
        if (!results.length) { box.innerHTML = `<div class="inv-empty">No encontré a nadie con «${escapeHTML(q)}».</div>`; return; }
        box.innerHTML = results.map((f) => `<div class="friend-row">
          <img src="${cssUrl(app.assets.character(f.char).portrait)}" alt="" />
          <div class="friend-copy"><strong>${escapeHTML(f.name)} <span class="friend-id">${escapeHTML(f.id)}</span></strong><span>${escapeHTML(f.title || '')} · ${f.online ? 'en línea' : 'desconectado'}</span></div>
          <div class="friend-actions">${f.relation === 'friend' ? '<span class="pc-friend-tag">✓ Amigos</span>' : f.relation === 'outgoing' ? '<span class="shop-hint">Enviada</span>' : f.relation === 'incoming' ? `<button class="btn btn-primary btn-small" type="button" data-faccept="${escapeHTML(f.id)}">Aceptar</button>` : `<button class="btn btn-primary btn-small" type="button" data-freq="${escapeHTML(f.id)}">Agregar</button>`}</div>
        </div>`).join('');
        box.querySelectorAll('[data-freq]').forEach((b) => b.addEventListener('click', async () => {
          const r = await app.net.friendRequest(b.dataset.freq);
          this.toast(r?.ok ? (r.accepted ? '¡Ahora sois amigos!' : 'Solicitud enviada.') : r?.error || 'No pude enviar la solicitud.', r?.ok ? 'good' : 'bad');
          render();
        }));
        box.querySelectorAll('[data-faccept]').forEach((b) => b.addEventListener('click', async () => {
          const r = await app.net.friendRespond(b.dataset.faccept, true);
          this.toast(r?.ok ? '¡Amistad aceptada!' : r?.error || 'No pude aceptar.', r?.ok ? 'good' : 'bad');
          render();
        }));
      });
    };
    const { body } = this.openModal({
      kicker: 'Vida social',
      title: 'Amigos de la taberna',
      sub: `Tu ID es ${Save.profileId()}. Compártelo para que te encuentren.`,
      wide: true,
      body: '<div class="friends-loading">Buscando amigos…</div>',
      actions: [{ label: 'Cerrar', kind: 'ghost', close: true }],
      onClose: () => { this._friendsOpen = false; },
    });
    bodyEl = body;
    this._friendsRender = render;
    this._friendsOpen = true;
    render();
    app.net?.getRanking?.();
  }

  renderFriends() {
    if (this._friendsOpen && this._friendsRender) this._friendsRender();
  }

  refreshFriendsBadge() {
    const badge = this.el['friends-badge'];
    if (!badge) return;
    const n = this.app.net?.friends?.incoming?.length || 0;
    badge.textContent = n;
    badge.classList.toggle('hidden', n <= 0);
  }

  openRanking() {
    const app = this.app;
    let bodyEl = null;
    const render = (data) => {
      if (!bodyEl) return;
      const top = data?.top || [];
      const rows = top.map((p) => `
        <button class="rank-row ${p.id === Save.profileId() ? 'me' : ''}" type="button" data-rank-profile="${escapeHTML(p.id)}">
          <span class="rank-pos">${p.position}</span>
          <img src="${cssUrl(app.assets.character(p.char).portrait)}" alt="" />
          <span class="rank-copy"><strong>${escapeHTML(p.name)}</strong><small>${escapeHTML(p.title || '')}</small></span>
          <span class="rank-stats"><b>${p.wins}</b> victorias<span>${p.games} partidas</span></span>
        </button>`).join('');
      bodyEl.innerHTML = `
        <div class="ranking-board">
          <div class="ranking-head"><span>#</span><span>Tabernero</span><span>Victorias</span></div>
          ${rows || '<div class="inv-empty">Aún no hay campeones. ¡Gana una partida para estrenar el tablón!</div>'}
        </div>
        <p class="shop-hint">${data?.myPosition ? `Estás en el puesto ${data.myPosition} de ${data.total}.` : 'Juega una partida para entrar en el ranking.'} Toca a cualquiera para ver su carta.</p>`;
      bodyEl.querySelectorAll('[data-rank-profile]').forEach((b) => b.addEventListener('click', () => {
        const row = top.find((x) => x.id === b.dataset.rankProfile);
        const cached = app.net?.profileCache?.get(b.dataset.rankProfile);
        this.openProfileCard(cached || row);
      }));
    };
    const { body } = this.openModal({
      kicker: 'Tablón de la taberna',
      title: 'Ranking Global · Top 10',
      sub: 'Victorias reales de todos los taberneros que han jugado en vivo.',
      wide: true,
      body: '<div class="friends-loading">Consultando el tablón…</div>',
      actions: [{ label: 'Cerrar', kind: 'ghost', close: true }],
    });
    bodyEl = body;
    this._rankingRender = render;
    app.net.getRanking().then((data) => render(data));
  }

  renderRanking(data) {
    if (this._rankingRender) this._rankingRender(data);
  }

  openBarMenu(scene) {
    const app = this.app;
    const render = () => {
      const bodyHTML = `<p class="shop-hint">Rufián invita la casa. Cada bocado activa un poder visible para toda la taberna durante 20–45 segundos.</p>
        <div class="bar-grid">
          ${BAR_MENU.map((item) => {
            const def = BUFF_DEFS[item.buff];
            const active = Save.activeBuff()?.id === item.buff;
            return `<button class="bar-item ${active ? 'active' : ''}" type="button" data-bar="${item.id}">
              <span class="bar-icon" style="color:${def.color}">${def.icon}</span>
              <span class="bar-copy"><strong>${escapeHTML(item.name)}</strong><small>${escapeHTML(item.blurb)}</small><em>${def.label} · ${def.duration}s</em></span>
            </button>`;
          }).join('')}
        </div>`;
      const { body } = this.openModal({
        kicker: 'La barra de Rufián',
        title: 'Comida con poderes',
        sub: 'Los efectos se comparten con todos los jugadores de la taberna.',
        wide: true,
        body: bodyHTML,
        actions: [{ label: 'Cerrar', kind: 'ghost', close: true }],
      });
      body.querySelectorAll('[data-bar]').forEach((b) => b.addEventListener('click', () => {
        const item = BAR_MENU.find((x) => x.id === b.dataset.bar);
        if (!item) return;
        app.useBuff(item.buff, item.name);
        const sc = app.scene;
        if (sc?.particles) {
          sc.particles.confetti(sc.player.x, sc.player.y - 18, 18);
          sc.particles.sparkle(sc.player.x, sc.player.y - 24, BUFF_DEFS[item.buff].color, 14);
        }
        sfx.feed();
        this.closeModal();
      }));
    };
    render();
  }

  openJukebox() {
    const app = this.app;
    const render = () => {
      const current = app.net?.room?.jukebox || 'tavern';
      const bodyHTML = `<div class="bar-grid jukebox-grid">
        ${JUKEBOX_TRACKS.map((t) => `<button class="bar-item ${t.id === current ? 'active' : ''}" type="button" data-track="${t.id}">
          <span class="bar-icon">${t.id === current ? '▶' : '♫'}</span>
          <span class="bar-copy"><strong>${escapeHTML(t.name)}</strong><small>${escapeHTML(t.blurb)}</small><em>${t.id === current ? 'Sonando ahora' : 'Poner en la rockola'}</em></span>
        </button>`).join('')}
      </div>`;
      const { body } = this.openModal({
        kicker: 'Rockola de la taberna',
        title: 'Música para todos',
        sub: 'La canción cambia para toda la sala al instante.',
        body: bodyHTML,
        actions: [{ label: 'Cerrar', kind: 'ghost', close: true }],
      });
      body.querySelectorAll('[data-track]').forEach((b) => b.addEventListener('click', () => {
        app.net.setJukebox(b.dataset.track);
        sfxRetro.notify();
        this.closeModal();
      }));
    };
    render();
  }

  jukeboxName(id) {
    return JUKEBOX_TRACKS.find((t) => t.id === id)?.name || 'Taberna de pueblo';
  }

  showPublicWaiting(code) {
    if (this.app.net?.joined) return;
    this.openModal({
      kicker: 'Matchmaking',
      title: 'Buscando una mesa pública',
      sub: 'La taberna pública siempre tiene las puertas abiertas.',
      narrow: true,
      body: `<div style="text-align:center">
        <p style="font-family:var(--display);font-size:52px;letter-spacing:0.2em;margin:6px 0 2px;color:var(--wine)">${escapeHTML(code || '···')}</p>
        <p class="shop-hint" style="justify-content:center">Sala pública ${escapeHTML(code || '')}. Entrarás en cuanto el servidor confirme.</p>
      </div>`,
      actions: [{ label: 'Entrar', kind: 'primary', onClick: () => this.closeModal() }],
    });
  }

  setOwnProfile(profile) {
    if (!profile) return;
    this._ownProfile = profile;
    if (this.el['profile-name']) this.el['profile-name'].textContent = profile.name || 'Tabernero';
  }

  openPlayers(scene) {
    const app = this.app;
    if (!scene || scene.key !== 'tavern') {
      this.toast('Los jugadores solo se reúnen en la taberna.', 'info');
      return;
    }
    const render = () => {
      const me = Save.data.profile?.name || 'Tú';
      let html = `<p class="shop-hint">Toca a cualquiera para invitarlo a un duelo o a una carrera. Sala <b>${escapeHTML(scene.room?.code || '—')}</b>.</p><div class="player-list">`;
      html += `<div class="player-row"><img src="${cssUrl(app.assets.character(Save.data.profile?.char).portrait)}" alt="" /><div class="pcopy"><strong>${escapeHTML(me)} <span class="you-tag">TÚ</span></strong><span>${escapeHTML(app.assets.pet(Save.data.profile?.pet).name)} · Nivel ${Save.petLevel()}</span></div></div>`;
      for (const r of scene.remotes.values()) {
        html += `<div class="player-row"><img src="${cssUrl(app.assets.character(r.char).portrait)}" alt="" /><div class="pcopy"><strong>${escapeHTML(r.name)} ${scene.room?.hostId === r.id ? '<span class="host-star">✦ anfitrión</span>' : ''}</strong><span>${escapeHTML(app.assets.pet(r.petId).name)} · Nivel ${r.petLevel}</span></div><button class="btn btn-secondary" type="button" data-card="${r.id}">Carta</button><button class="btn btn-secondary" type="button" data-duel="${r.id}">Duelo</button><button class="btn btn-primary" type="button" data-race="${r.id}">Carrera</button></div>`;
      }
      html += `</div>`;
      if (!scene.remotes.size) html += `<div class="shop-hint">Aún no hay nadie más. Comparte el código de 4 letras para que entren.</div>`;
      const { body } = this.openModal({
        kicker: `Sala ${scene.room?.code || '—'}`,
        title: 'Gente de la taberna',
        sub: 'Invita a un duelo de reflejos o a una carrera de mascotas.',
        body: html,
        actions: [{ label: 'Cerrar', kind: 'ghost', close: true }],
      });
      body.querySelectorAll('[data-duel]').forEach((b) => b.addEventListener('click', () => {
        this.app.invitePlayer(b.dataset.duel, 'duel');
      }));
      body.querySelectorAll('[data-race]').forEach((b) => b.addEventListener('click', () => {
        this.app.invitePlayer(b.dataset.race, 'race');
      }));
      body.querySelectorAll('[data-card]').forEach((b) => b.addEventListener('click', () => {
        const r = scene.remotes.get(b.dataset.card);
        if (r) this.openProfileCard({ id: r.profileId, name: r.name, char: r.char, pet: r.petId, petLevel: r.petLevel, remoteId: r.id, online: true });
      }));
    };
    render();
  }

  openPlayerActions(scene, remote) {
    const app = this.app;
    const body = `
      <div class="pet-panel" style="grid-template-columns:96px 1fr">
        <div class="pet-portrait-big" style="width:96px;height:96px"><img src="${cssUrl(app.assets.character(remote.char).portrait)}" alt="" style="width:84px;height:84px" /></div>
        <div class="pet-stats"><h3>${escapeHTML(remote.name)}</h3><p>Va acompañado de ${escapeHTML(app.assets.pet(remote.petId).name)} (nivel ${remote.petLevel}). ¿A qué jugamos?</p></div>
      </div>`;
    this.openModal({
      kicker: 'Encuentro en la taberna',
      title: 'Invitar a jugar',
      body,
      actions: [
        { label: '🪪 Ver su carta', kind: 'secondary', onClick: () => { this.closeModal(); this.openProfileCard({ id: remote.profileId, name: remote.name, char: remote.char, pet: remote.petId, petLevel: remote.petLevel, remoteId: remote.id, online: true }); } },
        { label: '⚔ Duelo de reflejos', kind: 'primary', onClick: () => { this.closeModal(); app.invitePlayer(remote.id, 'duel'); } },
        { label: '➜ Carrera de mascotas', kind: 'secondary', onClick: () => { this.closeModal(); app.invitePlayer(remote.id, 'race'); } },
        { label: '🎂 Pastelazo', kind: 'ghost', onClick: () => { this.closeModal(); app.net.throwAt(remote.id, 'cake'); } },
        { label: 'Cerrar', kind: 'ghost', close: true },
      ],
    });
  }

  tableState(game) {
    return this.app.net?.room?.tables?.[game] || { game, phase: 'idle', players: [], count: 0, max: TABLE_UI[game]?.max || 8, min: TABLE_UI[game]?.min || 2, free: TABLE_UI[game]?.max || 8 };
  }

  openTableMenu(scene) {
    const duel = this.tableState('duel');
    const c4 = this.tableState('connect4');
    this.openModal({
      kicker: 'Mesa de cartas',
      title: '¿A qué jugamos?',
      sub: 'Cada mesa tiene su propia sala compartida. Todos los jugadores de la taberna pueden sentarse.',
      body: `<div class="room-lobby">
        <button class="room-choice" type="button" data-table-duel><img src="/assets/props/table-cards.png" alt="" /><div><strong>Duelo de Reflejos</strong><span>2 jugadores · ${duel.count}/${duel.max} asientos · pulsa cuando suene la señal.</span></div><em>⚔</em></button>
        <button class="room-choice" type="button" data-table-c4><img src="/assets/props/table.png" alt="" /><div><strong>Conecta 4 Rápido</strong><span>2 jugadores · ${c4.count}/${c4.max} asientos · turnos de 20 segundos.</span></div><em>●</em></button>
      </div>`,
      actions: [{ label: 'Cerrar', kind: 'ghost', close: true }],
    });
    document.querySelector('[data-table-duel]')?.addEventListener('click', () => { sfxRetro.ui(); this.openTableLobby(scene, 'duel'); });
    document.querySelector('[data-table-c4]')?.addEventListener('click', () => { sfxRetro.ui(); this.openTableLobby(scene, 'connect4'); });
  }

  openBoardLobby(scene, game) {
    this.openTableLobby(scene, game);
  }

  openDuelPicker(scene) {
    this.openTableLobby(scene, 'duel');
  }

  openRaceLobby(scene) {
    this.openTableLobby(scene, 'race');
  }

  openTableLobby(scene, game) {
    const app = this.app;
    const meta = TABLE_UI[game];
    if (!meta) return;
    const isBoard = ['connect4', 'rps', 'blackjack', 'impostor', 'liarsDice', 'pixelDrawing', 'barrelRain'].includes(game);
    if (!this._tableBets) this._tableBets = {};
    const bet = this._tableBets[game] ?? 0;
    let bodyEl = null;
    let lastKey = '';
    const render = (force = false) => {
      if (!bodyEl) return;
      const state = this.tableState(game);
      const myId = app.net?.youId;
      const seated = (state.players || []).some((p) => p.id === myId);
      const me = (state.players || []).find((p) => p.id === myId);
      const isHost = state.hostId === myId;
      const phase = state.phase || 'idle';
      const active = !['idle', 'lobby', 'finished'].includes(phase) && (state.players?.length || 0) > 0;
      const count = state.count ?? state.players?.length ?? 0;
      const max = state.max || meta.max;
      const min = state.min || meta.min;
      const canJoin = !seated && !active && count < max;
      const players = state.players || [];
      const rows = players.length
        ? players.map((p) => `<div class="board-player ${p.id === state.hostId ? 'host' : ''} ${p.ready ? 'ready' : ''}">
            <img src="${cssUrl(app.assets.character(p.char || 'sprout').portrait)}" alt="" />
            <div><strong>${escapeHTML(p.name || 'Jugador')}${p.id === myId ? ' (tú)' : ''}${p.bot ? ' <span class="bot-tag">BOT</span>' : ''}</strong>
            <span>${p.bot ? 'rival de la casa' : p.id === state.hostId ? 'anfitrión' : 'sentado'} · ${p.ready ? 'listo' : 'esperando'}</span></div>
          </div>`).join('')
        : `<div class="inv-empty">Todavía no hay nadie sentado. ¡Sé el primero en ocupar un asiento!</div>`;
      const key = JSON.stringify({
        phase, host: state.hostId, myId, bet, count,
        players: players.map((p) => `${p.id}:${p.ready ? 1 : 0}:${p.bot ? 1 : 0}:${p.name}`),
      });
      if (!force && key === lastKey) return;
      lastKey = key;
      const phaseLabel = phase === 'idle' ? 'Mesa libre'
        : phase === 'lobby' ? 'Sala de espera abierta'
        : phase === 'finished' ? 'Partida terminada' : 'Partida en curso';
      const controls = [];
      if (canJoin) controls.push(`<button class="btn btn-primary" type="button" data-tl-join>Unirme a la mesa</button>`);
      if (seated && (phase === 'lobby' || phase === 'idle')) {
        controls.push(`<button class="btn ${me?.ready ? 'btn-secondary' : 'btn-primary'}" type="button" data-tl-ready>${me?.ready ? 'Cancelar listo' : 'Estoy Listo'}</button>`);
        controls.push(`<button class="btn btn-secondary" type="button" data-tl-invite>✉ Invitar Amigo</button>`);
      }
      if (isHost && seated && phase === 'lobby' && count >= min) {
        controls.push(`<button class="btn btn-primary" type="button" data-tl-start>Iniciar Partida</button>`);
      }
      if (phase === 'lobby' || phase === 'idle') {
        controls.push(`<button class="btn btn-secondary" type="button" data-tl-bot>Jugar contra Bot</button>`);
      }
      if (phase === 'finished' && seated) {
        controls.push(`<button class="btn btn-primary" type="button" data-tl-restart>🔄 Jugar de Nuevo</button>`);
        controls.push(`<button class="btn btn-secondary" type="button" data-tl-invite>✉ Invitar Amigo</button>`);
      }
      if (seated) controls.push(`<button class="btn btn-ghost" type="button" data-tl-leave>Salir de la mesa</button>`);
      const betHTML = isBoard ? `<div class="bet-row">
        ${[0, 10, 20, 50].map((n) => `<button class="bet-chip ${bet === n ? 'active' : ''}" type="button" data-tl-bet="${n}" ${seated || active ? 'disabled' : ''}>${n === 0 ? 'Sin apuesta' : `${n} monedas`}</button>`).join('')}
      </div>` : '';
      bodyEl.innerHTML = `
        <div class="board-lobby table-lobby">
          <div class="table-seat-head">
            <span class="table-seat-count"><b>${count}/${max}</b> asientos ocupados</span>
            <span class="table-seat-free">${Math.max(0, max - count)} libres</span>
            <span class="table-seat-phase">${phaseLabel}</span>
          </div>
          <div class="board-players">${rows}</div>
          <p class="shop-hint">${escapeHTML(meta.hint)} Sala <b>${escapeHTML(app.net?.roomCode || '—')}</b>.</p>
          ${betHTML}
          <div class="mg-actions table-lobby-actions">${controls.join('')}</div>
          <p class="mg-footer-note">La partida solo empieza cuando el anfitrión pulsa «Iniciar Partida» o cuando todos pulsan «Listo». «Jugar contra Bot» es siempre una opción manual.</p>
        </div>`;
      bodyEl.querySelector('[data-tl-join]')?.addEventListener('click', () => {
        sfxRetro.ui();
        if (game === 'race') app.joinRaceLobby();
        else if (game === 'duel') app.net.duelQueue();
        else app.joinBoard(game, this._tableBets[game] ?? 0);
      });
      bodyEl.querySelector('[data-tl-ready]')?.addEventListener('click', () => {
        sfxRetro.ui();
        if (game === 'race') app.net.raceReady(!me?.ready);
        else if (game === 'duel') app.net.duelReady(!me?.ready);
        else app.net.boardReady(!me?.ready);
      });
      bodyEl.querySelector('[data-tl-start]')?.addEventListener('click', () => {
        sfx.go();
        if (game === 'race') app.net.raceStart();
        else if (game === 'duel') app.net.duelStart();
        else app.net.boardStart(game);
      });
      bodyEl.querySelector('[data-tl-bot]')?.addEventListener('click', () => {
        sfxRetro.ui();
        if (game === 'race') {
          if (!seated) app.net.raceJoin(false);
          setTimeout(() => app.net.raceBot(), 350);
        } else if (game === 'duel') {
          app.net.duelBot();
        } else if (!seated) {
          app.joinBoard(game, this._tableBets[game] ?? 0);
          setTimeout(() => app.net.boardBot(game), 550);
        } else {
          app.net.boardBot(game);
        }
      });
      bodyEl.querySelector('[data-tl-invite]')?.addEventListener('click', () => {
        this.openGameInviteFriends(game);
      });
      bodyEl.querySelector('[data-tl-restart]')?.addEventListener('click', () => {
        sfx.go();
        app.net.boardRestart(game);
      });
      bodyEl.querySelector('[data-tl-leave]')?.addEventListener('click', () => {
        sfxRetro.ui();
        if (game === 'race') app.net.raceLeave();
        else if (game === 'duel') app.net.duelUnqueue();
        else app.net.boardLeave();
      });
      bodyEl.querySelectorAll('[data-tl-bet]').forEach((b) => b.addEventListener('click', () => {
        this._tableBets[game] = Number(b.dataset.tlBet);
        sfxRetro.ui();
        render(true);
      }));
    };
    const { body } = this.openModal({
      kicker: 'Sala de mesa compartida',
      title: meta.name,
      sub: 'Todos los jugadores de la sala ven esta mesa y pueden unirse. Los asientos se actualizan en vivo.',
      wide: true,
      body: '<div class="friends-loading">Abriendo la mesa…</div>',
      actions: [{ label: 'Cerrar', kind: 'ghost', close: true }],
      onClose: () => { if (this._tableLobbyRender === render) this._tableLobbyRender = null; },
    });
    bodyEl = body;
    this._tableLobbyGame = game;
    this._tableLobbyRender = render;
    render(true);
  }

  renderTableLobby() {
    if (this.modalOpen && this._tableLobbyRender) this._tableLobbyRender();
  }

  openGamePickerForFriend(friend) {
    const app = this.app;
    if (!friend?.id) {
      this.toast('Ese jugador no tiene una carta de perfil para invitar.', 'info');
      return;
    }
    const online = friend.online !== false;
    const rows = GAME_ORDER.map((game) => {
      const meta = TABLE_UI[game];
      const state = this.tableState(game);
      return `<button class="room-choice" type="button" data-pick-game="${game}" ${online ? '' : 'disabled'}>
        <div class="table-pick-icon">${meta.icon}</div>
        <div><strong>${escapeHTML(meta.name)}</strong><span>${state.count || 0}/${state.max || meta.max} asientos · ${escapeHTML(meta.hint)}</span></div><em>${online ? '➜' : '—'}</em>
      </button>`;
    }).join('');
    this.openModal({
      kicker: 'Invitar a jugar',
      title: `¿A qué mesa invitas a ${friend.name || 'tu amigo'}?`,
      sub: online
        ? 'Le llegará una notificación al instante, esté en su isla, en el RPG o en la taberna.'
        : `${friend.name || 'Tu amigo'} está desconectado. Vuelve a intentarlo cuando aparezca en línea.`,
      wide: true,
      body: `<div class="room-lobby">${rows}</div>`,
      actions: [{ label: 'Cancelar', kind: 'ghost', close: true }],
    });
    document.querySelectorAll('[data-pick-game]').forEach((b) => b.addEventListener('click', async () => {
      sfxRetro.ui();
      const res = await app.inviteToGame(friend.id, b.dataset.pickGame);
      if (res?.ok) {
        this.closeModal();
        this.toast(`Invitación enviada a ${friend.name || 'tu amigo'}.`, 'good');
      }
    }));
  }


  openGameInviteFriends(game) {
    const app = this.app;
    const friends = app.net?.friends?.friends || [];
    const online = friends.filter((f) => f.online);
    const rows = (online.length ? online : friends).map((f) => `
      <div class="friend-row">
        <img src="${cssUrl(app.assets.character(f.char || 'sprout').portrait)}" alt="" />
        <div class="friend-copy"><strong>${escapeHTML(f.name)} <span class="friend-id">${escapeHTML(f.id)}</span></strong><span>${f.online ? '<b class="online-dot">● en línea</b>' : 'desconectado'}${f.roomCode ? ` · sala ${escapeHTML(f.roomCode)}` : ''}</span></div>
        <div class="friend-actions"><button class="btn btn-primary btn-small" type="button" data-finvite-game="${escapeHTML(f.id)}" ${f.online ? '' : 'disabled'}>Invitar a Jugar</button></div>
      </div>`).join('');
    this.openModal({
      kicker: 'Invitación directa',
      title: `Invitar a jugar · ${TABLE_UI[game]?.name || 'la taberna'}`,
      sub: 'Tu amigo recibirá una notificación al instante esté en su isla, en el modo RPG o en la taberna.',
      wide: true,
      body: `<div class="friends-list">${rows || '<div class="inv-empty">Aún no tienes amigos. Busca a alguien por su #TP en Amigos.</div>'}</div>`,
      actions: [{ label: 'Cancelar', kind: 'ghost', close: true }],
    });
    document.querySelectorAll('[data-finvite-game]').forEach((b) => b.addEventListener('click', async () => {
      const target = online.length ? online : friends;
      const friend = target.find((f) => f.id === b.dataset.finviteGame);
      const res = await app.inviteToGame(b.dataset.finviteGame, game);
      if (res?.ok) {
        this.toast(`Invitación enviada a ${friend?.name || 'tu amigo'}.`, 'good');
        this.openTableLobby(app.scene, game);
      }
    }));
  }

  /* ------------------------------------------------------------------ */
  /* Diálogos de taberna                                                */
  /* ------------------------------------------------------------------ */
  openTavernDialog() {
    const app = this.app;
    if (app.net.joined) {
      this.openModal({
        kicker: 'La Taberna Central',
        title: 'Estás dentro',
        sub: 'Comparte el código, cambia la música o llama a la piñata.',
        body: `<div class="inv-empty">Sala <b>${escapeHTML(app.net.roomCode || '—')}</b>${app.net.room?.public ? ' · <b>pública</b>' : ' · privada'}.<br>Toca a otros jugadores para abrir su carta de perfil.</div>
          <div class="room-lobby" style="margin-top:10px">
            <button class="room-choice" type="button" id="tavern-call-pinata"><img src="/assets/props/coin.png" alt="" /><div><strong>Llamar a la piñata</strong><span>Una piñata cooperativa para todos. Una vez por minuto.</span></div><em>★</em></button>
            <button class="room-choice" type="button" id="tavern-jukebox"><img src="/assets/props/chandelier.png" alt="" /><div><strong>Cambiar la música</strong><span>La rockola suena para toda la sala.</span></div><em>♫</em></button>
            <button class="room-choice" type="button" id="tavern-ranking"><img src="/assets/props/race-board.png" alt="" /><div><strong>Ranking Global</strong><span>Top 10 de taberneros con victorias reales.</span></div><em>★</em></button>
          </div>`,
        actions: [
          { label: 'Volver a la taberna', kind: 'primary', close: true },
          { label: 'Salir de la sala', kind: 'secondary', onClick: () => this.confirmLeaveRoom() },
        ],
      });
      document.getElementById('tavern-call-pinata')?.addEventListener('click', () => { sfxRetro.ui(); app.net.pinataCall(); this.closeModal(); });
      document.getElementById('tavern-jukebox')?.addEventListener('click', () => { sfxRetro.ui(); this.openJukebox(); });
      document.getElementById('tavern-ranking')?.addEventListener('click', () => { sfxRetro.ui(); this.openRanking(); });
      return;
    }
    this.openModal({
      kicker: 'Zona 2 · La Taberna Central',
      title: 'Elige tu mesa',
      sub: 'Taberna Pública con matchmaking automático, o sala privada de 4 letras para tus amigos.',
      body: `<div class="room-lobby">
        <button class="room-choice room-choice-public" type="button" id="public-room"><img src="/assets/props/bar.png" alt="" /><div><strong>Taberna Pública · matchmaking</strong><span>Entra en la mesa con más gente. Colas abiertas, bots de reserva y fiesta constante.</span></div><em>→</em></button>
        <button class="room-choice" type="button" id="create-room"><img src="/assets/props/table.png" alt="" /><div><strong>Abrir una sala privada</strong><span>Recibirás un código de 4 letras para invitar a quien quieras.</span></div><em>→</em></button>
        <button class="room-choice" type="button" id="join-code"><img src="/assets/props/signpost.png" alt="" /><div><strong>Entrar con un código</strong><span>¿Te han pasado una sala? Escribe sus 4 letras.</span></div><em>→</em></button>
      </div>`,
      actions: [{ label: 'Ahora no', kind: 'ghost', close: true }],
    });
    document.getElementById('public-room')?.addEventListener('click', () => { sfxRetro.ui(); this.closeModal(); this.app.publicTavern(); });
    document.getElementById('create-room')?.addEventListener('click', () => { sfxRetro.ui(); this.createRoom(); });
    document.getElementById('join-code')?.addEventListener('click', () => { sfxRetro.ui(); this.openJoinDialog(); });
  }

  openJoinDialog() {
    this.openModal({
      kicker: 'Sala privada',
      title: 'Entrar con código',
      sub: 'Pide el código de 4 letras a quien abrió la taberna.',
      narrow: true,
      body: `<form class="join-form" id="join-room-form">
        <label class="join-label" for="join-code-input">Código de sala</label>
        <input class="join-input" id="join-code-input" type="text" maxlength="4" inputmode="text" autocomplete="off" spellcheck="false" placeholder="ABCD" />
        <p class="join-error" id="join-error"></p>
      </form>`,
      actions: [
        { label: 'Entrar', kind: 'primary', onClick: () => this.submitJoin() },
        { label: 'Cancelar', kind: 'ghost', close: true },
      ],
    });
    const input = document.getElementById('join-code-input');
    input?.addEventListener('input', (e) => {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    });
    setTimeout(() => input?.focus(), 50);
    input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.submitJoin(); } });
  }

  submitJoin() {
    const input = document.getElementById('join-code-input');
    const code = input?.value?.trim().toUpperCase();
    if (!code || code.length !== 4) {
      document.getElementById('join-error').textContent = 'El código tiene 4 letras, sin números.';
      sfxRetro.notify();
      return;
    }
    sfxRetro.ui();
    this.app.net.joinRoom(code);
  }

  createRoom() {
    sfxRetro.ui();
    this.app.net.createRoom();
  }

  showRoomWaiting(code) {
    this.openModal({
      kicker: 'Sala creada',
      title: 'La taberna está abierta',
      sub: 'Comparte este código de 4 letras. La sala acepta hasta 8 jugadores.',
      narrow: true,
      body: `<div style="text-align:center">
        <p style="font-family:var(--display);font-size:64px;letter-spacing:0.25em;margin:6px 0 2px;color:var(--wine)">${escapeHTML(code)}</p>
        <button class="btn btn-secondary" id="copy-wait-code" type="button">Copiar código</button>
        <p class="shop-hint" style="justify-content:center;text-align:left">Cuando alguien entre con tu código aparecerá en la taberna con su mascota.</p>
      </div>`,
      actions: [{ label: 'Entrar a la taberna', kind: 'primary', onClick: () => this.closeModal() }],
    });
    document.getElementById('copy-wait-code')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(code).then(() => this.toast(`Código ${code} copiado.`, 'good')).catch(() => this.toast(`El código es ${code}`, 'info'));
    });
  }

  toggleChatOnPlayerList() {}

  confirmLeaveRoom() {
    this.openModal({
      kicker: 'Cerrar la puerta',
      title: '¿Salir de la taberna?',
      sub: 'Volverás al menú principal. Tu isla y tus monedas seguirán ahí.',
      narrow: true,
      actions: [
        { label: 'Quedarme', kind: 'secondary', close: true },
        { label: 'Salir', kind: 'primary', onClick: () => { this.closeModal(); this.app.leaveTavern(); } },
      ],
    });
  }

  /* ------------------------------------------------------------------ */
  /* Invitaciones                                                       */
  /* ------------------------------------------------------------------ */
  showGameInvite({ id, game, gameName, from }) {
    const layer = this.el['invite-layer'];
    if (!layer || !from) return;
    const existing = layer.querySelector(`[data-game-invite="${id}"]`);
    if (existing) existing.remove();
    const div = document.createElement('div');
    div.className = 'invite-card game-invite-card';
    div.dataset.gameInvite = id;
    const meta = TABLE_UI[game] || { name: gameName || 'una mesa', icon: '✦' };
    div.innerHTML = `
      <div class="invite-top"><img src="${cssUrl(this.app.assets.character(from.char || 'sprout').portrait)}" alt="" />
        <p><b>${escapeHTML(from.name || 'Un amigo')}</b> te invita a jugar.<br><span style="color:rgba(59,44,51,.55)">${escapeHTML(meta.icon)} ${escapeHTML(meta.name)} · Taberna Pixel</span></p>
      </div>
      <h4>${escapeHTML(meta.name)}</h4>
      <small>La invitación te llevará a la taberna y te sentará en su misma mesa.</small>
      <div class="invite-actions">
        <button class="btn btn-primary" type="button" data-game-accept>Aceptar y Unirse</button>
        <button class="btn btn-secondary" type="button" data-game-decline>Rechazar</button>
      </div>`;
    layer.appendChild(div);
    while (layer.children.length > 3) layer.firstElementChild.remove();
    sfxRetro.notify();
    const remove = () => div.remove();
    div.querySelector('[data-game-accept]')?.addEventListener('click', async () => {
      remove();
      await this.app.net.respondGameInvite(id, true);
    });
    div.querySelector('[data-game-decline]')?.addEventListener('click', async () => {
      remove();
      await this.app.net.respondGameInvite(id, false);
    });
    setTimeout(() => { if (div.isConnected) remove(); }, 59000);
  }

  removeGameInvite(id) {
    if (!id) return;
    this.el['invite-layer'].querySelector(`[data-game-invite="${id}"]`)?.remove();
  }

  showInvite({ id, game, from }) {
    const layer = this.el['invite-layer'];
    const div = document.createElement('div');
    div.className = 'invite-card';
    div.dataset.invite = id;
    const title = game === 'duel' ? 'Un duelo de reflejos' : 'Una carrera de mascotas';
    const petDef = this.app.assets.pet(from.pet);
    div.innerHTML = `
      <div class="invite-top"><img src="${cssUrl(this.app.assets.character(from.char).portrait)}" alt="" />
        <p><b>${escapeHTML(from.name)}</b> te invita a algo.<br><span style="color:rgba(59,44,51,.55)">Va con ${escapeHTML(petDef.name)} · Nv. ${from.petLevel}</span></p>
      </div>
      <h4>${title}</h4>
      <small>${game === 'duel' ? '2 jugadores · mejor de 3 rondas' : '2 a 8 jugadores · gana quien más rápido toque'}</small>
      <div class="invite-actions">
        <button class="btn btn-primary" type="button" data-accept>Aceptar</button>
        <button class="btn btn-secondary" type="button" data-decline>Ahora no</button>
      </div>`;
    layer.appendChild(div);
    if (layer.children.length > 3) layer.firstElementChild.remove();
    sfxRetro.notify();
    const remove = () => div.remove();
    div.querySelector('[data-accept]').addEventListener('click', () => {
      this.app.net.respondInvite(id, true);
      remove();
    });
    div.querySelector('[data-decline]').addEventListener('click', () => {
      this.app.net.respondInvite(id, false);
      remove();
    });
    setTimeout(() => { if (div.isConnected) { remove(); this.toast('La invitación expiró.', 'warn'); } }, 29000);
  }

  removeInvite(id) {
    if (!id) return;
    this.el['invite-layer'].querySelector(`[data-invite="${id}"]`)?.remove();
  }

  removeInviteByGame(game) {
    this.el['invite-layer'].querySelectorAll('.invite-card').forEach((c) => {
      if (game === 'race' || game === 'duel') c.remove();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Ayuda, créditos, pausa                                             */
  /* ------------------------------------------------------------------ */
  openHowTo() {
    this.openModal({
      kicker: 'Cómo se juega',
      title: 'Una taberna, dos vidas',
      wide: true,
      body: `<ul class="help-list">
        <li><span class="help-key">WASD</span><span><b>Muévete</b> con el teclado o con el joystick táctil. En PC también puedes hacer clic en el suelo para andar.</span></li>
        <li><span class="help-key">E</span><span><b>Interactúa</b> con lo que te rodea: parcelas, cofre, puerta, mascota, barra, carteles. En móvil usa el botón grande de acción.</span></li>
        <li><span class="help-key">♥</span><span><b>Cuida a tu mascota:</b> acaríciala y dale de comer para subir de nivel. El nivel da un pequeño impulso en las carreras.</span></li>
        <li><span class="help-key">✿</span><span><b>Cosecha:</b> planta en tus parcelas, espera unos segundos y recoge monedas. Compra muebles y mejoras en el puesto de la isla.</span></li>
        <li><span class="help-key">⌂</span><span><b>Decora:</b> abre la mochila, pulsa «Colocar» y toca el suelo. Acércate a un mueble para recogerlo.</span></li>
        <li><span class="help-key">ABCD</span><span><b>La taberna</b> usa salas privadas de 4 letras o la <b>Taberna Pública</b> con matchmaking automático. Hasta 8 jugadores con sus mascotas.</span></li>
        <li><span class="help-key">👥</span><span><b>Perfiles y amigos:</b> toca a cualquier jugador para ver su carta con #TP-XXXX. Busca amigos por su ID, acepta solicitudes y visita su isla para dejarle un regalo diario.</span></li>
        <li><span class="help-key">★</span><span><b>Ranking Global:</b> el tablón del fondo muestra el Top 10 con victorias reales. Toca una fila para abrir la carta.</span></li>
        <li><span class="help-key">🍰</span><span><b>Comida con poderes:</b> café/picante te da turbo con estela de fuego, pastel/carne te hace gigante, fruta/leche mini, la bebida de taberna te marea y la comida dorada da suerte x2. La barra y la despensa comparten los buffs con toda la sala.</span></li>
        <li><span class="help-key">★</span><span><b>Eventos:</b> lanza pastelazos y tomatazos, golpea la piñata cooperativa y cambia la música en la rockola. Todo se sincroniza en la sala.</span></li>
        <li><span class="help-key">⚔</span><span><b>Duelo de reflejos:</b> toca a un jugador o la mesa de cartas para retarlo. Pulsa cuando aparezca «¡DESENVaina!»; si pulsas antes, pierdes la ronda.</span></li>
        <li><span class="help-key">➜</span><span><b>Carrera de mascotas:</b> apúntate en el cartel de la derecha. Todos a la vez, toca el botón (o Espacio) para correr.</span></li>
        <li><span class="help-key">Enter</span><span><b>Chatea</b> en la taberna. Tus mensajes aparecen en burbujas sobre tu cabeza.</span></li>
      </ul>`,
      actions: [{ label: 'Entendido', kind: 'primary', close: true }],
    });
  }

  openCredits() {
    this.openModal({
      kicker: 'Créditos y licencias',
      title: 'Hecho con cariño',
      body: `<div class="credits-copy">
        <p><b>Taberna Pixel</b> es una sala de juegos social hecha con Vite, Express y Socket.io. Todo el arte de juego proviene de paquetes de itch.io del usuario, recortados y normalizados con un pipeline propio.</p>
        <h4>Arte</h4>
        <p><b>Sprout Lands – Basic pack</b>, por Cup Nooble. Personajes, tilesets, muebles, cultivos, animales y casa. Licencia del paquete: uso en proyectos no comerciales, con crédito. <a href="https://cupnooble.carrd.co" target="_blank" rel="noopener">cupnooble.carrd.co</a>. No se redistribuye el paquete original.</p>
        <p><b>Cats Download</b> y <b>Minifolks Forest Animals</b>: packs de sprites de itch.io usados para las mascotas y los animalitos del bosque. Crédito a sus autores originales.</p>
        <p>La taberna, la chimenea, la barra, las mesas de juego y los recoloridos de personajes son piezas originales creadas para este proyecto con la paleta de Sprout Lands.</p>
        <h4>Fuentes</h4>
        <p>Jersey 10 y Karla, de Google Fonts, bajo SIL Open Font License.</p>
        <h4>Código</h4>
        <p>Servidor autoritativo de salas, minijuegos y sincronización en tiempo real. Sin cuentas ni base de datos: tu isla vive en tu navegador.</p>
        <p style="margin-top:12px">Assets originales – From: Sprout Lands – By: Cup Nooble.</p>
      </div>`,
      actions: [{ label: 'Cerrar', kind: 'ghost', close: true }],
    });
  }

  openPauseMenu() {
    const app = this.app;
    const inTavern = app.isInTavern();
    const scene = app.scene;
    const inAdventure = scene?.key === 'adventure';
    const mute = Save.data.muted;
    const body = `<div class="pause-list">
      <button class="pause-btn" type="button" id="pause-resume"><span class="pause-icon">▶</span><div><strong>Seguir jugando</strong><span>Volver a la isla o a la taberna.</span></div></button>
      ${inAdventure ? '' : `<button class="pause-btn" type="button" id="pause-adventure"><span class="pause-icon">⚔</span><div><strong>Mundo de aventura</strong><span>5 zonas, 5 jefes y cooperativo en vivo.</span></div></button>`}
      ${inAdventure
        ? `<button class="pause-btn" type="button" id="pause-worldmap"><span class="pause-icon">▦</span><div><strong>Mapa de aventura</strong><span>Zonas, cofres y jefes activos.</span></div></button>
           <button class="pause-btn" type="button" id="pause-equipment"><span class="pause-icon">⚔</span><div><strong>Equipo y estadísticas</strong><span>Armas, armadura, anillos y forja.</span></div></button>
           <button class="pause-btn" type="button" id="pause-island"><span class="pause-icon">⌂</span><div><strong>Ir a mi mundito</strong><span>Vuelve a tu isla y guarda el botín.</span></div></button>`
        : inTavern ? `<button class="pause-btn" type="button" id="pause-island"><span class="pause-icon">⌂</span><div><strong>Ir a mi mundito</strong><span>Sal de la sala y vuelve a tu isla.</span></div></button>` : `<button class="pause-btn" type="button" id="pause-tavern"><span class="pause-icon">♪</span><div><strong>Ir a la taberna</strong><span>Abrir o unirte a una sala privada.</span></div></button>`}
      ${inAdventure ? '' : `<button class="pause-btn" type="button" id="pause-bag"><span class="pause-icon">▣</span><div><strong>Mochila y mejoras</strong><span>Muebles, niveles de mejora y objetos guardados.</span></div></button>`}
      <button class="pause-btn" type="button" id="pause-missions"><span class="pause-icon">▤</span><div><strong>Misiones diarias</strong><span>Tres encargos y monedas extra.</span></div></button>
      <button class="pause-btn" type="button" id="pause-friends"><span class="pause-icon">👥</span><div><strong>Amigos y perfiles</strong><span>Solicitudes, buscar por #TP y regalos diarios.</span></div></button>
      <button class="pause-btn" type="button" id="pause-ranking"><span class="pause-icon">★</span><div><strong>Ranking Global</strong><span>Top 10 de la taberna en vivo.</span></div></button>
      <button class="pause-btn" type="button" id="pause-pet"><span class="pause-icon">♥</span><div><strong>Tu mascota</strong><span>Nivel, cariño y comida.</span></div></button>
      <button class="pause-btn" type="button" id="pause-how"><span class="pause-icon">?</span><div><strong>Cómo se juega</strong><span>Controles, oficios y minijuegos.</span></div></button>
      <button class="pause-btn" type="button" id="pause-sound"><span class="pause-icon">${mute ? '♪' : '♫'}</span><div><strong>Sonido: ${mute ? 'apagado' : 'encendido'}</strong><span>Efectos sintetizados, sin descargas.</span></div></button>
      <button class="pause-btn" type="button" id="pause-menu"><span class="pause-icon">↩</span><div><strong>Volver al menú</strong><span>Tu progreso queda guardado.</span></div></button>
    </div>
    <p class="pause-note">Sala ${escapeHTML(app.net.roomCode || '—')} · ${formatCoins(Save.data.coins)} monedas · Nivel ${Save.petLevel()}</p>`;
    this.openModal({
      kicker: inAdventure ? 'Mundo de Aventura' : inTavern ? 'La Taberna Central' : 'Mi Mundito',
      title: 'Un respiro',
      body,
      actions: [{ label: 'Cerrar', kind: 'ghost', close: true }],
    });
    const closeFirst = (fn) => { this.closeModal(); fn(); };
    document.getElementById('pause-resume')?.addEventListener('click', () => this.closeModal());
    document.getElementById('pause-adventure')?.addEventListener('click', () => closeFirst(() => app.startAdventure(true)));
    document.getElementById('pause-worldmap')?.addEventListener('click', () => closeFirst(() => this.openWorldMap(scene)));
    document.getElementById('pause-equipment')?.addEventListener('click', () => closeFirst(() => this.openEquipment(scene)));
    document.getElementById('pause-island')?.addEventListener('click', () => closeFirst(() => inAdventure ? app.exitAdventure('island') : app.goIslandFromTavern()));
    document.getElementById('pause-tavern')?.addEventListener('click', () => closeFirst(() => this.openTavernDialog()));
    document.getElementById('pause-bag')?.addEventListener('click', () => closeFirst(() => this.openInventory(scene)));
    document.getElementById('pause-missions')?.addEventListener('click', () => closeFirst(() => this.openMissions()));
    document.getElementById('pause-friends')?.addEventListener('click', () => closeFirst(() => this.openFriends()));
    document.getElementById('pause-ranking')?.addEventListener('click', () => closeFirst(() => this.openRanking()));
    document.getElementById('pause-pet')?.addEventListener('click', () => closeFirst(() => this.openPetPanel(scene)));
    document.getElementById('pause-how')?.addEventListener('click', () => closeFirst(() => this.openHowTo()));
    document.getElementById('pause-sound')?.addEventListener('click', () => {
      closeFirst(() => {
        const m = Save.toggleMute();
        app.setMuted(m);
        this.toast(m ? 'Sonido apagado.' : 'Sonido encendido.', 'info');
      });
    });
    document.getElementById('pause-menu')?.addEventListener('click', () => closeFirst(() => app.leaveToMenu()));
  }

  /* ------------------------------------------------------------------ */
  /* Transiciones                                                       */
  /* ------------------------------------------------------------------ */
  fadeTo(cb, ms = 220) {
    if (!this.fadeEl) {
      const el = document.createElement('div');
      el.className = 'fade-overlay';
      document.getElementById('app').appendChild(el);
      this.fadeEl = el;
    }
    this.fadeEl.classList.add('dark');
    setTimeout(() => {
      cb?.();
      setTimeout(() => this.fadeEl.classList.remove('dark'), 40);
    }, ms);
  }

  /* ------------------------------------------------------------------ */
  /* Minijuegos / capas                                                 */
  /* ------------------------------------------------------------------ */
  setMinigameOpen(open) {
    this.el['minigame-layer'].classList.toggle('hidden', !open);
    if (!open) this.el['minigame-layer'].innerHTML = '';
  }

  setPlacementMode(on) {
    this.el['game'].classList.toggle('placing', !!on);
  }

  showPetCelebration(level) {
    this.showZoneBanner('Nivel de mascota', `¡Nivel ${level}!`, 'Tu compañero se siente más fuerte y veloz.', 2600);
  }

  _sparkle() {}
}
