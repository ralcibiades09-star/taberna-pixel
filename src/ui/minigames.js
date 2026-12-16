import { Save } from '../core/save.js';
import { sfx } from '../core/audio.js';
import { sfxRetro } from '../core/sound.js';
import { escapeHTML, cssUrl, clamp, lerp } from '../core/utils.js';
import { drawCharacter, drawPet, drawSprite, animFrame } from '../game/sprites.js';
import { stepped } from '../core/pixelgrad.js';

const RACE_LABEL = {
  lobby: 'Sala de espera',
  countdown: '¡Preparados!',
  running: '¡En carrera!',
  finished: 'Meta',
};

export class Minigames {
  constructor(app) {
    this.app = app;
    this.race = null;
    this.duel = null;
    this.board = null;
    this.rewardedRaces = new Set();
    this.rewardedDuels = new Set();
    this.rewardedBoards = new Set();
    this.dismissedRaces = new Set();
    this.dismissedDuels = new Set();
    this.dismissedBoards = new Set();
  }

  /** Limpia los Sets de IDs para evitar memory leaks en sesiones largas. */
  pruneOldIds() {
    for (const set of [this.rewardedRaces, this.rewardedDuels, this.rewardedBoards, this.dismissedRaces, this.dismissedDuels, this.dismissedBoards]) {
      if (set.size > 200) {
        const arr = [...set];
        set.clear();
        for (const id of arr.slice(-100)) set.add(id);
      }
    }
  }

  get isOpen() {
    return !!(this.race?.open || this.duel?.open || this.board?.open);
  }

  onBoardState(state) {
    const app = this.app;
    if (!state) {
      if (this.board?.open) this.closeBoard(false);
      return;
    }
    if (!app.net.youId || !state.inGame) {
      if (this.board?.open) this.closeBoard(false);
      return;
    }
    if (this.dismissedBoards.has(state.id) && state.phase === 'finished') return;
    if (!this.board) this.board = new BoardOverlay(app, this);
    this.board.update(state);
    if (state.phase === 'finished') {
      this.rewardBoard(state);
      // Keep the result visible until the player explicitly leaves. An
      // automatic timer can otherwise destroy a newer overlay or the button
      // the player is about to press.
    }
  }

  rewardBoard(state) {
    if (this.rewardedBoards.has(state.id)) return;
    this.rewardedBoards.add(state.id);
    const myId = this.app.net.youId;
    const me = state.players?.find((p) => p.id === myId);
    if (!me) return;
    const bet = me.bet || 0;
    const payout = state.rewards?.[myId] || 0;
    const net = bet > 0 ? payout - bet : payout;
    if (net !== 0) Save.addCoins(net);
    const won = (state.winnerIds || []).includes(myId);
    Save.addStat('boardGames', 1);
    if (won) Save.addStat('wins', 1);
    this.app.ui.refreshStats();
    const prefix = won ? '¡Ganaste' : 'Partida terminada';
    const coinText = net > 0 ? ` · +${net} monedas` : net < 0 ? ` · ${net} monedas` : '';
    this.app.ui.toast(`${prefix} en ${state.name || 'la mesa'}${coinText}.`, won ? 'good' : 'info');
    if (won) this.celebrate();
  }

  /** Lluvia de monedas y confeti en píxel duro al ganar (se limpia sola). */
  celebrate(big = false) {
    if (typeof document === 'undefined') return;
    const layer = document.createElement('div');
    layer.className = 'px-celebrate';
    const colors = ['#f2ce6b', '#e97d8c', '#7fbfb0', '#a8c48a', '#f3e9c6'];
    const n = big ? 44 : 28;
    for (let i = 0; i < n; i++) {
      const el = document.createElement('i');
      const coin = i % 3 === 0;
      el.className = coin ? 'px-coin' : 'px-bit';
      el.style.left = `${Math.round(Math.random() * 100)}%`;
      el.style.animationDelay = `${(Math.random() * 0.9).toFixed(2)}s`;
      el.style.animationDuration = `${(1.4 + Math.random() * 1.1).toFixed(2)}s`;
      if (!coin) el.style.background = colors[i % colors.length];
      layer.appendChild(el);
    }
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 3200);
    sfx.win?.();
  }

  closeBoard(notifyServer = true) {
    if (!this.board) return;
    if (this.board.state?.id) this.dismissedBoards.add(this.board.state.id);
    if (notifyServer) this.app.net.boardLeave();
    this.board.destroy();
    this.board = null;
    this.app.minigameClosed?.();
  }

  onRaceState(state) {
    const app = this.app;
    if (!state) {
      if (this.race?.open) this.closeRace(false);
      return;
    }
    if (!app.net.youId) return;
    const me = state.players?.find((p) => p.id === app.net.youId);
    if (!me && !this.race?.open) return;
    if (this.dismissedRaces.has(state.id) && state.state === 'finished') return;
    if (!this.race) this.race = new RaceOverlay(app, this);
    if (!me) {
      if (this.race.open) this.closeRace(false);
      return;
    }
    this.race.update(state);
    if (state.state === 'finished') this.rewardRace(state);
  }

  rewardRace(state) {
    if (this.rewardedRaces.has(state.id)) return;
    this.rewardedRaces.add(state.id);
    const me = state.players.find((p) => p.id === this.app.net.youId);
    if (!me) return;
    const reward = me.reward || 0;
    if (reward > 0) {
      Save.addCoins(reward);
      this.app.ui.refreshStats();
      Save.addStat('races', 1);
      if (me.rank === 1) Save.addStat('wins', 1);
      this.app.ui.toast(`Carrera terminada: ${me.rank}.º puesto · +${reward} monedas.`, me.rank === 1 ? 'good' : 'info');
      if (me.rank === 1) this.celebrate(true);
    }
  }

  closeRace(notifyServer = true) {
    if (!this.race) return;
    if (this.race.state?.id) this.dismissedRaces.add(this.race.state.id);
    if (notifyServer) this.app.net.raceLeave();
    this.race.destroy();
    this.race = null;
    this.app.minigameClosed?.();
  }

  onDuelState(state) {
    const app = this.app;
    if (!state) {
      if (this.duel?.open) this.closeDuel(false);
      return;
    }
    if (!app.net.youId) return;
    const involved = state.players.includes(app.net.youId);
    if (!involved) return;
    if (this.dismissedDuels.has(state.id) && state.finished) return;
    if (!this.duel) this.duel = new DuelOverlay(app, this);
    this.duel.update(state);
    if (state.finished) this.rewardDuel(state);
  }

  rewardDuel(state) {
    if (this.rewardedDuels.has(state.id)) return;
    this.rewardedDuels.add(state.id);
    const myIndex = state.players.indexOf(this.app.net.youId);
    if (myIndex < 0) return;
    const won = state.winner === this.app.net.youId;
    const reward = won ? 45 : 12;
    Save.addCoins(reward);
    this.app.ui.refreshStats();
    Save.addStat('duels', 1);
    if (won) Save.addStat('wins', 1);
    this.app.ui.toast(won ? `Ganaste el duelo · +${reward} monedas.` : `Duelo perdido, pero te llevas ${reward} monedas.`, won ? 'good' : 'info');
    if (won) this.celebrate();
  }

  closeDuel(notifyServer = true) {
    if (!this.duel) return;
    if (this.duel.state?.id) this.dismissedDuels.add(this.duel.state.id);
    if (notifyServer) this.app.net.duelLeave();
    this.duel.destroy();
    this.duel = null;
    this.app.minigameClosed?.();
  }

  forceCloseAll() {
    if (this.race) this.race.destroy();
    if (this.duel) this.duel.destroy();
    if (this.board) this.board.destroy();
    this.race = null;
    this.duel = null;
    this.board = null;
    this.app.minigameClosed?.();
  }
}

/* ================================================================== */
/* Carrera                                                            */
/* ================================================================== */
class RaceOverlay {
  constructor(app, manager) {
    this.app = app;
    this.manager = manager;
    this.open = false;
    this.state = null;
    this.display = new Map();
    this.hop = new Map();
    this.lastPhase = null;
    this.lastKey = '';
    this.raf = null;
    this.lastTime = 0;
    this.shake = 0;
    this.confetti = [];
    this.open = true;
    this.build();
    this.bindInput();
    this.resize();
    window.addEventListener('resize', this.onResize = () => this.resize());
    this.loop(performance.now());
  }

  build() {
    const layer = document.getElementById('minigame-layer');
    layer.classList.remove('hidden');
    this.app.overlayOpen = true;
    this.app.scene && (this.app.scene.paused = true);
    layer.innerHTML = `
      <div class="mg-shell">
        <canvas class="mg-canvas"></canvas>
        <div class="mg-vignette"></div>
        <header class="mg-head">
          <div>
            <p class="mg-kicker">Minijuego de la taberna</p>
            <h2 class="mg-title">Carrera de Mascotas</h2>
            <p class="mg-room">Sala ${escapeHTML(this.app.net.roomCode || '—')} · 2 a 8 jugadores</p>
          </div>
          <button class="mg-close" type="button" data-close>Abandonar</button>
        </header>
        <div class="mg-main">
          <div class="mg-center" data-center></div>
        </div>
      </div>`;
    this.canvas = layer.querySelector('.mg-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.center = layer.querySelector('[data-center]');
    layer.querySelector('[data-close]').addEventListener('click', () => {
      this.manager.closeRace(true);
    });
    this.keyHandler = (e) => {
      if (!this.open) return;
      if (e.key === ' ' || e.code === 'Space' || e.key.toLowerCase() === 'e') {
        if (document.activeElement?.tagName === 'INPUT') return;
        e.preventDefault();
        this.tap();
      }
    };
    window.addEventListener('keydown', this.keyHandler);
  }

  bindInput() {}

  resize() {
    if (!this.canvas) return;
    const w = Math.round(window.innerWidth / 2);
    const h = Math.round(window.innerHeight / 2);
    this.canvas.width = Math.max(240, w);
    this.canvas.height = Math.max(180, h);
    this.ctx.imageSmoothingEnabled = false;
    this.cw = this.canvas.width;
    this.ch = this.canvas.height;
  }

  update(state) {
    const phaseChanged = this.lastPhase !== state.state;
    this.state = state;
    if (!this.display.size) {
      for (const p of state.players) this.display.set(p.id, p.progress);
    }
    for (const p of state.players) {
      if (!this.display.has(p.id)) this.display.set(p.id, p.progress);
    }
    if (phaseChanged) {
      this.lastPhase = state.state;
      if (state.state === 'countdown') sfx.countdown(3);
      if (state.state === 'running') sfx.go();
      if (state.state === 'finished') {
        const me = state.players.find((p) => p.id === this.app.net.youId);
        if (me?.rank === 1) sfx.win(); else sfx.lose();
        this.spawnConfetti();
      }
    }
    const key = `${state.state}|${state.players.map((p) => `${p.id}:${p.ready ? 1 : 0}`).join(',')}|${state.hostId}|${state.winner}|${state.queueLeft || 0}`;
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.renderCenter();
    }
    this.updateLive();
  }

  renderCenter() {
    const state = this.state;
    const me = state.players.find((p) => p.id === this.app.net.youId);
    if (state.state === 'lobby') {
      const isHost = state.hostId === this.app.net.youId;
      const rows = state.players.map((p) => `
        <div class="mg-lobby-player ${p.ready ? 'ready' : ''}">
          <img src="${cssUrl(this.app.assets.pet(p.pet).portrait)}" alt="" />
          <span>${escapeHTML(p.name)}${p.id === this.app.net.youId ? ' (tú)' : p.bot ? ' · bot' : ''} · ${p.ready ? 'listo' : 'esperando'}</span>
        </div>`).join('');
      const allReady = state.players.every((p) => p.ready);
      this.center.innerHTML = `
        <p class="mg-kicker">Carrera de mascotas · sala ${escapeHTML(this.app.net.roomCode || '—')} · ${state.players.length}/${state.max || 8} asientos</p>
        <div class="mg-big" style="font-size:clamp(38px,7vw,64px)">Sala de mesa compartida</div>
        <p class="mg-sub">Todos tocan su propio botón para correr. Gana la primera mascota que cruce la meta. Mínimo 2 jugadores. La carrera empieza cuando el anfitrión pulse «Iniciar Partida» o cuando todos estén listos.</p>
        <div class="mg-lobby">${rows}</div>
        <div class="mg-actions">
          <button class="btn ${me?.ready ? 'btn-secondary' : 'btn-primary'}" type="button" data-ready>${me?.ready ? 'Cancelar listo' : 'Estoy Listo'}</button>
          ${isHost ? `<button class="btn btn-primary" type="button" data-start ${state.players.length >= 2 ? '' : 'disabled'}>Iniciar Partida</button>` : `<button class="btn btn-secondary" type="button" disabled>Esperando al anfitrión…</button>`}
          <button class="btn btn-secondary" type="button" data-invite>✉ Invitar a Jugar</button>
          <button class="btn btn-ghost" type="button" data-bot ${state.players.length < 2 && !state.players.some((p) => p.bot) ? '' : 'disabled'}>Jugar contra Bot</button>
          <button class="btn btn-ghost" type="button" data-leave>Salir</button>
        </div>
        <p class="mg-footer-note">${allReady && state.players.length >= 2 ? 'Todos listos: la carrera arranca sola en un instante.' : 'El bot solo entra si pulsas «Jugar contra Bot».'}</p>`;
      this.center.querySelector('[data-ready]')?.addEventListener('click', () => {
        this.app.net.raceReady(!me?.ready);
        sfx.click();
      });
      this.center.querySelector('[data-start]')?.addEventListener('click', () => { this.app.net.raceStart(); sfx.go(); });
      this.center.querySelector('[data-invite]')?.addEventListener('click', () => this.app.ui.openGameInviteFriends('race'));
      this.center.querySelector('[data-bot]')?.addEventListener('click', () => { this.app.net.raceBot(); sfx.click(); });
      this.center.querySelector('[data-leave]')?.addEventListener('click', () => this.manager.closeRace(true));
    } else if (state.state === 'countdown') {
      this.center.innerHTML = `
        <p class="mg-sub">Coloca los dedos sobre el botón…</p>
        <div class="mg-big" data-countdown>3</div>
        <p class="mg-sub">¡No te duermas! La mascota corre sola hacia la meta.</p>`;
    } else if (state.state === 'running') {
      this.center.innerHTML = `
        <div class="mg-big" style="font-size:clamp(34px,6vw,58px)">¡A correr!</div>
        <div class="race-board" data-board></div>
        <div class="mg-actions">
          <button class="mg-tap" type="button" data-tap>¡CORRE!</button>
        </div>
        <p class="mg-footer-note">También puedes pulsar Espacio. Cada toque da un impulso; hay un pequeño enfriamiento.</p>`;
      const tap = this.center.querySelector('[data-tap]');
      const handler = (e) => { e.preventDefault(); this.tap(); };
      tap.addEventListener('pointerdown', handler);
      this.updateLive();
    } else if (state.state === 'finished') {
      const sorted = [...state.players].sort((a, b) => {
        if (a.finished && b.finished) return a.rank - b.rank;
        if (a.finished) return -1;
        if (b.finished) return 1;
        return b.progress - a.progress;
      });
      const podium = sorted.slice(0, 3).map((p, i) => `
        <div class="podium-col podium-${i + 1}">
          <img src="${cssUrl(this.app.assets.pet(p.pet).portrait)}" alt="" />
          <strong>${escapeHTML(p.name)}</strong>
          <div class="podium-base">${i + 1}</div>
        </div>`).join('');
      const mePos = sorted.findIndex((p) => p.id === this.app.net.youId) + 1;
      this.center.innerHTML = `
        <p class="mg-kicker">Carrera terminada</p>
        <div class="mg-big" style="font-size:clamp(36px,6.4vw,60px)">${mePos === 1 ? '¡Has ganado!' : `${mePos}.º puesto`}</div>
        <div class="podium">${podium}</div>
        <p class="mg-sub">${mePos === 1 ? 'Tu mascota cruza la meta entre aplausos.' : 'La próxima vez, un toque más rápido.'} Las monedas ya están en tu bolsillo.</p>
        <div class="mg-actions"><button class="btn btn-primary" type="button" data-restart>🔄 Jugar de Nuevo</button><button class="btn btn-secondary" type="button" data-leave>Volver a la taberna</button></div>`;
      this.center.querySelector('[data-restart]')?.addEventListener('click', () => {
        sfxRetro.ui();
        this.app.net.raceRestart();
      });
      this.center.querySelector('[data-leave]')?.addEventListener('click', () => this.manager.closeRace(true));
    }
  }

  updateLive() {
    const state = this.state;
    if (!state) return;
    if (state.state === 'running') {
      const board = this.center.querySelector('[data-board]');
      if (board) {
        const sorted = [...state.players].sort((a, b) => b.progress - a.progress);
        board.innerHTML = sorted.map((p) => {
          const disp = this.display.get(p.id) ?? p.progress;
          const mine = p.id === this.app.net.youId;
          return `<div class="race-lane ${mine ? 'me' : ''} ${p.finished ? 'finished' : ''}">
            <img src="${cssUrl(this.app.assets.pet(p.pet).portrait)}" alt="" />
            <div class="lane-copy">
              <div class="lane-name"><span>${escapeHTML(p.name)}${mine ? ' · tú' : ''}</span><b>${Math.floor(disp)}%</b></div>
              <div class="lane-bar"><i style="width:${clamp(disp, 0, 100)}%"></i></div>
            </div>
          </div>`;
        }).join('');
      }
    }
    if (state.state === 'countdown') {
      const el = this.center.querySelector('[data-countdown]');
      if (el) {
        const ms = Math.max(0, state.countdownEnd - Date.now());
        const n = Math.ceil(ms / 1000);
        el.textContent = n > 0 ? String(n) : '¡YA!';
      }
    }
  }

  tap() {
    if (!this.state || this.state.state !== 'running') return;
    const now = performance.now();
    if (this._lastTap && now - this._lastTap < 85) return;
    this._lastTap = now;
    this.app.net.raceTap();
    this.hop.set(this.app.net.youId, 1);
    sfx.tap();
    this.shake = Math.min(2, this.shake + 0.7);
  }

  spawnConfetti() {
    for (let i = 0; i < 80; i++) {
      this.confetti.push({
        x: Math.random() * this.cw, y: -10 - Math.random() * 100,
        vx: (Math.random() - 0.5) * 40, vy: 20 + Math.random() * 60,
        color: ['#f2ce6b', '#c15160', '#7fbfb0', '#a8c48a', '#f3e9c6'][i % 5],
        size: 2 + (i % 2), life: 0,
      });
    }
  }

  loop(now) {
    if (!this.open) return;
    const dt = Math.min(0.05, (now - (this.lastTime || now)) / 1000);
    this.lastTime = now;
    for (const [id, p] of this.state?.players?.map((p) => [p.id, p]) || []) {
      const target = p.progress;
      const cur = this.display.get(id) ?? target;
      this.display.set(id, p.finished ? target : lerp(cur, target, Math.min(1, dt * 10)));
    }
    this.hop.forEach((v, k) => this.hop.set(k, Math.max(0, v - dt * 4)));
    this.shake = Math.max(0, this.shake - dt * 6);
    for (const c of this.confetti) {
      c.life += dt; c.vy += 60 * dt; c.x += c.vx * dt; c.y += c.vy * dt;
    }
    this.confetti = this.confetti.filter((c) => c.y < this.ch + 20);
    this.updateLive();
    this.draw(now / 1000);
    this.raf = requestAnimationFrame((t) => this.loop(t));
  }

  draw(t) {
    const ctx = this.ctx;
    const w = this.cw, h = this.ch;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    // cielo y bosque
    ctx.fillStyle = '#1d1526';
    ctx.fillRect(0, 0, w, h);
    const sky = stepped(ctx.createLinearGradient(0, 0, 0, h * 0.55), [[0, '#2b2033'], [1, '#5c3b31']], 5);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h * 0.55);
    // luna y estrellas
    for (let i = 0; i < 34; i++) {
      const x = ((i * 73 + t * 2) % w);
      const y = (i * 29) % Math.max(30, h * 0.32);
      ctx.globalAlpha = 0.3 + 0.4 * Math.sin(t * 2 + i);
      ctx.fillStyle = '#f3e9c6';
      ctx.fillRect(x, y, 1, 1);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#f3e9c6';
    ctx.beginPath();
    ctx.arc(w * 0.8, h * 0.14, Math.max(12, w * 0.035), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ddcf9d';
    ctx.beginPath();
    ctx.arc(w * 0.79, h * 0.145, Math.max(10, w * 0.028), 0, Math.PI * 2);
    ctx.fill();
    // árboles silueta
    ctx.fillStyle = '#1b2a24';
    for (let i = 0; i < 18; i++) {
      const x = (i * 79) % (w + 80) - 40;
      const base = h * 0.36;
      ctx.beginPath();
      ctx.moveTo(x, base);
      ctx.lineTo(x + 22, base - 48 - (i % 3) * 14);
      ctx.lineTo(x + 44, base);
      ctx.closePath();
      ctx.fill();
    }
    // valla y pista
    const trackTop = h * 0.25;
    const trackBot = h * 0.87;
    const trackLeft = Math.max(34, w * 0.08);
    const trackRight = w - Math.max(52, w * 0.09);
    ctx.fillStyle = '#2f3a2c';
    ctx.fillRect(0, trackTop - 8, w, 8);
    ctx.fillStyle = '#4a2d22';
    ctx.fillRect(0, trackBot, w, h - trackBot);
    // pancartas
    const colors = ['#c15160', '#f2ce6b', '#7fbfb0', '#a8c48a'];
    for (let i = 0; i < 22; i++) {
      const x = (i * 47) % (w + 30) - 15;
      ctx.fillStyle = colors[i % 4];
      ctx.beginPath();
      ctx.moveTo(x, 6);
      ctx.lineTo(x + 16, 6);
      ctx.lineTo(x + 8, 22);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#3a2832';
    ctx.fillRect(0, 22, w, 2);
    // pista
    const n = Math.max(1, this.state?.players?.length || 1);
    const laneH = Math.min(78, (trackBot - trackTop - 20) / n);
    const lanesTop = trackTop + 10;
    const lanesBot = lanesTop + laneH * n;
    ctx.fillStyle = '#4f3c2f';
    ctx.fillRect(trackLeft - 10, lanesTop - 4, trackRight - trackLeft + 30, lanesBot - lanesTop + 8);
    for (let i = 0; i < n; i++) {
      const y = lanesTop + i * laneH;
      ctx.fillStyle = i % 2 ? '#6d5a43' : '#7c664b';
      ctx.fillRect(trackLeft - 10, y, trackRight - trackLeft + 30, laneH - 2);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(trackLeft - 10, y + 2, trackRight - trackLeft + 30, 2);
      // líneas discontinuas
      if (i > 0) {
        ctx.fillStyle = 'rgba(243,233,198,0.2)';
        for (let x = trackLeft; x < trackRight; x += 22) ctx.fillRect(x, y - 1, 10, 1);
      }
    }
    // salida y meta
    ctx.fillStyle = 'rgba(23,18,30,0.5)';
    ctx.fillRect(trackLeft - 12, lanesTop - 4, 4, lanesBot - lanesTop + 8);
    // meta a cuadros
    const fw = Math.max(8, w * 0.014);
    for (let y = lanesTop; y < lanesBot; y += 8) {
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = (Math.floor(y / 8) + k) % 2 ? '#f3e9c6' : '#2b2033';
        ctx.fillRect(trackRight + k * fw, y, fw, 8);
      }
    }
    ctx.fillStyle = '#f3e9c6';
    ctx.fillRect(trackRight - 1, lanesTop - 16, 2, lanesBot - lanesTop + 24);
    // mascotas
    const players = [...(this.state?.players || [])].sort((a, b) => (a.rank || 99) - (b.rank || 99));
    players.forEach((p, i) => {
      const y = lanesTop + i * laneH + laneH - 4;
      const progress = this.display.get(p.id) ?? p.progress;
      const x = trackLeft + (progress / 100) * (trackRight - trackLeft - 14);
      const def = this.app.assets.pet(p.pet);
      const hop = (this.hop.get(p.id) || 0) * 4;
      const bob = Math.sin(t * 16 + i) * 1.4;
      ctx.save();
      ctx.fillStyle = 'rgba(20,12,22,0.35)';
      ctx.fillRect(x - 9, y - 2, 20, 4);
      drawPet(ctx, this.app.assets, def, x, y - hop, 'right', animFrame(t + i * 0.17, 10), { moving: true, bob, scale: 2 });
      ctx.font = '8px "Jersey 10", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = p.id === this.app.net.youId ? '#f2ce6b' : '#f3e9c6';
      ctx.fillText(`${p.name} · ${Math.round(progress)}%`, Math.min(trackRight - 4, Math.max(trackLeft + 30, x)), y + 12);
      ctx.restore();
    });
    // público
    for (let i = 0; i < 18; i++) {
      const x = trackLeft + i * ((trackRight - trackLeft) / 18) + 4;
      const y = lanesBot + 18;
      ctx.fillStyle = '#241a2c';
      ctx.fillRect(x, y, 5, 7);
      ctx.fillStyle = '#3a2832';
      ctx.fillRect(x + 1, y - 3, 3, 3);
      ctx.fillStyle = '#f3e9c6';
      ctx.fillRect(x + 2, y - 2, 1, 1);
    }
    // garabatos de velocidad / polvo
    ctx.globalAlpha = 0.4;
    for (let i = 0; i < 10; i++) {
      const x = (t * 65 + i * 83) % w;
      const y = trackTop + ((i * 37) % (trackBot - trackTop));
      ctx.fillStyle = '#d8c08a';
      ctx.fillRect(x, y, 8, 1);
    }
    ctx.globalAlpha = 1;
    // confeti
    for (const c of this.confetti) {
      ctx.globalAlpha = Math.max(0, 1 - c.life / 3);
      ctx.fillStyle = c.color;
      ctx.fillRect(c.x, c.y, c.size, c.size);
    }
    ctx.globalAlpha = 1;
  }

  destroy() {
    this.open = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
    window.removeEventListener('keydown', this.keyHandler);
    window.removeEventListener('resize', this.onResize);
    this.app.overlayOpen = false;
    this.app.ui.setMinigameOpen(false);
    if (this.app.scene) this.app.scene.paused = false;
    this.manager?.pruneOldIds?.();
  }
}

/* ================================================================== */
/* Duelo                                                              */
/* ================================================================== */
class DuelOverlay {
  constructor(app, manager) {
    this.app = app;
    this.manager = manager;
    this.open = true;
    this.state = null;
    this.lastPhase = null;
    this.lastKey = '';
    this.flash = 0;
    this.shake = 0;
    this.raf = null;
    this.lastTime = 0;
    this.displayScores = [0, 0];
    this.build();
    this.resize();
    this.onResize = () => this.resize();
    window.addEventListener('resize', this.onResize);
    this.keyHandler = (e) => {
      if (!this.open) return;
      if (e.key === ' ' || e.code === 'Space') {
        if (document.activeElement?.tagName === 'INPUT') return;
        e.preventDefault();
        this.press();
      }
    };
    window.addEventListener('keydown', this.keyHandler);
    this.loop(performance.now());
  }

  build() {
    const layer = document.getElementById('minigame-layer');
    layer.classList.remove('hidden');
    this.app.overlayOpen = true;
    if (this.app.scene) this.app.scene.paused = true;
    layer.innerHTML = `
      <div class="mg-shell">
        <canvas class="mg-canvas"></canvas>
        <div class="mg-vignette"></div>
        <header class="mg-head">
          <div>
            <p class="mg-kicker">Minijuego de la taberna</p>
            <h2 class="mg-title">Duelo de Reflejos</h2>
            <p class="mg-room">Mesa de cartas · sala ${escapeHTML(this.app.net.roomCode || '—')}</p>
          </div>
          <button class="mg-close" type="button" data-close disabled>En duelo</button>
        </header>
        <div class="duel-top" data-top></div>
        <div class="mg-main">
          <div class="mg-center" data-center></div>
        </div>
      </div>`;
    this.canvas = layer.querySelector('.mg-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.center = layer.querySelector('[data-center]');
    this.top = layer.querySelector('[data-top]');
    layer.querySelector('[data-close]').addEventListener('click', () => {
      if (this.state?.finished) this.manager.closeDuel(true);
    });
  }

  resize() {
    if (!this.canvas) return;
    const w = Math.round(window.innerWidth / 2);
    const h = Math.round(window.innerHeight / 2);
    this.canvas.width = Math.max(240, w);
    this.canvas.height = Math.max(180, h);
    this.ctx.imageSmoothingEnabled = false;
    this.cw = this.canvas.width;
    this.ch = this.canvas.height;
  }

  update(state) {
    this.state = state;
    const phaseChanged = this.lastPhase !== state.phase;
    this.lastPhase = state.phase;
    if (phaseChanged) {
      if (state.phase === 'ready') sfx.countdown(1);
      if (state.phase === 'wait') this.flash = 0;
      if (state.phase === 'draw') { sfx.draw(); this.flash = 1; }
      if (state.phase === 'round-end') sfx.click();
      if (state.phase === 'finished') {
        const won = state.winner === this.app.net.youId;
        if (won) sfx.win(); else sfx.lose();
      }
    }
    const key = `${state.phase}|${state.round}|${state.scores.join('-')}|${state.lastResult?.text || ''}|${state.finished}`;
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.renderCenter();
    }
    const close = document.querySelector('#minigame-layer [data-close]');
    if (close) {
      close.disabled = !state.finished;
      close.textContent = state.finished ? 'Volver a la taberna' : 'En duelo';
      close.onclick = () => { if (this.state?.finished) this.manager.closeDuel(true); };
    }
  }

  renderCenter() {
    const state = this.state;
    if (!state) return;
    const [a, b] = state.players;
    const meIdx = state.players.indexOf(this.app.net.youId);
    const myScore = state.scores[state.players.findIndex((id) => id === this.app.net.youId)] ?? 0;
    const rivalScore = state.scores[1 - meIdx] ?? 0;
    const profileA = state.profiles?.[a] || this.app.net.playerProfile?.(a) || this.app.scene?.remotes?.get(a) || { name: 'Jugador', char: 'sprout', pet: 'cat-orange-0' };
    const profileB = state.profiles?.[b] || this.app.net.playerProfile?.(b) || this.app.scene?.remotes?.get(b) || { name: 'Jugador', char: 'noche', pet: 'cat-white-0' };
    const pA = a === this.app.net.youId ? { name: 'Tú', char: this.app.profileChar(), pet: this.app.profilePet() } : profileA;
    const pB = b === this.app.net.youId ? { name: 'Tú', char: this.app.profileChar(), pet: this.app.profilePet() } : profileB;
    const roundsWonA = state.scores[0];
    const roundsWonB = state.scores[1];
    const pips = Array.from({ length: 5 }, (_, i) => {
      const idx = i + 1;
      const aWon = i < roundsWonA;
      const bWon = i < roundsWonB;
      return `<i class="${aWon ? 'a' : bWon ? 'b' : ''}"></i>`;
    }).join('');
    const scoreHTML = `
      <div class="duel-scores">
        <div class="duel-score ${myScore > rivalScore ? 'win' : ''}"><img src="${cssUrl(this.app.assets.character(pA.char).portrait)}" alt="" /><div><span>${escapeHTML(pA.name)}</span><b>${roundsWonA}</b></div></div>
        <span class="mg-kicker" style="margin:0">ronda ${state.round}</span>
        <div class="duel-score ${rivalScore > myScore ? 'win' : ''}"><img src="${cssUrl(this.app.assets.character(pB.char).portrait)}" alt="" /><div><span>${escapeHTML(pB.name)}</span><b>${roundsWonB}</b></div></div>
      </div>
      <div class="duel-rounds">${pips}</div>`;
    this.top.innerHTML = scoreHTML;
    if (state.finished) {
      const won = state.winner === this.app.net.youId;
      this.center.innerHTML = `
        <div class="duel-result">
          <h3>${won ? '¡Ganas el duelo!' : 'Duelo perdido'}</h3>
          <p>Marcador final ${state.scores[0]} – ${state.scores[1]}. Las monedas ya están contadas.</p>
        </div>
        <div class="mg-actions"><button class="btn btn-primary" type="button" data-restart>🔄 Jugar de Nuevo</button><button class="btn btn-secondary" type="button" data-leave>Volver a la taberna</button></div>`;
      this.center.querySelector('[data-restart]')?.addEventListener('click', () => {
        sfxRetro.ui();
        this.app.net.duelRestart();
      });
      this.center.querySelector('[data-leave]')?.addEventListener('click', () => this.manager.closeDuel(true));
      return;
    }
    let big = '';
    let sub = '';
    let btn = '';
    if (state.phase === 'ready') {
      big = 'Prepara la mano';
      sub = `Ronda ${state.round}. Cuando aparezca la señal, toca el botón o pulsa Espacio.`;
      btn = `<button class="mg-tap hint" type="button" disabled>Espera…</button>`;
    } else if (state.phase === 'wait') {
      big = '…';
      sub = 'No te adelantes. Si tocas antes de la señal, pierdes la ronda.';
      btn = `<button class="mg-tap" data-press type="button">¡Espera la señal!</button>`;
    } else if (state.phase === 'draw') {
      big = '¡DESENVAINA!';
      sub = '¡Ahora! Toca con toda tu alma.';
      btn = `<button class="mg-tap" data-press type="button">¡DESENVAINA!</button>`;
    } else if (state.phase === 'round-end') {
      const r = state.lastResult;
      big = r?.winner === meIdx ? '¡Punto para ti!' : r?.falseStart ? 'Salida en falso' : 'Punto para el rival';
      sub = r?.text || 'Siguiente ronda…';
      btn = `<button class="mg-tap hint" type="button" disabled>Respira…</button>`;
    }
    this.center.innerHTML = `
      <div class="mg-big" style="font-size:clamp(30px,5.6vw,58px)">${big}</div>
      <p class="mg-sub">${escapeHTML(sub)}</p>
      <div class="mg-actions">${btn}</div>`;
    this.center.querySelector('[data-press]')?.addEventListener('pointerdown', (e) => { e.preventDefault(); this.press(); });
  }

  press() {
    if (!this.state) return;
    if (!['wait', 'draw'].includes(this.state.phase)) return;
    const now = performance.now();
    if (this._lastPress && now - this._lastPress < 120) return;
    this._lastPress = now;
    this.app.net.duelPress();
    this.shake = 1;
    sfx.tap();
  }

  loop(now) {
    if (!this.open) return;
    const dt = Math.min(0.05, (now - (this.lastTime || now)) / 1000);
    this.lastTime = now;
    this.flash = Math.max(0, this.flash - dt * 2);
    this.shake = Math.max(0, this.shake - dt * 4);
    this.draw(now / 1000);
    this.raf = requestAnimationFrame((t) => this.loop(t));
  }

  draw(t) {
    const ctx = this.ctx;
    const w = this.cw, h = this.ch;
    if (!w || !h) return;
    const state = this.state;
    const shakeX = this.shake > 0 ? Math.round(Math.sin(t * 90) * this.shake * 3) : 0;
    const shakeY = this.shake > 0 ? Math.round(Math.cos(t * 70) * this.shake * 2) : 0;
    ctx.save();
    ctx.translate(shakeX, shakeY);
    // fondo de taberna
    ctx.fillStyle = '#1d1526';
    ctx.fillRect(-4, -4, w + 8, h + 8);
    const wall = this.app.assets.img('tiles/wall-panel.png');
    if (wall) {
      for (let x = -24; x < w; x += 96) ctx.drawImage(wall, x, -8, 96, 96);
    }
    ctx.fillStyle = '#2f2136';
    ctx.fillRect(0, 88, w, h - 88);
    const woods = (this.app.assets.manifest.tiles.wood || []).map((p) => this.app.assets.img(p)).filter(Boolean);
    for (let y = 88; y < h; y += 32) for (let x = 0; x < w; x += 32) {
      const img = woods[(x / 32 + y / 32) % woods.length];
      if (img) ctx.drawImage(img, x, y, 32, 32);
    }
    // mesa central
    const table = this.app.assets.img('props/table-cards.png');
    const tableW = Math.min(300, w * 0.62);
    const tableH = tableW * (40 / 56);
    const tx = w / 2 - tableW / 2;
    const ty = h * 0.56;
    if (table) ctx.drawImage(table, tx, ty, tableW, tableH);
    // alfombra y decoración de la taberna
    const rug = this.app.assets.img('props/rug-red.png');
    if (rug) ctx.drawImage(rug, w / 2 - 150, ty + tableH * 0.05, 300, 188);
    const chand = this.app.assets.img('props/chandelier.png');
    if (chand) ctx.drawImage(chand, w / 2 - 48, 6, 96, 68);
    const barrel = this.app.assets.img('props/barrel.png');
    if (barrel) { ctx.drawImage(barrel, 26, h * 0.62, 32, 44); ctx.drawImage(barrel, w - 58, h * 0.62, 32, 44); }
    const plant = this.app.assets.img('objects/furniture/furn-plant-tall.png');
    if (plant) { ctx.drawImage(plant, 50, h * 0.52, 22, 54); ctx.drawImage(plant, w - 72, h * 0.52, 22, 54); }
    // estandarte
    ctx.fillStyle = '#2b2033';
    ctx.fillRect(w / 2 - 52, 24, 104, 22);
    ctx.strokeStyle = '#f2ce6b';
    ctx.strokeRect(w / 2 - 51.5, 24.5, 103, 21);
    ctx.fillStyle = '#f2ce6b';
    ctx.font = '14px "Jersey 10", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('MESA DE DUELO', w / 2, 39);
    // luz de velas
    const glow = stepped(ctx.createRadialGradient(w / 2, ty + tableH * 0.35, 8, w / 2, ty + tableH * 0.35, w * 0.34), [[0, 'rgba(255,200,110,0.19)'], [1, 'rgba(255,200,110,0)']], 5);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    // personajes
    const left = state?.players?.[0];
    const right = state?.players?.[1];
    const profiles = this.app.scene?.remotes;
    const pA = left === this.app.net.youId
      ? { char: this.app.profileChar(), pet: this.app.profilePet() }
      : profiles?.get(left) || { char: 'sprout', pet: 'cat-orange-0' };
    const pB = right === this.app.net.youId
      ? { char: this.app.profileChar(), pet: this.app.profilePet() }
      : profiles?.get(right) || { char: 'noche', pet: 'cat-white-0' };
    drawCharacter(ctx, this.app.assets, this.app.assets.character(pA.char), w * 0.22, ty + tableH * 0.6, 'right', 0, {
      moving: false, scale: 2, bob: Math.sin(t * 2) * 1,
    });
    drawCharacter(ctx, this.app.assets, this.app.assets.character(pB.char), w * 0.78, ty + tableH * 0.6, 'left', 0, {
      moving: false, scale: 2, bob: Math.sin(t * 2 + 1.4) * 1,
    });
    drawPet(ctx, this.app.assets, this.app.assets.pet(pA.pet), w * 0.14, ty + tableH * 0.85, 'right', animFrame(t, 4), { moving: false, scale: 2, bob: Math.sin(t * 2.2) * 1 });
    drawPet(ctx, this.app.assets, this.app.assets.pet(pB.pet), w * 0.86, ty + tableH * 0.85, 'left', animFrame(t + 1, 4), { moving: false, scale: 2, bob: Math.sin(t * 2.2 + 1) * 1 });
    // resplandor de la campana en el momento
    if (state?.phase === 'draw') {
      const r = 18 + Math.sin(t * 20) * 4;
      ctx.fillStyle = 'rgba(242,206,107,0.3)';
      ctx.beginPath();
      ctx.arc(w / 2, ty + tableH * 0.4, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // flash
    if (this.flash > 0) {
      ctx.globalAlpha = this.flash * 0.5;
      ctx.fillStyle = '#fff3c9';
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    // viñeta
    const vig = stepped(ctx.createRadialGradient(w / 2, h / 2, 50, w / 2, h / 2, Math.max(w, h) * 0.7), [[0, 'rgba(0,0,0,0)'], [1, 'rgba(12,8,16,0.66)']], 5);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  destroy() {
    this.open = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.keyHandler);
    window.removeEventListener('resize', this.onResize);
    this.app.overlayOpen = false;
    this.app.ui.setMinigameOpen(false);
    if (this.app.scene) this.app.scene.paused = false;
    this.manager?.pruneOldIds?.();
  }
}

/* ================================================================== */
/* Juegos de mesa                                                     */
/* ================================================================== */
const RPS_META = {
  rock: { label: 'Piedra', icon: '✊' },
  paper: { label: 'Papel', icon: '📜' },
  scissors: { label: 'Tijera', icon: '✂' },
};

class BoardOverlay {
  constructor(app, manager) {
    this.app = app;
    this.manager = manager;
    this.open = true;
    this.state = null;
    this.lastPhase = null;
    this.lastKey = '';
    this.myChoice = null;
    this.myVote = null;
    this.lastRound = 0;
    this.raf = null;
    this.lastTime = 0;
    this.confetti = [];
    this.motes = Array.from({ length: 22 }, (_, i) => ({
      x: (i * 83) % 640, y: (i * 47) % 360, p: i * 0.7, s: 1 + (i % 2),
    }));
    this._keyHandler = (e) => {
      if (!this.open) return;
      if (e.key === 'Escape') { e.preventDefault(); this.manager.closeBoard(true); }
    };
    window.addEventListener('keydown', this._keyHandler);
    this.build();
    this.resize();
    this.onResize = () => this.resize();
    window.addEventListener('resize', this.onResize);
    this._canvasListeners = [];
    this.loop(performance.now());
  }

  build() {
    const layer = document.getElementById('minigame-layer');
    layer.classList.remove('hidden');
    this.app.overlayOpen = true;
    if (this.app.scene) this.app.scene.paused = true;
    layer.innerHTML = `
      <div class="mg-shell">
        <canvas class="mg-canvas"></canvas>
        <div class="mg-vignette"></div>
        <header class="mg-head">
          <div>
            <p class="mg-kicker">Juego de mesa · La Taberna Central</p>
            <h2 class="mg-title" data-board-title>Mesa de juegos</h2>
            <p class="mg-room">Sala ${escapeHTML(this.app.net.roomCode || '—')} · apuestas opcionales</p>
          </div>
          <div style="display:flex;gap:8px;"><button class="mg-close" type="button" data-mg-fs style="background:#2b2033;border-color:#f2ce6b;color:#f2ce6b;">⛶ Pantalla Grande</button><button class="mg-close" type="button" data-close>Salir de la mesa</button></div>
        </header>
        <div class="mg-main">
          <div class="mg-center board-center" data-center></div>
        </div>
      </div>`;
    this.canvas = layer.querySelector('.mg-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.center = layer.querySelector('[data-center]');
    this.titleEl = layer.querySelector('[data-board-title]');
    layer.querySelector('[data-close]').addEventListener('click', () => this.manager.closeBoard(true));
    layer.querySelector('[data-mg-fs]')?.addEventListener('click', () => {
      layer.querySelector('.mg-shell')?.classList.toggle('mg-expanded');
      const req = document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen;
      if (!document.fullscreenElement && req) req.call(document.documentElement).catch(() => {});
    });
  }

  resize() {
    if (!this.canvas) return;
    const w = Math.round(window.innerWidth / 2);
    const h = Math.round(window.innerHeight / 2);
    this.canvas.width = Math.max(240, w);
    this.canvas.height = Math.max(180, h);
    this.ctx.imageSmoothingEnabled = false;
    this.cw = this.canvas.width;
    this.ch = this.canvas.height;
  }

  update(state) {
    const phaseChanged = this.lastPhase !== state.phase;
    if (state.game === 'rps' && state.round !== this.lastRound) {
      this.myChoice = null;
      this.lastRound = state.round;
    }
    if (state.phase === 'voting' && this.lastPhase !== 'voting') this.myVote = null;
    this.state = state;
    this.lastPhase = state.phase;
    if (this.titleEl) this.titleEl.textContent = state.name || 'Mesa de juegos';
    if (phaseChanged) {
      if (state.phase === 'playing' || state.phase === 'choosing' || state.phase === 'clues') sfx.go();
      if (state.phase === 'finished') {
        const won = (state.winnerIds || []).includes(this.app.net.youId);
        if (won) { sfx.win(); this.spawnConfetti(); } else sfx.lose();
      }
    }
    const key = JSON.stringify({
      id: state.id, phase: state.phase, turn: state.turnId, round: state.round,
      cells: state.cells, choices: state.choices, scores: state.scores,
      clues: state.clues, clueIndex: state.clueIndex, votes: state.voteCount,
      players: state.players?.map((p) => `${p.id}:${p.status}:${p.ready ? 1 : 0}:${p.total}:${p.hand?.length || 0}:${p.score || 0}:${p.bot ? 1 : 0}`),
      dealer: state.dealer, results: state.results, rewards: state.rewards,
      outcome: state.outcome, winnerIds: state.winnerIds, bet: state.bet,
      queueLeft: state.queueLeft,
    });
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.renderCenter();
    }
  }

  renderCenter() {
    const state = this.state;
    if (!state) return;
    this._clearCanvasListeners();
    const myId = this.app.net.youId;
    const me = state.players?.find((p) => p.id === myId);
    const isHost = state.hostId === myId;
    this.center.classList.toggle('board-wide', ['connect4', 'impostor', 'blackjack', 'liarsDice', 'pixelDrawing', 'barrelRain'].includes(state.game));
    if (state.phase === 'lobby') {
      this.renderLobby(state, me, isHost);
      return;
    }
    if (state.game === 'connect4') this.renderConnect4(state, me);
    else if (state.game === 'rps') this.renderRps(state, me);
    else if (state.game === 'blackjack') this.renderBlackjack(state, me);
    else if (state.game === 'impostor') this.renderImpostor(state, me);
    else if (state.game === 'liarsDice') this.renderLiarsDice(state, me);
    else if (state.game === 'pixelDrawing') this.renderPixelDrawing(state, me);
    else if (state.game === 'barrelRain') this.renderBarrelRain(state, me);
    this.bindCommon();
  }

  bindCommon() {
    this.center.querySelectorAll('[data-leave]').forEach((b) => b.addEventListener('click', () => this.manager.closeBoard(true)));
  }

  renderLobby(state, me, isHost) {
    const rows = state.players.map((p) => `
      <div class="board-player ${p.id === state.hostId ? 'host' : ''} ${p.ready ? 'ready' : ''}">
        <img src="${cssUrl(this.app.assets.character(p.char).portrait)}" alt="" />
        <div><strong>${escapeHTML(p.name)}${p.id === this.app.net.youId ? ' (tú)' : p.bot ? ' <span class="bot-tag">BOT</span>' : ''}</strong>
        <span>${p.bot ? 'rival de la casa' : p.id === state.hostId ? 'anfitrión' : 'sentado'} · ${p.ready ? 'listo' : 'esperando'}</span></div>
      </div>`).join('');
    const min = state.min || 2;
    const canStart = state.players.length >= min;
    this.center.innerHTML = `
      <p class="mg-kicker">${escapeHTML(state.name)} · sala ${escapeHTML(this.app.net.roomCode || '—')} · ${state.players.length}/${state.max} asientos</p>
      <div class="mg-big" style="font-size:clamp(34px,6vw,58px)">Sala de mesa compartida</div>
      <p class="mg-sub">${this.lobbyHint(state)}</p>
      <p style="background:rgba(20,14,28,0.85);border:1px solid #f2ce6b;padding:6px 10px;color:#f3e9c6;font-size:13px;margin:6px 0;">📜 <b>Cómo jugar:</b> ${this.lobbyHint(state)}</p>
      <div class="board-players">${rows}</div>
      <div class="mg-actions">
        <button class="btn ${me?.ready ? 'btn-secondary' : 'btn-primary'}" type="button" data-ready>${me?.ready ? 'Cancelar listo' : 'Estoy Listo'}</button>
        ${isHost ? `<button class="btn btn-primary" type="button" data-start ${canStart ? '' : 'disabled'}>Iniciar Partida</button>` : `<button class="btn btn-secondary" type="button" disabled>Esperando al anfitrión…</button>`}
        <button class="btn btn-secondary" type="button" data-invite>✉ Invitar a Jugar</button>
        <button class="btn btn-secondary" type="button" data-table-bot ${state.players.some((p) => p.bot) ? 'disabled' : ''}>Jugar contra Bot</button>
        <button class="btn btn-ghost" type="button" data-leave>Salir</button>
      </div>
      <p class="mg-footer-note">${state.players.length}/${state.max} jugadores · apuesta actual ${state.bet || 0} monedas. La partida empieza cuando el anfitrión pulsa «Iniciar Partida» o cuando todos pulsan «Estoy Listo». El bot solo entra si lo pides tú.</p>`;
    this.center.querySelector('[data-ready]')?.addEventListener('click', () => this.app.net.boardReady(!me?.ready));
    this.center.querySelector('[data-start]')?.addEventListener('click', () => this.app.net.boardStart(state.game));
    this.center.querySelector('[data-invite]')?.addEventListener('click', () => this.app.ui.openGameInviteFriends(state.game));
    this.center.querySelector('[data-table-bot]')?.addEventListener('click', () => this.app.net.boardBot(state.game));
    this.bindCommon();
  }

  lobbyHint(state) {
    if (state.game === 'connect4') return 'Dos jugadores por turnos de 20 segundos. Conecta cuatro fichas en línea.';
    if (state.game === 'rps') return 'Dos jugadores, mejor de 3 rondas. Piedra, papel o tijera clásico.';
    if (state.game === 'blackjack') return 'De 1 a 6 jugadores contra Rufián. Pide cartas o plantéate.';
    if (state.game === 'impostor') return 'De 3 a 12 jugadores. Una pista por turno y una votación para mandar a alguien al calabozo.';
    if (state.game === 'liarsDice') return 'De 2 a 6 jugadores. Apuesta cuántos dados con una cara hay en la mesa. Duda o sube la apuesta.';
    if (state.game === 'pixelDrawing') return 'De 3 a 10 jugadores. Uno dibuja en pixel art por turnos, los demás adivinan la palabra.';
    return 'De 2 a 8 jugadores. Esquiva barriles que caen del techo. El último en pie gana.';
  }

  renderConnect4(state, me) {
    const myTurn = state.turnId === this.app.net.youId;
    const finished = state.phase === 'finished';
    const cells = state.cells || Array(42).fill(null);
    let grid = '';
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 7; c++) {
        const v = cells[r * 7 + c];
        const last = state.lastMove && state.lastMove.col === c && state.lastMove.row === r;
        grid += `<div class="c4-cell ${v === 0 ? 'seat-a' : v === 1 ? 'seat-b' : ''} ${last ? 'last' : ''}"></div>`;
      }
    }
    const cols = Array.from({ length: 7 }, (_, c) => {
      const full = [0, 1, 2, 3, 4, 5].every((r) => cells[r * 7 + c] != null);
      return `<button class="c4-drop" type="button" data-col="${c}" ${finished || !myTurn || full ? 'disabled' : ''}>▼</button>`;
    }).join('');
    const turnPlayer = state.players.find((p) => p.id === state.turnId);
    const status = finished
      ? this.resultHeadline(state)
      : myTurn ? 'Es tu turno. Elige columna.' : `Turno de ${escapeHTML(turnPlayer?.name || '…')}.`;
    this.center.innerHTML = `
      <div class="board-duel-head">
        ${this.playerChip(state, state.players[0])}
        <div class="board-status"><b>${finished ? 'Partida terminada' : 'Conecta 4'}</b><span>${status}</span>${!finished ? `<i data-c4-clock>${Math.max(0, Math.ceil((state.turnEndsAt - Date.now()) / 1000))} s</i>` : ''}</div>
        ${this.playerChip(state, state.players[1])}
      </div>
      <div class="c4-wrap">
        <div class="c4-cols">${cols}</div>
        <div class="c4-board">${grid}</div>
      </div>
      <div class="mg-actions">${finished ? `<button class="btn btn-primary" type="button" data-restart>🔄 Jugar de Nuevo</button><button class="btn btn-secondary" type="button" data-leave>Volver a la taberna</button>` : `<button class="btn btn-ghost" type="button" data-leave>Abandonar</button>`}</div>`;
    this.center.querySelectorAll('[data-col]').forEach((b) => b.addEventListener('click', () => this.app.net.c4Drop(Number(b.dataset.col))));
    this.center.querySelector('[data-restart]')?.addEventListener('click', () => {
      sfxRetro.ui();
      this.app.net.boardRestart(state.game);
    });
    this.bindCommon();
  }

  renderRps(state, me) {
    const finished = state.phase === 'finished';
    const reveal = state.phase === 'reveal' || finished;
    const scores = state.scores || {};
    const a = state.players[0];
    const b = state.players[1];
    const choiceA = state.choices?.[a?.id];
    const choiceB = state.choices?.[b?.id];
    const myChoice = this.myChoice;
    const cards = Object.entries(RPS_META).map(([key, meta]) => `
      <button class="rps-card ${myChoice === key ? 'picked' : ''}" type="button" data-rps="${key}" ${state.phase !== 'choosing' ? 'disabled' : ''}>
        <span>${meta.icon}</span><b>${meta.label}</b>
      </button>`).join('');
    const result = state.lastResult;
    const resultText = reveal
      ? (result ? `${RPS_META[choiceA]?.label || '?'} vs ${RPS_META[choiceB]?.label || '?'} · ${result.text}` : '')
      : '';
    this.center.innerHTML = `
      <div class="board-duel-head">
        ${this.playerChip(state, a, scores[a?.id])}
        <div class="board-status"><b>Ronda ${state.round || 1}</b><span>${state.phase === 'choosing' ? (myChoice ? 'Carta elegida. Esperando al rival…' : 'Elige tu carta.') : resultText}</span></div>
        ${this.playerChip(state, b, scores[b?.id])}
      </div>
      <div class="rps-arena ${reveal ? 'revealed' : ''}">
        <div class="rps-side">${reveal ? `<span class="rps-show">${RPS_META[choiceA]?.icon || '❔'}</span><small>${escapeHTML(a?.name || '')}</small>` : `<span class="rps-hidden">?</span><small>${escapeHTML(a?.name || '')}</small>`}</div>
        <div class="rps-vs">VS</div>
        <div class="rps-side">${reveal ? `<span class="rps-show">${RPS_META[choiceB]?.icon || '❔'}</span><small>${escapeHTML(b?.name || '')}</small>` : `<span class="rps-hidden">?</span><small>${escapeHTML(b?.name || '')}</small>`}</div>
      </div>
      <div class="rps-cards">${cards}</div>
      <div class="mg-actions">
        ${finished ? `<button class="btn btn-primary" type="button" data-restart>🔄 Jugar de Nuevo</button><button class="btn btn-secondary" type="button" data-leave>Volver a la taberna</button>` : `<button class="btn btn-ghost" type="button" data-leave>Abandonar</button>`}
      </div>`;
    this.center.querySelectorAll('[data-rps]').forEach((btn) => btn.addEventListener('click', () => {
      if (this.state.phase !== 'choosing') return;
      this.myChoice = btn.dataset.rps;
      this.app.net.rpsChoose(btn.dataset.rps);
      sfx.tap();
      this.renderCenter();
    }));
    this.center.querySelector('[data-restart]')?.addEventListener('click', () => {
      sfxRetro.ui();
      this.app.net.boardRestart(state.game);
    });
    this.bindCommon();
  }

  renderBlackjack(state, me) {
    const finished = state.phase === 'finished';
    const dealer = state.dealer || [];
    const dealerTotal = state.dealerTotal;
    const dealerHTML = dealer.map((c) => this.cardHTML(c)).join('') || '<span class="bj-empty">…</span>';
    const rows = state.players.map((p) => {
      const mine = p.id === this.app.net.youId;
      const res = state.results?.[p.id];
      return `<div class="bj-player ${mine ? 'me' : ''}">
        <div class="bj-name"><strong>${escapeHTML(p.name)}${mine ? ' · tú' : ''}</strong><span>${p.bet || 0} monedas · ${res ? this.bjResultLabel(res.outcome) : p.status === 'playing' ? 'jugando' : p.status === 'stand' ? 'plantado' : 'pasado'}</span></div>
        <div class="bj-hand">${(p.hand || []).map((c) => this.cardHTML(c)).join('')}</div>
        <div class="bj-total">${p.total || 0}</div>
      </div>`;
    }).join('');
    const canAct = state.phase === 'playing' && me?.status === 'playing';
    this.center.innerHTML = `
      <div class="bj-table">
        <div class="bj-dealer"><span>Rufián</span><div class="bj-hand">${dealerHTML}</div><b>${dealerTotal != null ? dealerTotal : '?'}</b></div>
        <div class="bj-players">${rows}</div>
      </div>
      <div class="mg-actions">
        ${canAct ? `<button class="btn btn-primary" type="button" data-hit>Pedir carta</button><button class="btn btn-secondary" type="button" data-stand>Plantarse</button>` : ''}
        ${finished ? `<button class="btn btn-primary" type="button" data-restart>🔄 Jugar de Nuevo</button><button class="btn btn-secondary" type="button" data-leave>Volver a la taberna</button>` : `<button class="btn btn-ghost" type="button" data-leave>Salir de la mesa</button>`}
      </div>`;
    this.center.querySelector('[data-hit]')?.addEventListener('click', () => { this.app.net.bjHit(); sfx.tap(); });
    this.center.querySelector('[data-stand]')?.addEventListener('click', () => { this.app.net.bjStand(); sfx.click(); });
    this.center.querySelector('[data-restart]')?.addEventListener('click', () => {
      sfxRetro.ui();
      this.app.net.boardRestart(state.game);
    });
    this.bindCommon();
  }

  cardHTML(card) {
    if (!card) return '';
    if (card.hidden) return `<span class="bj-card hidden">?</span>`;
    const red = card.suit === '♥' || card.suit === '♦';
    return `<span class="bj-card ${red ? 'red' : ''}">${card.rank}<small>${card.suit}</small></span>`;
  }

  bjResultLabel(outcome) {
    return { win: 'gana', lose: 'pierde', push: 'empate', bust: 'se pasa' }[outcome] || outcome;
  }

  renderImpostor(state, me) {
    const finished = state.phase === 'finished';
    if (finished) {
      const o = state.outcome || {};
      const won = (state.winnerIds || []).includes(this.app.net.youId);
      const votes = state.voteCount || {};
      this.center.innerHTML = `
        <p class="mg-kicker">El Impostor de la Taberna · resultado</p>
        <div class="mg-big" style="font-size:clamp(34px,6vw,58px)">${won ? '¡Gana tu bando!' : 'Derrota en la taberna'}</div>
        <p class="mg-sub">${escapeHTML(state.reason || '')}</p>
        <div class="impostor-reveal">
          <div><span>Palabra secreta</span><b>${escapeHTML(state.word || '—')}</b></div>
          <div><span>Impostor</span><b>${escapeHTML(o.impostorName || '—')}</b></div>
          <div><span>Al calabozo</span><b>${escapeHTML(o.ejectedName || 'nadie')}</b></div>
        </div>
        <div class="board-players">${state.players.map((p) => `
          <div class="board-player ${p.role === 'impostor' ? 'host' : ''}">
            <img src="${cssUrl(this.app.assets.character(p.char).portrait)}" alt="" />
            <div><strong>${escapeHTML(p.name)}${p.id === this.app.net.youId ? ' (tú)' : ''}</strong>
            <span>${p.role === 'impostor' ? 'impostor' : 'tripulación'} · ${votes[p.id] ? `${votes[p.id]} votos` : 'sin votos'}</span></div>
          </div>`).join('')}</div>
        <div class="mg-actions"><button class="btn btn-primary" type="button" data-restart>🔄 Jugar de Nuevo</button><button class="btn btn-secondary" type="button" data-leave>Volver a la taberna</button></div>`;
      this.center.querySelector('[data-restart]')?.addEventListener('click', () => {
        sfxRetro.ui();
        this.app.net.boardRestart(state.game);
      });
      this.bindCommon();
      return;
    }
    const secret = state.secret || {};
    const currentId = state.turnId;
    const isMyTurn = currentId === this.app.net.youId;
    const clueRows = (state.clues || []).map((c) => `<div class="impostor-clue"><b>${escapeHTML(c.name)}</b><span>${escapeHTML(c.text)}</span></div>`).join('');
    const voteRows = state.phase === 'voting'
      ? state.players.filter((p) => p.id !== this.app.net.youId).map((p) => `<button class="vote-player" type="button" data-vote="${p.id}" ${this.myVote ? 'disabled' : ''}>
          <img src="${cssUrl(this.app.assets.character(p.char).portrait)}" alt="" /><span>${escapeHTML(p.name)}</span><b>${state.voteCount?.[p.id] || 0} votos</b>
        </button>`).join('')
      : '';
    this.center.innerHTML = `
      <div class="impostor-head">
        <div class="impostor-cat"><span>Categoría</span><b>${escapeHTML(state.category || '—')}</b></div>
        <div class="impostor-secret ${secret.role === 'impostor' ? 'impostor' : ''}">
          <span>${secret.role === 'impostor' ? 'Tu papel' : 'Tu palabra'}</span>
          <b>${secret.role === 'impostor' ? 'IMPOSTOR' : escapeHTML(secret.word || '—')}</b>
          <small>${secret.role === 'impostor' ? 'Haz que no te descubran.' : 'Da una pista sin decirla.'}</small>
        </div>
        <div class="impostor-turn"><span>${state.phase === 'clues' ? 'Turno de pista' : 'Votación'}</span><b>${escapeHTML(state.players.find((p) => p.id === currentId)?.name || 'Todos')}</b><small>${state.phase === 'clues' ? 'Una palabra por jugador' : 'Elige a un sospechoso'}</small></div>
      </div>
      <div class="impostor-body">
        <div class="impostor-clues"><h4>Pistas</h4>${clueRows || '<p class="mg-footer-note">Aún no hay pistas.</p>'}</div>
        <div class="impostor-actions">
          ${state.phase === 'clues' ? `<form data-clue-form class="clue-form"><input data-clue-input maxlength="40" placeholder="${isMyTurn ? 'Tu pista, sin decir la palabra…' : 'Espera tu turno…'}" ${isMyTurn ? '' : 'disabled'} /><button class="btn btn-primary" type="submit" ${isMyTurn ? '' : 'disabled'}>Enviar pista</button></form>` : ''}
          ${state.phase === 'voting' ? `<div class="vote-grid">${voteRows}</div>` : ''}
        </div>
      </div>
      <div class="mg-actions"><button class="btn btn-ghost" type="button" data-leave>Abandonar la mesa</button></div>`;
    const form = this.center.querySelector('[data-clue-form]');
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = form.querySelector('[data-clue-input]');
      const text = input.value.trim();
      if (!text) return;
      this.app.net.impostorClue(text);
      input.value = '';
    });
    this.center.querySelectorAll('[data-vote]').forEach((b) => b.addEventListener('click', () => {
      this.myVote = b.dataset.vote;
      this.app.net.impostorVote(b.dataset.vote);
      sfx.click();
      this.renderCenter();
    }));
    this.bindCommon();
  }

  /* ================================================================== */
  /* Dados del Mentiroso (Liar's Dice)                                */
  /* ================================================================== */
  renderLiarsDice(state, me) {
    const finished = state.phase === 'finished';
    const myTurn = state.currentPlayerId === this.app.net.youId;
    const currentBid = state.currentBid;
    const lastAction = state.lastAction;

    if (finished) {
      const won = (state.winnerIds || []).includes(this.app.net.youId);
      this.center.innerHTML = `
        <p class="mg-kicker">Dados del Mentiroso · resultado</p>
        <div class="mg-big" style="font-size:clamp(34px,6vw,58px)">${won ? '¡Ganaste!' : 'Perdiste los dados'}</div>
        <p class="mg-sub">${escapeHTML(state.reason || '')}</p>
        <div class="board-players">${state.players.map((p) => `
          <div class="board-player ${(state.winnerIds || []).includes(p.id) ? 'host' : ''} ${p.alive === false ? 'eliminated' : ''}">
            <img src="${cssUrl(this.app.assets.character(p.char).portrait)}" alt="" />
            <div><strong>${escapeHTML(p.name)}${p.id === this.app.net.youId ? ' (tú)' : ''}</strong>
            <span>${p.alive === false ? 'eliminado' : 'sobreviviente'} · ${p.lostDice || 0} dados perdidos</span></div>
          </div>`).join('')}</div>
        <div class="mg-actions"><button class="btn btn-primary" type="button" data-restart>🔄 Jugar de Nuevo</button><button class="btn btn-secondary" type="button" data-leave>Volver a la taberna</button></div>`;
      this.center.querySelector('[data-restart]')?.addEventListener('click', () => {
        sfxRetro.ui();
        this.app.net.boardRestart(state.game);
      });
      this.bindCommon();
      return;
    }

    // Build player list with dice
    const playerRows = state.playOrder.map((id) => {
      const p = state.players.find((pl) => pl.id === id);
      if (!p) return '';
      const isMe = p.id === this.app.net.youId;
      const isCurrent = p.id === state.currentPlayerId;
      const diceHtml = isMe && p.dice
        ? `<div class="ld-dice">${p.dice.map((d, i) => `<span class="ld-die" data-die="${i}">${d}</span>`).join('')}</div>`
        : p.alive ? `<span class="ld-dice-count">${(p.dice || []).length} dados</span>` : '<span class="ld-eliminado">ELIMINADO</span>';

      return `
        <div class="ld-player ${isCurrent ? 'current' : ''} ${isMe ? 'me' : ''} ${!p.alive ? 'eliminated' : ''}">
          <img src="${cssUrl(this.app.assets.character(p.char).portrait)}" alt="" />
          <div>
            <strong>${escapeHTML(p.name)}${isMe ? ' (tú)' : p.bot ? ' <span class="bot-tag">BOT</span>' : ''}</strong>
            <span>${diceHtml}</span>
          </div>
        </div>`;
    }).join('');

    const bidHtml = currentBid
      ? `<div class="ld-bid">Apuesta actual: <b>${currentBid.count}</b> dados con cara <b>${currentBid.face}</b> <small>(por ${state.players.find((p) => p.id === currentBid.by)?.name || '?'})</small></div>`
      : '<div class="ld-bid">Sin apuesta aún. El primer jugador abre.</div>';

    const actionHtml = lastAction
      ? `<div class="ld-last-action">Último: ${lastAction.type === 'bid' ? `Apuesta ${lastAction.count}x${lastAction.face}` : `¡Duda! ${lastAction.success ? '¡Tenía razón!' : 'Se equivocó'}`} (${lastAction.total || '?'})</div>`
      : '';

    this.center.innerHTML = `
      <div class="ld-head">
        <div class="ld-turn"><span>Turno de</span><b>${escapeHTML(state.players.find((p) => p.id === state.currentPlayerId)?.name || '…')}</b>${myTurn ? ' <i>← TÚ</i>' : ''}</div>
        <div class="ld-timer"><i data-ld-clock>${Math.max(0, Math.ceil((state.turnEndsAt - Date.now()) / 1000))} s</i></div>
      </div>
      ${bidHtml}
      ${actionHtml}
      <div class="ld-players">${playerRows}</div>
      ${myTurn && me.alive ? `
        <form class="ld-bid-form" data-ld-bid>
          <label>Cantidad: <input type="number" name="count" min="1" max="30" required /></label>
          <label>Cara (1-6): <input type="number" name="face" min="1" max="6" required /></label>
          <button class="btn btn-primary" type="submit">Apostar</button>
          ${currentBid ? '<button class="btn btn-danger" type="button" data-ld-call>¡Dudo! (Llamar)</button>' : ''}
        </form>
      ` : '<p class="mg-footer-note">Espera tu turno. Mira tus dados y decide: ¿subes la apuesta o dudas?</p>'}
      <div class="mg-actions"><button class="btn btn-ghost" type="button" data-leave>Abandonar</button></div>`;

    const form = this.center.querySelector('[data-ld-bid]');
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const count = Number(form.count.value);
      const face = Number(form.face.value);
      if (!count || !face) return;
      this.app.net.liarsDiceBid(count, face);
      sfx.click();
    });
    this.center.querySelector('[data-ld-call]')?.addEventListener('click', () => {
      this.app.net.liarsDiceCall();
      sfx.click();
    });
    this.bindCommon();
  }

  /* ================================================================== */
  /* Dibuja y Adivina (Pixel Drawing)                                 */
  /* ================================================================== */
  renderPixelDrawing(state, me) {
    const finished = state.phase === 'finished';
    const isDrawer = state.currentDrawerId === this.app.net.youId;
    const isGuessing = state.phase === 'guessing' || state.phase === 'drawing';
    const secretWord = state.word || state.secret?.word || 'Castillo';
    const canvasSize = Math.min(this.cw * 0.8, 400);

    if (finished) {
      const won = (state.winnerIds || []).includes(this.app.net.youId);
      this.center.innerHTML = `
        <p class="mg-kicker">Dibuja y Adivina · resultado</p>
        <div class="mg-big" style="font-size:clamp(34px,6vw,58px)">${won ? '¡Ganaste!' : 'Partida terminada'}</div>
        <p class="mg-sub">${escapeHTML(state.reason || '')}</p>
        <div class="board-players">${state.players.map((p) => `
          <div class="board-player ${(state.winnerIds || []).includes(p.id) ? 'host' : ''}">
            <img src="${cssUrl(this.app.assets.character(p.char).portrait)}" alt="" />
            <div><strong>${escapeHTML(p.name)}${p.id === this.app.net.youId ? ' (tú)' : ''}</strong>
            <span>${p.score || 0} pts</span></div>
          </div>`).join('')}</div>
        <div class="mg-actions"><button class="btn btn-primary" type="button" data-restart>🔄 Jugar de Nuevo</button><button class="btn btn-secondary" type="button" data-leave>Volver a la taberna</button></div>`;
      this.center.querySelector('[data-restart]')?.addEventListener('click', () => {
        sfxRetro.ui();
        this.app.net.boardRestart(state.game);
      });
      this.bindCommon();
      return;
    }

    this.center.innerHTML = `
      <div class="pd-head">
        <div class="pd-word" style="font-size:18px;color:#f2ce6b;">Ronda ${state.round || 1} · ${isDrawer ? `✏️ DIBUJA: ${escapeHTML(secretWord.toUpperCase())}` : `🔍 ADIVINA (${secretWord.length} letras)`}</div>
        <div class="pd-turn"><span>Dibujante:</span><b>${escapeHTML(state.players.find((p) => p.id === state.currentDrawerId)?.name || '…')}</b></div>
        <div class="pd-timer"><i data-pd-clock>${Math.max(0, Math.ceil((state.phaseEndsAt - Date.now()) / 1000))} s</i></div>
      </div>
      <div class="pd-main">
        <canvas class="pd-canvas" width="${canvasSize}" height="${canvasSize}" style="width:${canvasSize}px;height:${canvasSize}px;image-rendering:pixelated;"></canvas>
        <div class="pd-tools">
          <div class="pd-colors" data-pd-colors>
            ${['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff', '#ff8800', '#8800ff'].map(c => `<button class="pd-color ${c === '#000000' ? 'active' : ''}" type="button" style="background:${c}" data-color="${c}"></button>`).join('')}
          </div>
          <div class="pd-sizes">
            <button class="pd-size active" type="button" data-size="2">●</button>
            <button class="pd-size" type="button" data-size="4">●</button>
            <button class="pd-size" type="button" data-size="8">●</button>
          </div>
          ${isDrawer && state.phase === 'drawing' ? `<button class="btn btn-secondary" type="button" data-pd-clear>Limpiar</button>` : ''}
        </div>
        ${isGuessing && !isDrawer ? `
          <form class="pd-guess-form" data-pd-guess>
            <input type="text" name="guess" maxlength="20" placeholder="Tu respuesta…" autocomplete="off" required />
            <button class="btn btn-primary" type="submit">Adivinar</button>
          </form>
        ` : isDrawer ? '<p class="mg-footer-note">Dibuja la palabra en el canvas. Tienes 45s.</p>' : '<p class="mg-footer-note">Observa el dibujo y escribe tu respuesta. Tienes 15s.</p>'}
        <div class="pd-guesses">
          <h4>Adivinanzas:</h4>
          ${(state.guesses || []).map((g) => `<div class="pd-guess ${g.correct ? 'correct' : ''}"><b>${escapeHTML(state.players.find((p) => p.id === g.id)?.name || 'Jugador')}</b>: ${escapeHTML(g.text)}${g.correct ? ' ✓' : ''}</div>`).join('') || '<span>Nadie ha adivinado aún.</span>'}
        </div>
      </div>
      <div class="mg-actions"><button class="btn btn-ghost" type="button" data-leave>Abandonar</button></div>`;

    // Setup drawing canvas
    const canvas = this.center.querySelector('.pd-canvas');
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#f3e9c6';
    ctx.fillRect(0, 0, canvasSize, canvasSize);

    // Draw existing strokes
    if (state.drawing) {
      for (const stroke of state.drawing) {
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.size;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < stroke.points.length; i++) {
          const pt = stroke.points[i];
          const x = (pt.x / 400) * canvasSize;
          const y = (pt.y / 400) * canvasSize;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }

    let drawing = false;
    let currentStroke = { points: [], color: '#000000', size: 2 };
    let currentColor = '#000000';
    let currentSize = 2;

    const getPos = (e) => {
      const rect = canvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      return {
        x: ((clientX - rect.left) / rect.width) * 400,
        y: ((clientY - rect.top) / rect.height) * 400,
      };
    };

    if (isDrawer && state.phase === 'drawing') {
      const startStroke = (e) => {
        drawing = true;
        const pos = getPos(e);
        currentStroke = { points: [pos], color: currentColor, size: currentSize };
        ctx.strokeStyle = currentColor;
        ctx.lineWidth = currentSize;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo((pos.x / 400) * canvasSize, (pos.y / 400) * canvasSize);
      };
      const moveStroke = (e) => {
        if (!drawing) return;
        e.preventDefault();
        const pos = getPos(e);
        currentStroke.points.push(pos);
        ctx.lineTo((pos.x / 400) * canvasSize, (pos.y / 400) * canvasSize);
        ctx.stroke();
      };
      const endStroke = () => {
        if (!drawing) return;
        drawing = false;
        if (currentStroke.points.length > 1) {
          this.app.net.pixelDrawingStroke(currentStroke.points, currentStroke.color, currentStroke.size);
        }
      };
      this._addCanvasListener(canvas, 'mousedown', startStroke);
      this._addCanvasListener(canvas, 'mousemove', moveStroke);
      this._addCanvasListener(canvas, 'mouseup', endStroke);
      this._addCanvasListener(canvas, 'mouseleave', endStroke);
      this._addCanvasListener(canvas, 'touchstart', startStroke, { passive: false });
      this._addCanvasListener(canvas, 'touchmove', moveStroke, { passive: false });
      this._addCanvasListener(canvas, 'touchend', endStroke);

      this.center.querySelectorAll('.pd-color').forEach((b) => {
        b.addEventListener('click', () => {
          currentColor = b.dataset.color;
          this.center.querySelectorAll('.pd-color').forEach((c) => c.classList.toggle('active', c === b));
        });
      });
      this.center.querySelectorAll('.pd-size').forEach((b) => {
        b.addEventListener('click', () => {
          currentSize = Number(b.dataset.size);
          this.center.querySelectorAll('.pd-size').forEach((c) => c.classList.toggle('active', c === b));
        });
      });
      this.center.querySelector('[data-pd-clear]')?.addEventListener('click', () => {
        ctx.fillStyle = '#f3e9c6';
        ctx.fillRect(0, 0, canvasSize, canvasSize);
        this.app.net.pixelDrawingStroke([], '#000000', 2); // Clear signal
      });
    }

    this.center.querySelector('[data-pd-guess]')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = e.target.guess;
      const text = input.value.trim();
      if (!text) return;
      this.app.net.pixelDrawingGuess(text);
      input.value = '';
      sfx.click();
    });
    this.bindCommon();
  }

  /* ================================================================== */
  /* Lluvia de Barriles (Barrel Rain)                                 */
  /* ================================================================== */
  renderBarrelRain(state, me) {
    const finished = state.phase === 'finished';

    if (finished) {
      const won = (state.winnerIds || []).includes(this.app.net.youId);
      this.center.innerHTML = `
        <p class="mg-kicker">Lluvia de Barriles · resultado</p>
        <div class="mg-big" style="font-size:clamp(34px,6vw,58px)">${won ? '¡Sobreviviste!' : 'Te aplastaron'}</div>
        <p class="mg-sub">${escapeHTML(state.reason || '')}</p>
        <div class="board-players">${state.players.map((p) => `
          <div class="board-player ${(state.winnerIds || []).includes(p.id) ? 'host' : ''} ${p.status === 'eliminated' ? 'eliminated' : ''}">
            <img src="${cssUrl(this.app.assets.character(p.char).portrait)}" alt="" />
            <div><strong>${escapeHTML(p.name)}${p.id === this.app.net.youId ? ' (tú)' : ''}</strong>
            <span>${p.status === 'eliminated' ? 'eliminado' : 'superviviente'}</span></div>
          </div>`).join('')}</div>
        <div class="mg-actions"><button class="btn btn-primary" type="button" data-restart>🔄 Jugar de Nuevo</button><button class="btn btn-secondary" type="button" data-leave>Volver a la taberna</button></div>`;
      this.center.querySelector('[data-restart]')?.addEventListener('click', () => {
        sfxRetro.ui();
        this.app.net.boardRestart(state.game);
      });
      this.bindCommon();
      return;
    }

    this.center.innerHTML = `
      <div class="br-head">
        <div class="br-timer"><i data-br-clock>${Math.max(0, Math.ceil((state.phaseEndsAt - Date.now()) / 1000))} s</i></div>
        <div class="br-survivors">Supervivientes: <b>${state.survivors?.length || state.players.length}</b> / ${state.players.length}</div>
      </div>
      <canvas class="br-canvas" width="${this.cw}" height="${this.ch}" style="width:100%;height:100%;image-rendering:pixelated;"></canvas>
      <div class="mg-actions"><button class="btn btn-ghost" type="button" data-leave>Abandonar</button></div>`;

    const canvas = this.center.querySelector('.br-canvas');
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    canvas.width = this.cw;
    canvas.height = this.ch;

    // Draw barrels and player position (server sends barrels, client tracks own position)
    const drawBarrels = () => {
      if (!state.barrels) return;
      for (const b of state.barrels) {
        ctx.fillStyle = '#8b4513';
        ctx.fillRect(b.x * (this.cw / 640), b.y * (this.ch / 384), b.size * (this.cw / 640), b.size * (this.ch / 384));
        ctx.fillStyle = '#a0522d';
        ctx.fillRect(b.x * (this.cw / 640) + 2, b.y * (this.ch / 384) + 2, b.size * (this.cw / 640) - 4, 2);
      }
    };

    // Send position updates
    let lastPosSend = 0;
    const sendPos = (x, y) => {
      const now = Date.now();
      if (now - lastPosSend > 100) { // Throttle
        this.app.net.barrelRainMove(x, y);
        lastPosSend = now;
      }
    };

    // Track mouse/touch for movement
    const onMove = (e) => {
      const rect = canvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      sendPos(x, y);
    };
    this._addCanvasListener(canvas, 'mousemove', onMove);
    this._addCanvasListener(canvas, 'touchmove', onMove, { passive: true });

    // Animation loop for barrels
    const animate = () => {
      if (!this.open || this.state?.game !== 'barrelRain') return;
      ctx.clearRect(0, 0, this.cw, this.ch);
      // Background
      const sky = stepped(ctx.createLinearGradient(0, 0, 0, this.ch), [[0, '#1a1a2e'], [1, '#0f0f1a']], 4);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, this.cw, this.ch);
      // Rain effect
      ctx.fillStyle = 'rgba(100,100,150,0.3)';
      for (let i = 0; i < 50; i++) {
        const rx = (i * 73) % this.cw;
        const ry = (Date.now() * 0.3 + i * 127) % this.ch;
        ctx.fillRect(rx, ry, 1, 8);
      }
      drawBarrels();
      // Draw player
      if (me.pos) {
        const px = me.pos.x;
        const py = me.pos.y;
        const def = this.app.assets.character(me.char);
        drawCharacter(ctx, this.app.assets, def, px, py, 'down', 0, { moving: true, scale: 2 });
      }
      requestAnimationFrame(animate);
    };
    animate();

    this.bindCommon();
  }

  playerChip(state, p, score) {
    if (!p) return '<div class="board-player"></div>';
    const isTurn = state.turnId === p.id;
    return `<div class="board-player ${isTurn ? 'turn' : ''}">
      <img src="${cssUrl(this.app.assets.character(p.char).portrait)}" alt="" />
      <div><strong>${escapeHTML(p.name)}${p.id === this.app.net.youId ? ' · tú' : p.bot ? ' · bot' : ''}</strong>
      <span>${score != null ? `${score} rondas` : `${p.bet || 0} monedas`}</span></div>
    </div>`;
  }

  resultHeadline(state) {
    if (state.draw) return 'Empate: el tablero se llenó.';
    const winner = state.players.find((p) => p.id === state.winnerId);
    const won = state.winnerId === this.app.net.youId;
    return winner ? `${won ? '¡Ganas! ' : ''}${escapeHTML(winner.name)} conecta cuatro.` : 'Partida terminada.';
  }

  spawnConfetti() {
    const colors = ['#f2ce6b', '#e97d8c', '#7fbfb0', '#a8c48a', '#f3e9c6'];
    for (let i = 0; i < 70; i++) {
      this.confetti.push({
        x: Math.random() * this.cw, y: -10 - Math.random() * 80,
        vx: (Math.random() - 0.5) * 36, vy: 18 + Math.random() * 46,
        color: colors[i % colors.length], size: 2 + (i % 2), life: 0,
      });
    }
  }

  loop(now) {
    if (!this.open) return;
    const dt = Math.min(0.05, (now - (this.lastTime || now)) / 1000);
    this.lastTime = now;
    for (const c of this.confetti) {
      c.life += dt; c.vy += 42 * dt; c.x += c.vx * dt; c.y += c.vy * dt;
    }
    this.confetti = this.confetti.filter((c) => c.y < this.ch + 20 && c.life < 8);
    for (const m of this.motes) {
      m.y -= dt * 8;
      m.x += Math.sin(now / 1400 + m.p) * dt * 6;
      if (m.y < 40) { m.y = this.ch - 30; m.x = Math.random() * this.cw; }
    }
    const clock = document.querySelector('[data-c4-clock]');
    if (clock && this.state?.phase === 'playing' && this.state.game === 'connect4') {
      clock.textContent = `${Math.max(0, Math.ceil((this.state.turnEndsAt - Date.now()) / 1000))} s`;
    }
    this.draw(now / 1000);
    this.raf = requestAnimationFrame((t) => this.loop(t));
  }

  draw(t) {
    const ctx = this.ctx;
    const w = this.cw, h = this.ch;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    const sky = stepped(ctx.createLinearGradient(0, 0, 0, h), [[0, '#24182b'], [0.55, '#2f2136'], [1, '#3a231f']], 5);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    // vigas y pared
    ctx.fillStyle = 'rgba(255,220,160,0.035)';
    for (let x = 0; x < w; x += 64) ctx.fillRect(x, 0, 2, h);
    for (let y = 0; y < h * 0.35; y += 40) ctx.fillRect(0, y, w, 2);
    // mesa central
    const tw = Math.min(w * 0.62, 460);
    const th = tw * 0.36;
    const tx = w / 2 - tw / 2;
    const ty = h * 0.56;
    ctx.fillStyle = 'rgba(15,10,18,0.5)';
    ctx.fillRect(tx - 12, ty + th - 2, tw + 24, 10);
    ctx.fillStyle = '#4a2d22';
    ctx.fillRect(tx, ty, tw, th);
    ctx.fillStyle = '#8a5b3b';
    ctx.fillRect(tx + 4, ty + 4, tw - 8, th - 10);
    ctx.fillStyle = '#a06a47';
    ctx.fillRect(tx + 4, ty + 4, tw - 8, 2);
    ctx.fillStyle = '#6b422b';
    for (let x = tx + 20; x < tx + tw - 20; x += 42) ctx.fillRect(x, ty + 10, 2, th - 20);
    // personajes alrededor de la mesa
    const players = this.state?.players || [];
    const positions = [
      [w * 0.2, ty + th * 0.8, 'right'],
      [w * 0.8, ty + th * 0.8, 'left'],
      [w * 0.32, ty + th * 0.95, 'up'],
      [w * 0.68, ty + th * 0.95, 'up'],
      [w * 0.12, ty + th * 0.55, 'right'],
      [w * 0.88, ty + th * 0.55, 'left'],
    ];
    players.slice(0, 6).forEach((p, i) => {
      const [x, y, dir] = positions[i];
      const def = this.app.assets.character(p.char);
      drawCharacter(ctx, this.app.assets, def, x, y, dir, 0, {
        moving: false, scale: 2, bob: Math.sin(t * 2 + i) * 1,
      });
      const pet = this.app.assets.pet(p.pet);
      drawPet(ctx, this.app.assets, pet, x + (i % 2 ? 18 : -18), y + 8, dir, animFrame(t + i, 4), {
        moving: false, scale: 1.4, bob: Math.sin(t * 2.2 + i) * 0.8,
      });
    });
    // efectos de cartas entre avatares (RPS Hechizo)
    const st = this.state;
    if (st?.game === 'rps' && (st.phase === 'reveal' || st.phase === 'finished') && st.lastResult) {
      const choices = st.lastResult.choices || {};
      const ids = st.players?.map((p) => p.id) || [];
      const colorFor = { rock: '#c9a27a', paper: '#f3e9c6', scissors: '#b7c7cf', spell: '#c58cff' };
      const leftChoice = choices[ids[0]];
      const rightChoice = choices[ids[1]];
      const winnerIsLeft = st.lastResult.winnerId === ids[0];
      const fromX = winnerIsLeft ? w * 0.2 : w * 0.8;
      const toX = winnerIsLeft ? w * 0.8 : w * 0.2;
      const y0 = ty + th * 0.55;
      const color = colorFor[winnerIsLeft ? leftChoice : rightChoice] || '#f2ce6b';
      const travel = (Math.sin(t * 5) + 1) / 2;
      const bx = fromX + (toX - fromX) * travel;
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = color;
      for (let i = 0; i < 10; i++) {
        const k = (i / 10 + t * 1.7) % 1;
        ctx.globalAlpha = 0.2 + 0.55 * (1 - k);
        ctx.fillRect(Math.round(fromX + (toX - fromX) * k), Math.round(y0 + Math.sin(k * 9 + t * 8) * 8), 2, 2);
      }
      ctx.globalAlpha = 0.9;
      ctx.fillRect(Math.round(bx) - 2, Math.round(y0) - 2, 5, 5);
      ctx.globalAlpha = 0.3;
      ctx.fillRect(Math.round(bx) - 6, Math.round(y0) - 6, 13, 13);
      ctx.restore();
    }
    // luz cálida
    const glow = stepped(ctx.createRadialGradient(w / 2, ty + th * 0.4, 10, w / 2, ty + th * 0.4, Math.max(w, h) * 0.55), [[0, 'rgba(255,196,100,0.18)'], [1, 'rgba(255,196,100,0)']], 5);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    // polvo dorado
    ctx.fillStyle = '#ffd98a';
    for (const m of this.motes) {
      ctx.globalAlpha = 0.18 + 0.22 * Math.sin(t * 2 + m.p);
      ctx.fillRect(Math.round(m.x), Math.round(m.y), m.s, m.s);
    }
    ctx.globalAlpha = 1;
    for (const c of this.confetti) {
      ctx.globalAlpha = Math.max(0, 1 - c.life / 7);
      ctx.fillStyle = c.color;
      ctx.fillRect(Math.round(c.x), Math.round(c.y), c.size + 1, c.size);
    }
    ctx.globalAlpha = 1;
    // viñeta
    const vig = stepped(ctx.createRadialGradient(w / 2, h / 2, 60, w / 2, h / 2, Math.max(w, h) * 0.7), [[0, 'rgba(0,0,0,0)'], [1, 'rgba(10,6,14,0.68)']], 5);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }

  _addCanvasListener(canvas, type, fn, opts) {
    canvas.addEventListener(type, fn, opts);
    this._canvasListeners.push({ canvas, type, fn, opts });
  }

  _clearCanvasListeners() {
    for (const { canvas, type, fn, opts } of this._canvasListeners) {
      canvas.removeEventListener(type, fn, opts);
    }
    this._canvasListeners = [];
  }

  destroy() {
    this.open = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
    this._clearCanvasListeners();
    window.removeEventListener('keydown', this._keyHandler);
    window.removeEventListener('resize', this.onResize);
    this.app.overlayOpen = false;
    this.app.ui.setMinigameOpen(false);
    if (this.app.scene) this.app.scene.paused = false;
    this.manager?.pruneOldIds?.();
  }
}
