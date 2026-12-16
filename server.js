import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  MAX_PLAYERS, ROOM_CODE_ALPHABET, TAVERN, ADVENTURE, RACE, DUEL, BOARD, EMOTE_IDS,
  clamp, sanitizeText,
} from './src/shared/constants.js';
import {
  PROFILE_ID_PREFIX, PROFILE_ID_ALPHABET, BUFF_DEFS, BUFF_IDS,
  THROW_DEFS, JUKEBOX_TRACKS,
} from './src/shared/social.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEV = process.argv.includes('--dev');
const PORT = Number(process.env.PORT || process.argv.find(a => a.startsWith('--port='))?.split('=')[1]) || 3000;
const DIST = path.join(__dirname, 'dist');

const app = express();
const server = createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 15000,
  pingTimeout: 25000,
});

/** @type {Map<string, Room>} */
const rooms = new Map();
const socketRoom = new Map();
/** @type {Map<string, object>} invitaciones directas a mesas entre amigos */
const gameInvites = new Map();
/** @type {Map<string, object>} id #TP-XXXX -> perfil persistente */
const profiles = new Map();
const socketProfile = new Map();
/** @type {Map<string, Set<string>>} profileId -> sockets conectados */
const profileSockets = new Map();

const now = () => Date.now();
const uid = () => Math.random().toString(36).slice(2, 10);
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];

// === SECCIÓN: Helpers básicos ===

// === SECCIÓN: Perfiles persistentes, amigos y ranking ===
/* ------------------------------------------------------------------ *
 * Perfiles persistentes, amigos y ranking
 * ------------------------------------------------------------------ */
const DATA_DIR = process.env.TP_DATA_DIR || path.join(__dirname, 'data');
const PROFILE_FILE = path.join(DATA_DIR, 'profiles.json');
try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (err) { console.warn('No pude crear el directorio de datos:', err.message); }

function normalizeStoredProfile(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  return {
    id: cleanProfileId(p.id) || makeProfileId(),
    name: sanitizeText(p.name, 18) || 'Tabernero',
    bio: sanitizeText(p.bio, 90) || '',
    title: sanitizeText(p.title, 28) || 'Habitual de la taberna',
    char: sanitizeText(p.char, 24) || 'sprout',
    pet: sanitizeText(p.pet, 24) || 'cat-orange-0',
    petLevel: clamp(Math.floor(Number(p.petLevel) || 1), 1, 30),
    coins: Math.max(0, Math.floor(Number(p.coins) || 0)),
    wins: Math.max(0, Math.floor(Number(p.wins) || 0)),
    games: Math.max(0, Math.floor(Number(p.games) || 0)),
    friends: Array.isArray(p.friends) ? [...new Set(p.friends.filter((id) => cleanProfileId(id)))] : [],
    incoming: Array.isArray(p.incoming) ? [...new Set(p.incoming.filter((id) => cleanProfileId(id)))] : [],
    outgoing: Array.isArray(p.outgoing) ? [...new Set(p.outgoing.filter((id) => cleanProfileId(id)))] : [],
    pendingGifts: Math.max(0, Math.floor(Number(p.pendingGifts) || 0)),
    lastGiftAt: typeof p.lastGiftAt === 'object' && p.lastGiftAt ? p.lastGiftAt : {},
    createdAt: Number(p.createdAt) || now(),
    updatedAt: Number(p.updatedAt) || now(),
    lastSeen: Number(p.lastSeen) || 0,
  };
}

try {
  const raw = fs.readFileSync(PROFILE_FILE, 'utf8');
  const list = JSON.parse(raw);
  for (const entry of Array.isArray(list) ? list : []) {
    const p = normalizeStoredProfile(entry);
    profiles.set(p.id, p);
  }
} catch { /* primer arranque */ }

let profileSaveTimer = null;
function persistProfiles() {
  clearTimeout(profileSaveTimer);
  profileSaveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(PROFILE_FILE, JSON.stringify([...profiles.values()], null, 2));
    } catch (err) {
      console.warn('No pude guardar los perfiles:', err.message);
    }
  }, 320);
}

function cleanProfileId(raw) {
  const body = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (body.length === 4) return `${PROFILE_ID_PREFIX}${body}`;
  if (body.startsWith('TP') && body.length === 6) return `${PROFILE_ID_PREFIX}${body.slice(2)}`;
  return null;
}

function makeProfileId() {
  for (let attempt = 0; attempt < 80; attempt++) {
    let body = '';
    for (let i = 0; i < 4; i++) body += PROFILE_ID_ALPHABET[Math.floor(Math.random() * PROFILE_ID_ALPHABET.length)];
    const id = `${PROFILE_ID_PREFIX}${body}`;
    if (!profiles.has(id)) return id;
  }
  return `${PROFILE_ID_PREFIX}${String(now()).slice(-4)}`;
}

function publicProfile(p, full = false) {
  if (!p) return null;
  const out = {
    id: p.id, name: p.name, title: p.title, bio: p.bio,
    char: p.char, pet: p.pet, petLevel: p.petLevel,
    coins: p.coins, wins: p.wins, games: p.games,
    online: profileOnline(p.id),
    roomCode: getProfileRoomCode(p.id),
    createdAt: p.createdAt,
  };
  if (full) {
    out.friends = [...p.friends];
    out.incoming = [...p.incoming];
    out.outgoing = [...p.outgoing];
  }
  return out;
}

function profileOnline(profileId) {
  const set = profileSockets.get(profileId);
  return !!set && [...set].some((sid) => io.sockets.sockets.has(sid));
}

function getProfileRoomCode(profileId) {
  const set = profileSockets.get(profileId);
  if (!set) return null;
  for (const sid of set) {
    const code = socketRoom.get(sid);
    if (code && rooms.get(code)?.players?.has(sid)) return code;
  }
  return null;
}

function upsertProfile(raw, socket = null) {
  const input = raw && typeof raw === 'object' ? raw : {};
  let id = cleanProfileId(input.id);
  if (!id) id = makeProfileId();
  let p = profiles.get(id);
  const fresh = !p;
  if (!p) {
    p = normalizeStoredProfile({ id, createdAt: now() });
    profiles.set(id, p);
  }
  p.name = sanitizeText(input.name, 18) || p.name;
  p.bio = sanitizeText(input.bio, 90) || p.bio;
  p.title = sanitizeText(input.title, 28) || p.title;
  p.char = sanitizeText(input.char, 24) || p.char;
  p.pet = sanitizeText(input.pet, 24) || p.pet;
  p.petLevel = clamp(Math.floor(Number(input.petLevel) || p.petLevel || 1), 1, 30);
  p.coins = Math.max(0, Math.floor(Number(input.coins) || p.coins || 0));
  // Las victorias del servidor son autoritativas y nunca bajan.
  p.wins = Math.max(p.wins, Math.floor(Number(input.wins) || 0));
  p.games = Math.max(p.games, Math.floor(Number(input.games) || 0));
  p.lastSeen = now();
  p.updatedAt = now();
  profiles.set(id, p);
  if (socket) {
    const previous = socketProfile.get(socket.id);
    if (previous && previous !== id) {
      const set = profileSockets.get(previous);
      set?.delete(socket.id);
      if (set && !set.size) profileSockets.delete(previous);
    }
    socketProfile.set(socket.id, id);
    if (!profileSockets.has(id)) profileSockets.set(id, new Set());
    profileSockets.get(id).add(socket.id);
    const player = findPlayerBySocket(socket.id);
    if (player) {
      player.profileId = id;
      player.name = p.name;
      player.title = p.title;
      player.bio = p.bio;
      player.char = p.char;
      player.pet = p.pet;
      player.petLevel = p.petLevel;
      player.wins = p.wins;
      player.games = p.games;
    }
  }
  persistProfiles();
  return { profile: p, fresh };
}

function findPlayerBySocket(socketId) {
  const code = socketRoom.get(socketId);
  return code ? rooms.get(code)?.players.get(socketId) || null : null;
}

function friendState(p) {
  if (!p) return { me: null, friends: [], incoming: [], outgoing: [] };
  const map = (id) => {
    const f = profiles.get(id);
    if (!f) return null;
    return { ...publicProfile(f), online: profileOnline(f.id), roomCode: getProfileRoomCode(f.id) };
  };
  return {
    me: publicProfile(p, true),
    friends: p.friends.map(map).filter(Boolean),
    incoming: p.incoming.map(map).filter(Boolean),
    outgoing: p.outgoing.map(map).filter(Boolean),
  };
}

function emitFriendState(profileId) {
  const p = profiles.get(profileId);
  if (!p) return;
  const state = friendState(p);
  for (const sid of profileSockets.get(profileId) || []) {
    io.to(sid).emit('friend:state', state);
  }
}

function rankingList(limit = 10) {
  return [...profiles.values()]
    .filter((p) => p.games > 0 || p.wins > 0)
    .sort((a, b) => (b.wins - a.wins) || (b.games - a.games) || (b.petLevel - a.petLevel) || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((p, i) => ({ ...publicProfile(p), position: i + 1 }));
}

function broadcastRanking() {
  io.emit('ranking:update', { top: rankingList(10), ts: now() });
}

function recordGame(room, game, winnerIds = [], participantIds = null) {
  const participants = participantIds ? new Set(participantIds) : null;
  for (const player of room.players.values()) {
    if (participants && !participants.has(player.id)) continue;
    const p = profiles.get(player.profileId);
    if (!p) continue;
    p.games++;
    if (winnerIds.includes(player.id)) p.wins++;
    p.lastSeen = now();
    p.updatedAt = now();
  }
  persistProfiles();
  broadcastRanking();
}

function botProfile(index = 0, game = '') {
  const names = game === 'impostor'
    ? ['Bardo Pip', 'Doña Cebolla', 'Gato Tuerto', 'Sir Tarta']
    : ['Rufián el Bot', 'Bardo Pip', 'Doña Cebolla', 'Gato Tuerto', 'Maga Lupa', 'Sir Tarta'];
  const pets = ['cat-gold-0', 'cat-black-0', 'cat-white-0', 'cat-orange-0', 'cat-grey-0'];
  return {
    id: `bot-${uid()}`,
    name: names[index % names.length],
    char: ['oro', 'soldier', 'noche', 'menta'][index % 4],
    pet: pets[index % pets.length],
    petLevel: 3 + (index % 5),
    bot: true,
    title: 'Rival de la casa',
    bio: 'Siempre hay sitio para un rival servido por Rufián.',
    wins: 0,
    games: 0,
    coins: 0,
  };
}

function isBot(id) {
  return String(id || '').startsWith('bot-');
}

function nameOf(room, id) {
  return room.players.get(id)?.name || [...(room.players.values())].find((p) => p.id === id)?.name || (isBot(id) ? 'el bot' : 'Alguien');
}

// === SECCIÓN: Mesas compartidas de la taberna ===
/* ------------------------------------------------------------------ *
 * Mesas compartidas de la taberna
 * ------------------------------------------------------------------ */
const TABLE_META = {
  race: { game: 'race', name: 'Carrera de Mascotas', kind: 'race', min: 2, max: MAX_PLAYERS },
  duel: { game: 'duel', name: 'Duelo de Reflejos', kind: 'duel', min: 2, max: 2 },
  connect4: { game: 'connect4', name: BOARD.connect4.name, kind: 'board', min: BOARD.connect4.min, max: BOARD.connect4.max },
  rps: { game: 'rps', name: BOARD.rps.name, kind: 'board', min: BOARD.rps.min, max: BOARD.rps.max },
  blackjack: { game: 'blackjack', name: BOARD.blackjack.name, kind: 'board', min: BOARD.blackjack.min, max: BOARD.blackjack.max },
  impostor: { game: 'impostor', name: BOARD.impostor.name, kind: 'board', min: BOARD.impostor.min, max: BOARD.impostor.max },
  liarsDice: { game: 'liarsDice', name: BOARD.liarsDice.name, kind: 'board', min: BOARD.liarsDice.min, max: BOARD.liarsDice.max },
  pixelDrawing: { game: 'pixelDrawing', name: BOARD.pixelDrawing.name, kind: 'board', min: BOARD.pixelDrawing.min, max: BOARD.pixelDrawing.max },
  barrelRain: { game: 'barrelRain', name: BOARD.barrelRain.name, kind: 'board', min: BOARD.barrelRain.min, max: BOARD.barrelRain.max },
};

function tablePlayersPayload(entries, readyOf = null) {
  return entries.map((p) => ({
    id: p.id,
    profileId: p.profileId || null,
    name: p.name,
    char: p.char,
    pet: p.pet,
    petLevel: p.petLevel || 1,
    bot: !!p.bot,
    ready: readyOf ? !!readyOf(p) : !!p.ready,
  }));
}

function tableList(room) {
  const result = {};
  for (const [game, meta] of Object.entries(TABLE_META)) {
    let phase = 'idle';
    let hostId = null;
    let tableId = null;
    let players = [];
    if (game === 'race') {
      const race = room.race;
      if (race) {
        phase = race.state;
        hostId = race.hostId;
        tableId = race.id;
        players = tablePlayersPayload([...race.players.values()]);
      }
    } else if (game === 'duel') {
      if (room.duel) {
        phase = room.duel.finished ? 'finished' : room.duel.phase;
        hostId = room.duel.players[0] || null;
        tableId = room.duel.id;
        players = [...room.duel.players].map((id) => {
          const profile = room.duel.profiles?.[id] || {};
          return {
            id, profileId: profile.profileId || null, name: profile.name || nameOf(room, id),
            char: profile.char || 'sprout', pet: profile.pet || 'cat-orange-0',
            petLevel: profile.petLevel || 1, bot: !!profile.bot,
            ready: true,
          };
        });
      } else if (room.duelQueue?.players?.length) {
        phase = 'lobby';
        hostId = room.duelQueue.players[0];
        tableId = 'duel-lobby';
        const ready = room.duelQueue.ready || new Set();
        players = tablePlayersPayload(
          room.duelQueue.players.map((id) => room.players.get(id)).filter(Boolean),
          (p) => ready.has(p.id),
        );
      }
    } else {
      const board = room.boards?.get(game);
      if (board) {
        phase = board.phase;
        hostId = board.hostId;
        tableId = board.id;
        players = tablePlayersPayload([...board.players.values()]);
      }
    }
    result[game] = {
      game,
      name: meta.name,
      kind: meta.kind,
      min: meta.min,
      max: meta.max,
      phase,
      hostId,
      tableId,
      count: players.length,
      humans: players.filter((p) => !p.bot).length,
      free: Math.max(0, meta.max - players.length),
      players,
    };
  }
  return result;
}

function boardOf(room, game) {
  return room.boards?.get(game) || null;
}

function boardForPlayer(room, playerId) {
  for (const board of room.boards?.values?.() || []) {
    if (board.players.has(playerId)) return board;
  }
  return null;
}

function playerTable(room, playerId) {
  const board = boardForPlayer(room, playerId);
  if (board) return { kind: 'board', game: board.game, board };
  if (room.race?.players?.has(playerId)) return { kind: 'race', game: 'race', race: room.race };
  if (room.duel && !room.duel.finished && room.duel.players.includes(playerId)) {
    return { kind: 'duel', game: 'duel', duel: room.duel };
  }
  if (room.duelQueue?.players?.includes(playerId)) return { kind: 'duel', game: 'duel', queue: room.duelQueue };
  return null;
}

function canSeatAtTable(room, game) {
  const meta = TABLE_META[game];
  if (!meta) return { error: 'Mesa desconocida.' };
  if (game === 'race') {
    if (room.race && room.race.state !== 'lobby') return { error: 'La carrera ya está en marcha.' };
    if (room.race && room.race.players.size >= meta.max) return { error: 'La carrera está llena.' };
    return { ok: true };
  }
  if (game === 'duel') {
    if (room.duel && !room.duel.finished) return { error: 'Ya hay un duelo en marcha en esa mesa.' };
    if (room.duelQueue && room.duelQueue.players.length >= meta.max) return { error: 'La mesa de duelo está llena (2 jugadores).' };
    return { ok: true };
  }
  const board = boardOf(room, game);
  if (board && board.phase !== 'lobby') return { error: 'La partida ya está en marcha.' };
  if (board && board.players.size >= meta.max) return { error: `La mesa está llena (${meta.max} jugadores).` };
  return { ok: true };
}

function emitToProfile(profileId, event, payload) {
  if (!profileId) return;
  for (const sid of profileSockets.get(profileId) || []) {
    io.to(sid).emit(event, payload);
  }
}

function ensureTavernRoomForSocket(socket, profile) {
  const existing = rooms.get(socketRoom.get(socket.id));
  if (existing && existing.mode !== 'adventure') return existing;
  if (existing) detachSocketRoom(socket);
  const room = newRoom(socket.id, true);
  rooms.set(room.code, room);
  schedulePinata(room, PINATA_FIRST_DELAY);
  addPlayerToRoom(room, socket, profile);
  return room;
}

function ensureSeatForGame(room, playerId, game) {
  if (game === 'race') return joinRace(room, playerId, false);
  if (game === 'duel') return joinDuelQueue(room, playerId);
  if (BOARD[game]) return joinBoard(room, playerId, game, 0);
  return { error: 'Mesa desconocida.' };
}

function currentTableId(room, playerId, game) {
  if (game === 'race') return room.race?.players.has(playerId) ? room.race.id : null;
  if (game === 'duel') return room.duelQueue?.players.includes(playerId) ? 'duel-lobby' : room.duel?.id || null;
  return boardForPlayer(room, playerId)?.id || boardOf(room, game)?.id || null;
}

function inviteStillValid(invite) {
  const room = rooms.get(invite.roomCode);
  if (!room) return { error: 'La sala ya no existe.' };
  if (!room.players.get(invite.fromSocketId) && ![...room.players.values()].some((p) => p.profileId === invite.fromProfileId)) {
    return { error: 'El anfitrión ya no está en la mesa.' };
  }
  const seated = canSeatAtTable(room, invite.game);
  if (seated.error) return seated;
  if (invite.game === 'race' && room.race?.id !== invite.tableId) return { error: 'La mesa de la carrera ya cambió.' };
  if (invite.game === 'duel' && !room.duelQueue) return { error: 'La mesa de duelo ya no está abierta.' };
  if (BOARD[invite.game]) {
    const board = boardOf(room, invite.game);
    if (!board || board.id !== invite.tableId) return { error: 'La mesa ya no está abierta.' };
  }
  return { ok: true, room };
}

function clearInvitesForPlayer(room, player) {
  for (const [id, invite] of gameInvites) {
    if (invite.roomCode !== room.code) continue;
    if (invite.fromSocketId === player.id || invite.toProfileId === player.profileId) {
      clearTimeout(invite.timer);
      gameInvites.delete(id);
      if (invite.fromSocketId === player.id) {
        emitToProfile(invite.toProfileId, 'game:invite:expired', { id });
      } else {
        emitToProfile(invite.fromProfileId, 'game:invite:expired', { id, toName: player.name });
      }
    }
  }
}

function clearRoomGameInvites(room) {
  for (const [id, invite] of gameInvites) {
    if (invite.roomCode !== room.code) continue;
    clearTimeout(invite.timer);
    gameInvites.delete(id);
    emitToProfile(invite.toProfileId, 'game:invite:expired', { id });
  }
}

function sendGameInvite(socket, payload, ack) {
  const senderProfileId = socketProfile.get(socket.id);
  const sender = profiles.get(senderProfileId);
  if (!sender) return ack?.({ ok: false, error: 'Registra tu perfil antes de invitar.' });
  const targetId = cleanProfileId(payload?.to);
  const game = sanitizeText(payload?.game, 24);
  if (!targetId) return ack?.({ ok: false, error: 'Ese amigo no tiene un perfil válido.' });
  if (targetId === senderProfileId) return ack?.({ ok: false, error: 'No puedes invitarte a ti mismo.' });
  if (!TABLE_META[game]) return ack?.({ ok: false, error: 'Minijuego desconocido.' });
  const target = profiles.get(targetId);
  if (!target) return ack?.({ ok: false, error: 'No encontré ese perfil.' });
  if (!profileOnline(targetId)) return ack?.({ ok: false, error: `${target.name} no está en línea ahora mismo.` });
  const room = ensureTavernRoomForSocket(socket, sender);
  const seat = ensureSeatForGame(room, socket.id, game);
  if (seat?.error) return ack?.({ ok: false, error: seat.error });
  const tableId = currentTableId(room, socket.id, game) || `${game}-lobby`;
  const id = uid();
  const invite = {
    id,
    fromSocketId: socket.id,
    fromProfileId: senderProfileId,
    toProfileId: targetId,
    roomCode: room.code,
    game,
    tableId: seat.board?.id || room.race?.id || (game === 'duel' ? 'duel-lobby' : tableId),
    createdAt: now(),
    timer: null,
  };
  for (const [, old] of gameInvites) {
    if (old.fromProfileId === senderProfileId && old.toProfileId === targetId && old.game === game) {
      clearTimeout(old.timer);
      gameInvites.delete(old.id);
      emitToProfile(targetId, 'game:invite:expired', { id: old.id });
    }
  }
  gameInvites.set(id, invite);
  const from = {
    id: senderProfileId, name: sender.name, char: sender.char, pet: sender.pet, petLevel: sender.petLevel,
  };
  const payloadOut = {
    id,
    game,
    gameName: TABLE_META[game].name,
    from,
    roomCode: room.code,
    tableId: invite.tableId,
    table: tableList(room)[game],
  };
  emitToProfile(targetId, 'game:invite:new', payloadOut);
  invite.timer = setTimeout(() => {
    if (gameInvites.get(id) !== invite) return;
    gameInvites.delete(id);
    emitToProfile(targetId, 'game:invite:expired', { id });
    if (socket.connected) socket.emit('game:invite:expired', { id, toName: target.name });
  }, 60000);
  ack?.({ ok: true, id, toName: target.name, game });
  return { ok: true, invite };
}

function respondGameInvite(socket, payload, ack) {
  const id = sanitizeText(payload?.id, 40);
  const invite = gameInvites.get(id);
  const profileId = socketProfile.get(socket.id);
  if (!invite || !profileId || invite.toProfileId !== profileId) {
    return ack?.({ ok: false, error: 'La invitación expiró o no es para ti.' });
  }
  clearTimeout(invite.timer);
  gameInvites.delete(id);
  const profile = profiles.get(profileId);
  const from = profiles.get(invite.fromProfileId);
  const answer = (data) => {
    const base = { id, game: invite.game, gameName: TABLE_META[invite.game]?.name || invite.game, roomCode: invite.roomCode };
    ack?.({ ok: true, ...base, ...data });
  };
  if (!payload?.accept) {
    emitToProfile(invite.fromProfileId, 'game:invite:declined', {
      id, byName: profile?.name || 'Tu amigo', game: invite.game, gameName: TABLE_META[invite.game]?.name,
    });
    answer({ accepted: false });
    return;
  }
  const valid = inviteStillValid(invite);
  if (valid.error) return ack?.({ ok: false, error: valid.error });
  const room = valid.room;
  const owner = room.players.get(invite.fromSocketId)
    || [...room.players.values()].find((p) => p.profileId === invite.fromProfileId);
  if (!owner) return ack?.({ ok: false, error: 'El anfitrión ya no está en la mesa.' });
  if (socketRoom.get(socket.id) === room.code) {
    removeFromDuelQueue(room, socket.id);
    removeFromMinigames(room, socket.id, 'cambió de mesa');
  } else {
    detachSocketRoom(socket);
    addPlayerToRoom(room, socket, profile);
  }
  const seated = ensureSeatForGame(room, socket.id, invite.game);
  if (seated?.error) {
    if (socketRoom.get(socket.id) === room.code) leaveRoom(room, socket.id, 'no pudo sentarse');
    return ack?.({ ok: false, error: seated.error });
  }
  if (invite.game === 'duel' && room.duelQueue?.players.includes(socket.id)) {
    // El recién llegado se sienta listo para que el anfitrión pueda iniciar enseguida.
    duelReady(room, socket.id, true);
  }
  if (BOARD[invite.game]) setBoardReady(room, socket.id, false);
  emitToProfile(invite.fromProfileId, 'game:invite:accepted', {
    id, byName: profile?.name || 'Tu amigo', game: invite.game, gameName: TABLE_META[invite.game]?.name,
  });
  broadcastRoom(room);
  answer({ accepted: true });
}

function makeCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
    if (!rooms.has(code)) return code;
  }
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

function newRoom(hostId, isPublic, mode = 'tavern') {
  return {
    code: makeCode(),
    hostId,
    public: !!isPublic,
    mode,
    players: new Map(),
    invites: new Map(),
    race: null,
    duel: null,
    boards: new Map(),
    duelQueue: null,
    champion: null,
    pinata: null,
    pinataTimer: null,
    jukebox: 'tavern',
    rpgSnapshot: null,
    createdAt: now(),
  };
}

function safeProfile(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  return {
    id: cleanProfileId(p.id),
    name: sanitizeText(p.name, 18) || 'Tabernero',
    bio: sanitizeText(p.bio, 90),
    title: sanitizeText(p.title, 28) || 'Habitual de la taberna',
    char: sanitizeText(p.char, 24) || 'sprout',
    pet: sanitizeText(p.pet, 24) || 'cat-orange-0',
    petLevel: clamp(Number(p.petLevel) || 1, 1, 30),
    wins: Math.max(0, Math.floor(Number(p.wins) || 0)),
    games: Math.max(0, Math.floor(Number(p.games) || 0)),
    coins: Math.max(0, Math.floor(Number(p.coins) || 0)),
  };
}

function makePlayer(socket, profile, spawnIndex, mode = 'tavern') {
  const spawn = mode === 'adventure'
    ? { x: ADVENTURE.spawn?.x ?? 260, y: ADVENTURE.spawn?.y ?? 1080 }
    : TAVERN.spawns[spawnIndex % TAVERN.spawns.length];
  return {
    id: socket.id,
    profileId: profile.id || null,
    name: profile.name,
    title: profile.title,
    bio: profile.bio,
    char: profile.char,
    pet: profile.pet,
    petLevel: profile.petLevel,
    wins: profile.wins || 0,
    games: profile.games || 0,
    x: spawn.x,
    y: spawn.y,
    dir: 'down',
    moving: false,
    joinedAt: now(),
    lastMoveAt: 0,
    lastChatAt: 0,
    lastTapAt: 0,
    lastBuffAt: 0,
    lastThrowAt: 0,
    lastPinataAt: 0,
    bubble: null,
    emote: null,
    buff: null,
    splat: null,
    busy: false,
  };
}

function publicPlayer(p) {
  const buff = p.buff && p.buff.until > now() ? { id: p.buff.id, until: p.buff.until } : null;
  if (!buff) p.buff = null;
  const splat = p.splat && now() - p.splat.ts < 4200 ? p.splat : null;
  if (!splat) p.splat = null;
  return {
    id: p.id, profileId: p.profileId || null,
    name: p.name, title: p.title || '', char: p.char, pet: p.pet, petLevel: p.petLevel,
    wins: p.wins || 0, games: p.games || 0,
    x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10,
    dir: p.dir, moving: p.moving,
    buff,
    splat,
    bubble: p.bubble && now() - p.bubble.ts < 7000 ? p.bubble : null,
  };
}

function roomPayload(room) {
  return {
    code: room.code,
    public: !!room.public,
    mode: room.mode || 'tavern',
    hostId: room.hostId,
    max: MAX_PLAYERS,
    players: [...room.players.values()].map(publicPlayer),
    champion: room.champion || null,
    race: room.race ? racePayload(room.race) : null,
    duel: room.duel ? duelPayload(room.duel) : null,
    tables: tableList(room),
    duelQueue: room.duelQueue?.players?.length || 0,
    pinata: pinataPayload(room),
    jukebox: room.jukebox || 'tavern',
  };
}

function tableSummary(room) {
  // Compatibilidad: la lista completa de mesas vive en tableList().
  return tableList(room);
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

// === SECCIÓN: Piñata cooperativa, rockola y colas visibles ===
/* ------------------------------------------------------------------ *
 * Piñata cooperativa, rockola y colas visibles
 * ------------------------------------------------------------------ */
const PINATA_MAX_HP = 14;
const PINATA_FIRST_DELAY = 42000;

function pinataPayload(room) {
  if (!room.pinata) return null;
  return {
    id: room.pinata.id,
    hp: room.pinata.hp,
    maxHp: room.pinata.maxHp,
    spawnedAt: room.pinata.spawnedAt,
  };
}

function schedulePinata(room, delay) {
  clearTimeout(room.pinataTimer);
  const wait = delay ?? (140000 + Math.floor(Math.random() * 80000));
  room.pinataTimer = setTimeout(() => {
    if (!rooms.has(room.code)) return;
    if (room.players.size === 0) return schedulePinata(room, 30000);
    spawnPinata(room);
  }, wait);
}

function spawnPinata(room) {
  if (!rooms.has(room.code)) return;
  if (room.pinata) return;
  room.pinata = { id: uid(), hp: PINATA_MAX_HP, maxHp: PINATA_MAX_HP, spawnedAt: now(), hits: new Map() };
  io.to(room.code).emit('pinata:spawn', { ...pinataPayload(room), ts: now() });
  notice(room, '¡Una piñata de monedas ha caído en el centro de la taberna! Golpeadla entre todos.');
  broadcastRoom(room);
  schedulePinata(room);
}

function hitPinata(room, playerId) {
  const pinata = room.pinata;
  const player = room.players.get(playerId);
  if (!pinata || !player) return { error: 'La piñata ya no está aquí.' };
  const t = now();
  if (t - (player.lastPinataAt || 0) < 190) return { error: 'Espera un instante para volver a golpear.' };
  player.lastPinataAt = t;
  pinata.hp = Math.max(0, pinata.hp - 1);
  pinata.hits.set(playerId, (pinata.hits.get(playerId) || 0) + 1);
  io.to(room.code).emit('pinata:hit', {
    byId: playerId, byName: player.name, hp: pinata.hp, maxHp: pinata.maxHp, ts: t,
  });
  if (pinata.hp <= 0) {
    const rewards = {};
    for (const [id, hits] of pinata.hits) {
      if (room.players.has(id)) rewards[id] = Math.min(80, 14 + hits * 4);
    }
    const winner = [...pinata.hits.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (winner) setChampion(room, winner, 'la piñata de monedas');
    io.to(room.code).emit('pinata:break', {
      rewards, byId: playerId, byName: player.name, ts: now(),
    });
    notice(room, '¡La piñata revienta en una lluvia de monedas! Todos los que golpearon se llevan premio.');
    room.pinata = null;
    broadcastRoom(room);
    schedulePinata(room, 120000 + Math.floor(Math.random() * 60000));
  } else {
    broadcastRoom(room);
  }
  return { ok: true, hp: pinata.hp };
}

function jukeboxTrackName(id) {
  return JUKEBOX_TRACKS.find((t) => t.id === id)?.name || 'Taberna de pueblo';
}

function changeJukebox(room, track, player) {
  const allowed = JUKEBOX_TRACKS.some((t) => t.id === track);
  if (!allowed) return { error: 'Esa canción no está en la rockola.' };
  room.jukebox = track;
  io.to(room.code).emit('jukebox:set', { track, name: jukeboxTrackName(track), byName: player?.name || 'Alguien', ts: now() });
  notice(room, `${player?.name || 'Alguien'} pone «${jukeboxTrackName(track)}» en la rockola.`);
  broadcastRoom(room);
  return { ok: true, track };
}

function clearRoomTimers(room) {
  clearTimeout(room.pinataTimer);
  clearTimeout(room.raceQueueTimer);
  clearTimeout(room.duelQueueTimer);
  if (room.race) clearTimeout(room.race.autoStartTimer);
  if (room.pinata?.timer) clearTimeout(room.pinata.timer);
}


function removeFromMinigames(room, playerId, reason = 'Se fue de la taberna') {
  for (const board of [...(room.boards?.values?.() || [])]) {
    if (board.players.has(playerId)) leaveBoard(room, playerId);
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
  const player = makePlayer(socket, profile, room.players.size, room.mode);
  room.players.set(socket.id, player);
  socket.join(room.code);
  socketRoom.set(socket.id, room.code);
  if (player.profileId) {
    if (!profileSockets.has(player.profileId)) profileSockets.set(player.profileId, new Set());
    profileSockets.get(player.profileId).add(socket.id);
    socketProfile.set(socket.id, player.profileId);
  }
  socket.emit('room:entered', { code: room.code, youId: socket.id, hostId: room.hostId, public: !!room.public, mode: room.mode || 'tavern' });
  broadcastRoom(room);
  emitFriendState(player.profileId);
  notice(room, room.mode === 'adventure'
    ? `${player.name} se une a la aventura.`
    : `${player.name} entra en la taberna${room.public ? ' pública' : ''}.`);
  if (room.mode === 'adventure' && room.rpgSnapshot) {
    socket.emit('rpg:snapshot', room.rpgSnapshot);
  }
  if (room.pinata) {
    socket.emit('pinata:spawn', { ...pinataPayload(room), ts: now() });
  }
  if (room.mode !== 'adventure') {
    socket.emit('jukebox:set', { track: room.jukebox || 'tavern', name: jukeboxTrackName(room.jukebox || 'tavern'), silent: true });
  }
  return player;
}

// === SECCIÓN: Carrera de mascotas ===
/* ------------------------------------------------------------------ *
 * Carrera de mascotas
 * ------------------------------------------------------------------ */
function racePayload(race) {
  return {
    id: race.id,
    state: race.state,
    hostId: race.hostId,
    max: MAX_PLAYERS,
    countdownEnd: race.countdownEnd,
    startedAt: race.startedAt,
    endsAt: race.endsAt,
    winner: race.winner,
    queueLeft: race.queue?.startedAt ? Math.max(0, Math.ceil((race.queue.startedAt + 10000 - now()) / 1000)) : 0,
    players: [...race.players.values()].map((p) => ({
      id: p.id, name: p.name, char: p.char, pet: p.pet, petLevel: p.petLevel,
      progress: Math.min(RACE.track, Math.round(p.progress * 100) / 100),
      ready: p.ready, finished: p.finished, rank: p.rank, reward: p.reward, taps: p.taps,
      bot: !!p.bot,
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
    queue: null,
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
  if (!race || race.state === 'finished') return;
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
  recordGame(room, 'race', race.winner ? [race.winner] : [], [...race.players.keys()]);
  if (race.queue?.timer) clearTimeout(race.queue.timer);
  race.queue = null;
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
  const current = playerTable(room, playerId);
  if (current && !(current.kind === 'race' && current.race)) {
    return { error: 'Termina tu partida actual antes de apuntarte a la carrera.' };
  }
  let race = room.race;
  if (race && race.state !== 'lobby') return { error: 'La carrera ya está en marcha.' };
  if (!race) race = createRace(room, playerId);
  if (race.players.size >= MAX_PLAYERS) return { error: 'La carrera está llena (8 jugadores).' };
  if (!race.players.has(playerId)) {
    race.players.set(playerId, {
      id: playerId, name: player.name, char: player.char, pet: player.pet, petLevel: player.petLevel,
      profileId: player.profileId, bot: false,
      progress: 0, ready: !!ready, finished: false, rank: 0, reward: 0, taps: 0, finishAt: 0, lastTapAt: 0,
    });
    player.busy = true;
    clearTimeout(room.race.autoStartTimer);
    room.race.autoStartTimer = null;
  } else if (ready != null) {
    race.players.get(playerId).ready = !!ready;
  }
  broadcastRace(room);
  broadcastRoom(room);
  return { ok: true, race };
}

function addRaceBot(room) {
  const race = room.race;
  if (!race || race.state !== 'lobby') return null;
  const bot = botProfile(race.players.size, 'race');
  const entry = {
    id: bot.id, name: bot.name, char: bot.char, pet: bot.pet, petLevel: bot.petLevel,
    profileId: null, bot: true,
    progress: 0, ready: true, finished: false, rank: 0, reward: 0, taps: 0, finishAt: 0, lastTapAt: 0,
  };
  race.players.set(bot.id, entry);
  return entry;
}

function racePlayWithBot(room, playerId) {
  const race = room.race;
  if (!race || race.state !== 'lobby') return { error: 'La carrera no está en la sala de espera.' };
  const current = playerTable(room, playerId);
  if (current && !(current.kind === 'race' && current.race)) {
    return { error: 'Termina tu partida actual antes de correr.' };
  }
  if (!race.players.has(playerId)) {
    const res = joinRace(room, playerId, true);
    if (res.error) return res;
  }
  clearTimeout(room.race.autoStartTimer);
  room.race.autoStartTimer = null;
  const humanCount = [...race.players.values()].filter((p) => !p.bot).length;
  let bots = [...race.players.values()].filter((p) => p.bot).length;
  while (race.players.size < Math.max(2, humanCount + 1) && bots < 3) { addRaceBot(room); bots++; }
  for (const p of race.players.values()) p.ready = true;
  broadcastRace(room);
  broadcastRoom(room);
  startRaceCountdown(room);
  return { ok: true };
}

// === SECCIÓN: Duelo de reflejos ===
/* ------------------------------------------------------------------ *
 * Duelo de reflejos
 * ------------------------------------------------------------------ */
function duelPayload(duel) {
  return {
    id: duel.id,
    players: duel.players,
    profiles: duel.profiles || {},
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
  const info = (id) => {
    const p = room.players.get(id);
    if (p) {
      return {
        id: p.id, name: p.name, char: p.char, pet: p.pet, petLevel: p.petLevel,
        bot: false, title: p.title || '', profileId: p.profileId || null,
      };
    }
    const bot = botProfile(room.duel?.players?.length || 1, 'duel');
    return {
      id, name: bot.name, char: bot.char, pet: bot.pet, petLevel: bot.petLevel,
      bot: true, title: bot.title, profileId: null,
    };
  };
  const duel = {
    id: uid(),
    players: [idA, idB],
    profiles: { [idA]: info(idA), [idB]: info(idB) },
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
  room.players.get(idA) && (room.players.get(idA).busy = true);
  room.players.get(idB) && (room.players.get(idB).busy = true);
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
      scheduleDuelBots(room, duel);
      const rt = setTimeout(() => {
        if (room.duel !== duel || duel.finished || duel.phase !== 'draw') return;
        endDuelRound(room, duel, -1, 'Nadie desenvainó a tiempo.');
      }, DUEL.maxReaction);
      duel.timers.push(rt);
    }, wait);
  }, DUEL.readyMs);
  duel.timers.push(t);
}

function duelPress(room, playerId) {
  const duel = room?.duel;
  if (!duel || duel.finished) return { error: 'No hay duelo.' };
  const idx = duel.players.indexOf(playerId);
  if (idx < 0) return { error: 'No estás en el duelo.' };
  if (duel.phase === 'wait') {
    const other = idx === 0 ? 1 : 0;
    endDuelRound(room, duel, other, '¡Salida en falso! Punto para el rival.', { falseStart: true });
  } else if (duel.phase === 'draw') {
    const reaction = now() - duel.drawAt;
    endDuelRound(room, duel, idx, `¡Desenvainado en ${reaction} ms!`, { reactionMs: reaction });
  }
  return { ok: true };
}

function scheduleDuelBots(room, duel) {
  if (!duel || duel.finished) return;
  for (const id of duel.players) {
    if (!isBot(id)) continue;
    const delay = 260 + Math.floor(Math.random() * 640);
    const t = setTimeout(() => {
      if (room.duel !== duel || duel.finished || duel.phase !== 'draw') return;
      duelPress(room, id);
    }, delay);
    duel.timers.push(t);
  }
}

function removeFromDuelQueue(room, playerId, clearBusy = true) {
  const q = room.duelQueue;
  if (!q) return false;
  const idx = q.players.indexOf(playerId);
  if (idx < 0) return false;
  q.players.splice(idx, 1);
  q.ready?.delete?.(playerId);
  clearTimeout(q.autoStartTimer);
  if (!q.players.length) {
    clearTimeout(room.duelQueueTimer);
    room.duelQueue = null;
  }
  if (clearBusy) {
    const p = room.players.get(playerId);
    if (p) p.busy = false;
  }
  return true;
}

function joinDuelQueue(room, playerId) {
  if (room.duel && !room.duel.finished) return { error: 'Ya hay un duelo en marcha en esta mesa.' };
  const player = room.players.get(playerId);
  if (!player) return { error: 'Jugador no encontrado.' };
  const current = playerTable(room, playerId);
  if (current && !(current.kind === 'duel' && current.queue)) {
    return { error: 'Termina tu partida actual antes de sentarte en el duelo.' };
  }
  if (!room.duelQueue) room.duelQueue = { players: [], ready: new Set(), startedAt: 0, autoStartTimer: null };
  const q = room.duelQueue;
  if (q.players.length >= 2 && !q.players.includes(playerId)) return { error: 'La mesa de duelo está llena (2 jugadores).' };
  if (!q.players.includes(playerId)) {
    q.players.push(playerId);
    player.busy = true;
  }
  if (!q.startedAt) q.startedAt = now();
  broadcastRoom(room);
  return { ok: true, queued: true };
}

function removeDuelSeat(room, playerId) {
  const result = removeFromDuelQueue(room, playerId);
  broadcastRoom(room);
  return result ? { ok: true } : { error: 'No estabas sentado en la mesa de duelo.' };
}

function duelReady(room, playerId, ready) {
  const q = room.duelQueue;
  if (!q || !q.players.includes(playerId)) return { error: 'No estás sentado en la mesa de duelo.' };
  if (ready) q.ready.add(playerId);
  else q.ready.delete(playerId);
  clearTimeout(q.autoStartTimer);
  q.autoStartTimer = null;
  if (q.players.length >= 2 && q.players.every((id) => q.ready.has(id))) {
    q.autoStartTimer = setTimeout(() => {
      if (room.duelQueue !== q) return;
      if (q.players.length >= 2 && q.players.every((id) => q.ready.has(id))) startDuelTable(room, q.players[0], true);
    }, 900);
    room.duelQueueTimer = q.autoStartTimer;
  }
  broadcastRoom(room);
  return { ok: true };
}

function startDuelTable(room, playerId, force = false) {
  const q = room.duelQueue;
  if (!q || q.players.length < 2) return { error: 'La mesa de duelo necesita 2 jugadores.' };
  if (room.duel && !room.duel.finished) return { error: 'Ya hay un duelo en marcha.' };
  if (!force && q.players[0] !== playerId) return { error: 'Solo el anfitrión del duelo puede iniciarlo.' };
  const [a, b] = q.players.slice(0, 2);
  clearTimeout(q.autoStartTimer);
  clearTimeout(room.duelQueueTimer);
  room.duelQueue = null;
  for (const id of [a, b]) {
    const p = room.players.get(id);
    if (p) p.busy = true;
  }
  startDuel(room, a, b);
  broadcastRoom(room);
  return { ok: true };
}

function duelPlayWithBot(room, playerId) {
  if (!room.players.has(playerId)) return { error: 'Jugador no encontrado.' };
  if (room.duel && !room.duel.finished) return { error: 'Ya hay un duelo en marcha.' };
  const current = playerTable(room, playerId);
  if (current && !(current.kind === 'duel' && current.queue)) {
    return { error: 'Termina tu partida actual antes de jugar al duelo.' };
  }
  removeFromDuelQueue(room, playerId, false);
  startDuel(room, playerId, `bot-${uid()}`);
  broadcastRoom(room);
  return { ok: true };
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
  recordGame(room, 'duel', [duel.winner], duel.players);
  emitDuel(room);
  broadcastRoom(room);
  const winnerName = duel.profiles?.[duel.winner]?.name || room.players.get(duel.winner)?.name || 'Alguien';
  notice(room, `¡${winnerName} gana el duelo de reflejos!`);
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

// === SECCIÓN: Juegos de mesa (Conecta 4, RPS Hechizo, Blackjack, Impostor, Dados, Dibujo, Barriles) ===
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
    profileId: p.profileId || null, bot: !!p.bot,
    bet: p.bet, score: p.score || 0, status: p.status || 'waiting',
    ready: !!p.ready, seat: Number.isInteger(p.seat) ? p.seat : null,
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
    queueLeft: 0,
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
  } else if (board.game === 'liarsDice') {
    payload.currentBid = board.currentBid || null;
    payload.currentPlayerId = board.currentPlayerId || null;
    payload.turnEndsAt = board.turnEndsAt || 0;
    payload.lastAction = board.lastAction || null;
    payload.playOrder = board.playOrder || [];
    if (viewerId && board.players.has(viewerId) && board.phase !== 'finished') {
      const me = board.players.get(viewerId);
      payload.myDice = me.dice || [];
      payload.myLostDice = me.lostDice || 0;
      payload.alive = me.alive;
    } else {
      // Show dice counts for others
      payload.diceCounts = {};
      for (const [id, p] of board.players) {
        if (p.alive) payload.diceCounts[id] = (p.dice || []).length;
      }
    }
  } else if (board.game === 'pixelDrawing') {
    payload.word = board.word || null;
    payload.currentDrawerId = board.currentDrawerId || null;
    payload.drawing = board.drawing || [];
    payload.guesses = board.guesses ? [...board.guesses.entries()].map(([id, g]) => ({ id, ...g })) : [];
    payload.phaseEndsAt = board.roundEndsAt || 0;
    payload.round = board.currentRound || 0;
    if (viewerId && board.players.has(viewerId) && board.phase !== 'finished') {
      const me = board.players.get(viewerId);
      payload.amIDrawer = me.id === board.currentDrawerId;
      payload.myGuessed = board.guesses?.has(viewerId) || false;
    }
  } else if (board.game === 'barrelRain') {
    payload.barrels = board.barrels || [];
    payload.survivors = [...(board.survivors || [])];
    payload.phaseEndsAt = board.roundEndsAt || 0;
    if (viewerId && board.players.has(viewerId)) {
      const me = board.players.get(viewerId);
      payload.myStatus = me.status || 'alive';
      payload.myPos = me.pos || null;
    }
  }
  return payload;
}

function emitBoard(room, board = null) {
  if (!board) return;
  for (const p of board.players.values()) {
    if (isBot(p.id)) continue;
    io.to(p.id).emit('board:state', boardPayload(board, p.id));
  }
}

function broadcastBoard(room, board = null) {
  emitBoard(room, board);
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
  clearTimeout(board.autoStartTimer);
  board.turnTimer = null;
  board.phaseTimer = null;
  board.cleanupTimer = null;
  board.autoStartTimer = null;
}

function scheduleBoardCleanup(room, board = null) {
  const target = board || null;
  if (!target) return;
  clearTimeout(target.cleanupTimer);
  target.cleanupTimer = setTimeout(() => {
    if (room.boards.get(target.game) === target && target.phase === 'finished') {
      room.boards.delete(target.game);
      for (const p of target.players.values()) {
        if (!isBot(p.id)) io.to(p.id).emit('board:state', null);
      }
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
    queue: null,
    createdAt: now(),
    rewards: {},
  };
  if (player) {
    board.players.set(playerId, {
      id: player.id, profileId: player.profileId || null, bot: false,
      name: player.name, char: player.char, pet: player.pet, petLevel: player.petLevel,
      bet: board.bet, score: 0, status: 'waiting', hand: [], role: null, ready: false,
    });
    player.busy = true;
  }
  room.boards.set(game, board);
  return board;
}

function addBotToBoard(room, board) {
  const cfg = BOARD[board.game] || {};
  if (board.players.size >= (cfg.max || 8)) return null;
  const bot = botProfile(board.players.size, board.game);
  const entry = {
    id: bot.id, profileId: null, bot: true,
    name: bot.name, char: bot.char, pet: bot.pet, petLevel: bot.petLevel,
    bet: 0, score: 0, status: 'waiting', hand: [], role: null, ready: true,
  };
  board.players.set(bot.id, entry);
  return entry;
}

function fillBoardWithBots(room, board) {
  const cfg = BOARD[board.game] || {};
  const min = cfg.min ?? 2;
  const humans = [...board.players.values()].filter((p) => !p.bot).length;
  const target = Math.max(min, humans + 1);
  let guard = 0;
  while (board.players.size < target && guard++ < 10) addBotToBoard(room, board);
}

function boardPlayWithBot(room, playerId, game = null) {
  let board = game ? boardOf(room, game) : boardForPlayer(room, playerId);
  if (!board && game) {
    const res = joinBoard(room, playerId, game, 0);
    if (res.error) return res;
    board = res.board;
  }
  if (!board) return { error: 'No hay ninguna mesa abierta.' };
  if (!board.players.has(playerId)) return { error: 'No estás sentado en esa mesa.' };
  if (board.phase !== 'lobby') return { error: 'La partida ya empezó.' };
  fillBoardWithBots(room, board);
  broadcastBoard(room, board);
  broadcastRoom(room);
  beginBoard(room, board);
  return { ok: true };
}

function joinBoard(room, playerId, game, bet) {
  const cfg = BOARD[game];
  if (!cfg) return { error: 'Minijuego de mesa desconocido.' };
  const player = room.players.get(playerId);
  if (!player) return { error: 'Jugador no encontrado.' };
  const current = playerTable(room, playerId);
  if (current && !(current.kind === 'board' && current.game === game)) {
    return { error: current.kind === 'race' ? 'Termina la carrera antes de sentarte en otra mesa.' : current.kind === 'duel' ? 'Termina el duelo antes de sentarte en otra mesa.' : 'Ya estás sentado en otra mesa.' };
  }
  let board = boardOf(room, game);
  if (!board || board.phase === 'finished') {
    board = createBoard(room, game, playerId, bet);
  }
  if (board.phase !== 'lobby') return { error: 'La partida ya está en marcha.' };
  if (board.players.size >= cfg.max) return { error: `La mesa está llena (${cfg.max} jugadores).` };
  const b = clamp(Math.floor(Number(bet) || board.bet || 0), 0, 100);
  if (!board.players.has(playerId)) {
    board.players.set(playerId, {
      id: player.id, profileId: player.profileId || null, bot: false,
      name: player.name, char: player.char, pet: player.pet, petLevel: player.petLevel,
      bet: b, score: 0, status: 'waiting', hand: [], role: null, ready: false,
    });
    player.busy = true;
    clearTimeout(board.autoStartTimer);
    board.autoStartTimer = null;
  } else {
    board.players.get(playerId).bet = b;
  }
  board.bet = Math.max(board.bet, b);
  broadcastBoard(room, board);
  broadcastRoom(room);
  return { ok: true, board };
}

function setBoardReady(room, playerId, ready) {
  const board = boardForPlayer(room, playerId);
  if (!board) return { error: 'No estás sentado en una mesa.' };
  if (board.phase !== 'lobby') return { error: 'La partida ya empezó.' };
  const entry = board.players.get(playerId);
  if (!entry) return { error: 'No estás sentado en esa mesa.' };
  entry.ready = !!ready;
  clearTimeout(board.autoStartTimer);
  board.autoStartTimer = null;
  const cfg = BOARD[board.game] || {};
  const entries = [...board.players.values()];
  if (entry.ready && entries.length >= (cfg.min ?? 2) && entries.every((p) => p.ready)) {
    board.autoStartTimer = setTimeout(() => {
      if (room.boards.get(board.game) !== board || board.phase !== 'lobby') return;
      const still = [...board.players.values()];
      if (still.length >= (cfg.min ?? 2) && still.every((p) => p.ready)) beginBoard(room, board);
    }, 900);
    board.timers.push(board.autoStartTimer);
  }
  broadcastBoard(room, board);
  broadcastRoom(room);
  return { ok: true };
}

function leaveBoard(room, playerId) {
  const board = boardForPlayer(room, playerId);
  if (!board) return false;
  const p = room.players.get(playerId);
  if (p) p.busy = false;
  board.players.delete(playerId);
  clearTimeout(board.autoStartTimer);
  board.autoStartTimer = null;
  const humans = [...board.players.values()].filter((q) => !q.bot);
  // Notify the leaving player immediately with null state to close their overlay
  if (!isBot(playerId)) {
    io.to(playerId).emit('board:state', null);
  }
  if (board.players.size === 0 || (humans.length === 0 && board.phase === 'lobby')) {
    clearBoardTimers(board);
    room.boards.delete(board.game);
    emitBoard(room, board);
    broadcastRoom(room);
    return true;
  }
  if (board.hostId === playerId) board.hostId = humans[0]?.id || [...board.players.keys()][0];
  if (board.phase !== 'lobby' && board.phase !== 'finished') {
    const min = BOARD[board.game]?.min ?? 2;
    if (humans.length < 1) {
      finishBoard(room, board, 'Un jugador abandonó la mesa.', [...board.players.keys()]);
      return true;
    }
    if (humans.length < min && board.players.size < min) {
      finishBoard(room, board, 'Un jugador abandonó la mesa.', [...board.players.keys()]);
      return true;
    }
  }
  if (board.phase === 'finished') {
    broadcastBoard(room, board);
  } else {
    broadcastBoard(room, board);
    broadcastRoom(room);
  }
  return true;
}

function finishBoard(room, board, reason, winnerIds = [], extra = {}) {
  if (!board || board.phase === 'finished') return;
  clearBoardTimers(board);
  board.phase = 'finished';
  board.finishedAt = now();
  board.reason = reason || null;
  board.winnerIds = winnerIds;
  board.winnerId = winnerIds[0] || null;
  const cfg = BOARD[board.game] || {};
  if (winnerIds.length) setChampion(room, winnerIds[0], cfg.name || 'la mesa');
  recordGame(room, board.game, winnerIds, [...board.players.keys()]);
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
  broadcastBoard(room, board);
  broadcastRoom(room);
  const names = winnerIds.map((id) => board.players.get(id)?.name).filter(Boolean);
  notice(room, reason || (names.length ? `¡${names.join(' y ')} gana${names.length > 1 ? 'n' : ''} en ${cfg.name || 'la mesa'}!` : `${cfg.name || 'La partida'} termina en empate.`));
  scheduleBoardCleanup(room, board);
}

function startBoard(room, playerId, game = null) {
  const board = game ? boardOf(room, game) : boardForPlayer(room, playerId);
  console.log('[startBoard] game:', game, 'board:', board?.game, 'phase:', board?.phase, 'players:', board?.players?.size, 'hostId:', board?.hostId, 'playerId:', playerId, 'cfg.min:', BOARD[board?.game]?.min);
  if (!board) return { error: 'No hay ninguna mesa abierta.' };
  if (board.hostId !== playerId) return { error: 'Solo el anfitrión puede iniciar la partida.' };
  if (board.phase !== 'lobby') return { error: 'La partida ya empezó.' };
  const cfg = BOARD[board.game];
  if (board.players.size < cfg.min) return { error: `Necesitas al menos ${cfg.min} jugadores.` };
  if (board.players.size > cfg.max) return { error: `Máximo ${cfg.max} jugadores.` };
  return beginBoard(room, board);
}

function restartBoard(room, playerId, game = null) {
  const board = game ? boardOf(room, game) : boardForPlayer(room, playerId);
  console.log('[restartBoard] game:', game, 'board:', board?.game, 'phase:', board?.phase, 'players:', board?.players?.size);
  if (!board) return { error: 'No hay ninguna mesa abierta.' };
  if (board.phase !== 'finished') return { error: 'La partida todavía no ha terminado.' };
  const cfg = BOARD[board.game];
  // Reiniciar la mesa manteniendo a los mismos jugadores sentados
  clearBoardTimers(board);
  board.id = uid();
  board.phase = 'lobby';
  board.finishedAt = null;
  board.reason = null;
  board.winnerIds = [];
  board.winnerId = null;
  board.rewards = {};
  board.turnId = null;
  board.turnEndsAt = null;
  board.cells = null;
  board.draw = null;
  board.lastMove = null;
  board.queue = null;
  board.choices = new Map();
  board.clues = new Map();
  board.votes = new Map();
  board.currentBid = null;
  board.lastAction = null;
  board.lastResult = null;
  board.outcome = null;
  board.results = {};
  board.dealer = [];
  board.dealerRevealed = false;
  board.drawing = [];
  board.guesses = new Map();
  // Resetear estado de jugadores manteniéndolos en la mesa
  for (const [id, p] of board.players) {
    p.ready = false;
    p.status = 'waiting';
    p.score = 0;
    p.hand = [];
    p.role = null;
    p.seat = undefined;
    const player = room.players.get(id);
    if (player) player.busy = true;
  }
  // Limpiar cleanup timer si existe
  clearTimeout(board.cleanupTimer);
  board.cleanupTimer = null;
  // Broadcast nuevo estado
  broadcastBoard(room, board);
  broadcastRoom(room);
  notice(room, `¡Mesa reiniciada! ${board.players.size} jugadores listos para otra ronda.`);
  return { ok: true };
}

function beginBoard(room, board = null) {
  const target = board || null;
  console.log('[beginBoard] game:', target?.game, 'phase:', target?.phase, 'players:', target?.players?.size, 'typeof game:', typeof target?.game);
  if (!target || target.phase !== 'lobby') return { error: 'La mesa no está lista.' };
  clearTimeout(target.autoStartTimer);
  target.autoStartTimer = null;
  if (target.game === 'connect4') { console.log('[beginBoard] calling startConnect4'); startConnect4(room, target); }
  else if (target.game === 'rps') { console.log('[beginBoard] calling startRps'); startRps(room, target); }
  else if (target.game === 'blackjack') { console.log('[beginBoard] calling startBlackjack'); startBlackjack(room, target); }
  else if (target.game === 'impostor') { console.log('[beginBoard] calling startImpostor'); startImpostor(room, target); }
  else if (target.game === 'liarsDice') { console.log('[beginBoard] calling startLiarsDice'); startLiarsDice(room, target); }
  else if (target.game === 'pixelDrawing') { console.log('[beginBoard] calling startPixelDrawing'); startPixelDrawing(room, target); }
  else if (target.game === 'barrelRain') { console.log('[beginBoard] calling startBarrelRain'); startBarrelRain(room, target); }
  else console.log('[beginBoard] UNKNOWN GAME:', target.game);
  return { ok: true };
}

/* ---- Conecta 4 --------------------------------------------------- */
function startConnect4(room, board) {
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
  broadcastBoard(room, board);
  scheduleC4Turn(room, board);
  notice(room, '¡Conecta 4 Rápido! Cada jugador tiene 20 segundos por turno.');
}

function scheduleC4Turn(room, board) {
  if (!board || room.boards.get('connect4') !== board || board.game !== 'connect4' || board.phase !== 'playing') return;
  clearTimeout(board.turnTimer);
  board.turnEndsAt = now() + BOARD.connect4.turnMs;
  const botTurn = isBot(board.turnId);
  const delay = botTurn ? 900 + Math.floor(Math.random() * 900) : BOARD.connect4.turnMs;
  board.turnTimer = setTimeout(() => {
    if (room.boards.get('connect4') !== board || board.phase !== 'playing') return;
    const valid = [];
    for (let c = 0; c < 7; c++) {
      for (let r = 5; r >= 0; r--) if (board.cells[r * 7 + c] == null) { valid.push(c); break; }
    }
    if (valid.length) c4Drop(room, board.turnId, pickOne(valid), true);
  }, delay);
}

function c4Drop(room, playerId, col, auto = false) {
  const board = boardOf(room, 'connect4');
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
    finishBoard(room, board, `¡${p.name} conecta cuatro!`, [playerId]);
    return { ok: true };
  }
  if (board.cells.every((c) => c != null)) {
    board.draw = true;
    finishBoard(room, board, 'Tablero lleno: empate.', []);
    return { ok: true };
  }
  const ids = [...board.players.keys()];
  board.turnId = ids[(ids.indexOf(playerId) + 1) % ids.length];
  broadcastBoard(room, board);
  scheduleC4Turn(room, board);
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
const RPS_BEATS = { rock: ['scissors'], scissors: ['paper'], paper: ['rock'] };

function rpsWinner(a, b) {
  if (a === b) return 0;
  if ((RPS_BEATS[a] || []).includes(b)) return 1;
  if ((RPS_BEATS[b] || []).includes(a)) return -1;
  return 0;
}

function startRps(room, board) {
  console.log('[startRps] starting, players:', [...board.players.keys()].map(id => ({ id, bot: board.players.get(id)?.bot })));
  board.phase = 'choosing';
  board.round = 1;
  board.choices = new Map();
  board.lastResult = null;
  board.players.forEach((p) => { p.score = 0; p.status = 'waiting'; });
  board.roundEndsAt = now() + BOARD.rps.roundMs;
  broadcastBoard(room, board);
  scheduleRpsRound(room, board);
  notice(room, '¡Piedra, Papel, Tijera o Hechizo! Mejor de 3 rondas.');
}

function scheduleRpsRound(room, board) {
  if (!board || room.boards.get('rps') !== board || board.game !== 'rps' || board.phase !== 'choosing') return;
  clearTimeout(board.phaseTimer);
  board.roundEndsAt = now() + BOARD.rps.roundMs;
  board.phaseTimer = setTimeout(() => {
    if (room.boards.get('rps') !== board || board.phase !== 'choosing') return;
    for (const id of board.players.keys()) {
      if (!board.choices.has(id)) board.choices.set(id, ['rock', 'paper', 'scissors'][Math.floor(Math.random() * 4)]);
    }
    resolveRps(room, board);
  }, BOARD.rps.roundMs);
}

function rpsChoose(room, playerId, choice) {
  const board = boardOf(room, 'rps');
  console.log('[rpsChoose] playerId:', playerId, 'choice:', choice, 'phase:', board?.phase, 'choices size:', board?.choices?.size, 'players size:', board?.players?.size);
  if (!board || board.game !== 'rps' || board.phase !== 'choosing') return { error: 'La ronda no está abierta.' };
  if (!['rock', 'paper', 'scissors'].includes(choice)) return { error: 'Carta inválida.' };
  if (!board.players.has(playerId)) return { error: 'No estás en la mesa.' };
  board.choices.set(playerId, choice);
  // Los bots eligen en cuanto el humano mueve ficha.
  for (const p of board.players.values()) {
    if (p.bot && !board.choices.has(p.id)) board.choices.set(p.id, pickOne(['rock', 'paper', 'scissors']));
  }
  if (board.choices.size >= board.players.size) resolveRps(room, board);
  else broadcastBoard(room, board);
  return { ok: true };
}

function resolveRps(room, board) {
  console.log('[resolveRps] round:', board.round, 'choices:', Object.fromEntries(board.choices));
  if (!board || room.boards.get('rps') !== board || board.game !== 'rps' || board.phase !== 'choosing') return;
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
  console.log('[resolveRps] result:', res, 'winnerId:', winnerId, 'scores:', board.players.get(a)?.score, board.players.get(b)?.score);
  board.phase = 'reveal';
  board.roundEndsAt = now() + 2600;
  broadcastBoard(room, board);
  board.phaseTimer = setTimeout(() => {
    if (room.boards.get('rps') !== board || board.phase !== 'reveal') return;
    const scores = [board.players.get(a)?.score || 0, board.players.get(b)?.score || 0];
    if (scores[0] >= 2 || scores[1] >= 2 || board.round >= 5) {
      const winners = scores[0] > scores[1] ? [a] : scores[1] > scores[0] ? [b] : [];
      finishBoard(room, board, winners.length ? 'Duelo de cartas terminado.' : 'Duelo de cartas empatado.', winners);
      return;
    }
    board.round++;
    board.choices.clear();
    board.phase = 'choosing';
    board.roundEndsAt = now() + BOARD.rps.roundMs;
    broadcastBoard(room, board);
    scheduleRpsRound(room, board);
  }, 2600);
}

/* ---- Blackjack ---------------------------------------------------- */
function startBlackjack(room, board) {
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
  broadcastBoard(room, board);
  notice(room, 'Rufián reparte las cartas. ¡Que la suerte os acompañe!');
  scheduleBlackjackBots(room, board);
  if ([...board.players.values()].every((p) => p.status !== 'playing')) bjDealerPlay(room, board);
}

function scheduleBlackjackBots(room, board) {
  if (!board || room.boards.get('blackjack') !== board || board.game !== 'blackjack' || board.phase !== 'playing') return;
  for (const p of board.players.values()) {
    if (!p.bot || p.status !== 'playing') continue;
    addBoardTimer(board, () => {
      if (room.boards.get('blackjack') !== board || board.phase !== 'playing') return;
      const bot = board.players.get(p.id);
      if (!bot || bot.status !== 'playing') return;
      const total = handTotal(bot.hand || []);
      if (total >= 17 || Math.random() < 0.18) bjStand(room, bot.id);
      else bjHit(room, bot.id);
      scheduleBlackjackBots(room, board);
    }, 700 + Math.floor(Math.random() * 900));
  }
}

function bjHit(room, playerId) {
  const board = boardOf(room, 'blackjack');
  if (!board || board.game !== 'blackjack' || board.phase !== 'playing') return { error: 'La mesa no está repartiendo.' };
  const p = board.players.get(playerId);
  if (!p || p.status !== 'playing') return { error: 'Ya has terminado tu turno.' };
  p.hand.push(board.deck.pop());
  p.total = handTotal(p.hand);
  if (p.total > 21) p.status = 'bust';
  else if (p.total === 21) p.status = 'stand';
  broadcastBoard(room, board);
  if ([...board.players.values()].every((q) => q.status !== 'playing')) addBoardTimer(board, () => bjDealerPlay(room, board), 900);
  return { ok: true };
}

function bjStand(room, playerId) {
  const board = boardOf(room, 'blackjack');
  if (!board || board.game !== 'blackjack' || board.phase !== 'playing') return { error: 'La mesa no está repartiendo.' };
  const p = board.players.get(playerId);
  if (!p || p.status !== 'playing') return { error: 'Ya has terminado tu turno.' };
  p.status = 'stand';
  broadcastBoard(room, board);
  if ([...board.players.values()].every((q) => q.status !== 'playing')) addBoardTimer(board, () => bjDealerPlay(room, board), 900);
  return { ok: true };
}

function bjDealerPlay(room, board) {
  if (!board || room.boards.get('blackjack') !== board || board.game !== 'blackjack' || board.phase !== 'playing') return;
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
  broadcastBoard(room, board);
  addBoardTimer(board, () => finishBoard(room, board, total > 21 ? 'Rufián se pasa de 21.' : 'Rufián muestra sus cartas.', winners, { payouts }), 2400);
}

/* ---- El Impostor de la Taberna ----------------------------------- */
function startImpostor(room, board) {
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
  broadcastBoard(room, board);
  scheduleImpostorClue(room, board);
  notice(room, `El Impostor: categoría «${category.name}». Una pista por turno, sin decir la palabra.`);
}

function scheduleImpostorClue(room, board) {
  if (!board || room.boards.get('impostor') !== board || board.game !== 'impostor' || board.phase !== 'clues') return;
  clearTimeout(board.phaseTimer);
  const current = board.clueOrder[board.clueIndex];
  board.phaseEndsAt = now() + BOARD.impostor.clueMs;
  broadcastBoard(room, board);
  const botTurn = isBot(current);
  const delay = botTurn ? 900 + Math.floor(Math.random() * 900) : BOARD.impostor.clueMs;
  board.phaseTimer = setTimeout(() => {
    if (room.boards.get('impostor') !== board || board.phase !== 'clues') return;
    const clue = botTurn ? pickOne(['mmm…', 'creo que sí', 'nada sospechoso', 'por aquí huele raro', 'yo diría que no']) : '…';
    impostorClue(room, current, clue, true);
  }, delay);
}

function impostorClue(room, playerId, text, auto = false) {
  const board = boardOf(room, 'impostor');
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
    broadcastBoard(room, board);
    scheduleImpostorBotVotes(room, board);
    board.phaseTimer = setTimeout(() => {
      if (room.boards.get('impostor') !== board || board.phase !== 'voting') return;
      for (const id of board.players.keys()) {
        if (!board.votes.has(id)) {
          const options = [...board.players.keys()].filter((x) => x !== id);
          board.votes.set(id, options[Math.floor(Math.random() * options.length)]);
        }
      }
      impostorTally(room, board);
    }, BOARD.impostor.voteMs);
  } else {
    scheduleImpostorClue(room, board);
  }
  return { ok: true, auto };
}

function impostorVote(room, playerId, targetId) {
  const board = boardOf(room, 'impostor');
  if (!board || board.game !== 'impostor' || board.phase !== 'voting') return { error: 'La votación no está abierta.' };
  if (!board.players.has(playerId)) return { error: 'No estás en la mesa.' };
  if (!board.players.has(targetId) || targetId === playerId) return { error: 'Voto inválido.' };
  board.votes.set(playerId, targetId);
  if (board.votes.size >= board.players.size) impostorTally(room, board);
  else broadcastBoard(room, board);
  return { ok: true };
}

function scheduleImpostorBotVotes(room, board) {
  if (!board || room.boards.get('impostor') !== board || board.game !== 'impostor' || board.phase !== 'voting') return;
  addBoardTimer(board, () => {
    if (room.boards.get('impostor') !== board || board.phase !== 'voting') return;
    for (const p of board.players.values()) {
      if (p.bot && !board.votes.has(p.id)) {
        const options = [...board.players.keys()].filter((x) => x !== p.id);
        board.votes.set(p.id, pickOne(options));
      }
    }
    if (board.votes.size >= board.players.size) impostorTally(room, board);
    else broadcastBoard(room, board);
  }, 2600);
}

function impostorTally(room, board) {
  if (!board || room.boards.get('impostor') !== board || board.game !== 'impostor' || board.phase !== 'voting') return;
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
  finishBoard(room, board, reason, winners);
}

/* ---- Dados del Mentiroso (Liar's Dice) --------------------------- */

function startLiarsDice(room, board) {
  console.log('[startLiarsDice] Starting game, players:', [...board.players.keys()].map(id => ({ id, bot: board.players.get(id)?.bot })));
  board.phase = 'playing';
  board.currentRound = 0;
  board.currentBid = null; // { count: number, face: number }
  board.currentPlayerIdx = 0;
  board.playOrder = [...board.players.keys()];
  board.lastAction = null;
  board.roundEndsAt = now() + BOARD.liarsDice.roundMs;
  dealLiarsDice(board);
  broadcastBoard(room, board);
  startLiarsDiceTurn(room, board);
}

function dealLiarsDice(board) {
  for (const p of board.players.values()) {
    p.dice = Array.from({ length: 5 }, () => Math.floor(Math.random() * 6) + 1);
    p.alive = true;
    p.lostDice = 0;
  }
}

function startLiarsDiceTurn(room, board) {
  if (board.phase !== 'playing') return;
  const alive = board.playOrder.filter((id) => board.players.get(id)?.alive);
  if (alive.length <= 1) {
    const winner = alive[0];
    finishBoard(room, board, `¡${board.players.get(winner)?.name || 'El jugador'} gana los Dados del Mentiroso!`, [winner]);
    return;
  }
  board.currentPlayerIdx = board.currentPlayerIdx % alive.length;
  const currentId = alive[board.currentPlayerIdx];
  board.currentPlayerId = currentId;
  board.turnEndsAt = now() + BOARD.liarsDice.roundMs;
  broadcastBoard(room, board);
  // Schedule the next action. When bots are present every seat uses the
  // short bot delay so the game cannot stall on an idle human (or a test
  // client that does not interact). Human-only tables keep the full timer.
  const currentPlayer = board.players.get(currentId);
  const hasBots = [...board.players.values()].some((p) => p.bot);
  if (currentPlayer?.bot || hasBots) {
    scheduleLiarsDiceBot(room, board);
  } else {
    clearTimeout(board.turnTimer);
    board.turnTimer = setTimeout(() => {
      if (room.boards.get('liarsDice') !== board || board.phase !== 'playing') return;
      if (board.currentPlayerId !== currentId) return;
      if (board.currentBid) liarsDiceCall(room, currentId);
      else liarsDiceBid(room, currentId, 1, 1 + Math.floor(Math.random() * 6));
    }, BOARD.liarsDice.roundMs);
  }
}

function scheduleLiarsDiceBot(room, board) {
  if (board.phase !== 'playing') return;
  const currentId = board.currentPlayerId;
  const currentPlayer = board.players.get(currentId);
  if (!currentPlayer) return;
  // When any bot is seated, auto-play every seat (including idle humans) so
  // the round always advances. Pure human tables never reach this function.
  const delay = 800 + Math.floor(Math.random() * 1200);
  addBoardTimer(board, () => {
    if (room.boards.get('liarsDice') !== board || board.phase !== 'playing') return;
    if (board.currentPlayerId !== currentId) return;
    // Bot makes a decision: bid or call
    const alive = board.playOrder.filter((id) => board.players.get(id)?.alive);
    if (alive.length <= 1) return;
    const myDice = currentPlayer.dice || [];
    const totalDice = alive.reduce((sum, id) => sum + (board.players.get(id)?.dice?.length || 0), 0);
    // Simple strategy: if no bid yet, bid based on own dice; else bid higher or call randomly
    if (!board.currentBid) {
      // Count most common face
      const counts = [0, 0, 0, 0, 0, 0, 0];
      for (const d of myDice) counts[d]++;
      let bestFace = 1, bestCount = counts[1];
      for (let f = 2; f <= 6; f++) if (counts[f] > bestCount) { bestCount = counts[f]; bestFace = f; }
      // Estimate total
      const estimate = Math.ceil((totalDice / 6) + bestCount);
      liarsDiceBid(room, currentId, Math.max(1, estimate), bestFace);
    } else {
      // Decide to call or raise
      const prevCount = board.currentBid.count;
      const prevFace = board.currentBid.face;
      // Estimate if bid is likely true
      const myCount = myDice.filter(d => d === prevFace).length;
      const estimatedTotal = Math.ceil((totalDice / 6) + myCount);
      if (estimatedTotal < prevCount && Math.random() < 0.7) {
        liarsDiceCall(room, currentId);
      } else {
        // Raise bid
        let newCount = prevCount;
        let newFace = prevFace;
        if (Math.random() < 0.5) {
          newFace = Math.min(6, prevFace + 1);
        } else {
          newCount = prevCount + 1;
        }
        liarsDiceBid(room, currentId, newCount, newFace);
      }
    }
  }, delay);
}

function liarsDiceBid(room, playerId, count, face) {
  const board = boardOf(room, 'liarsDice');
  if (!board || board.game !== 'liarsDice' || board.phase !== 'playing') return { error: 'No hay partida en marcha.' };
  const alive = board.playOrder.filter((id) => board.players.get(id)?.alive);
  if (alive.length <= 1) return { error: 'La partida ya terminó.' };
  if (board.currentPlayerId !== playerId) return { error: 'No es tu turno.' };
  if (face < 1 || face > 6) return { error: 'Cara inválida (1-6).' };
  if (count < 1) return { error: 'Cantidad inválida.' };
  if (board.currentBid) {
    const [prevCount, prevFace] = [board.currentBid.count, board.currentBid.face];
    if (count < prevCount || (count === prevCount && face <= prevFace)) {
      return { error: 'La apuesta debe ser mayor que la anterior.' };
    }
  }
  board.currentBid = { count, face, by: playerId };
  board.lastAction = { type: 'bid', playerId, count, face, at: now() };
  board.currentPlayerIdx++;
  startLiarsDiceTurn(room, board);
  return { ok: true };
}

function liarsDiceCall(room, playerId) {
  const board = boardOf(room, 'liarsDice');
  if (!board || board.game !== 'liarsDice' || board.phase !== 'playing') return { error: 'No hay partida en marcha.' };
  const alive = board.playOrder.filter((id) => board.players.get(id)?.alive);
  if (alive.length <= 1) return { error: 'La partida ya terminó.' };
  if (board.currentPlayerId !== playerId) return { error: 'No es tu turno.' };
  if (!board.currentBid) return { error: 'No hay apuesta para dudar.' };
  // Count total dice of that face among alive players
  let total = 0;
  for (const id of alive) {
    const p = board.players.get(id);
    if (p?.dice) total += p.dice.filter((d) => d === board.currentBid.face).length;
  }
  const bidder = board.players.get(board.currentBid.by);
  const caller = board.players.get(playerId);
  const success = total < board.currentBid.count; // caller wins if bid was a lie
  const loserId = success ? board.currentBid.by : playerId;
  const loser = board.players.get(loserId);
  if (loser) {
    loser.lostDice++;
    if (loser.lostDice >= 5) {
      loser.alive = false;
    }
  }
  board.lastAction = { type: 'call', playerId, success, total, bid: board.currentBid, loserId, at: now() };
  board.currentBid = null;
  // Next round starts with the loser (or caller if loser lost)
  const nextStarter = loserId;
  const nextIdx = board.playOrder.indexOf(nextStarter);
  if (nextIdx >= 0) board.currentPlayerIdx = nextIdx;
  else board.currentPlayerIdx = 0;
  // Re-roll dice for alive players
  for (const p of board.players.values()) {
    if (p.alive) p.dice = Array.from({ length: 5 - p.lostDice }, () => Math.floor(Math.random() * 6) + 1);
  }
  broadcastBoard(room, board);
  addBoardTimer(board, () => {
    if (room.boards.get('liarsDice') === board && board.phase === 'playing') {
      startLiarsDiceTurn(room, board);
    }
  }, 2500); // Show result briefly
  return { ok: true };
}

function liarsDiceLeave(room, playerId) {
  const board = boardOf(room, 'liarsDice');
  if (!board) return;
  const p = board.players.get(playerId);
  if (p) p.alive = false;
  // Check if game should end
  const alive = board.playOrder.filter((id) => board.players.get(id)?.alive);
  if (alive.length <= 1 && board.phase === 'playing') {
    const winner = alive[0];
    finishBoard(room, board, `¡${board.players.get(winner)?.name || 'El jugador'} gana los Dados del Mentiroso!`, [winner]);
  }
}

/* ---- Dibuja y Adivina (Pixel Drawing) ---------------------------- */

function startPixelDrawing(room, board) {
  console.log('[startPixelDrawing] Starting game, players:', [...board.players.keys()].map(id => ({ id, bot: board.players.get(id)?.bot })));
  board.phase = 'drawing';
  board.currentRound = 0;
  board.playOrder = [...board.players.keys()];
  board.currentDrawerIdx = 0;
  board.word = null;
  board.drawing = []; // Array of strokes: { playerId, points: [{x,y,color,size}], color }
  board.guesses = new Map(); // playerId -> { text, correct, at }
  board.roundEndsAt = now() + BOARD.pixelDrawing.roundMs;
  nextPixelDrawingRound(room, board);
}

function schedulePixelDrawingBots(room, board) {
  if (board.phase !== 'drawing' && board.phase !== 'guessing') return;
  
  const drawerId = board.currentDrawerId;
  const drawer = board.players.get(drawerId);
  
  if (board.phase === 'drawing' && drawer?.bot) {
    // Bot draws simple strokes
    addBoardTimer(board, () => {
      if (room.boards.get('pixelDrawing') !== board || board.phase !== 'drawing') return;
      if (board.currentDrawerId !== drawerId) return;

      // Generate simple drawing strokes
      const canvasSize = 400;
      const strokes = 3 + Math.floor(Math.random() * 3);
      for (let s = 0; s < strokes; s++) {
        const points = [];
        const numPoints = 5 + Math.floor(Math.random() * 10);
        let x = Math.random() * canvasSize;
        let y = Math.random() * canvasSize;
        for (let i = 0; i < numPoints; i++) {
          x += (Math.random() - 0.5) * 30;
          y += (Math.random() - 0.5) * 30;
          x = Math.max(0, Math.min(canvasSize, x));
          y = Math.max(0, Math.min(canvasSize, y));
          points.push({ x, y });
        }
        if (points.length > 1) {
          pixelDrawingStroke(room, drawerId, points, '#000000', 2 + Math.floor(Math.random() * 3));
        }
      }
    }, 1000 + Math.random() * 2000);
  }

  if (board.phase === 'guessing') {
    // Bots guess randomly
    const alive = board.playOrder.filter((id) => board.players.get(id));
    for (const id of alive) {
      if (id === board.currentDrawerId) continue;
      const player = board.players.get(id);
      if (player?.bot && !board.guesses.has(id)) {
        addBoardTimer(board, () => {
          if (room.boards.get('pixelDrawing') !== board || board.phase !== 'guessing') return;
          if (board.guesses.has(id)) return;

          // Bot guesses: 30% chance to guess correctly, otherwise random word
          const words = ['gato', 'perro', 'casa', 'árbol', 'sol', 'luna', 'estrella', 'nube', 'coche', 'barco'];
          const guess = Math.random() < 0.3 ? board.word : words[Math.floor(Math.random() * words.length)];
          pixelDrawingGuess(room, id, guess);
        }, 500 + Math.random() * 3000);
      }
    }
  }
}

function nextPixelDrawingRound(room, board) {
  if (board.phase !== 'drawing' && board.phase !== 'guessing') return;
  const alive = board.playOrder.filter((id) => board.players.get(id));
  if (alive.length < 2 || board.currentRound >= alive.length) {
    finishPixelDrawing(room, board);
    return;
  }
  board.currentRound++;
  board.currentDrawerIdx = (board.currentDrawerIdx) % alive.length;
  const drawerId = alive[board.currentDrawerIdx];
  board.currentDrawerId = drawerId;
  // Pick a random word
  const words = [
    'gato', 'perro', 'casa', 'árbol', 'sol', 'luna', 'estrella', 'nube',
    'coche', 'barco', 'avión', 'tren', 'bici', 'moto', 'cohete',
    'manzana', 'pera', 'plátano', 'uva', 'fresa', 'naranja', 'melón',
    'mesa', 'silla', 'cama', 'sofá', 'lámpara', 'reloj', 'espejo',
    'libro', 'lapiz', 'pincel', 'papel', 'tijeras', 'pegamento', 'regla',
    'flor', 'hoja', 'rama', 'raíz', 'semilla', 'tronco', 'bosque',
    'pez', 'pájaro', 'mariposa', 'abeja', 'hormiga', 'araña', 'caracol',
    'zapato', 'sombrero', 'camisa', 'pantalón', 'calcetín', 'guante', 'bufanda',
    'llave', 'puerta', 'ventana', 'pared', 'techo', 'suelo', 'escalera',
    'corona', 'espada', 'escudo', 'arco', 'flecha', 'casco', 'capa',
    'piano', 'guitarra', 'tambor', 'flauta', 'violín', 'trompeta', 'arpa',
  ];
  board.word = words[Math.floor(Math.random() * words.length)];
  board.drawing = [];
  board.guesses.clear();
  board.phase = 'drawing';
  board.roundEndsAt = now() + BOARD.pixelDrawing.drawMs;
  broadcastBoard(room, board);
  // Schedule bot actions for this round
  schedulePixelDrawingBots(room, board);
  addBoardTimer(board, () => {
    if (room.boards.get('pixelDrawing') === board && board.phase === 'drawing') {
      board.phase = 'guessing';
      board.roundEndsAt = now() + BOARD.pixelDrawing.guessMs;
      broadcastBoard(room, board);
      // Schedule bot guesses
      schedulePixelDrawingBots(room, board);
      // Advance to next round (or finish) after the guessing window closes
      addBoardTimer(board, () => {
        if (room.boards.get('pixelDrawing') !== board) return;
        if (board.phase !== 'guessing' && board.phase !== 'drawing') return;
        board.currentDrawerIdx++;
        nextPixelDrawingRound(room, board);
      }, BOARD.pixelDrawing.guessMs);
    }
  }, BOARD.pixelDrawing.drawMs);
}

function pixelDrawingStroke(room, playerId, points, color, size) {
  const board = boardOf(room, 'pixelDrawing');
  if (!board || board.game !== 'pixelDrawing') return { error: 'No hay partida en marcha.' };
  if (board.phase !== 'drawing') return { error: 'No es fase de dibujo.' };
  if (board.currentDrawerId !== playerId) return { error: 'Solo el dibujante puede dibujar.' };
  board.drawing.push({ playerId, points, color, size, at: now() });
  broadcastBoard(room, board);
  return { ok: true };
}

function pixelDrawingGuess(room, playerId, text) {
  const board = boardOf(room, 'pixelDrawing');
  if (!board || board.game !== 'pixelDrawing') return { error: 'No hay partida en marcha.' };
  if (board.phase !== 'guessing') return { error: 'No es fase de adivinar.' };
  if (board.currentDrawerId === playerId) return { error: 'El dibujante no adivina.' };
  if (board.guesses.has(playerId)) return { error: 'Ya has intentado.' };
  const clean = String(text).trim().toLowerCase();
  const correct = clean === board.word.toLowerCase();
  board.guesses.set(playerId, { text: clean, correct, at: now() });
  if (correct) {
    // Award points
    const drawer = board.players.get(board.currentDrawerId);
    const guesser = board.players.get(playerId);
    if (drawer) drawer.score = (drawer.score || 0) + 2;
    if (guesser) guesser.score = (guesser.score || 0) + 3;
  }
  broadcastBoard(room, board);
  // Check if all have guessed or time's up handled by timeout
  return { ok: true, correct };
}

function finishPixelDrawing(room, board) {
  // finishBoard owns the phase transition and emits the final payload.
  // Setting phase here first would make its guard return without broadcasting.
  // Find winner(s)
  let maxScore = -1;
  for (const p of board.players.values()) {
    if ((p.score || 0) > maxScore) maxScore = p.score || 0;
  }
  const winners = [...board.players.entries()].filter(([, p]) => (p.score || 0) === maxScore).map(([id]) => id);
  const names = winners.map((id) => board.players.get(id)?.name).filter(Boolean);
  const reason = names.length
    ? `¡${names.join(' y ')} gana${names.length > 1 ? 'n' : ''} en Dibuja y Adivina con ${maxScore} puntos!`
    : 'Dibuja y Adivina termina en empate.';
  finishBoard(room, board, reason, winners);
}

/* ---- Lluvia de Barriles (Barrel Rain) ---------------------------- */

function startBarrelRain(room, board) {
  console.log('[startBarrelRain] Starting game, players:', [...board.players.keys()].map(id => ({ id, bot: board.players.get(id)?.bot })));
  board.phase = 'playing';
  board.playersArray = [...board.players.keys()];
  board.barrels = []; // { x, y, vx, vy, size, damage, at }
  board.survivors = new Set(board.playersArray);
  board.roundEndsAt = now() + BOARD.barrelRain.roundMs;
  board.lastBarrelSpawn = now();
  broadcastBoard(room, board);
  runBarrelRainLoop(room, board);
  scheduleBarrelRainBots(room, board);
}

function runBarrelRainLoop(room, board) {
  if (board.phase !== 'playing') return;
  const now_ = now();
  // Spawn barrels
  if (now_ - board.lastBarrelSpawn > 800 + Math.random() * 1200) {
    board.lastBarrelSpawn = now_;
    const count = 1 + Math.floor(board.survivors.size / 3);
    for (let i = 0; i < count; i++) {
      board.barrels.push({
        x: Math.random() * 640,
        y: -50,
        vx: (Math.random() - 0.5) * 2,
        vy: 3 + Math.random() * 4,
        size: 16 + Math.random() * 16,
        damage: 1,
        at: now_,
      });
    }
  }
  // Update barrels
  board.barrels = board.barrels.filter((b) => b.y < 450);
  for (const b of board.barrels) {
    b.x += b.vx;
    b.y += b.vy;
  }
  // Check collisions with players (simplified - server doesn't know exact positions)
  // Just randomly eliminate players over time for survival feel
  if (board.survivors.size > 1 && Math.random() < 0.05) {
    const victim = [...board.survivors][Math.floor(Math.random() * board.survivors.size)];
    board.survivors.delete(victim);
    const p = board.players.get(victim);
    if (p) p.status = 'eliminated';
  }
  if (board.survivors.size <= 1 || now_ >= board.roundEndsAt) {
    finishBarrelRain(room, board);
    return;
  }
  broadcastBoard(room, board);
  board._loopTimer = setTimeout(() => runBarrelRainLoop(room, board), 100);
  board.timers.push(board._loopTimer);
}

function scheduleBarrelRainBots(room, board) {
  if (board.phase !== 'playing') return;

  // Bots move randomly to avoid barrels
  for (const id of board.survivors) {
    const player = board.players.get(id);
    if (player?.bot) {
      // Send random position updates periodically
      const move = () => {
        if (room.boards.get('barrelRain') !== board || board.phase !== 'playing') return;
        if (!board.survivors.has(id)) return;

        // Random movement
        const canvasWidth = 640;
        const canvasHeight = 384;
        const x = Math.random() * canvasWidth;
        const y = Math.random() * canvasHeight;
        barrelRainMove(room, id, x, y);

        // Schedule next move
        addBoardTimer(board, move, 500 + Math.random() * 1000);
      };
      move();
    }
  }
}

function finishBarrelRain(room, board) {
  const winners = [...board.survivors];
  const names = winners.map((id) => board.players.get(id)?.name).filter(Boolean);
  const reason = names.length
    ? `¡${names.join(' y ')} sobreviv${names.length > 1 ? 'en' : 'e'} a la Lluvia de Barriles!`
    : 'Todos cayeron bajo la Lluvia de Barriles.';
  finishBoard(room, board, reason, winners);
}

function barrelRainMove(room, playerId, x, y) {
  const board = boardOf(room, 'barrelRain');
  if (!board || board.game !== 'barrelRain' || board.phase !== 'playing') return { error: 'No hay partida en marcha.' };
  if (!board.survivors.has(playerId)) return { error: 'Ya has sido eliminado.' };
  // Store player position for collision detection (client-side mostly)
  const p = board.players.get(playerId);
  if (p) {
    p.pos = { x, y };
  }
  return { ok: true };
}

// === SECCIÓN: Socket API ===
/* ------------------------------------------------------------------ *
 * Socket API
 * ------------------------------------------------------------------ */
io.on('connection', (socket) => {
  socket.data = socket.data || {};

  /* ---- Perfiles, amigos y ranking --------------------------------- */
  socket.on('profile:register', (payload, ack) => {
    const { profile } = upsertProfile(payload?.profile, socket);
    const state = friendState(profile);
    socket.emit('profile:me', publicProfile(profile, true));
    socket.emit('friend:state', state);
    if (profile.pendingGifts > 0) {
      socket.emit('gift:received', { fromName: 'Un amigo', coins: profile.pendingGifts, offline: true });
      profile.pendingGifts = 0;
      persistProfiles();
    }
    const room = rooms.get(socketRoom.get(socket.id));
    if (room) broadcastRoom(room);
    broadcastRanking();
    ack?.({ ok: true, profile: publicProfile(profile, true) });
  });

  socket.on('profile:sync', (payload, ack) => {
    const { profile } = upsertProfile(payload?.profile, socket);
    ack?.({ ok: true, profile: publicProfile(profile, true) });
    const room = rooms.get(socketRoom.get(socket.id));
    if (room) broadcastRoom(room);
  });

  socket.on('profile:get', (payload, ack) => {
    const id = cleanProfileId(payload?.id);
    const p = id ? profiles.get(id) : null;
    if (!p) return ack?.({ ok: false, error: 'Ese perfil no existe.' });
    ack?.({ ok: true, profile: { ...publicProfile(p), online: profileOnline(p.id), roomCode: getProfileRoomCode(p.id) } });
  });

  socket.on('friend:request', (payload, ack) => {
    const me = profiles.get(socketProfile.get(socket.id));
    if (!me) return ack?.({ ok: false, error: 'Primero crea tu carta de taberna.' });
    const targetId = cleanProfileId(payload?.id);
    const target = targetId ? profiles.get(targetId) : null;
    if (!target) return ack?.({ ok: false, error: 'No encuentro a nadie con ese #TP.' });
    if (target.id === me.id) return ack?.({ ok: false, error: 'No puedes añadirte a ti mismo.' });
    if (me.friends.includes(target.id)) return ack?.({ ok: false, error: `${target.name} ya es tu amigo.` });
    if (me.incoming.includes(target.id)) {
      // ya te había invitado: aceptamos al vuelo
      me.incoming = me.incoming.filter((id) => id !== target.id);
      me.outgoing = me.outgoing.filter((id) => id !== target.id);
      target.outgoing = target.outgoing.filter((id) => id !== me.id);
      target.incoming = target.incoming.filter((id) => id !== me.id);
      if (!me.friends.includes(target.id)) me.friends.push(target.id);
      if (!target.friends.includes(me.id)) target.friends.push(me.id);
      persistProfiles();
      emitFriendState(me.id);
      emitFriendState(target.id);
      for (const sid of profileSockets.get(me.id) || []) io.to(sid).emit('friend:accepted', { profile: publicProfile(target) });
      for (const sid of profileSockets.get(target.id) || []) io.to(sid).emit('friend:accepted', { profile: publicProfile(me) });
      return ack?.({ ok: true, accepted: true, profile: publicProfile(target) });
    }
    if (!me.outgoing.includes(target.id)) me.outgoing.push(target.id);
    if (!target.incoming.includes(me.id)) target.incoming.push(me.id);
    persistProfiles();
    emitFriendState(me.id);
    emitFriendState(target.id);
    for (const sid of profileSockets.get(target.id) || []) {
      io.to(sid).emit('friend:request', { profile: publicProfile(me) });
    }
    ack?.({ ok: true, sent: true, profile: publicProfile(target) });
  });

  socket.on('friend:respond', (payload, ack) => {
    const me = profiles.get(socketProfile.get(socket.id));
    if (!me) return ack?.({ ok: false, error: 'Primero crea tu carta de taberna.' });
    const fromId = cleanProfileId(payload?.id);
    const from = fromId ? profiles.get(fromId) : null;
    if (!from || !me.incoming.includes(fromId)) return ack?.({ ok: false, error: 'Esa solicitud ya no existe.' });
    me.incoming = me.incoming.filter((id) => id !== fromId);
    from.outgoing = from.outgoing.filter((id) => id !== me.id);
    if (payload?.accept) {
      if (!me.friends.includes(fromId)) me.friends.push(fromId);
      if (!from.friends.includes(me.id)) from.friends.push(me.id);
    }
    persistProfiles();
    emitFriendState(me.id);
    emitFriendState(from.id);
    if (payload?.accept) {
      for (const sid of profileSockets.get(from.id) || []) {
        io.to(sid).emit('friend:accepted', { profile: publicProfile(me) });
      }
    }
    ack?.({ ok: true, accepted: !!payload?.accept, profile: publicProfile(from) });
  });

  socket.on('friend:search', (payload, ack) => {
    const me = profiles.get(socketProfile.get(socket.id));
    const raw = sanitizeText(payload?.id, 12);
    const id = cleanProfileId(raw);
    if (id) {
      const p = profiles.get(id);
      if (!p) return ack?.({ ok: true, results: [] });
      const rel = me?.friends.includes(id) ? 'friend' : me?.outgoing.includes(id) ? 'outgoing' : me?.incoming.includes(id) ? 'incoming' : 'none';
      return ack?.({ ok: true, results: [{ ...publicProfile(p), relation: rel }] });
    }
    const query = raw.toLowerCase();
    if (!query) return ack?.({ ok: true, results: [] });
    const results = [...profiles.values()]
      .filter((p) => p.id !== me?.id && (p.name.toLowerCase().includes(query) || p.id.toLowerCase().includes(query)))
      .slice(0, 8)
      .map((p) => ({ ...publicProfile(p), relation: me?.friends.includes(p.id) ? 'friend' : 'none' }));
    ack?.({ ok: true, results });
  });

  socket.on('friend:gift', (payload, ack) => {
    const me = profiles.get(socketProfile.get(socket.id));
    const targetId = cleanProfileId(payload?.id);
    const target = targetId ? profiles.get(targetId) : null;
    if (!me || !target) return ack?.({ ok: false, error: 'No encuentro ese perfil.' });
    if (!me.friends.includes(target.id)) return ack?.({ ok: false, error: 'Solo puedes dejar regalos a tus amigos.' });
    const day = new Date().toISOString().slice(0, 10);
    me.lastGiftAt = me.lastGiftAt || {};
    if (me.lastGiftAt[target.id] === day) return ack?.({ ok: false, error: `Ya le dejaste un regalo hoy a ${target.name}.` });
    me.lastGiftAt[target.id] = day;
    const coins = 20;
    const online = profileOnline(target.id);
    if (online) {
      for (const sid of profileSockets.get(target.id) || []) {
        io.to(sid).emit('gift:received', { fromName: me.name, fromId: me.id, coins });
      }
      target.coins += coins;
    } else {
      target.pendingGifts = (target.pendingGifts || 0) + coins;
    }
    persistProfiles();
    ack?.({ ok: true, coins, profile: publicProfile(target) });
  });

  socket.on('ranking:get', (_payload, ack) => {
    const me = profiles.get(socketProfile.get(socket.id));
    const all = [...profiles.values()]
      .filter((p) => p.games > 0 || p.wins > 0)
      .sort((a, b) => (b.wins - a.wins) || (b.games - a.games) || (b.petLevel - a.petLevel) || a.name.localeCompare(b.name));
    const last = me ? all.findIndex((p) => p.id === me.id) + 1 : 0;
    ack?.({ ok: true, top: rankingList(10), total: all.length, myPosition: last || null });
  });

  socket.on('room:create', (payload, ack) => {
    try {
      const profile = safeProfile(payload?.profile);
      const room = newRoom(socket.id, false);
      rooms.set(room.code, room);
      addPlayerToRoom(room, socket, profile);
      schedulePinata(room, PINATA_FIRST_DELAY);
      const res = { ok: true, code: room.code, public: false };
      if (typeof ack === 'function') ack(res);
    } catch (err) {
      console.error(err);
      if (typeof ack === 'function') ack({ ok: false, error: 'No pude crear la sala.' });
    }
  });

  socket.on('room:public', (payload, ack) => {
    try {
      const profile = safeProfile(payload?.profile);
      detachSocketRoom(socket);
      let room = [...rooms.values()].find((r) => r.public && (!r.mode || r.mode === 'tavern') && r.players.size < MAX_PLAYERS);
      if (!room) {
        room = newRoom(socket.id, true);
        rooms.set(room.code, room);
        schedulePinata(room, PINATA_FIRST_DELAY);
      }
      addPlayerToRoom(room, socket, profile);
      ack?.({ ok: true, code: room.code, public: true });
    } catch (err) {
      console.error(err);
      ack?.({ ok: false, error: 'No pude encontrar mesa en la taberna pública.' });
    }
  });

  socket.on('room:adventure', (payload, ack) => {
    try {
      const profile = safeProfile(payload?.profile);
      detachSocketRoom(socket);
      let room = [...rooms.values()].find((r) => r.mode === 'adventure' && r.public && r.players.size < MAX_PLAYERS);
      if (!room) {
        room = newRoom(socket.id, true, 'adventure');
        rooms.set(room.code, room);
      }
      addPlayerToRoom(room, socket, profile);
      ack?.({ ok: true, code: room.code, public: true, mode: 'adventure' });
    } catch (err) {
      console.error(err);
      ack?.({ ok: false, error: 'No pude abrir la aventura cooperativa.' });
    }
  });

  socket.on('room:join', (payload, ack) => {
    const code = sanitizeText(payload?.code, 8).toUpperCase().replace(/[^A-Z]/g, '');
    const room = rooms.get(code);
    if (!room) return ack?.({ ok: false, error: 'Esa sala no existe. Revisa el código.' });
    if (room.players.size >= MAX_PLAYERS) return ack?.({ ok: false, error: 'La sala está llena (8 jugadores).' });
    if (socketRoom.get(socket.id) === code) return ack?.({ ok: true, code });
    detachSocketRoom(socket);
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
    const maxStep = room.mode === 'adventure' ? 48 : 26;
    const dx = x - p.x, dy = y - p.y;
    if (Math.hypot(dx, dy) > maxStep) {
      const f = maxStep / Math.hypot(dx, dy);
      p.x += dx * f;
      p.y += dy * f;
    } else {
      p.x = x;
      p.y = y;
    }
    const bounds = room.mode === 'adventure' ? ADVENTURE.bounds : TAVERN.bounds;
    p.x = clamp(p.x, bounds.minX, bounds.maxX);
    p.y = clamp(p.y, bounds.minY, bounds.maxY);
    p.dir = ['down', 'left', 'right', 'up'].includes(data?.dir) ? data.dir : p.dir;
    p.moving = !!data?.moving;
  });

  socket.on('rpg:snapshot', (data) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room || room.mode !== 'adventure') return;
    if (room.hostId !== socket.id) return;
    room.rpgSnapshot = data && typeof data === 'object' ? data : null;
    socket.to(room.code).emit('rpg:snapshot', room.rpgSnapshot);
  });

  socket.on('rpg:action', (data) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room || room.mode !== 'adventure') return;
    if (room.hostId === socket.id) return;
    if (!data || typeof data !== 'object') return;
    io.to(room.hostId).emit('rpg:action', { ...data, playerId: socket.id });
  });

  socket.on('rpg:event', (data) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room || room.mode !== 'adventure') return;
    if (room.hostId !== socket.id) return;
    if (!data || typeof data !== 'object') return;
    socket.to(room.code).emit('rpg:event', data);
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

  /* ---- Buffs de comida sincronizados ------------------------------ */
  socket.on('buff:use', (payload, ack) => {
    const id = sanitizeText(payload?.buff, 24);
    const def = BUFF_DEFS[id] || BUFF_IDS.includes(id) ? BUFF_DEFS[id] : null;
    if (!def) return ack?.({ ok: false, error: 'Ese poder no existe.' });
    const room = rooms.get(socketRoom.get(socket.id));
    const until = now() + def.duration * 1000;
    if (!room) return ack?.({ ok: true, buff: id, until });
    const p = room.players.get(socket.id);
    if (!p) return ack?.({ ok: false, error: 'Entra en la taberna para compartir el poder.' });
    const t = now();
    if (t - (p.lastBuffAt || 0) < 1400) return ack?.({ ok: false, error: 'Espera un momento antes de otro bocado.' });
    p.lastBuffAt = t;
    p.buff = { id, until, source: sanitizeText(payload?.source, 30) };
    io.to(room.code).emit('buff:set', {
      playerId: p.id, playerName: p.name, buff: id, until, source: p.buff.source, ts: t,
    });
    broadcastRoom(room);
    ack?.({ ok: true, buff: id, until });
  });

  /* ---- Pastelazos y tomatazos ------------------------------------- */
  socket.on('throw:send', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'Entra en la taberna para lanzar cosas.' });
    const from = room.players.get(socket.id);
    const to = room.players.get(sanitizeText(payload?.to, 40));
    const kind = THROW_DEFS[sanitizeText(payload?.kind, 12)] ? sanitizeText(payload?.kind, 12) : 'cake';
    if (!from || !to) return ack?.({ ok: false, error: 'Ese jugador ya no está en la taberna.' });
    if (from.id === to.id) return ack?.({ ok: false, error: 'No te lances cosas a ti mismo… o sí, pero no.' });
    const t = now();
    const cd = THROW_DEFS[kind].cooldown;
    if (t - (from.lastThrowAt || 0) < cd) return ack?.({ ok: false, error: 'Aún estás recogiendo el último pastel.' });
    from.lastThrowAt = t;
    to.splat = { kind, fromId: from.id, fromName: from.name, ts: t };
    io.to(room.code).emit('throw:land', {
      fromId: from.id, fromName: from.name, toId: to.id, toName: to.name, kind, ts: t,
    });
    broadcastRoom(room);
    ack?.({ ok: true });
  });

  /* ---- Piñata cooperativa ----------------------------------------- */
  socket.on('pinata:hit', (_payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'Entra en la taberna para golpear la piñata.' });
    const res = hitPinata(room, socket.id);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true, hp: res.hp });
  });

  socket.on('pinata:call', (_payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'Entra en la taberna primero.' });
    if (room.pinata) return ack?.({ ok: false, error: 'La piñata ya está aquí.' });
    const t = now();
    if (t - (room.pinataCallAt || 0) < 60000) return ack?.({ ok: false, error: 'La taberna necesita un respiro antes de otra piñata.' });
    room.pinataCallAt = t;
    spawnPinata(room);
    ack?.({ ok: true });
  });

  /* ---- Rockola ----------------------------------------------------- */
  socket.on('jukebox:set', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'Entra en la taberna para cambiar la música.' });
    const player = room.players.get(socket.id);
    const res = changeJukebox(room, String(payload?.track || ''), player);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true, track: res.track });
  });

  socket.on('duel:queue', (_payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const res = joinDuelQueue(room, socket.id);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true, queued: true });
  });

  socket.on('duel:unqueue', (_payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const res = removeDuelSeat(room, socket.id);
    ack?.(res);
  });

  socket.on('duel:ready', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const res = duelReady(room, socket.id, !!payload?.ready);
    ack?.(res);
  });

  socket.on('duel:start', (_payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const res = startDuelTable(room, socket.id);
    ack?.(res);
  });

  socket.on('duel:bot', (_payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const res = duelPlayWithBot(room, socket.id);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('race:bot', (_payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const res = racePlayWithBot(room, socket.id);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('board:bot', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const res = boardPlayWithBot(room, socket.id, payload?.game ? String(payload.game) : null);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('game:invite', (payload, ack) => {
    sendGameInvite(socket, payload, (res) => ack?.(res));
  });

  socket.on('game:invite:respond', (payload, ack) => {
    respondGameInvite(socket, payload, (res) => ack?.(res));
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
    clearTimeout(room.race.autoStartTimer);
    room.race.autoStartTimer = null;
    broadcastRace(room);
    broadcastRoom(room);
    const entries = [...room.race.players.values()];
    if (entries.length >= 2 && entries.every((p) => p.ready)) {
      // pequeño margen para que todos vean que están listos
      room.race.autoStartTimer = setTimeout(() => {
        if (room.race && room.race.state === 'lobby') startRaceCountdown(room);
      }, 1600);
    }
  });

  socket.on('race:start', () => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.race || room.race.state !== 'lobby') return;
    if (room.race.hostId !== socket.id) {
      socket.emit('room:error', { message: 'Solo el anfitrión puede iniciar la carrera.' });
      return;
    }
    const entries = [...room.race.players.values()];
    if (entries.length < 2) {
      socket.emit('room:error', { message: 'La carrera necesita al menos 2 jugadores.' });
      return;
    }
    clearTimeout(room.race.autoStartTimer);
    room.race.autoStartTimer = null;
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

  socket.on('race:restart', () => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.race) return;
    const race = room.race;
    if (race.state !== 'finished') return;
    // Reiniciar carrera manteniendo a los mismos jugadores
    race.id = uid();
    race.state = 'lobby';
    race.winner = null;
    race.startAt = 0;
    race.countdownEnd = 0;
    race.autoStartTimer = null;
    for (const p of race.players.values()) {
      p.progress = 0;
      p.taps = 0;
      p.finished = false;
      p.finishAt = 0;
      p.rank = 0;
      p.reward = 0;
      p.lastTapAt = 0;
    }
    broadcastRace(room);
    broadcastRoom(room);
  });

  socket.on('duel:press', () => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return;
    duelPress(room, socket.id);
  });

  socket.on('duel:leave', () => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return;
    if (room.duel && room.duel.finished) {
      room.duel = null;
      broadcastRoom(room);
      return;
    }
    removeDuelSeat(room, socket.id);
  });

  socket.on('duel:restart', () => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.duel) return;
    const duel = room.duel;
    if (!duel.finished) return;
    // Reiniciar duelo manteniendo a los mismos jugadores
    duel.id = uid();
    duel.phase = 'lobby';
    duel.finished = false;
    duel.winner = null;
    duel.scores = [0, 0];
    duel.round = 1;
    duel.lastResult = null;
    duel.players.forEach((id) => {
      const p = room.players.get(id);
      if (p) p.busy = true;
    });
    broadcastDuel(room);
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

  socket.on('board:ready', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const res = setBoardReady(room, socket.id, !!payload?.ready);
    ack?.(res);
  });

  socket.on('board:leave', () => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return;
    leaveBoard(room, socket.id);
  });

  socket.on('board:start', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    console.log('[board:start] payload:', payload, 'socket.id:', socket.id);
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const res = startBoard(room, socket.id, payload?.game ? String(payload.game) : null);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('board:restart', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const res = restartBoard(room, socket.id, payload?.game ? String(payload.game) : null);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('c4:drop', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.boards?.has('connect4')) return ack?.({ ok: false, error: 'No hay mesa de Conecta 4.' });
    const res = c4Drop(room, socket.id, payload?.col);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('rps:choose', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.boards?.has('rps')) return ack?.({ ok: false, error: 'No hay mesa de cartas.' });
    const res = rpsChoose(room, socket.id, String(payload?.choice || ''));
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('bj:hit', (_payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.boards?.has('blackjack')) return ack?.({ ok: false, error: 'No hay mesa de blackjack.' });
    const res = bjHit(room, socket.id);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('bj:stand', (_payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.boards?.has('blackjack')) return ack?.({ ok: false, error: 'No hay mesa de blackjack.' });
    const res = bjStand(room, socket.id);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('impostor:clue', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.boards?.has('impostor')) return ack?.({ ok: false, error: 'No hay partida de impostor.' });
    const res = impostorClue(room, socket.id, payload?.text);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('impostor:vote', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.boards?.has('impostor')) return ack?.({ ok: false, error: 'No hay votación abierta.' });
    const res = impostorVote(room, socket.id, String(payload?.target || ''));
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('liarsDice:bid', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.boards?.has('liarsDice')) return ack?.({ ok: false, error: 'No hay partida de Dados del Mentiroso.' });
    const res = liarsDiceBid(room, socket.id, Number(payload?.count), Number(payload?.face));
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('liarsDice:call', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.boards?.has('liarsDice')) return ack?.({ ok: false, error: 'No hay partida de Dados del Mentiroso.' });
    const res = liarsDiceCall(room, socket.id);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('pixelDrawing:stroke', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.boards?.has('pixelDrawing')) return ack?.({ ok: false, error: 'No hay partida de Dibuja y Adivina.' });
    const res = pixelDrawingStroke(room, socket.id, payload?.points, payload?.color, payload?.size);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('pixelDrawing:guess', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.boards?.has('pixelDrawing')) return ack?.({ ok: false, error: 'No hay partida de Dibuja y Adivina.' });
    const res = pixelDrawingGuess(room, socket.id, payload?.text);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('barrelRain:move', (payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room?.boards?.has('barrelRain')) return ack?.({ ok: false, error: 'No hay partida de Lluvia de Barriles.' });
    const res = barrelRainMove(room, socket.id, Number(payload?.x), Number(payload?.y));
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
  });

  socket.on('disconnect', () => {
    try {
      const profileId = socketProfile.get(socket.id);
      socketProfile.delete(socket.id);
      if (profileId) {
        const set = profileSockets.get(profileId);
        set?.delete(socket.id);
        if (set && !set.size) profileSockets.delete(profileId);
        const p = profiles.get(profileId);
        if (p) p.lastSeen = now();
        emitFriendState(profileId);
      }
      const code = socketRoom.get(socket.id);
      socketRoom.delete(socket.id);
      const room = rooms.get(code);
      if (room) leaveRoom(room, socket.id, 'se desconectó');
    } catch (e) {
      console.error('Error on disconnect:', e);
    }
  });
});

function detachSocketRoom(socket) {
  const code = socketRoom.get(socket.id);
  if (!code) return null;
  const room = rooms.get(code);
  if (room) leaveRoom(room, socket.id, 'cambió de sala');
  socketRoom.delete(socket.id);
  socket.leave?.(code);
  return code;
}

function leaveRoom(room, playerId, reason) {
  try {
    const player = room.players.get(playerId);
    if (!player) return;
    clearInvitesForPlayer(room, player);
    removeFromMinigames(room, playerId, reason);
    if (room.duelQueue?.players?.includes(playerId)) {
      room.duelQueue.players = room.duelQueue.players.filter((id) => id !== playerId);
      room.duelQueue.ready?.delete?.(playerId);
      clearTimeout(room.duelQueue.autoStartTimer);
      if (!room.duelQueue.players.length) {
        clearTimeout(room.duelQueueTimer);
        room.duelQueue = null;
      }
    }
    room.players.delete(playerId);
    emitFriendState(player.profileId);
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
      for (const board of room.boards?.values?.() || []) clearBoardTimers(board);
      room.boards?.clear?.();
      for (const inv of room.invites.values()) clearTimeout(inv.timer);
      room.invites.clear();
      clearRoomGameInvites(room);
      clearRoomTimers(room);
      rooms.delete(room.code);
      return;
    }
    if (room.hostId === playerId) {
      room.hostId = [...room.players.keys()][0];
      if (room.mode === 'adventure') {
        io.to(room.code).emit('rpg:host', { hostId: room.hostId });
        notice(room, `${room.players.get(room.hostId)?.name || 'Otro aventurero'} guía ahora el grupo.`);
      }
    }
    notice(room, `${player.name} ${reason}.`);
    broadcastRoom(room);
  } catch (e) {
    console.error('Error in leaveRoom:', e);
  }
}

// Broadcast de posición a 15 Hz
setInterval(() => {
  try {
    for (const room of rooms.values()) broadcastRoom(room);
  } catch (e) {
    console.error('Error broadcasting rooms:', e);
  }
}, 66);

/* ------------------------------------------------------------------ *
 * HTTP
 * ------------------------------------------------------------------ */
app.get('/healthz', (_req, res) => res.json({ ok: true, rooms: rooms.size, players: io.engine.clientsCount, profiles: profiles.size }));
app.get('/api/ranking', (_req, res) => res.json({ ok: true, top: rankingList(10), total: profiles.size }));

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

// === SECCIÓN: Arranque del servidor ===

server.listen(PORT, () => {
  console.log(`▶ Taberna Pixel en http://localhost:${PORT}${DEV ? ' (dev)' : ''}`);
});
