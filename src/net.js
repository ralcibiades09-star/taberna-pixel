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
    s.on('race:state', (state) => this.app.onRaceState?.(state));
    s.on('duel:state', (state) => this.app.onDuelState?.(state));
    s.on('board:state', (state) => this.app.onBoardState?.(state));
  }

  profile() {
    return {
      name: Save.data.profile?.name || 'Tabernero',
      char: Save.data.profile?.char || 'sprout',
      pet: Save.data.profile?.pet || 'cat-orange-0',
      petLevel: Save.petLevel(),
    };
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
      this.app.ui?.toast('El servidor no responde. Intenta de nuevo.', 'bad');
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
  }

  sendMove(x, y, dir, moving) {
    if (!this.joined) return;
    this.socket.emit('room:move', { x, y, dir, moving });
  }

  sendChat(text) {
    if (!this.joined) return;
    this.socket.emit('room:chat', { text });
  }

  sendEmote(emote) {
    if (!this.joined) return;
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

  boardStart() {
    if (!this.joined) return;
    this.socket.emit('board:start', {}, (res) => {
      if (!res?.ok) this.app.ui?.toast(res?.error || 'No pude empezar la partida.', 'bad');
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

  playerProfile(id) {
    if (id === this.youId) return this.profile();
    return this.app.scene?.remotes?.get(id) || null;
  }
}
