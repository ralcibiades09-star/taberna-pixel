import { io } from 'socket.io-client';
import { Save } from './core/save.js';

/**
 * Puente de red. Las posiciones en la taberna son autoritativas en el cliente
 * (el servidor valida límites y las retransmite); los minijuegos y las salas
 * sí se resuelven en el servidor.
 */
export class Net {
  constructor(app) {
    this.app = app;
    this.socket = null;
    this.connected = false;
    this.joined = false;
    this.youId = null;
    this.roomCode = null;
    this.room = null;
    this.spawn = null;
    this.hasMoved = false;
    this.pendingRoom = null;
    this.profileId = Save.ensureProfileId();
    this.friends = { me: null, friends: [], incoming: [], outgoing: [] };
    this.rankings = { top: [], total: 0, myPosition: null };
    this.profileCache = new Map();
    this._connect();
  }

  _connect() {
    this.socket = io({
      autoConnect: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 12,
      reconnectionDelay: 900,
      timeout: 8000,
    });
    const s = this.socket;
    s.on('connect', () => {
      this.connected = true;
      this.app.ui?.setServerPill?.(`Servidor conectado · ${s.id.slice(0, 4)}`);
      this.registerProfile();
      if (this.pendingRoom) {
        const code = this.pendingRoom;
        this.pendingRoom = null;
        this.joinRoom(code, true);
      }
    });
    s.on('disconnect', () => {
      this.connected = false;
      this.joined = false;
      if (this.app.isInTavern()) {
        this.app.onDisconnected?.();
      }
    });
    s.on('connect_error', () => {
      this.connected = false;
    });
    s.on('room:entered', (data) => {
      this.youId = data.youId;
      this.roomCode = data.code;
      this.joined = true;
      this.spawn = null;
      this.hasMoved = false;
      Save.rememberRoom(data.code);
      this.syncProfile();
      this.app.onRoomEntered?.(data);
    });
    s.on('room:state', (room) => {
      this.room = room;
      if (!this.spawn) {
        const me = room.players?.find((p) => p.id === this.youId);
        if (me) this.spawn = { x: me.x, y: me.y };
      }
      this.app.onRoomState?.(room);
    });
    s.on('room:chat', (msg) => this.app.onRoomChat?.(msg));
    s.on('room:emote', (data) => this.app.onRoomEmote?.(data));
    s.on('room:notice', (msg) => this.app.onRoomNotice?.(msg));
    s.on('room:error', (msg) => this.app.ui?.toast?.(msg.message || 'No pude hacer eso.', 'bad'));
    s.on('room:left', () => {
      this.joined = false;
      this.youId = null;
      this.roomCode = null;
      this.room = null;
      this.spawn = null;
      this.hasMoved = false;
      this.app.onRoomLeft?.();
    });
    s.on('invite:new', (data) => this.app.onInvite?.(data));
    s.on('invite:sent', (data) => this.app.onInviteSent?.(data));
    s.on('invite:declined', (data) => this.app.onInviteDeclined?.(data));
    s.on('invite:expired', (data) => this.app.ui?.removeInvite?.(data?.id));
    s.on('game:invite:new', (data) => this.app.onGameInvite?.(data));
    s.on('game:invite:accepted', (data) => this.app.onGameInviteAccepted?.(data));
    s.on('game:invite:declined', (data) => this.app.onGameInviteDeclined?.(data));
    s.on('game:invite:expired', (data) => {
      this.app.ui?.removeGameInvite?.(data?.id);
    });
    s.on('race:state', (state) => this.app.onRaceState?.(state));
    s.on('duel:state', (state) => this.app.onDuelState?.(state));
    s.on('board:state', (state) => this.app.onBoardState?.(state));

    /* Capa social */
    s.on('profile:me', (profile) => {
      if (!profile?.id) return;
      this.profileId = profile.id;
      if (Save.data.profileId !== profile.id) {
        Save.data.profileId = profile.id;
        Save.persist();
      }
      this.profileCache.set(profile.id, profile);
      this.app.onProfileMe?.(profile);
    });
    s.on('friend:state', (state) => {
      this.friends = state || { me: null, friends: [], incoming: [], outgoing: [] };
      this.app.onFriendState?.(this.friends);
    });
    s.on('friend:request', (data) => this.app.onFriendRequest?.(data));
    s.on('friend:accepted', (data) => this.app.onFriendAccepted?.(data));
    s.on('gift:received', (data) => this.app.onGiftReceived?.(data));
    s.on('ranking:update', (data) => {
      this.rankings = { ...this.rankings, ...data };
      this.app.onRanking?.(this.rankings);
    });
    s.on('buff:set', (data) => this.app.onBuff?.(data));
    s.on('throw:land', (data) => this.app.onThrowLanded?.(data));
    s.on('pinata:spawn', (data) => this.app.onPinataSpawn?.(data));
    s.on('pinata:hit', (data) => this.app.onPinataHit?.(data));
    s.on('pinata:break', (data) => this.app.onPinataBreak?.(data));
    s.on('jukebox:set', (data) => this.app.onJukebox?.(data));
    s.on('rpg:snapshot', (data) => this.app.onRpgSnapshot?.(data));
    s.on('rpg:action', (data) => this.app.onRpgAction?.(data));
    s.on('rpg:event', (data) => this.app.onRpgEvent?.(data));
    s.on('rpg:host', (data) => this.app.onRpgHost?.(data?.hostId));
  }

  profile() {
    return Save.profileSnapshot();
  }

  registerProfile() {
    if (!this.socket?.connected) return;
    this.socket.emit('profile:register', { profile: this.profile() }, (res) => {
      if (res?.ok && res.profile?.id) {
        this.profileId = res.profile.id;
        if (Save.data.profileId !== res.profile.id) {
          Save.data.profileId = res.profile.id;
          Save.persist();
        }
        this.profileCache.set(res.profile.id, res.profile);
      }
    });
  }

  syncProfile() {
    if (!this.socket?.connected) return;
    this.socket.emit('profile:sync', { profile: this.profile() });
  }

  startAdventure() {
    if (!this.connected) {
      this.app.ui?.toast?.('El servidor no responde. Entras en aventura en solitario.', 'info');
      this.app.enterAdventureSolo?.();
      return;
    }
    this.socket.emit('room:adventure', { profile: this.profile() }, (res) => {
      if (!res?.ok) {
        this.app.ui?.toast?.(res?.error || 'No pude abrir la aventura cooperativa.', 'bad');
        this.app.enterAdventureSolo?.();
        return;
      }
      this.pendingRoom = res.code;
    });
  }

  rpgSnapshot(data) {
    if (!this.socket?.connected || !this.joined) return;
    this.socket.emit('rpg:snapshot', data);
  }

  rpgAction(data) {
    if (!this.socket?.connected || !this.joined) return;
    this.socket.emit('rpg:action', data);
  }

  rpgEvent(data) {
    if (!this.socket?.connected || !this.joined) return;
    this.socket.emit('rpg:event', data);
  }

  publicTavern() {
    if (!this.connected) {
      this.app.ui?.toast('El servidor no responde. Intenta de nuevo en un momento.', 'bad');
      return;
    }
    this.socket.emit('room:public', { profile: this.profile() }, (res) => {
      if (!res?.ok) {
        this.app.ui?.toast(res?.error || 'No pude entrar a la taberna pública.', 'bad');
        return;
      }
      this.pendingRoom = res.code;
      this.app.ui?.showPublicWaiting?.(res.code);
    });
  }

  createRoom() {
    if (!this.connected) {
      this.app.ui?.toast('El servidor no responde. Intenta de nuevo en un momento.', 'bad');
      return;
    }
    this.socket.emit('room:create', { profile: this.profile() }, (res) => {
      if (!res?.ok) {
        this.app.ui?.toast(res?.error || 'No pude abrir la taberna.', 'bad');
        return;
      }
      this.pendingRoom = res.code;
      if (!this.joined) this.app.ui?.showRoomWaiting(res.code);
    });
  }

  joinRoom(code, silent = false) {
    if (!this.connected) {
      this.pendingRoom = code;
      this.app.ui?.toast('Conectando al servidor para entrar a la sala…', 'info');
      return;
    }
    this.socket.emit('room:join', { code, profile: this.profile() }, (res) => {
      if (!res?.ok) {
        this.pendingRoom = null;
        this.app.ui?.toast(res?.error || 'No pude entrar a esa sala.', 'bad');
        const err = document.getElementById('join-error');
        if (err) err.textContent = res?.error || 'Esa sala no existe.';
        this.app.onJoinFailed?.(res, silent);
        return;
      }
      this.pendingRoom = null;
      if (!silent) this.app.ui?.closeModal?.();
    });
  }

  leaveRoom() {
    if (!this.socket) return;
    this.socket.emit('room:leave');
    this.joined = false;
    this.pendingRoom = null;
    this.room = null;
    this.spawn = null;
    this.youId = null;
    this.roomCode = null;
    this.hasMoved = false;
  }

  sendMove(x, y, dir, moving) {
    if (!this.joined || !this.socket?.connected) return;
    this.socket.emit('room:move', { x, y, dir, moving });
  }

  sendChat(text) {
    if (!this.joined || !this.socket?.connected) return;
    this.socket.emit('room:chat', { text });
  }

  sendEmote(emote) {
    if (!this.joined || !this.socket?.connected) return;
    this.socket.emit('room:emote', { emote });
  }

  invite(to, game) {
    if (!this.joined) {
      this.app.ui?.toast('Entra en la taberna para invitar a alguien.', 'info');
      return;
    }
    this.socket.emit('invite:send', { to, game }, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude enviar la invitación.', 'bad');
    });
  }

  respondInvite(id, accept) {
    this.socket.emit('invite:respond', { id, accept }, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude responder.', 'bad');
      if (res?.accepted && accept) this.app.onInviteAccepted?.();
    });
  }

  gameInvite(to, game) {
    return new Promise((resolve) => {
      if (!this.socket?.connected) return resolve({ ok: false, error: 'Sin conexión.' });
      this.socket.emit('game:invite', { to, game }, (res) => {
        if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude enviar la invitación.', 'bad');
        else this.app.ui?.toast(`Invitación enviada a ${res.toName || 'tu amigo'}.`, 'good');
        resolve(res || { ok: false });
      });
    });
  }

  respondGameInvite(id, accept) {
    return new Promise((resolve) => {
      if (!this.socket?.connected) return resolve({ ok: false, error: 'Sin conexión.' });
      this.socket.emit('game:invite:respond', { id, accept }, (res) => {
        if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude responder a la invitación.', 'bad');
        else if (res.accepted) this.app.ui?.toast(`Te has sentado en ${res.gameName || 'la mesa'}. ¡A jugar!`, 'good');
        resolve(res || { ok: false });
      });
    });
  }

  raceJoin(ready = false) {
    if (!this.joined) return;
    this.socket.emit('race:join', { ready }, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude unirme a la carrera.', 'bad');
    });
  }

  raceReady(ready) {
    if (!this.joined) return;
    this.socket.emit('race:ready', { ready });
  }

  raceStart() {
    if (!this.joined) return;
    this.socket.emit('race:start');
  }

  raceRestart() {
    if (!this.joined) return;
    this.socket.emit('race:restart');
  }

  raceTap() {
    if (!this.joined) return;
    this.socket.emit('race:tap');
  }

  raceLeave() {
    if (!this.joined) return;
    this.socket.emit('race:leave');
  }

  duelPress() {
    if (!this.joined) return;
    this.socket.emit('duel:press');
  }

  duelLeave() {
    if (!this.joined) return;
    this.socket.emit('duel:leave');
  }

  duelRestart() {
    if (!this.joined) return;
    this.socket.emit('duel:restart');
  }

  boardJoin(game, bet = 0) {
    if (!this.joined) {
      this.app.ui?.toast('Entra en la taberna para sentarte a jugar.', 'info');
      return;
    }
    this.socket.emit('board:join', { game, bet }, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude sentarme a la mesa.', 'bad');
    });
  }

  boardLeave() {
    if (!this.joined) return;
    this.socket.emit('board:leave');
  }

  boardStart(game = null) {
    if (!this.joined) return;
    this.socket.emit('board:start', game ? { game } : {}, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude empezar la partida.', 'bad');
    });
  }

  boardRestart(game = null) {
    if (!this.joined) return;
    this.socket.emit('board:restart', game ? { game } : {}, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude reiniciar la partida.', 'bad');
    });
  }

  boardReady(ready) {
    if (!this.joined) return;
    this.socket.emit('board:ready', { ready }, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude marcar que estás listo.', 'bad');
    });
  }

  c4Drop(col) {
    if (!this.joined) return;
    this.socket.emit('c4:drop', { col }, (res) => {
      if (!res?.ok && res?.error) this.app.ui?.toast(res.error, 'bad');
    });
  }

  rpsChoose(choice) {
    if (!this.joined) return;
    this.socket.emit('rps:choose', { choice }, (res) => {
      if (!res?.ok && res?.error) this.app.ui?.toast(res.error, 'bad');
    });
  }

  bjHit() {
    if (!this.joined) return;
    this.socket.emit('bj:hit', {}, (res) => {
      if (!res?.ok && res?.error) this.app.ui?.toast(res.error, 'bad');
    });
  }

  bjStand() {
    if (!this.joined) return;
    this.socket.emit('bj:stand', {}, (res) => {
      if (!res?.ok && res?.error) this.app.ui?.toast(res.error, 'bad');
    });
  }

  impostorClue(text) {
    if (!this.joined) return;
    this.socket.emit('impostor:clue', { text }, (res) => {
      if (!res?.ok && res?.error) this.app.ui?.toast(res.error, 'bad');
    });
  }

  impostorVote(target) {
    if (!this.joined) return;
    this.socket.emit('impostor:vote', { target }, (res) => {
      if (!res?.ok && res?.error) this.app.ui?.toast(res.error, 'bad');
    });
  }

  liarsDiceBid(count, face) {
    if (!this.joined) return;
    this.socket.emit('liarsDice:bid', { count, face }, (res) => {
      if (!res?.ok && res?.error) this.app.ui?.toast(res.error, 'bad');
    });
  }

  liarsDiceCall() {
    if (!this.joined) return;
    this.socket.emit('liarsDice:call', {}, (res) => {
      if (!res?.ok && res?.error) this.app.ui?.toast(res.error, 'bad');
    });
  }

  pixelDrawingStroke(points, color, size) {
    if (!this.joined) return;
    this.socket.emit('pixelDrawing:stroke', { points, color, size }, (res) => {
      if (!res?.ok && res?.error) this.app.ui?.toast(res.error, 'bad');
    });
  }

  pixelDrawingGuess(text) {
    if (!this.joined) return;
    this.socket.emit('pixelDrawing:guess', { text }, (res) => {
      if (!res?.ok && res?.error) this.app.ui?.toast(res.error, 'bad');
    });
  }

  barrelRainMove(x, y) {
    if (!this.joined) return;
    this.socket.emit('barrelRain:move', { x, y }, (res) => {
      if (!res?.ok && res?.error) this.app.ui?.toast(res.error, 'bad');
    });
  }

  playerProfile(id) {
    if (id === this.youId) return this.profile();
    return this.app.scene?.remotes?.get(id) || null;
  }

  /* ------------------------------------------------------------------ */
  /* Capa social                                                        */
  /* ------------------------------------------------------------------ */
  buffUse(buff, source = 'despensa') {
    if (!this.socket?.connected) return;
    this.socket.emit('buff:use', { buff, source }, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude activar ese poder.', 'bad');
    });
  }

  throwAt(to, kind = 'cake') {
    if (!this.joined) return;
    this.socket.emit('throw:send', { to, kind }, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude lanzar eso.', 'bad');
    });
  }

  pinataHit() {
    if (!this.joined) return;
    this.socket.emit('pinata:hit', {}, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'La piñata se ha escapado.', 'bad');
    });
  }

  pinataCall() {
    if (!this.joined) return;
    this.socket.emit('pinata:call', {}, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'La piñata no puede venir ahora.', 'bad');
      else this.app.ui?.toast('¡Llamaste a la piñata! Que empiece la fiesta.', 'good');
    });
  }

  setJukebox(track) {
    if (!this.joined) return;
    this.socket.emit('jukebox:set', { track }, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'La rockola se atasca.', 'bad');
    });
  }

  duelQueue() {
    if (!this.joined) return;
    this.socket.emit('duel:queue', {}, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude buscar rival.', 'bad');
      else if (res.matched) this.app.ui?.toast('¡Rival encontrado! A la mesa.', 'good');
      else this.app.ui?.toast('Buscando rival… si nadie entra en 10 s, jugarás contra un bot.', 'info');
    });
  }

  duelBot() {
    if (!this.joined) return;
    this.socket.emit('duel:bot', {}, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'El bot no está disponible.', 'bad');
    });
  }

  raceBot() {
    if (!this.joined) return;
    this.socket.emit('race:bot', {}, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude llamar a un rival.', 'bad');
    });
  }

  boardBot(game = null) {
    if (!this.joined) return;
    this.socket.emit('board:bot', game ? { game } : {}, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude sentar a un bot.', 'bad');
    });
  }

  duelUnqueue() {
    if (!this.joined) return;
    this.socket.emit('duel:unqueue', {}, (res) => {
      if (!res?.ok && res?.error) this.app.ui?.toast(res.error, 'bad');
    });
  }

  duelReady(ready) {
    if (!this.joined) return;
    this.socket.emit('duel:ready', { ready }, (res) => {
      if (!res?.ok && res?.error) this.app.ui?.toast(res.error, 'bad');
    });
  }

  duelStart() {
    if (!this.joined) return;
    this.socket.emit('duel:start', {}, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude iniciar el duelo.', 'bad');
    });
  }

  friendRequest(id) {
    return new Promise((resolve) => {
      if (!this.socket?.connected) return resolve({ ok: false, error: 'Sin conexión.' });
      this.socket.emit('friend:request', { id }, (res) => resolve(res || { ok: false }));
    });
  }

  friendRespond(id, accept) {
    return new Promise((resolve) => {
      if (!this.socket?.connected) return resolve({ ok: false, error: 'Sin conexión.' });
      this.socket.emit('friend:respond', { id, accept }, (res) => resolve(res || { ok: false }));
    });
  }

  friendSearch(id) {
    return new Promise((resolve) => {
      if (!this.socket?.connected) return resolve({ ok: false, results: [] });
      this.socket.emit('friend:search', { id }, (res) => resolve(res || { ok: false, results: [] }));
    });
  }

  friendGift(id) {
    return new Promise((resolve) => {
      if (!this.socket?.connected) return resolve({ ok: false, error: 'Sin conexión.' });
      this.socket.emit('friend:gift', { id }, (res) => resolve(res || { ok: false }));
    });
  }

  getProfile(id) {
    return new Promise((resolve) => {
      const cached = this.profileCache.get(id);
      if (!this.socket?.connected) return resolve(cached || null);
      this.socket.emit('profile:get', { id }, (res) => {
        if (res?.ok && res.profile) {
          this.profileCache.set(id, res.profile);
          this.app.ui?.updateProfileCard?.(res.profile);
          resolve(res.profile);
        } else {
          resolve(cached || null);
        }
      });
    });
  }

  getRanking() {
    return new Promise((resolve) => {
      if (!this.socket?.connected) return resolve(this.rankings);
      this.socket.emit('ranking:get', {}, (res) => {
        if (res?.ok) {
          this.rankings = { top: res.top || [], total: res.total || 0, myPosition: res.myPosition || null };
          this.app.ui?.renderRanking?.(this.rankings);
          resolve(this.rankings);
        } else resolve(this.rankings);
      });
    });
  }
}
