import { Assets } from './core/assets.js';
import { Save } from './core/save.js';
import { sfx, setMuted, setAmbient } from './core/audio.js';
import { Input } from './core/input.js';
import { UI } from './ui/ui.js';
import { MenuBackdrop } from './ui/backdrop.js';
import { Minigames } from './ui/minigames.js';
import { Net } from './net.js';
import { HomeScene } from './game/scenes/island.js';
import { TavernScene } from './game/scenes/tavern.js';
import { AdventureScene } from './game/scenes/adventure.js';
import { ZONE_BY_ID, RPG_ZONES, RPG_ENEMIES, RPG_BOSSES, RPG_GEAR, playerStats, xpNeeded } from './shared/rpg.js';

class App {
  constructor() {
    this.assets = new Assets();
    this.input = new Input();
    this.ui = null;
    this.net = null;
    this.scene = null;
    this.screen = 'boot';
    this.overlayOpen = false;
    this.modalOpen = false;
    this.creator = null;
    this.canvas = document.getElementById('game-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.fps = 60;
    this._frames = 0;
    this._fpsStarted = 0;
    this._last = 0;
    this.isTouch = window.matchMedia('(hover: none)').matches || navigator.maxTouchPoints > 0;
    this.backdrop = null;
    this.minigames = null;
    this._bootTime = performance.now();
    this._leaving = false;
  }

  async boot() {
    this.ui = new UI(this);
    this.ui.showBoot();
    try {
      await this.assets.load((done, total) => this.ui.setBootProgress(done, total));
      Save.load();
      setMuted(!!Save.data.muted);
      if (document.fonts?.ready) await document.fonts.ready;
      this.backdrop = new MenuBackdrop(this.assets, document.getElementById('menu-canvas'));
      this.minigames = new Minigames(this);
      this.net = new Net(this);
      setMuted(!!Save.data.muted);
      this._bind();
      this._loop(performance.now());
      this.ui.setServerPill(this.net.connected ? 'Servidor conectado' : 'Conectando…');
      const wait = Math.max(0, 650 - (performance.now() - this._bootTime));
      setTimeout(() => {
        setAmbient('tavern');
        if (Save.hasProfile()) {
          this.ui.showMenu();
          this.backdrop.start();
          this.refreshServerStatus();
        } else {
          this.creator = { char: 'sprout', pet: 'cat-orange-0', name: '' };
          this.ui.showCreator(false);
          this.backdrop.start();
        }
        window.__taberna = this._debugApi();
        this.ready = true;
      }, wait);
    } catch (err) {
      console.error(err);
      this.ui.showBootError(`No pude cargar los assets: ${err.message}. Revisa que hayas ejecutado «npm run build» o «npm run assets:inspect».`);
    }
  }

  _bind() {
    this.input.attach(this.canvas, document.getElementById('joystick'), document.getElementById('joystick-knob'));
    this.input.onTap = (nx, ny) => {
      if (!this._canPlay()) return;
      this.scene?.onTap?.(nx, ny);
    };
    this.input.onInteract = () => {
      if (!this._canPlay()) return;
      this.scene?.doAction?.();
    };
    this.input.onMenu = () => {
      if (this.screen === 'game') this.ui.openPauseMenu();
    };
    this.input.onChat = () => {
      if (this.isInTavern()) this.ui.toggleChat(true);
      else if (this.screen === 'game') this.ui.toast('El chat es cosa de la taberna. Entra en una sala para conversar.', 'info');
    };
    this.input.onEscape = () => {
      if (this.ui.modalOpen) { this.ui.closeModal(); return; }
      if (this.ui.chatOpen) { this.ui.toggleChat(false); return; }
      if (this.screen === 'game') {
        if (this.scene?.handleEscape?.()) return;
        this.ui.openPauseMenu();
      }
    };
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 120));
    window.addEventListener('pagehide', () => Save.persist());
    document.addEventListener('visibilitychange', () => { if (document.hidden) Save.persist(); });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.scene || this.screen !== 'game' || this.overlayOpen) return;
      const rect = this.canvas.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      const w = this.scene.screenToWorld(nx, ny);
      this.scene.onPointerMoveWorld?.(w.x, w.y);
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.screen === 'game' && !this.ui.modalOpen && !this.ui.chatOpen && !this.overlayOpen && this.scene?.placement) {
        this.scene.cancelPlacement?.();
      }
      if (this.screen === 'game' && this.isInTavern() && !this.ui.modalOpen && !this.ui.chatOpen && !this.overlayOpen) {
        const n = Number(e.key);
        if (n >= 1 && n <= 6) {
          e.preventDefault();
          const ids = ['heart', 'laugh', 'fire', 'crown', 'surprise', 'music'];
          this.sendEmote(ids[n - 1]);
        }
      }
    });
  }

  _canPlay() {
    return this.screen === 'game' && !!this.scene && !this.overlayOpen && !this.ui.modalOpen && !this.ui.chatOpen;
  }

  syncInputState() {
    const can = this._canPlay();
    this.input.setEnabled(can);
  }

  onModalOpen(open) {
    this.modalOpen = open;
    this.syncInputState();
    if (open) sfx.open();
  }

  onScreenChange(name) {
    this.screen = name;
    if (name === 'game') {
      this.backdrop?.stop();
      this.resize();
    } else {
      if (this.assets.manifest && this.backdrop) this.backdrop.start();
    }
    this.syncInputState();
  }

  resize() {
    if (this.screen === 'game' && this.scene) {
      // Cap DPR at 1 on mobile: 390×844 at dpr=2 = 1.3M pixels/frame,
      // which tanks software-rendered Chromium to ~15fps.
      const dpr = this.isTouch ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      this.scene.resize(window.innerWidth, window.innerHeight, dpr);
    }
  }

  async refreshServerStatus() {
    try {
      const res = await fetch('/healthz', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        this.ui.setServerPill(`Servidor listo · ${data.rooms} ${data.rooms === 1 ? 'sala' : 'salas'} abiertas`);
      }
    } catch {
      this.ui.setServerPill('Servidor local · sin conexión');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Flujo de pantallas                                                 */
  /* ------------------------------------------------------------------ */
  afterCreator() {
    this.ui.showMenu();
    this.refreshServerStatus();
    this.backdrop?.start();
  }

  editProfile() {
    this.creator = {
      char: Save.data.profile?.char || 'sprout',
      pet: Save.data.profile?.pet || 'cat-orange-0',
      name: Save.data.profile?.name || '',
    };
    this.ui.showCreator(true);
    this.backdrop?.start();
  }

  backFromCreator() {
    if (Save.hasProfile()) this.ui.showMenu();
    else this.ui.showCreator(false);
  }

  enterIsland() {
    if (this._leaving) return;
    if (this.net?.joined) this.net.leaveRoom();
    this.minigames?.forceCloseAll();
    this.ui.closeModal();
    this.ui.hideRoom();
    this.ui.clearChat();
    this.ui.clearInvites();
    this.ui.setChatUI(false);
    this.ui.showGame();
    Save.initializeWorld();
    this.scene = new HomeScene(this);
    this.resize();
    this.ui.refreshStats();
    this.ui.showRpgHud?.(false);
    this.ui.setZone({ kicker: 'Zona 1', name: 'Mi Mundito', sub: `Isla de ${this.profileName()}` });
    this.ui.showZoneBanner('Zona 1', 'Mi Mundito', 'Tu isla, tu cabaña y tu mascota.', 3200);
    setAmbient('island');
    this.syncInputState();
  }

  _announceControls() {
    setTimeout(() => {
      if (this.screen !== 'game' || this.scene?.key !== 'island') return;
      if (this.isTouch) this.ui.toast('Usa el joystick para andar y el botón grande para interactuar.', 'info', 5000);
      else this.ui.toast('Muévete con WASD o flechas. Pulsa E junto a algo para interactuar.', 'info', 5000);
    }, 1200);
  }

  onRoomEntered(data) {
    this._leaving = false;
    this.minigames?.forceCloseAll();
    this.ui.closeModal();
    this.ui.hideRoom();
    this.ui.clearChat();
    this.ui.clearInvites();
    this.scene?.destroy?.();
    if (data.mode === 'adventure') {
      this.enterAdventureRoom(data);
      return;
    }
    this.ui.setChatUI(true);
    this.ui.showGame();
    this.scene = new TavernScene(this, this.net.room || { code: data.code, players: [], hostId: data.hostId, public: data.public });
    this.resize();
    this.ui.refreshStats();
    this.ui.setZone({ kicker: 'Zona 2', name: 'La Taberna Central', sub: data.public ? 'Taberna pública · gente de todas partes' : 'Sala privada · chimenea y juego' });
    this.ui.setRoom({
      code: this.net.room?.code || data.code,
      count: this.net.room?.players?.length || 1,
      max: this.net.room?.max || 8,
      hostId: data.hostId,
      public: !!data.public,
    });
    this.ui.addChatSystem(data.public
      ? `Entraste en la Taberna Pública ${data.code}. Aquí siempre hay alguien dispuesto a jugar.`
      : `Entraste en la sala ${data.code}. Comparte el código para invitar.`);
    this.ui.showZoneBanner('Zona 2', data.public ? 'Taberna Pública' : `Sala ${data.code}`, data.public ? 'Matchmaking abierto. Busca mesa, amistad y caos.' : 'La taberna está abierta. Comparte el código de 4 letras.', 3600);
    setAmbient('tavern');
    this._roomMusic = 'tavern';
    this.ui.syncBuffChip?.();
    this.ui.showRpgHud?.(false);
    this.syncInputState();
    this.refreshServerStatus();
  }

  onRoomState(room) {
    if (this.scene?.key === 'adventure') {
      if (room?.mode === 'adventure') {
        this.scene.syncRoom?.(room);
        if (this.ui) {
          this.ui.setRoom({ code: room.code, count: room.players?.length || 1, max: room.max || 8, hostId: room.hostId, public: !!room.public, mode: 'adventure' });
          this.ui.refreshPlayersCount?.();
        }
      } else {
        this.ui.hideRoom?.();
      }
      return;
    }
    if (this.scene?.key !== 'tavern') return;
    this.scene.syncRoom(room);
    this.ui?.renderTableLobby?.();
    if (this.ui) {
      this.ui.setRoom({ code: room.code, count: room.players?.length || 1, max: room.max || 8, hostId: room.hostId, public: !!room.public });
      if (this.net && !this.net.spawn) {
        const me = room.players?.find((p) => p.id === this.net.youId);
        if (me) this.net.spawn = { x: me.x, y: me.y };
      }
      if (room.jukebox) this.setRoomMusic(room.jukebox, true);
    }
    if (room.race) this.onRaceState(room.race);
    else if (this.minigames?.race?.open) this.minigames.onRaceState(null);
    if (room.duel) this.onDuelState(room.duel);
    else if (this.minigames?.duel?.open) this.minigames.onDuelState(null);
  }

  setRoomMusic(track, silent = false) {
    if (this.scene?.key !== 'tavern') return;
    const id = track === 'fiesta' ? 'tavern-fiesta' : track === 'noche' ? 'tavern-noche' : track === 'folk' ? 'tavern-folk' : 'tavern';
    if (this._roomMusic === id) return;
    this._roomMusic = id;
    setAmbient(id);
    if (!silent) this.ui.toast(`La rockola suena: ${track === 'fiesta' ? 'Noche de fiesta' : track === 'noche' ? 'Brasas y estrellas' : track === 'folk' ? 'Cuento de caminantes' : 'Taberna de pueblo'}.`, 'info');
  }

  onBuff(data) {
    if (!data?.buff) return;
    const isMe = !this.net?.youId || data.playerId === this.net.youId;
    if (isMe) {
      Save.setBuff(data.buff, data.until, data.source);
      this.ui.syncBuffChip?.();
    }
    this.scene?.applyBuff?.(data.playerId, data.buff, data.until);
    if (isMe && Date.now() - (this._buffToastAt || 0) > 1400) {
      const def = this.ui?.buffDef?.(data.buff);
      this.ui?.toast(`¡${def?.label || 'Poder'} activado! ${def?.desc || ''}`, 'good', 4200);
      sfx.level?.();
    }
  }

  onThrowLanded(data) {
    if (!data || this.scene?.key !== 'tavern') return;
    this.scene.onThrowLanded?.(data);
    if (data.toId === this.net.youId) {
      this.ui.toast(`${data.fromName} te lanzó un ${data.kind === 'tomato' ? 'tomatazo' : 'pastelazo'}.`, 'warn');
    }
  }

  onPinataSpawn(data) {
    if (!data || this.scene?.key !== 'tavern') return;
    this.scene.onPinataSpawn?.(data);
    this.ui.toast('¡Ha aparecido una piñata de monedas en el centro!', 'good', 4200);
    sfx.invite?.();
  }

  onPinataHit(data) {
    this.scene?.onPinataHit?.(data);
  }

  onPinataBreak(data) {
    if (!data) return;
    this.scene?.onPinataBreak?.(data);
    const mine = data.rewards?.[this.net?.youId] || 0;
    if (mine > 0) {
      Save.addCoins(mine);
      this.ui.refreshStats();
      this.ui.toast(`¡Piñata rota! +${mine} monedas para ti.`, 'good', 4200);
      sfx.coin();
      this.net?.syncProfile?.();
    } else {
      this.ui.toast('¡La piñata ha reventado!', 'good');
    }
  }

  onJukebox(data) {
    if (!data?.track) return;
    this._roomMusic = null;
    this.setRoomMusic(data.track, !!data.silent);
    if (!data.silent) sfx.music?.();
  }

  onFriendState(state) {
    this.ui?.renderFriends?.();
    this.ui?.refreshFriendsBadge?.();
  }

  onFriendRequest(data) {
    this.ui.toast(`${data.profile?.name || 'Alguien'} quiere ser tu amigo. Abre Amigos para responder.`, 'info', 4600);
    this.ui.refreshFriendsBadge?.();
    sfx.invite?.();
  }

  onFriendAccepted(data) {
    this.ui.toast(`¡Ahora ${data.profile?.name || 'alguien'} es tu amigo!`, 'good');
    this.ui.renderFriends?.();
  }

  onGiftReceived(data) {
    if (!data?.coins) return;
    Save.addCoins(data.coins);
    this.ui.refreshStats();
    this.ui.toast(`${data.fromName} te dejó un regalo: +${data.coins} monedas.`, 'good');
    sfx.coin();
  }

  onProfileMe(profile) {
    this.ui?.setOwnProfile?.(profile);
  }

  onRanking(rankings) {
    this.ui?.renderRanking?.(rankings);
  }

  /* ------------------------------------------------------------------ */
  /* Mundo de aventura                                                  */
  /* ------------------------------------------------------------------ */
  async goFullscreen() {
    try {
      const el = document.documentElement;
      if (!document.fullscreenElement && el.requestFullscreen) {
        await el.requestFullscreen({ navigationUI: 'hide' });
      }
      if (screen.orientation?.lock) await screen.orientation.lock('landscape').catch(() => {});
    } catch (e) { /* el navegador puede bloquearlo; no pasa nada */ }
  }

  startAdventure(coop = true) {
    this.goFullscreen(); // se llama dentro del toque del jugador, así el navegador lo permite
    if (coop && this.net?.connected) {
      this.minigames?.forceCloseAll();
      this.ui.closeModal();
      this.net.startAdventure();
      this.ui.toast('Buscando grupo de aventura…', 'info');
      return;
    }
    this.enterAdventureSolo();
  }

  enterAdventureSolo() {
    this.goFullscreen();
    if (this._leaving) return;
    this._leaving = false;
    if (this.net?.joined) this.net.leaveRoom();
    this.minigames?.forceCloseAll();
    this.ui.closeModal();
    this.ui.hideRoom();
    this.ui.clearChat();
    this.ui.clearInvites();
    this.ui.setChatUI(false);
    this.ui.showGame();
    this.scene?.destroy?.();
    const spawn = ZONE_BY_ID.pradera.spawn;
    this.scene = new AdventureScene(this, { spawn });
    this.resize();
    this.ui.refreshStats();
    this.ui.showRpgHud(true);
    setTimeout(() => this.ui.hideRoom?.(), 180);
    this.ui.setZone({
      kicker: ZONE_BY_ID.pradera.kicker, name: ZONE_BY_ID.pradera.name,
      sub: ZONE_BY_ID.pradera.description,
    });
    setAmbient('adventure');
    this.syncInputState();
  }

  enterAdventureRoom(data) {
    this.goFullscreen();
    this.ui.setChatUI(false);
    this.ui.showGame();
    const room = (this.net.room && this.net.room.mode === 'adventure')
      ? this.net.room
      : { code: data.code, hostId: data.hostId, players: [], max: 8, mode: 'adventure' };
    this.scene = new AdventureScene(this, { room, spawn: ZONE_BY_ID.pradera.spawn });
    this.resize();
    this.ui.refreshStats();
    this.ui.showRpgHud(true);
    this.ui.setRoom({
      code: room.code || data.code,
      count: room.players?.length || 1,
      max: room.max || 8,
      hostId: data.hostId,
      public: !!data.public,
      mode: 'adventure',
    });
    this.ui.setZone({
      kicker: ZONE_BY_ID.pradera.kicker, name: ZONE_BY_ID.pradera.name,
      sub: ZONE_BY_ID.pradera.description,
    });
    this.ui.showZoneBanner('Aventura cooperativa', `Sala ${data.code}`, 'Comparte el código. Los jefes y los cofres son de todos.', 4200);
    setAmbient('adventure');
    this.syncInputState();
  }

  exitAdventure(target = 'island') {
    this._leaving = true;
    this.scene?.destroy?.();
    this.scene = null;
    if (this.net?.joined) this.net.leaveRoom();
    this.ui.showRpgHud?.(false);
    this.ui.hideRoom();
    this.ui.closeModal();
    this.ui.clearChat();
    this.ui.clearInvites();
    this.ui.setChatUI(false);
    if (target === 'menu') {
      this._leaving = false;
      this.leaveToMenu(true);
      return;
    }
    this._leaving = false;
    this.enterIsland();
    setTimeout(() => { this._leaving = false; }, 400);
  }

  isInAdventure() {
    return this.screen === 'game' && this.scene?.key === 'adventure';
  }

  onRpgSnapshot(data) {
    if (this.isInAdventure()) this.scene.applySnapshot?.(data);
  }

  onRpgAction(data) {
    if (this.isInAdventure()) this.scene.handleRemoteAction?.(data);
  }

  onRpgEvent(data) {
    if (this.isInAdventure()) this.scene.handleEvent?.(data);
  }

  onRpgHost(hostId) {
    if (this.isInAdventure()) this.scene.setHost?.(hostId);
  }

  publicTavern() {
    if (this.net?.joined) {
      this.ui.toast('Ya estás dentro de una taberna.', 'info');
      return;
    }
    this.net?.publicTavern();
  }

  useBuff(buff, source = 'despensa') {
    if (!buff) return;
    const until = Date.now() + (this.ui?.buffDuration?.(buff) || 30000);
    Save.setBuff(buff, until, source);
    this._buffToastAt = Date.now();
    this.ui.syncBuffChip?.();
    this.net?.buffUse?.(buff, source);
    const def = this.ui?.buffDef?.(buff);
    this.ui.toast(`¡${def?.label || 'Poder'}! ${def?.desc || ''}`, 'good');
    sfx.level?.();
  }

  onRoomChat(msg) {
    if (this.scene?.key !== 'tavern') return;
    this.scene.showBubble(msg.playerId === this.net.youId ? 'you' : msg.playerId, msg.text);
    this.ui.addChatLine(msg.name, msg.text);
    sfx.chat();
  }

  onRoomNotice(msg) {
    this.ui.addChatSystem(msg.text);
  }

  onRoomLeft() {
    if (this._leaving) return;
    if (this.screen === 'game' && this.scene?.key === 'tavern') {
      this.ui.toast('La sala se cerró. Vuelves al menú.', 'warn');
      this.leaveToMenu(true);
    }
  }

  onDisconnected() {
    if (this.screen === 'game' && this.scene?.key === 'tavern') {
      this.net.pendingRoom = this.net.roomCode;
      this.ui.toast('Conexión perdida. Intentando volver a la taberna…', 'warn', 4200);
      this.ui.addChatSystem('Conexión perdida. Reconectando…');
    }
  }

  onInvite(data) {
    this.ui.showInvite(data);
  }

  onInviteSent(data) {
    this.ui.toast(`Invitación enviada a ${data.toName}.`, 'good');
  }

  onInviteDeclined(data) {
    this.ui.toast(`${data.byName} prefirió quedarse en la barra.`, 'info');
  }

  onInviteAccepted() {
    sfx.join();
  }

  onGameInvite(data) {
    this.ui.showGameInvite(data);
  }

  onGameInviteAccepted(data) {
    this.ui.toast(`${data.byName || 'Tu amigo'} se ha unido a la mesa.`, 'good');
    sfx.join();
  }

  onGameInviteDeclined(data) {
    this.ui.toast(`${data.byName || 'Tu amigo'} rechazó la invitación.`, 'info');
  }

  onJoinFailed(res, silent) {
    if (silent || this.isInTavern()) {
      this.ui.toast('No pude volver a la sala. Vuelves al menú.', 'warn');
      this.leaveToMenu(true);
    }
  }

  onRaceState(state) {
    this.minigames?.onRaceState(state);
    if (this.minigames?.isOpen) {
      this.overlayOpen = true;
      if (this.scene) this.scene.paused = true;
      this.ui.setMinigameOpen(true);
      this.syncInputState();
    }
    if (!state && !this.minigames?.isOpen) this.minigameClosed();
  }

  onDuelState(state) {
    this.minigames?.onDuelState(state);
    if (this.minigames?.isOpen) {
      this.overlayOpen = true;
      if (this.scene) this.scene.paused = true;
      this.ui.setMinigameOpen(true);
      this.syncInputState();
    }
    if (!state && !this.minigames?.isOpen) this.minigameClosed();
  }

  onBoardState(state) {
    this.minigames?.onBoardState(state);
    if (this.minigames?.isOpen) {
      this.overlayOpen = true;
      if (this.scene) this.scene.paused = true;
      this.ui.setMinigameOpen(true);
      this.syncInputState();
    } else if (!state) {
      this.minigameClosed();
    }
  }

  joinBoard(game, bet = 0) {
    if (!this.isInTavern()) {
      this.ui.toast('Entra en la taberna para sentarte a jugar.', 'info');
      return;
    }
    if (bet > 0 && Save.data.coins < bet) {
      this.ui.toast('No tienes suficientes monedas para esa apuesta.', 'bad');
      return;
    }
    this.ui.closeModal();
    this.net.boardJoin(game, bet);
  }

  minigameClosed() {
    this.overlayOpen = false;
    if (this.scene) this.scene.paused = false;
    this.ui.setMinigameOpen(false);
    this.syncInputState();
    this.ui.refreshStats();
    this.net?.syncProfile?.();
  }

  invitePlayer(to, game) {
    if (!this.isInTavern()) {
      this.ui.toast('Las invitaciones se envían dentro de la taberna.', 'info');
      return;
    }
    if (!to) return;
    sfx.click();
    this.net.invite(to, game);
    this.ui.closeModal();
  }

  inviteToGame(profileId, game) {
    if (!profileId) {
      this.ui.toast('Ese jugador no tiene una carta de perfil a la que invitar.', 'info');
      return Promise.resolve({ ok: false });
    }
    if (!game) return Promise.resolve({ ok: false });
    sfx.click();
    return this.net.gameInvite(profileId, game);
  }

  joinDuelTable() {
    if (!this.isInTavern()) {
      this.ui.toast('Entra en la taberna para sentarte al duelo.', 'info');
      return;
    }
    sfx.join();
    this.ui.closeModal();
    this.net.duelQueue();
  }

  boardReady(ready) {
    this.net.boardReady(ready);
  }

  duelReady(ready) {
    this.net.duelReady(ready);
  }

  duelStart() {
    this.net.duelStart();
  }

  joinRaceLobby() {
    if (!this.isInTavern()) {
      this.ui.toast('Entra en la taberna para correr.', 'info');
      return;
    }
    sfx.join();
    this.ui.closeModal();
    this.net.raceJoin(false);
    this.ui.toast('Buscando pista… espera a que la carrera arranque.', 'info');
  }

  sendChat(text) {
    if (!this.isInTavern()) return;
    const t = String(text || '').trim().slice(0, 80);
    if (!t) return;
    this.net.sendChat(t);
    Save.missionProgress('chat');
    this.ui.refreshStats?.();
    this.ui.closeModal?.();
    sfx.chat();
  }

  sendEmote(emote) {
    if (!this.isInTavern() || !emote) return;
    this.scene?.showEmote?.('you', emote);
    this.net.sendEmote(emote);
    sfx.emote();
  }

  onRoomEmote(data) {
    if (this.scene?.key !== 'tavern' || !data?.emote) return;
    const id = data.playerId === this.net.youId ? 'you' : data.playerId;
    this.scene.showEmote?.(id, data.emote);
  }

  isInTavern() {
    return this.screen === 'game' && this.scene?.key === 'tavern';
  }

  leaveTavern() {
    this._leaving = true;
    this.minigames?.forceCloseAll();
    this.net?.leaveRoom();
    this.ui.closeModal();
    this.ui.hideRoom();
    this.ui.clearChat();
    this.ui.clearInvites();
    this.ui.setChatUI(false);
    this.scene?.destroy?.();
    this.scene = null;
    this.overlayOpen = false;
    this.ui.showMenu();
    this.backdrop?.start();
    setAmbient('tavern');
    this.refreshServerStatus();
    setTimeout(() => { this._leaving = false; }, 400);
  }

  goIslandFromTavern() {
    this._leaving = true;
    this.minigames?.forceCloseAll();
    this.net?.leaveRoom();
    this.ui.closeModal();
    this.ui.hideRoom();
    this.ui.setChatUI(false);
    this.scene?.destroy?.();
    this.scene = null;
    this._leaving = false;
    this.enterIsland();
  }

  leaveToMenu(silent = false) {
    this._leaving = true;
    this.minigames?.forceCloseAll();
    if (this.net?.joined) this.net.leaveRoom();
    this.ui.closeModal();
    this.ui.hideRoom();
    this.ui.setChatUI(false);
    this.scene?.destroy?.();
    this.scene = null;
    this.overlayOpen = false;
    this.ui.showMenu();
    this.backdrop?.start();
    setAmbient('tavern');
    if (!silent) this.refreshServerStatus();
    setTimeout(() => { this._leaving = false; }, 400);
  }

  openPauseMenu() {
    if (this.overlayOpen) return;
    this.ui.openPauseMenu();
  }

  setMuted(value) {
    setMuted(value);
    this.ui?.syncSound?.();
  }

  profileName() { return Save.data.profile?.name || 'Tú'; }
  profileChar() { return Save.data.profile?.char || 'sprout'; }
  profilePet() { return Save.data.profile?.pet || 'cat-orange-0'; }
  petName() { return this.assets.pet(this.profilePet()).name; }

  /* ------------------------------------------------------------------ */
  /* Bucle                                                              */
  /* ------------------------------------------------------------------ */
  _loop(now) {
    const dt = this._last ? Math.min(0.05, (now - this._last) / 1000) : 0;
    this._last = now;
    this._frames++;
    if (!this._fpsStarted) this._fpsStarted = now;
    if (now - this._fpsStarted >= 1000) {
      this.fps = Math.round((this._frames * 1000) / (now - this._fpsStarted));
      this._frames = 0;
      this._fpsStarted = now;
    }
    this._uiTick = (this._uiTick || 0) + dt;
    if (this._uiTick > 0.4) {
      this._uiTick = 0;
      this.ui?.syncBuffChip?.();
    }
    if (this.screen === 'game' && this.scene && !this.overlayOpen) {
      try {
        this.scene.update(dt);
        this.scene.render();
      } catch (err) {
        console.error('Error en el bucle del juego:', err);
      }
    }
    requestAnimationFrame((t) => this._loop(t));
  }

  _debugApi() {
    return {
      app: this,
      Save,
      get ready() { return this.app.ready === true; },
      get fps() { return this.app.fps; },
      get screen() { return this.app.screen; },
      get scene() { return this.app.scene; },
      get zone() { return this.app.scene?.key; },
      get area() { return this.app.scene?.area || this.app.scene?.key; },
      get coins() { return Save.data.coins; },
      get petLevel() { return Save.petLevel(); },
      get cleanLevel() { return Save.cleanLevel(); },
      get cleanXp() { return Save.cleanXp(); },
      get litter() { return this.app.scene?.litterSystem?.items?.filter((l) => !l.dead) || []; },
      get profile() { return Save.data.profile; },
      get profileId() { return Save.profileId(); },
      get buff() { return Save.activeBuff(); },
      get friends() { return this.app.net?.friends || null; },
      get rankings() { return this.app.net?.rankings || null; },
      get roomCode() { return this.app.net?.roomCode; },
      get roomPublic() { return !!this.app.net?.room?.public; },
      get youId() { return this.app.net?.youId; },
      get room() { return this.app.net?.room; },
      get players() { return this.app.scene?.remotes ? [...this.app.scene.remotes.values()] : []; },
      get champion() { return this.app.scene?.champion || this.app.net?.room?.champion || null; },
      get cycle() { return this.app.scene?.cycle?.norm ?? 0; },
      get pinata() { return this.app.net?.room?.pinata || null; },
      get music() { return this.app._roomMusic || null; },
      get rpg() { return Save.rpg(); },
      get rpgStats() { return Save.rpgStats(); },
      get rpgLevel() { return Save.rpgLevel(); },
      get rpgXp() { return Save.rpgXp(); },
      get rpgXpNeeded() { return Save.rpgXpNeeded(); },
      get materials() { return Save.rpg().materials; },
      get gear() { return Save.rpg().gear; },
      get trophies() { return Save.rpg().trophies; },
      get adventure() { return this.app.scene?.key === 'adventure' ? this.app.scene : null; },
      get hp() { return this.app.scene?.hp ?? null; },
      get maxHp() { return this.app.scene?.stats?.maxHp ?? Save.rpgStats().maxHp; },
      get rpgZone() { return this.app.scene?.zone || null; },
      get rpgEnemies() { return this.app.scene ? [...this.app.scene.enemies.values()] : []; },
      get rpgBosses() { return this.app.scene ? [...this.app.scene.bosses.values()] : []; },
      get rpgChests() { return this.app.scene?.chests || []; },
      get rpgBossBar() { return this.app.scene?.bossBar || null; },
      enterIsland: () => this.enterIsland(),
      startAdventure: (coop = true) => this.startAdventure(coop),
      enterAdventure: (coop = true) => this.startAdventure(coop),
      enterAdventureSolo: () => this.enterAdventureSolo(),
      exitAdventure: (target = 'island') => this.exitAdventure(target),
      rpgAttack: () => this.scene?.attack?.(),
      rpgDash: () => this.scene?.dash?.(),
      rpgSkill: () => this.scene?.useSkill?.(),
      rpgHeal: () => this.scene?.quickHeal?.(),
      openRpgMap: () => this.ui.openWorldMap(this.scene),
      openRpgEquipment: () => this.ui.openEquipment(this.scene),
      openRpgInventory: () => this.ui.openEquipment(this.scene),
      equipGear: (id) => Save.equipGear(id),
      unequipGear: (slot) => Save.unequipGear(slot),
      sellRpgGear: (uid) => Save.sellBagGear(uid),
      assignHotbar: (slot, entry) => Save.assignHotbar(slot, entry),
      clearHotbarSlot: (slot) => Save.clearHotbarSlot(slot),
      useRpgQuickSlot: (index) => this.scene?.useQuickSlot?.(index),
      get rpgBag() { return Save.rpg().bag.map((it) => ({ ...it })); },
      get rpgHotbar() { return Save.hotbar(); },
      get rpgBagUsage() { return Save.bagUsage(); },
      get rpgBagCapacity() { return Save.bagCapacity(); },
      get rpgInventoryItems() { return this.ui._rpgInventoryItems?.() || []; },
      forgeGear: (slot) => Save.forgeGear(slot),
      addGear: (id) => Save.addGear(id),
      damageRpgEnemy: (id, amount = 10) => {
        const e = this.scene?.enemies.get(id);
        return e ? this.scene.damageEnemy(e, amount, this.net?.youId || 'solo', {}) : false;
      },
      damageRpgBoss: (id, amount = 10) => {
        const b = this.scene?.bosses.get(id);
        return b ? this.scene.damageBoss(b, amount, this.net?.youId || 'solo', {}) : false;
      },
      wakeRpgBoss: (id) => this.scene?.wakeBoss?.(id),
      openRpgChest: (id) => this.scene?.openChestById?.(id, this.net?.youId || 'solo'),
      setRpgLevel: (level) => {
        const rpg = Save.rpg();
        rpg.level = Math.max(1, Math.min(20, Math.floor(level)));
        rpg.xp = 0;
        Save.persist();
        this.scene && (this.scene.stats = Save.rpgStats());
        this.scene && (this.scene.hp = Save.rpgStats().maxHp);
        this.ui.refreshStats();
        this.ui.syncRpgHud?.(this.scene);
        return Save.rpgStats();
      },
      leaveToMenu: () => this.leaveToMenu(),
      setCycle: (n) => this.scene?.setCycle?.(n),
      sendEmote: (id) => this.sendEmote(id),
      openMissions: () => this.ui.openMissions(),
      openTavernDialog: () => this.ui.openTavernDialog(),
      openFriends: () => this.ui.openFriends(),
      openRanking: () => this.ui.openRanking(),
      openProfileCard: () => this.ui.openProfileCard(this.net?.friends?.me || Save.profileSnapshot()),
      openBar: () => this.ui.openBarMenu(this.scene),
      openJukebox: () => this.ui.openJukebox(),
      createRoom: () => this.net.createRoom(),
      publicTavern: () => this.publicTavern(),
      joinRoom: (code) => this.net.joinRoom(code),
      openShop: () => this.ui.openShop(this.scene),
      openInventory: () => this.ui.openInventory(this.scene),
      invite: (id, game) => this.invitePlayer(id, game),
      inviteToGame: (id, game) => this.inviteToGame(id, game),
      openTableLobby: (game) => this.ui.openTableLobby(this.scene, game),
      teleport: (x, y) => { if (this.scene) { this.scene.player.x = x; this.scene.player.y = y; this.scene.snapCamera(); } },
      spawnLitter: (type, x, y) => this.scene?.litterSystem?.spawn(type, x, y) || null,
      cleanLitter: (id) => {
        const item = this.scene?.litterSystem?.items?.find((l) => l.id === id);
        return item ? this.scene.collectLitter(item) : false;
      },
      joinBoard: (game, bet = 0) => this.joinBoard(game, bet),
      boardStart: (game) => this.net.boardStart(game),
      boardBot: (game) => this.net.boardBot(game),
      boardReady: (ready) => this.boardReady(ready),
      raceBot: () => this.net.raceBot(),
      duelQueue: () => this.net.duelQueue(),
      duelBot: () => this.net.duelBot(),
      duelReady: (ready) => this.duelReady(ready),
      duelStart: () => this.duelStart(),
      duelUnqueue: () => this.net.duelUnqueue(),
      gameInvite: (id, game) => this.inviteToGame(id, game),
      respondGameInvite: (id, accept) => this.net.respondGameInvite(id, accept),
      c4Drop: (col) => this.net.c4Drop(col),
      rpsChoose: (choice) => this.net.rpsChoose(choice),
      bjHit: () => this.net.bjHit(),
      bjStand: () => this.net.bjStand(),
      impostorClue: (text) => this.net.impostorClue(text),
      impostorVote: (id) => this.net.impostorVote(id),
      liarsDiceBid: (count, face) => this.net.liarsDiceBid(count, face),
      liarsDiceCall: () => this.net.liarsDiceCall(),
      pixelDrawingStroke: (points, color, size) => this.net.pixelDrawingStroke(points, color, size),
      pixelDrawingGuess: (text) => this.net.pixelDrawingGuess(text),
      barrelRainMove: (x, y) => this.net.barrelRainMove(x, y),
      useBuff: (id) => this.useBuff(id),
      throwAt: (id, kind) => this.net.throwAt(id, kind),
      pinataHit: () => this.net.pinataHit(),
      pinataCall: () => this.net.pinataCall(),
      setJukebox: (track) => this.net.setJukebox(track),
      friendRequest: (id) => this.net.friendRequest(id),
      friendRespond: (id, accept) => this.net.friendRespond(id, accept),
      friendSearch: (id) => this.net.friendSearch(id),
      friendGift: (id) => this.net.friendGift(id),
      getProfile: (id) => this.net.getProfile(id),
      getRanking: () => this.net.getRanking(),
      syncProfile: () => this.net.syncProfile(),
    };
  }
}

const app = new App();
window.__tabernaApp = app;
app.boot();
