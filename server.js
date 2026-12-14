import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  MAX_PLAYERS, ROOM_CODE_ALPHABET, TAVERN, RACE, DUEL, BOARD, EMOTE_IDS,
  clamp, sanitizeText,
} from './src/shared/constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEV = process.argv.includes('--dev');
const PORT = Number(process.env.PORT) || 3000;
const DIST = path.join(__dirname, 'dist');

const app = express();
const server = createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 12000,
  pingTimeout: 8000,
});

/** @type {Map<string, Room>} */
const rooms = new Map();
const socketRoom = new Map();

const now = () => Date.now();
const uid = () => Math.random().toString(36).slice(2, 10);

function makeCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
    if (!rooms.has(code)) return code;
  }
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

function safeProfile(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  return {
    name: sanitizeText(p.name, 18) || 'Tabernero',
    char: sanitizeText(p.char, 24) || 'sprout',
    pet: sanitizeText(p.pet, 24) || 'cat-orange-0',
    petLevel: clamp(Number(p.petLevel) || 1, 1, 30),
  };
}

function makePlayer(socket, profile, spawnIndex) {
  const spawn = TAVERN.spawns[spawnIndex % TAVERN.spawns.length];
  return {
    id: socket.id,
    name: profile.name,
    char: profile.char,
    pet: profile.pet,
    petLevel: profile.petLevel,
    x: spawn.x,
    y: spawn.y,
    dir: 'down',
    moving: false,
    joinedAt: now(),
    lastMoveAt: 0,
    lastChatAt: 0,
    lastTapAt: 0,
    bubble: null,
    busy: false,
  };
}

function publicPlayer(p) {
  return {
    id: p.id, name: p.name, char: p.char, pet: p.pet, petLevel: p.petLevel,
    x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10,
    dir: p.dir, moving: p.moving,
    bubble: p.bubble && now() - p.bubble.ts < 7000 ? p.bubble : null,
  };
}

function roomPayload(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    max: MAX_PLAYERS,
    players: [...room.players.values()].map(publicPlayer),
    champion: room.champion || null,
    race: room.race ? racePayload(room.race) : null,
    duel: room.duel ? duelPayload(room.duel) : null,
  };
}

function setChampion(room, winnerId, game) {
  const p = room.players.get(winnerId);
  if (!p) return;
  room.champion = {
    id: p.id,
    name: p.name,
    char: p.char,
    pet: p.pet,
    game: game || 'la taberna',
    ts: now(),
  };
}

function broadcastRoom(room) {
  io.to(room.code).emit('room:state', roomPayload(room));
}

function notice(room, text) {
  io.to(room.code).emit('room:notice', { text, ts: now() });
}

function removeFromMinigames(room, playerId, reason = 'Se fue de la taberna') {
  if (room.board && room.board.players.has(playerId)) {
    leaveBoard(room, playerId);
  }
  if (room.race) {
    const entry = room.race.players.get(playerId);
    if (entry) {
      entry.finished = true;
      entry.left = true;
      entry.progress = Math.min(entry.progress, RACE.track - 0.1);
      if (room.race.state === 'lobby' || room.race.state === 'countdown') {
        room.race.players.delete(playerId);
      }
      if (room.race.players.size < 2 && room.race.state === 'running') finishRace(room, reason);
      if (room.race.players.size === 0) room.race = null;
      else {
        if (room.race.hostId === playerId) room.race.hostId = [...room.race.players.keys()][0];
        if (room.race.state === 'lobby') broadcastRace(room);
      }
    }
  }
  if (room.duel && !room.duel.finished) {
    const duel = room.duel;
    if (duel.players.includes(playerId)) {
      const other = duel.players.find((id) => id !== playerId);
      duel.finished = true;
      duel.winner = other || null;
      duel.phase = 'finished';
      duel.lastResult = { text: `${reason}.`, winner: other || null, reason: 'left' };
      clearDuelTimers(duel);
      duel.players.forEach((id) => { const p = room.players.get(id); if (p) p.busy = false; });
      emitDuel(room);
      scheduleDuelCleanup(room);
    }
  }
}

function addPlayerToRoom(room, socket, profile) {
  const player = makePlayer(socket, profile, room.players.size);
  room.players.set(socket.id, player);
  socket.join(room.code);
  socketRoom.set(socket.id, room.code);
  socket.emit('room:entered', { code: room.code, youId: socket.id, hostId: room.hostId });
  broadcastRoom(room);
  notice(room, `${player.name} entra en la taberna.`);
  return player;
}

/* ------------------------------------------------------------------ *
 * Carrera de mascotas
 * ------------------------------------------------------------------ */
function racePayload(race) {
  return {
    id: race.id,
    state: race.state,
    hostId: race.hostId,
    countdownEnd: race.countdownEnd,
    startedAt: race.startedAt,
    endsAt: race.endsAt,
    winner: race.winner,
    players: [...race.players.values()].map((p) => ({
      id: p.id, name: p.name, char: p.char, pet: p.pet, petLevel: p.petLevel,
      progress: Math.min(RACE.track, Math.round(p.progress * 100) / 100),
      ready: p.ready, finished: p.finished, rank: p.rank, reward: p.reward, taps: p.taps,
    })),
  };
}

function broadcastRace(room) {
  if (!room.race) return;
  io.to(room.code).emit('race:state', racePayload(room.race));
}

function createRace(room, creatorId) {
  const race = {
    id: uid(),
    state: 'lobby',
    hostId: creatorId,
    players: new Map(),
    countdownEnd: 0,
    startedAt: 0,
    endsAt: 0,
    winner: null,
    tick: null,
    timers: [],
    cleanupTimer: null,
    createdAt: now(),
  };
  room.race = race;
  return race;
}

function startRaceCountdown(room) {
  const race = room.race;
  if (!race || race.state !== 'lobby') return;
  const entries = [...race.players.values()];
  if (entries.length < 2) return;
  if (!entries.every((p) => p.ready)) return;
  race.state = 'countdown';
  race.countdownEnd = now() + RACE.countdown;
  broadcastRace(room);
  const t = setTimeout(() => startRaceRunning(room), RACE.countdown);
  race.timers.push(t);
}

function startRaceRunning(room) {
  const race = room.race;
  if (!race || race.state !== 'countdown') return;
  race.state = 'running';
  race.startedAt = now();
  race.endsAt = now() + RACE.maxDuration;
  race.countdownEnd = 0;
  broadcastRace(room);
  race.tick = setInterval(() => tickRace(room), 50);
}

function tickRace(room) {
  const race = room.race;
  if (!race || race.state !== 'running') return;
  const t = now();
  const dt = 0.05;
  let allDone = true;
  for (const p of race.players.values()) {
    if (p.finished) continue;
    allDone = false;
    const bonus = 1 + Math.min(0.22, (p.petLevel - 1) * 0.018);
    p.progress += RACE.baseSpeed * bonus * dt;
    if (p.progress >= RACE.track) {
      p.progress = RACE.track;
      p.finished = true;
      p.finishAt = t;
      p.rank = [...race.players.values()].filter((q) => q.finished).length;
      p.reward = RACE.rewards[Math.min(RACE.rewards.length - 1, p.rank - 1)] || 5;
      if (!race.winner) race.winner = p.id;
    }
  }
  if (race.winner || allDone || t >= race.endsAt) finishRace(room);
  else if (Math.floor(t / 100) % 2 === 0) broadcastRace(room);
}

function finishRace(room, reason) {
  const race = room.race;
  if (!race) return;
  if (race.tick) clearInterval(race.tick);
  race.tick = null;
  race.timers.forEach(clearTimeout);
  race.timers = [];
  race.state = 'finished';
  race.endsAt = now();
  const ordered = [...race.players.values()].sort((a, b) => {
    if (a.finished && b.finished) return (a.finishAt || 0) - (b.finishAt || 0);
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  ordered.forEach((p, i) => {
    p.rank = p.rank || i + 1;
    p.reward = p.reward || RACE.rewards[Math.min(RACE.rewards.length - 1, i)] || 5;
    if (!p.finished) {
      p.finished = true;
      p.progress = Math.min(p.progress, RACE.track - 0.5);
    }
    const player = room.players.get(p.id);
    if (player) player.busy = false;
  });
  race.winner = ordered[0]?.id || null;
  race.reason = reason || null;
  setChampion(room, race.winner, 'la carrera de mascotas');
  broadcastRace(room);
  broadcastRoom(room);
  notice(room, reason ? `Carrera interrumpida: ${reason}.` : '¡Carrera terminada! Vuelvan a la taberna.');
  scheduleRaceCleanup(room);
}

function scheduleRaceCleanup(room) {
  if (!room.race) return;
  if (room.race.cleanupTimer) clearTimeout(room.race.cleanupTimer);
  room.race.cleanupTimer = setTimeout(() => {
    if (room.race && room.race.state === 'finished') {
      room.race = null;
      broadcastRoom(room);
    }
  }, 45000);
}

function joinRace(room, playerId, ready) {
  const player = room.players.get(playerId);
  if (!player) return { error: 'Jugador no encontrado.' };
  if (room.duel && !room.duel.finished && room.duel.players.includes(playerId)) return { error: 'Estás en un duelo.' };
  let race = room.race;
  if (race && race.state !== 'lobby') return { error: 'La carrera ya está en marcha.' };
  if (!race) race = createRace(room, playerId);
  if (race.players.size >= MAX_PLAYERS) return { error: 'La carrera está llena (8 jugadores).' };
  if (!race.players.has(playerId)) {
    race.players.set(playerId, {
      id: playerId, name: player.name, char: player.char, pet: player.pet, petLevel: player.petLevel,
      progress: 0, ready: !!ready, finished: false, rank: 0, reward: 0, taps: 0, finishAt: 0, lastTapAt: 0,
    });
    player.busy = true;
  } else if (ready != null) {
    race.players.get(playerId).ready = !!ready;
  }
  broadcastRace(room);
  return { ok: true, race };
}

/* ------------------------------------------------------------------ *
 * Duelo de reflejos
 * ------------------------------------------------------------------ */
function duelPayload(duel) {
  return {
    id: duel.id,
    players: duel.players,
    phase: duel.phase,
    round: duel.round,
    scores: duel.scores,
    drawAt: duel.drawAt,
    phaseEndsAt: duel.phaseEndsAt,
    lastResult: duel.lastResult,
    finished: duel.finished,
    winner: duel.winner,
  };
}

function emitDuel(room) {
  if (!room.duel) return;
  io.to(room.code).emit('duel:state', duelPayload(room.duel));
}

function clearDuelTimers(duel) {
  (duel.timers || []).forEach(clearTimeout);
  duel.timers = [];
  if (duel.drawTimer) clearTimeout(duel.drawTimer);
  duel.drawTimer = null;
}

function startDuel(room, idA, idB) {
  clearDuelTimers(room.duel || {});
  const duel = {
    id: uid(),
    players: [idA, idB],
    scores: [0, 0],
    round: 1,
    phase: 'ready',
    phaseEndsAt: 0,
    drawAt: 0,
    lastResult: null,
    finished: false,
    winner: null,
    timers: [],
    cleanupTimer: null,
  };
  room.duel = duel;
  room.duel.startedAt = now();
  room.players.get(idA).busy = true;
  room.players.get(idB).busy = true;
  scheduleDuelRound(room, duel);
  emitDuel(room);
  notice(room, '¡Comienza un duelo de reflejos!');
}

function scheduleDuelRound(room, duel) {
  if (duel.finished) return;
  duel.phase = 'ready';
  duel.drawAt = 0;
  duel.phaseEndsAt = now() + DUEL.readyMs;
  emitDuel(room);
  const t = setTimeout(() => {
    if (room.duel !== duel || duel.finished) return;
    duel.phase = 'wait';
    duel.phaseEndsAt = 0;
    emitDuel(room);
    const wait = DUEL.minWait + Math.random() * (DUEL.maxWait - DUEL.minWait);
    duel.drawTimer = setTimeout(() => {
      if (room.duel !== duel || duel.finished) return;
      duel.phase = 'draw';
      duel.drawAt = now();
      emitDuel(room);
      const rt = setTimeout(() => {
        if (room.duel !== duel || duel.finished || duel.phase !== 'draw') return;
        endDuelRound(room, duel, -1, 'Nadie desenvainó a tiempo.');
      }, DUEL.maxReaction);
      duel.timers.push(rt);
    }, wait);
  }, DUEL.readyMs);
  duel.timers.push(t);
}

function endDuelRound(room, duel, winnerIndex, text, meta = {}) {
  if (duel.finished) return;
  if (winnerIndex >= 0) duel.scores[winnerIndex]++;
  duel.lastResult = { text, winner: winnerIndex, ...meta };
  duel.phase = 'round-end';
  duel.phaseEndsAt = now() + DUEL.roundEndMs;
  emitDuel(room);
  const t = setTimeout(() => {
    if (room.duel !== duel || duel.finished) return;
    if (duel.scores[0] >= 2 || duel.scores[1] >= 2 || duel.round >= 5) {
      finishDuel(room, duel);
    } else {
      duel.round++;
      scheduleDuelRound(room, duel);
    }
  }, DUEL.roundEndMs);
  duel.timers.push(t);
}

function finishDuel(room, duel) {
  duel.finished = true;
  duel.phase = 'finished';
  clearDuelTimers(duel);
  duel.winner = duel.scores[0] >= duel.scores[1] ? duel.players[0] : duel.players[1];
  duel.players.forEach((id) => {
    const p = room.players.get(id);
    if (p) p.busy = false;
  });
  setChampion(room, duel.winner, 'el duelo de reflejos');
  emitDuel(room);
  broadcastRoom(room);
  const winner = room.players.get(duel.winner);
  notice(room, `¡${winner?.name || 'Alguien'} gana el duelo de reflejos!`);
  if (duel.cleanupTimer) clearTimeout(duel.cleanupTimer);
  duel.cleanupTimer = setTimeout(() => {
    if (room.duel && room.duel.finished) {
      room.duel = null;
      broadcastRoom(room);
    }
  }, 30000);
}

function scheduleDuelCleanup(room) {
  if (!room.duel) return;
  if (room.duel.cleanupTimer) clearTimeout(room.duel.cleanupTimer);
  room.duel.cleanupTimer = setTimeout(() => {
    if (room.duel && room.duel.finished) {
      room.duel = null;
      broadcastRoom(room);
    }
  }, 30000);
}

/* ------------------------------------------------------------------ *
 * Juegos de mesa (Conecta 4, RPS Hechizo, Blackjack e Impostor)
 * ------------------------------------------------------------------ */
const IMPOSTOR_CATEGORIES = [
  { name: 'Bebidas de taberna', words: ['cerveza', 'sidra', 'vino', 'hidromiel', 'whisky', 'ron', 'jengibre', 'manzanilla', 'sake', 'coctel'] },
  { name: 'Comidas de la taberna', words: ['estofado', 'empanada', 'sopa', 'asado', 'tarta', 'pan', 'queso', 'salchicha', 'pescado', 'guiso'] },
  { name: 'Muebles del hogar', words: ['mesa', 'silla', 'alfombra', 'librero', 'cama', 'baúl', 'lámpara', 'espejo', 'caldero', 'chimenea'] },
  { name: 'Animales del bosque', words: ['zorro', 'conejo', 'ciervo', 'oso', 'lobo', 'jabalí', 'búho', 'ardilla', 'erizo', 'topo'] },
  { name: 'Oficios del pueblo', words: ['herrero', 'panadero', 'tabernero', 'mercader', 'juglar', 'guardia', 'curandero', 'leñador', 'minero', 'sastre'] },
  { name: 'Lugares de la isla', words: ['cabaña', 'huerto', 'muelle', 'pozo', 'molino', 'puente', 'bosque', 'playa', 'cueva', 'torre'] },
  { name: 'Objetos mágicos', words: ['poción', 'cristal', 'varita', 'grimorio', 'amuleto', 'orbe', 'runa', 'caldero', 'vela', 'espejo'] },
  { name: 'Criaturas fantásticas', words: ['dragón', 'hada', 'gnomo', 'trol', 'duende', 'sirena', 'grifo', 'gólem', 'espectro', 'licántropo'] },
];

function newDeck() {
  const suits = ['♠', '♥', '♦', '♣'];
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const deck = [];
  for (const s of suits) for (const r of ranks) deck.push({ rank: r, suit: s });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function handTotal(hand = []) {
  let total = 0;
  let aces = 0;
  for (const c of hand) {
    if (c.rank === 'A') { total += 11; aces++; }
    else if (['J', 'Q', 'K'].includes(c.rank)) total += 10;
    else total += Number(c.rank);
  }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return total;
}

function boardPayload(board, viewerId = null) {
  const cfg = BOARD[board.game] || {};
  const players = [...board.players.values()].map((p) => ({
    id: p.id, name: p.name, char: p.char, pet: p.pet, petLevel: p.petLevel,
    bet: p.bet, score: p.score || 0, status: p.status || 'waiting',
    total: handTotal(p.hand || []),
    hand: board.game === 'blackjack' ? (p.hand || []) : undefined,
    role: board.game === 'impostor' && board.phase === 'finished' ? p.role : undefined,
  }));
  const payload = {
    id: board.id,
    game: board.game,
    name: cfg.name || board.game,
    phase: board.phase,
    hostId: board.hostId,
    bet: board.bet,
    min: cfg.min ?? 2,
    max: cfg.max ?? 8,
    inGame: viewerId ? board.players.has(viewerId) : false,
    youId: viewerId,
    players,
    winnerId: board.winnerId || null,
    winnerIds: board.winnerIds || [],
    reason: board.reason || null,
    rewards: board.rewards || {},
    finishedAt: board.finishedAt || 0,
  };
  if (board.game === 'connect4') {
    payload.cells = board.cells || [];
    payload.turnId = board.turnId || null;
    payload.turnEndsAt = board.turnEndsAt || 0;
    payload.lastMove = board.lastMove || null;
    payload.draw = !!board.draw;
  } else if (board.game === 'rps') {
    payload.round = board.round || 1;
    payload.roundEndsAt = board.roundEndsAt || 0;
    payload.scores = Object.fromEntries([...board.players.values()].map((p) => [p.id, p.score || 0]));
    payload.choices = board.phase === 'reveal' || board.phase === 'finished' ? Object.fromEntries(board.choices || []) : {};
    payload.lastResult = board.lastResult || null;
  } else if (board.game === 'blackjack') {
    payload.dealer = board.dealerRevealed ? board.dealer || [] : (board.dealer || []).map((c, i) => i === 0 ? c : { hidden: true });
    payload.dealerRevealed = !!board.dealerRevealed;
    payload.dealerTotal = board.dealerRevealed ? handTotal(board.dealer || []) : null;
    payload.results = board.results || {};
  } else if (board.game === 'impostor') {
    payload.category = board.category || '';
    payload.clueOrder = board.clueOrder || [];
    payload.clueIndex = board.clueIndex || 0;
    payload.turnId = board.phase === 'clues' ? board.clueOrder?.[board.clueIndex] || null : null;
    payload.phaseEndsAt = board.phaseEndsAt || 0;
    payload.clues = board.clues ? [...board.clues.entries()].map(([id, text]) => {
      const p = board.players.get(id);
      return { id, name: p?.name || 'Jugador', text };
    }) : [];
    payload.voteCount = board.votes ? [...board.votes.values()].reduce((acc, id) => { acc[id] = (acc[id] || 0) + 1; return acc; }, {}) : {};
    payload.outcome = board.outcome || null;
    if (viewerId && board.players.has(viewerId) && board.phase !== 'finished') {
      const me = board.players.get(viewerId);
      payload.secret = me.role === 'impostor'
        ? { role: 'impostor', word: null, category: board.category }
        : { role: 'crew', word: board.word, category: board.category };
    } else if (board.phase === 'finished') {
      payload.word = board.word;
      payload.impostorId = board.impostorId;
    }
  }
  return payload;
}

function emitBoard(room) {
  if (!room.board) {
    io.to(room.code).emit('board:state', null);
    return;
  }
  for (const p of room.players.values()) {
    io.to(p.id).emit('board:state', boardPayload(room.board, p.id));
  }
}

function broadcastBoard(room) {
  emitBoard(room);
}

function addBoardTimer(board, fn, ms) {
  const t = setTimeout(fn, ms);
  board.timers.push(t);
  return t;
}

function clearBoardTimers(board) {
  if (!board) return;
  (board.timers || []).forEach(clearTimeout);
  board.timers = [];
  clearTimeout(board.turnTimer);
  clearTimeout(board.phaseTimer);
  clearTimeout(board.cleanupTimer);
  board.turnTimer = null;
  board.phaseTimer = null;
  board.cleanupTimer = null;
}

function scheduleBoardCleanup(room) {
  if (!room.board) return;
  clearTimeout(room.board.cleanupTimer);
  room.board.cleanupTimer = setTimeout(() => {
    if (room.board && room.board.phase === 'finished') {
      room.board = null;
      emitBoard(room);
      broadcastRoom(room);
    }
  }, 60000);
}

function createBoard(room, game, playerId, bet) {
  const cfg = BOARD[game];
  const player = room.players.get(playerId);
  const board = {
    id: uid(),
    game,
    phase: 'lobby',
    hostId: playerId,
    bet: clamp(Math.floor(Number(bet) || 0), 0, 100),
    players: new Map(),
    timers: [],
    createdAt: now(),
    rewards: {},
  };
  if (player) {
    board.players.set(playerId, {
      id: player.id, name: player.name, char: player.char, pet: player.pet, petLevel: player.petLevel,
      bet: board.bet, score: 0, status: 'waiting', hand: [], role: null,
    });
    player.busy = true;
  }
  room.board = board;
  return board;
}

function joinBoard(room, playerId, game, bet) {
  const cfg = BOARD[game];
  if (!cfg) return { error: 'Minijuego de mesa desconocido.' };
  const player = room.players.get(playerId);
  if (!player) return { error: 'Jugador no encontrado.' };
  if (room.race && room.race.state === 'running') return { error: 'Hay una carrera en marcha.' };
  if (room.duel && !room.duel.finished) return { error: 'Hay un duelo en marcha.' };
  if (!room.board) createBoard(room, game, playerId, bet);
  const board = room.board;
  if (board.game !== game) return { error: `La mesa ya está ocupada con ${BOARD[board.game]?.name || board.game}.` };
  if (board.phase !== 'lobby') return { error: 'La partida ya está en marcha.' };
  if (board.players.size >= cfg.max) return { error: `La mesa está llena (${cfg.max} jugadores).` };
  const b = clamp(Math.floor(Number(bet) || board.bet || 0), 0, 100);
  if (!board.players.has(playerId)) {
    board.players.set(playerId, {
      id: player.id, name: player.name, char: player.char, pet: player.pet, petLevel: player.petLevel,
      bet: b, score: 0, status: 'waiting', hand: [], role: null,
    });
    player.busy = true;
  } else {
    board.players.get(playerId).bet = b;
  }
  board.bet = Math.max(board.bet, b);
  broadcastBoard(room);
  broadcastRoom(room);
  return { ok: true, board };
}

function leaveBoard(room, playerId) {
  const board = room.board;
  if (!board) return false;
  const p = room.players.get(playerId);
  if (p) p.busy = false;
  board.players.delete(playerId);
  if (board.players.size === 0) {
    clearBoardTimers(board);
    room.board = null;
    emitBoard(room);
    broadcastRoom(room);
    return true;
  }
  if (board.hostId === playerId) board.hostId = [...board.players.keys()][0];
  if (board.phase !== 'lobby' && board.phase !== 'finished') {
    const min = BOARD[board.game]?.min ?? 2;
    if (board.players.size < Math.max(1, min)) {
      finishBoard(room, 'Un jugador abandonó la mesa.', [...board.players.keys()]);
      return true;
    }
  }
  if (board.phase === 'finished') {
    broadcastBoard(room);
  } else {
    broadcastBoard(room);
    broadcastRoom(room);
  }
  return true;
}

function finishBoard(room, reason, winnerIds = [], extra = {}) {
  const board = room.board;
  if (!board || board.phase === 'finished') return;
  clearBoardTimers(board);
  board.phase = 'finished';
  board.finishedAt = now();
  board.reason = reason || null;
  board.winnerIds = winnerIds;
  board.winnerId = winnerIds[0] || null;
  const cfg = BOARD[board.game] || {};
  if (winnerIds.length) setChampion(room, winnerIds[0], cfg.name || 'la mesa');
  const payouts = extra.payouts || {};
  board.rewards = {};
  for (const p of board.players.values()) {
    let payout = payouts[p.id];
    if (payout == null) {
      if (winnerIds.includes(p.id)) payout = p.bet > 0 ? p.bet * 2 : (cfg.base || 20);
      else payout = p.bet > 0 ? 0 : 5;
    }
    board.rewards[p.id] = Math.max(0, Math.round(payout));
    const player = room.players.get(p.id);
    if (player) player.busy = false;
  }
  broadcastBoard(room);
  broadcastRoom(room);
  const names = winnerIds.map((id) => board.players.get(id)?.name).filter(Boolean);
  notice(room, reason || (names.length ? `¡${names.join(' y ')} gana${names.length > 1 ? 'n' : ''} en ${cfg.name || 'la mesa'}!` : `${cfg.name || 'La partida'} termina en empate.`));
  scheduleBoardCleanup(room);
}

function startBoard(room, playerId) {
  const board = room.board;
  if (!board) return { error: 'No hay ninguna mesa abierta.' };
  if (board.hostId !== playerId) return { error: 'Solo el anfitrión puede empezar.' };
  if (board.phase !== 'lobby') return { error: 'La partida ya empezó.' };
  const cfg = BOARD[board.game];
  if (board.players.size < cfg.min) return { error: `Necesitas al menos ${cfg.min} jugadores.` };
  if (board.players.size > cfg.max) return { error: `Máximo ${cfg.max} jugadores.` };
  if (board.game === 'connect4') startConnect4(room);
  else if (board.game === 'rps') startRps(room);
  else if (board.game === 'blackjack') startBlackjack(room);
  else if (board.game === 'impostor') startImpostor(room);
  return { ok: true };
}

/* ---- Conecta 4 --------------------------------------------------- */
function startConnect4(room) {
  const board = room.board;
  board.phase = 'playing';
  board.cells = Array(42).fill(null);
  board.lastMove = null;
  board.draw = false;
  board.winnerId = null;
  const ids = [...board.players.keys()];
  board.turnId = ids[0];
  board.turnEndsAt = now() + BOARD.connect4.turnMs;
  let seat = 0;
  board.players.forEach((p) => { p.seat = seat++; p.status = 'playing'; });
  broadcastBoard(room);
  scheduleC4Turn(room);
  notice(room, '¡Conecta 4 Rápido! Cada jugador tiene 20 segundos por turno.');
}

function scheduleC4Turn(room) {
  const board = room.board;
  if (!board || board.game !== 'connect4' || board.phase !== 'playing') return;
  clearTimeout(board.turnTimer);
  board.turnEndsAt = now() + BOARD.connect4.turnMs;
  board.turnTimer = setTimeout(() => {
    if (!room.board || room.board !== board || board.phase !== 'playing') return;
    const valid = [];
    for (let c = 0; c < 7; c++) {
      for (let r = 5; r >= 0; r--) if (board.cells[r * 7 + c] == null) { valid.push(c); break; }
    }
    if (valid.length) c4Drop(room, board.turnId, valid[Math.floor(Math.random() * valid.length)], true);
  }, BOARD.connect4.turnMs);
}

function c4Drop(room, playerId, col, auto = false) {
  const board = room.board;
  if (!board || board.game !== 'connect4' || board.phase !== 'playing') return { error: 'La partida no está en marcha.' };
  if (board.turnId !== playerId) return { error: 'No es tu turno.' };
  col = Number(col);
  if (!Number.isInteger(col) || col < 0 || col > 6) return { error: 'Columna inválida.' };
  let row = -1;
  for (let r = 5; r >= 0; r--) if (board.cells[r * 7 + col] == null) { row = r; break; }
  if (row < 0) return { error: 'Esa columna está llena.' };
  const p = board.players.get(playerId);
  board.cells[row * 7 + col] = p.seat;
  board.lastMove = { col, row, seat: p.seat, playerId };
  if (checkC4Win(board.cells, row, col, p.seat)) {
    finishBoard(room, `¡${p.name} conecta cuatro!`, [playerId]);
    return { ok: true };
  }
  if (board.cells.every((c) => c != null)) {
    board.draw = true;
    finishBoard(room, 'Tablero lleno: empate.', []);
    return { ok: true };
  }
  const ids = [...board.players.keys()];
  board.turnId = ids[(ids.indexOf(playerId) + 1) % ids.length];
  broadcastBoard(room);
  scheduleC4Turn(room);
  return { ok: true, auto };
}

function checkC4Win(cells, row, col, seat) {
  const at = (r, c) => r >= 0 && r < 6 && c >= 0 && c < 7 && cells[r * 7 + c] === seat;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    let n = 1;
    for (const s of [1, -1]) {
      for (let k = 1; k < 4; k++) {
        if (at(row + dr * k * s, col + dc * k * s)) n++;
        else break;
      }
    }
    if (n >= 4) return true;
  }
  return false;
}

/* ---- Piedra, papel, tijera o hechizo ----------------------------- */
const RPS_BEATS = { rock: ['scissors'], scissors: ['paper'], paper: ['rock', 'spell'], spell: ['rock', 'scissors'] };

function rpsWinner(a, b) {
  if (a === b) return 0;
  if ((RPS_BEATS[a] || []).includes(b)) return 1;
  if ((RPS_BEATS[b] || []).includes(a)) return -1;
  return 0;
}

function startRps(room) {
  const board = room.board;
  board.phase = 'choosing';
  board.round = 1;
  board.choices = new Map();
  board.lastResult = null;
  board.players.forEach((p) => { p.score = 0; p.status = 'waiting'; });
  board.roundEndsAt = now() + BOARD.rps.roundMs;
  broadcastBoard(room);
  scheduleRpsRound(room);
  notice(room, '¡Piedra, Papel, Tijera o Hechizo! Mejor de 3 rondas.');
}

function scheduleRpsRound(room) {
  const board = room.board;
  if (!board || board.game !== 'rps' || board.phase !== 'choosing') return;
  clearTimeout(board.phaseTimer);
  board.roundEndsAt = now() + BOARD.rps.roundMs;
  board.phaseTimer = setTimeout(() => {
    if (!room.board || room.board !== board || board.phase !== 'choosing') return;
    for (const id of board.players.keys()) {
      if (!board.choices.has(id)) board.choices.set(id, ['rock', 'paper', 'scissors', 'spell'][Math.floor(Math.random() * 4)]);
    }
    resolveRps(room);
  }, BOARD.rps.roundMs);
}

function rpsChoose(room, playerId, choice) {
  const board = room.board;
  if (!board || board.game !== 'rps' || board.phase !== 'choosing') return { error: 'La ronda no está abierta.' };
  if (!['rock', 'paper', 'scissors', 'spell'].includes(choice)) return { error: 'Carta inválida.' };
  if (!board.players.has(playerId)) return { error: 'No estás en la mesa.' };
  board.choices.set(playerId, choice);
  if (board.choices.size >= board.players.size) resolveRps(room);
  else broadcastBoard(room);
  return { ok: true };
}

function resolveRps(room) {
  const board = room.board;
  if (!board || board.game !== 'rps' || board.phase !== 'choosing') return;
  clearTimeout(board.phaseTimer);
  const [a, b] = [...board.players.keys()];
  const ca = board.choices.get(a) || 'rock';
  const cb = board.choices.get(b) || 'rock';
  const res = rpsWinner(ca, cb);
  let winnerId = null;
  if (res === 1) { winnerId = a; board.players.get(a).score++; }
  else if (res === -1) { winnerId = b; board.players.get(b).score++; }
  board.lastResult = {
    choices: { [a]: ca, [b]: cb },
    winner: winnerId,
    winnerId,
    text: res === 0 ? 'Empate: las cartas chocan y se anulan.' : res === 1 ? 'La carta de la izquierda se impone.' : 'La carta de la derecha se impone.',
    round: board.round,
  };
  board.phase = 'reveal';
  board.roundEndsAt = now() + 2600;
  broadcastBoard(room);
  board.phaseTimer = setTimeout(() => {
    if (!room.board || room.board !== board || board.phase !== 'reveal') return;
    const scores = [board.players.get(a)?.score || 0, board.players.get(b)?.score || 0];
    if (scores[0] >= 2 || scores[1] >= 2 || board.round >= 5) {
      const winners = scores[0] > scores[1] ? [a] : scores[1] > scores[0] ? [b] : [];
      finishBoard(room, winners.length ? 'Duelo de cartas terminado.' : 'Duelo de cartas empatado.', winners);
      return;
    }
    board.round++;
    board.choices.clear();
    board.phase = 'choosing';
    board.roundEndsAt = now() + BOARD.rps.roundMs;
    broadcastBoard(room);
    scheduleRpsRound(room);
  }, 2600);
}

/* ---- Blackjack ---------------------------------------------------- */
function startBlackjack(room) {
  const board = room.board;
  board.phase = 'playing';
  board.deck = newDeck();
  board.dealer = [board.deck.pop(), board.deck.pop()];
  board.dealerRevealed = false;
  board.results = {};
  for (const p of board.players.values()) {
    p.hand = [board.deck.pop(), board.deck.pop()];
    p.status = handTotal(p.hand) === 21 ? 'stand' : 'playing';
    p.total = handTotal(p.hand);
  }
  broadcastBoard(room);
  notice(room, 'Rufián reparte las cartas. ¡Que la suerte os acompañe!');
  if ([...board.players.values()].every((p) => p.status !== 'playing')) bjDealerPlay(room);
}

function bjHit(room, playerId) {
  const board = room.board;
  if (!board || board.game !== 'blackjack' || board.phase !== 'playing') return { error: 'La mesa no está repartiendo.' };
  const p = board.players.get(playerId);
  if (!p || p.status !== 'playing') return { error: 'Ya has terminado tu turno.' };
  p.hand.push(board.deck.pop());
  p.total = handTotal(p.hand);
  if (p.total > 21) p.status = 'bust';
  else if (p.total === 21) p.status = 'stand';
  broadcastBoard(room);
  if ([...board.players.values()].every((q) => q.status !== 'playing')) addBoardTimer(board, () => bjDealerPlay(room), 900);
  return { ok: true };
}

function bjStand(room, playerId) {
  const board = room.board;
  if (!board || board.game !== 'blackjack' || board.phase !== 'playing') return { error: 'La mesa no está repartiendo.' };
  const p = board.players.get(playerId);
  if (!p || p.status !== 'playing') return { error: 'Ya has terminado tu turno.' };
  p.status = 'stand';
  broadcastBoard(room);
  if ([...board.players.values()].every((q) => q.status !== 'playing')) addBoardTimer(board, () => bjDealerPlay(room), 900);
  return { ok: true };
}

function bjDealerPlay(room) {
  const board = room.board;
  if (!board || board.game !== 'blackjack' || board.phase !== 'playing') return;
  board.dealerRevealed = true;
  let total = handTotal(board.dealer);
  while (total < 17) {
    board.dealer.push(board.deck.pop());
    total = handTotal(board.dealer);
  }
  const winners = [];
  const payouts = {};
  for (const p of board.players.values()) {
    const playerTotal = handTotal(p.hand);
    const bet = p.bet || 0;
    let outcome = 'lose';
    let payout = bet > 0 ? 0 : 3;
    if (playerTotal > 21) outcome = 'bust';
    else if (total > 21 || playerTotal > total) { outcome = 'win'; payout = bet > 0 ? bet * 2 : BOARD.blackjack.base; winners.push(p.id); }
    else if (playerTotal === total) { outcome = 'push'; payout = bet > 0 ? bet : 8; }
    p.status = outcome;
    p.total = playerTotal;
    board.results[p.id] = { outcome, playerTotal, dealerTotal: total, payout };
    payouts[p.id] = payout;
  }
  board.phase = 'result';
  broadcastBoard(room);
  addBoardTimer(board, () => finishBoard(room, total > 21 ? 'Rufián se pasa de 21.' : 'Rufián muestra sus cartas.', winners, { payouts }), 2400);
}

/* ---- El Impostor de la Taberna ----------------------------------- */
function startImpostor(room) {
  const board = room.board;
  const category = IMPOSTOR_CATEGORIES[Math.floor(Math.random() * IMPOSTOR_CATEGORIES.length)];
  board.category = category.name;
  board.word = category.words[Math.floor(Math.random() * category.words.length)];
  const ids = [...board.players.keys()];
  board.impostorId = ids[Math.floor(Math.random() * ids.length)];
  board.players.forEach((p) => {
    p.role = p.id === board.impostorId ? 'impostor' : 'crew';
    p.status = 'playing';
  });
  board.clueOrder = [...ids].sort(() => Math.random() - 0.5);
  board.clueIndex = 0;
  board.clues = new Map();
  board.votes = new Map();
  board.phase = 'clues';
  board.phaseEndsAt = now() + BOARD.impostor.clueMs;
  broadcastBoard(room);
  scheduleImpostorClue(room);
  notice(room, `El Impostor: categoría «${category.name}». Una pista por turno, sin decir la palabra.`);
}

function scheduleImpostorClue(room) {
  const board = room.board;
  if (!board || board.game !== 'impostor' || board.phase !== 'clues') return;
  clearTimeout(board.phaseTimer);
  const current = board.clueOrder[board.clueIndex];
  board.phaseEndsAt = now() + BOARD.impostor.clueMs;
  broadcastBoard(room);
  board.phaseTimer = setTimeout(() => {
    if (!room.board || room.board !== board || board.phase !== 'clues') return;
    impostorClue(room, current, '…', true);
  }, BOARD.impostor.clueMs);
}

function impostorClue(room, playerId, text, auto = false) {
  const board = room.board;
  if (!board || board.game !== 'impostor' || board.phase !== 'clues') return { error: 'No es el momento de dar pistas.' };
  const current = board.clueOrder[board.clueIndex];
  if (current !== playerId) return { error: 'Espera tu turno.' };
  const clue = sanitizeText(text, 40) || '…';
  board.clues.set(playerId, clue);
  board.clueIndex++;
  if (board.clueIndex >= board.clueOrder.length) {
    clearTimeout(board.phaseTimer);
    board.phase = 'voting';
    board.votes = new Map();
    board.phaseEndsAt = now() + BOARD.impostor.voteMs;
    broadcastBoard(room);
    board.phaseTimer = setTimeout(() => {
      if (!room.board || room.board !== board || board.phase !== 'voting') return;
      for (const id of board.players.keys()) {
        if (!board.votes.has(id)) {
          const options = [...board.players.keys()].filter((x) => x !== id);
          board.votes.set(id, options[Math.floor(Math.random() * options.length)]);
        }
      }
      impostorTally(room);
    }, BOARD.impostor.voteMs);
  } else {
    scheduleImpostorClue(room);
  }
  return { ok: true, auto };
}

function impostorVote(room, playerId, targetId) {
  const board = room.board;
  if (!board || board.game !== 'impostor' || board.phase !== 'voting') return { error: 'La votación no está abierta.' };
  if (!board.players.has(playerId)) return { error: 'No estás en la mesa.' };
  if (!board.players.has(targetId) || targetId === playerId) return { error: 'Voto inválido.' };
  board.votes.set(playerId, targetId);
  if (board.votes.size >= board.players.size) impostorTally(room);
  else broadcastBoard(room);
  return { ok: true };
}

function impostorTally(room) {
  const board = room.board;
  if (!board || board.game !== 'impostor' || board.phase !== 'voting') return;
  clearTimeout(board.phaseTimer);
  const counts = {};
  for (const target of board.votes.values()) counts[target] = (counts[target] || 0) + 1;
  let max = -1;
  for (const n of Object.values(counts)) max = Math.max(max, n);
  const top = Object.keys(counts).filter((id) => counts[id] === max);
  const ejected = top[Math.floor(Math.random() * top.length)] || null;
  const crewWin = ejected === board.impostorId;
  const winners = [];
  for (const p of board.players.values()) {
    if ((crewWin && p.role === 'crew') || (!crewWin && p.role === 'impostor')) winners.push(p.id);
  }
  const ejectedPlayer = board.players.get(ejected);
  const impostor = board.players.get(board.impostorId);
  board.outcome = {
    ejectedId: ejected,
    ejectedName: ejectedPlayer?.name || 'nadie',
    impostorId: board.impostorId,
    impostorName: impostor?.name || '—',
    crewWin,
    word: board.word,
    votes: Object.fromEntries(board.votes),
  };
  const reason = crewWin
    ? `El calabozo se lleva a ${ejectedPlayer?.name || 'al impostor'}. ¡El pueblo gana!`
    : `Expulsaron a ${ejectedPlayer?.name || 'un inocente'}. El impostor era ${impostor?.name || '—'} y se escapa entre risas.`;
  finishBoard(room, reason, winners);
}

/* ------------------------------------------------------------------ *
 * Socket API
 * ------------------------------------------------------------------ */
io.on('connection', (socket) => {
  socket.data = socket.data || {};

  socket.on('room:create', (payload, ack) => {
    try {
      const profile = safeProfile(payload?.profile);
      const code = makeCode();
      const room = {
        code, hostId: socket.id, players: new Map(), invites: new Map(),
        race: null, duel: null, board: null, champion: null, createdAt: now(),
      };
      rooms.set(code, room);
      addPlayerToRoom(room, socket, profile);
      const res = { ok: true, code };
      if (typeof ack === 'function') ack(res);
    } catch (err) {
      console.error(err);
      if (typeof ack === 'function') ack({ ok: false, error: 'No pude crear la sala.' });
    }
  });

  socket.on('room:join', (payload, ack) => {
    const code = sanitizeText(payload?.code, 8).toUpperCase().replace(/[^A-Z]/g, '');
    const room = rooms.get(code);
    if (!room) return ack?.({ ok: false, error: 'Esa sala no existe. Revisa el código.' });
    if (room.players.size >= MAX_PLAYERS) return ack?.({ ok: false, error: 'La sala está llena (8 jugadores).' });
    if (socketRoom.has(socket.id)) return ack?.({ ok: false, error: 'Ya estás en una sala.' });
    const profile = safeProfile(payload?.profile);
    addPlayerToRoom(room, socket, profile);
    ack?.({ ok: true, code });
  });

  socket.on('room:leave', () => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (room) leaveRoom(room, socket.id, 'salió de la taberna');
    socketRoom.delete(socket.id);
    socket.leave?.(room?.code || '');
    socket.emit('room:left');
  });

  socket.on('room:move', (data) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return;
    const p = room.players.get(socket.id);
    if (!p) return;
    const t = now();
    if (t - p.lastMoveAt < 28) return;
    p.lastMoveAt = t;
    const x = Number(data?.x), y = Number(data?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const maxStep = 26;
    const dx = x - p.x, dy = y - p.y;
    if (Math.hypot(dx, dy) > maxStep) {
      const f = maxStep / Math.hypot(dx, dy);
      p.x += dx * f;
      p.y += dy * f;
    } else {
      p.x = x;
      p.y = y;
    }
    p.x = clamp(p.x, TAVERN.bounds.minX, TAVERN.bounds.maxX);
    p.y = clamp(p.y, TAVERN.bounds.minY, TAVERN.bounds.maxY);
    p.dir = ['down', 'left', 'right', 'up'].includes(data?.dir) ? data.dir : p.dir;
    p.moving = !!data?.moving;
  });

  socket.on('room:chat', (payload) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return;
    const p = room.players.get(socket.id);
    if (!p) return;
    const t = now();
    if (t - p.lastChatAt < 1100) {
      socket.emit('room:error', { message: 'Espera un segundo antes de volver a escribir.' });
      return;
    }
    const text = sanitizeText(payload?.text, 80);
    if (!text) return;
    p.lastChatAt = t;
    p.bubble = { text, ts: t };
    io.to(room.code).emit('room:chat', { playerId: socket.id, name: p.name, text, ts: t });
  });

  socket.on('room:emote', (payload) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return;
    const p = room.players.get(socket.id);
    if (!p) return;
    const emote = sanitizeText(payload?.emote, 16);
    if (!EMOTE_IDS.includes(emote)) return;
    const t = now();
    if (t - (p.lastEmoteAt || 0) < 420) return;
    p.lastEmoteAt = t;
    p.emote = { id: emote, ts: t };
    io.to(room.code).emit('room:emote', { playerId: socket.id, emote, ts: t });
  });

  socket.on('invite:send', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const from = room.players.get(socket.id);
    const to = room.players.get(sanitizeText(payload?.to, 40));
    const game = payload?.game === 'race' ? 'race' : payload?.game === 'duel' ? 'duel' : null;
    if (!from || !to) return ack?.({ ok: false, error: 'Ese jugador ya no está en la taberna.' });
    if (to.id === from.id) return ack?.({ ok: false, error: 'No puedes invitarte a ti mismo.' });
    if (!game) return ack?.({ ok: false, error: 'Minijuego desconocido.' });
    if (to.busy) return ack?.({ ok: false, error: `${to.name} está en otra partida.` });
    if (from.busy) return ack?.({ ok: false, error: 'Termina tu partida actual primero.' });
    if (room.duel && !room.duel.finished) return ack?.({ ok: false, error: 'Ya hay un duelo en marcha en la sala.' });
    const id = uid();
    const invite = { id, fromId: from.id, toId: to.id, game, ts: now() };
    room.invites.set(id, invite);
    io.to(to.id).emit('invite:new', {
      id, game, from: { id: from.id, name: from.name, char: from.char, pet: from.pet, petLevel: from.petLevel },
    });
    socket.emit('invite:sent', { id, game, toName: to.name });
    const timer = setTimeout(() => {
      if (room.invites.get(id) === invite) {
        room.invites.delete(id);
        io.to(to.id).emit('invite:expired', { id });
        io.to(from.id).emit('room:error', { message: `${to.name} no respondió a la invitación.` });
      }
    }, 30000);
    invite.timer = timer;
    ack?.({ ok: true, id });
  });

  socket.on('invite:respond', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'La sala ya no existe.' });
    const invite = room.invites.get(sanitizeText(payload?.id, 40));
    if (!invite || invite.toId !== socket.id) return ack?.({ ok: false, error: 'La invitación expiró.' });
    clearTimeout(invite.timer);
    room.invites.delete(invite.id);
    const from = room.players.get(invite.fromId);
    const me = room.players.get(invite.toId);
    if (!payload?.accept) {
      io.to(invite.fromId).emit('invite:declined', { byName: me?.name || 'Alguien', game: invite.game });
      return ack?.({ ok: true, accepted: false });
    }
    if (!from) return ack?.({ ok: false, error: 'Ese jugador ya no está.' });
    if (!me) return ack?.({ ok: false, error: 'No estás en la sala.' });
    if (invite.game === 'duel') {
      if (room.duel && !room.duel.finished) return ack?.({ ok: false, error: 'Ya hay un duelo en marcha.' });
      if (from.busy || me.busy) return ack?.({ ok: false, error: 'Alguien está ocupado en otra partida.' });
      startDuel(room, from.id, me.id);
      ack?.({ ok: true, accepted: true });
    } else {
      if (room.race && room.race.state !== 'lobby') return ack?.({ ok: false, error: 'La carrera ya está en marcha.' });
      joinRace(room, from.id, true);
      joinRace(room, me.id, true);
      ack?.({ ok: true, accepted: true });
    }
  });

  socket.on('race:join', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const res = joinRace(room, socket.id, !!payload?.ready);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('race:ready', (payload) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.race || room.race.state !== 'lobby') return;
    const entry = room.race.players.get(socket.id);
    if (entry) entry.ready = !!payload?.ready;
    broadcastRace(room);
    const entries = [...room.race.players.values()];
    if (entries.length >= 2 && entries.every((p) => p.ready)) {
      // pequeño margen para que todos vean que están listos
      if (!room.race.autoStartTimer) {
        room.race.autoStartTimer = setTimeout(() => {
          if (room.race && room.race.state === 'lobby') startRaceCountdown(room);
        }, 1600);
      }
    }
  });

  socket.on('race:start', () => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.race || room.race.state !== 'lobby') return;
    if (room.race.hostId !== socket.id && !room.race.players.has(socket.id)) return;
    const entries = [...room.race.players.values()];
    if (entries.length < 2) {
      socket.emit('room:error', { message: 'La carrera necesita al menos 2 jugadores.' });
      return;
    }
    if (!entries.every((p) => p.ready)) {
      socket.emit('room:error', { message: 'Todos deben estar listos para arrancar.' });
      return;
    }
    startRaceCountdown(room);
  });

  socket.on('race:tap', () => {
    const room = rooms.get(socketRoom.get(socket.id));
    const race = room?.race;
    if (!race || race.state !== 'running') return;
    const p = race.players.get(socket.id);
    if (!p || p.finished) return;
    const t = now();
    if (t - (p.lastTapAt || 0) < RACE.tapCooldown) return;
    p.lastTapAt = t;
    p.taps++;
    const bonus = 1 + Math.min(0.22, (p.petLevel - 1) * 0.018);
    p.progress = Math.min(RACE.track, p.progress + RACE.tapBoost * bonus);
    if (p.progress >= RACE.track && !p.finished) {
      p.finished = true;
      p.finishAt = t;
      p.rank = [...race.players.values()].filter((q) => q.finished).length;
      p.reward = RACE.rewards[Math.min(RACE.rewards.length - 1, p.rank - 1)] || 5;
      if (!race.winner) race.winner = p.id;
    }
  });

  socket.on('race:leave', () => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.race) return;
    const race = room.race;
    if (race.state === 'lobby' || race.state === 'finished') {
      race.players.delete(socket.id);
      const p = room.players.get(socket.id);
      if (p) p.busy = false;
      if (race.players.size === 0) {
        room.race = null;
        broadcastRoom(room);
      } else {
        if (race.hostId === socket.id) race.hostId = [...race.players.keys()][0];
        broadcastRace(room);
      }
    } else {
      removeFromMinigames(room, socket.id, 'un jugador abandonó la carrera');
    }
  });

  socket.on('duel:press', () => {
    const room = rooms.get(socketRoom.get(socket.id));
    const duel = room?.duel;
    if (!duel || duel.finished) return;
    const idx = duel.players.indexOf(socket.id);
    if (idx < 0) return;
    if (duel.phase === 'wait') {
      const other = idx === 0 ? 1 : 0;
      endDuelRound(room, duel, other, '¡Salida en falso! Punto para el rival.', { falseStart: true });
    } else if (duel.phase === 'draw') {
      const reaction = now() - duel.drawAt;
      endDuelRound(room, duel, idx, `¡Desenvainado en ${reaction} ms!`, { reactionMs: reaction });
    }
  });

  socket.on('duel:leave', () => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.duel || !room.duel.finished) return;
    room.duel = null;
    broadcastRoom(room);
  });

  socket.on('board:join', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const game = String(payload?.game || '');
    const res = joinBoard(room, socket.id, game, payload?.bet);
    if (res.error) return ack?.({ ok: false, error: res.error });
    ack?.({ ok: true, game });
  });

  socket.on('board:leave', () => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.board) return;
    leaveBoard(room, socket.id);
  });

  socket.on('board:start', (_payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const res = startBoard(room, socket.id);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('c4:drop', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.board) return ack?.({ ok: false, error: 'No hay mesa de Conecta 4.' });
    const res = c4Drop(room, socket.id, payload?.col);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('rps:choose', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.board) return ack?.({ ok: false, error: 'No hay mesa de cartas.' });
    const res = rpsChoose(room, socket.id, String(payload?.choice || ''));
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('bj:hit', (_payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.board) return ack?.({ ok: false, error: 'No hay mesa de blackjack.' });
    const res = bjHit(room, socket.id);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('bj:stand', (_payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.board) return ack?.({ ok: false, error: 'No hay mesa de blackjack.' });
    const res = bjStand(room, socket.id);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('impostor:clue', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.board) return ack?.({ ok: false, error: 'No hay partida de impostor.' });
    const res = impostorClue(room, socket.id, payload?.text);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('impostor:vote', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.board) return ack?.({ ok: false, error: 'No hay votación abierta.' });
    const res = impostorVote(room, socket.id, String(payload?.target || ''));
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('disconnect', () => {
    const code = socketRoom.get(socket.id);
    socketRoom.delete(socket.id);
    const room = rooms.get(code);
    if (room) leaveRoom(room, socket.id, 'se desconectó');
  });
});

function leaveRoom(room, playerId, reason) {
  const player = room.players.get(playerId);
  if (!player) return;
  removeFromMinigames(room, playerId, reason);
  room.players.delete(playerId);
  for (const [inviteId, inv] of room.invites) {
    if (inv.fromId === playerId || inv.toId === playerId) {
      clearTimeout(inv.timer);
      room.invites.delete(inviteId);
      const otherId = inv.fromId === playerId ? inv.toId : inv.fromId;
      io.to(otherId).emit('invite:expired', { id: inviteId });
    }
  }
  if (room.players.size === 0) {
    if (room.race?.tick) clearInterval(room.race.tick);
    if (room.race) { (room.race.timers || []).forEach(clearTimeout); clearTimeout(room.race.cleanupTimer); }
    if (room.duel) { clearDuelTimers(room.duel); clearTimeout(room.duel.cleanupTimer); }
    if (room.board) clearBoardTimers(room.board);
    for (const inv of room.invites.values()) clearTimeout(inv.timer);
    room.invites.clear();
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === playerId) room.hostId = [...room.players.keys()][0];
  notice(room, `${player.name} ${reason}.`);
  broadcastRoom(room);
}

// Broadcast de posición a 15 Hz
setInterval(() => {
  for (const room of rooms.values()) broadcastRoom(room);
}, 66);

/* ------------------------------------------------------------------ *
 * HTTP
 * ------------------------------------------------------------------ */
app.get('/healthz', (_req, res) => res.json({ ok: true, rooms: rooms.size, players: io.engine.clientsCount }));

if (DEV) {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });
  app.use(vite.middlewares);
  console.log('· desarrollo con Vite middleware');
} else {
  if (!fs.existsSync(DIST)) {
    console.error('✗ Falta dist/. Ejecuta `npm run build` o usa `npm run dev`.');
    process.exit(1);
  }
  app.use(express.static(DIST, {
    index: false,
    setHeaders(res, file) {
      if (file.endsWith('index.html')) res.setHeader('Cache-Control', 'no-store');
      else res.setHeader('Cache-Control', 'public, max-age=3600');
    },
  }));
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(DIST, 'index.html'));
  });
}

server.listen(PORT, () => {
  console.log(`▶ Taberna Pixel en http://localhost:${PORT}${DEV ? ' (dev)' : ''}`);
});
