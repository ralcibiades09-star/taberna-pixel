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
/** @type {Map<string, object>} id #TP-XXXX -> perfil persistente */
const profiles = new Map();
const socketProfile = new Map();
/** @type {Map<string, Set<string>>} profileId -> sockets conectados */
const profileSockets = new Map();

const now = () => Date.now();
const uid = () => Math.random().toString(36).slice(2, 10);
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];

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
    if (code && rooms.has(code)) return code;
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
  p.bio = sanitizeText(input.bio, 90);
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
    board: null,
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
    tables: tableSummary(room),
    duelQueue: room.duelQueue?.players?.length || 0,
    pinata: pinataPayload(room),
    jukebox: room.jukebox || 'tavern',
  };
}

function tableSummary(room) {
  return {
    race: room.race ? { state: room.race.state, count: room.race.players.size, queue: raceQueueLeft(room) } : { state: 'idle', count: 0, queue: 0 },
    duel: room.duel ? { state: room.duel.finished ? 'finished' : room.duel.phase, count: room.duel.players.length } : { state: 'idle', count: room.duelQueue?.players?.length || 0 },
    board: room.board ? { game: room.board.game, phase: room.board.phase, count: room.board.players.size, queue: boardQueueLeft(room) } : { state: 'idle', count: 0 },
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

function raceQueueLeft(room) {
  const race = room.race;
  if (!race?.queue?.startedAt) return 0;
  return Math.max(0, Math.ceil((race.queue.startedAt + 10000 - now()) / 1000));
}

function boardQueueLeft(room) {
  const board = room.board;
  if (!board?.queue?.startedAt) return 0;
  return Math.max(0, Math.ceil((board.queue.startedAt + 10000 - now()) / 1000));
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
  clearTimeout(room.boardQueueTimer);
  if (room.pinata?.timer) clearTimeout(room.pinata.timer);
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
  const player = makePlayer(socket, profile, room.players.size, room.mode);
  room.players.set(socket.id, player);
  socket.join(room.code);
  socketRoom.set(socket.id, room.code);
  socket.emit('room:entered', { code: room.code, youId: socket.id, hostId: room.hostId, public: !!room.public, mode: room.mode || 'tavern' });
  broadcastRoom(room);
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
  if (room.duel && !room.duel.finished && room.duel.players.includes(playerId)) return { error: 'Estás en un duelo.' };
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
  } else if (ready != null) {
    race.players.get(playerId).ready = !!ready;
  }
  armRaceQueue(room);
  broadcastRace(room);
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

function armRaceQueue(room) {
  const race = room.race;
  if (!race || race.state !== 'lobby') return;
  const humans = [...race.players.values()].filter((p) => !p.bot);
  if (humans.length >= 2) {
    clearTimeout(room.raceQueueTimer);
    if (race.queue) { clearTimeout(race.queue.timer); race.queue = null; }
    return;
  }
  if (race.queue) return;
  race.queue = { startedAt: now(), timer: null };
  race.queue.timer = setTimeout(() => {
    if (!room.race || room.race !== race || race.state !== 'lobby') return;
    const humanCount = [...race.players.values()].filter((p) => !p.bot).length;
    if (humanCount === 0) { room.race = null; broadcastRoom(room); return; }
    let bots = [...race.players.values()].filter((p) => p.bot).length;
    while (race.players.size < Math.max(2, humanCount + 1) && bots < 3) { addRaceBot(room); bots++; }
    for (const p of race.players.values()) p.ready = true;
    broadcastRace(room);
    broadcastRoom(room);
    startRaceCountdown(room);
  }, 10000);
  room.raceQueueTimer = race.queue.timer;
  broadcastRoom(room);
}

function racePlayWithBot(room, playerId) {
  const race = room.race;
  if (!race || race.state !== 'lobby') return { error: 'La carrera no está en la sala de espera.' };
  if (!race.players.has(playerId)) return { error: 'No estás apuntado a la carrera.' };
  if (race.queue?.timer) clearTimeout(race.queue.timer);
  race.queue = null;
  const humanCount = [...race.players.values()].filter((p) => !p.bot).length;
  let bots = [...race.players.values()].filter((p) => p.bot).length;
  while (race.players.size < Math.max(2, humanCount + 1) && bots < 3) { addRaceBot(room); bots++; }
  for (const p of race.players.values()) p.ready = true;
  broadcastRace(room);
  broadcastRoom(room);
  startRaceCountdown(room);
  return { ok: true };
}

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

function joinDuelQueue(room, playerId) {
  if (room.duel && !room.duel.finished) return { error: 'Ya hay un duelo en marcha.' };
  const player = room.players.get(playerId);
  if (!player) return { error: 'Jugador no encontrado.' };
  if (player.busy) return { error: 'Termina tu partida actual primero.' };
  if (!room.duelQueue) room.duelQueue = { players: [], startedAt: 0, timer: null };
  const q = room.duelQueue;
  if (!q.players.includes(playerId)) q.players.push(playerId);
  if (!q.startedAt) q.startedAt = now();
  broadcastRoom(room);
  if (q.players.length >= 2) {
    const [a, b] = q.players;
    clearTimeout(q.timer);
    room.duelQueue = null;
    clearTimeout(room.duelQueueTimer);
    startDuel(room, a, b);
    return { ok: true, matched: true };
  }
  clearTimeout(q.timer);
  q.timer = setTimeout(() => {
    if (room.duelQueue !== q) return;
    const human = q.players[0];
    room.duelQueue = null;
    clearTimeout(room.duelQueueTimer);
    if (!room.players.has(human)) return;
    startDuel(room, human, `bot-${uid()}`);
    broadcastRoom(room);
  }, 10000);
  room.duelQueueTimer = q.timer;
  broadcastRoom(room);
  return { ok: true, queued: true };
}

function duelPlayWithBot(room, playerId) {
  if (!room.players.has(playerId)) return { error: 'Jugador no encontrado.' };
  if (room.duel && !room.duel.finished) return { error: 'Ya hay un duelo en marcha.' };
  if (room.duelQueue?.timer) clearTimeout(room.duelQueue.timer);
  room.duelQueue = null;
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
    queueLeft: board.queue?.startedAt ? Math.max(0, Math.ceil((board.queue.startedAt + 10000 - now()) / 1000)) : 0,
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
    queue: null,
    createdAt: now(),
    rewards: {},
  };
  if (player) {
    board.players.set(playerId, {
      id: player.id, profileId: player.profileId || null, bot: false,
      name: player.name, char: player.char, pet: player.pet, petLevel: player.petLevel,
      bet: board.bet, score: 0, status: 'waiting', hand: [], role: null,
    });
    player.busy = true;
  }
  room.board = board;
  return board;
}

function addBotToBoard(room, board) {
  const cfg = BOARD[board.game] || {};
  if (board.players.size >= (cfg.max || 8)) return null;
  const bot = botProfile(board.players.size, board.game);
  const entry = {
    id: bot.id, profileId: null, bot: true,
    name: bot.name, char: bot.char, pet: bot.pet, petLevel: bot.petLevel,
    bet: 0, score: 0, status: 'waiting', hand: [], role: null,
  };
  board.players.set(bot.id, entry);
  return entry;
}

function armBoardQueue(room) {
  const board = room.board;
  if (!board || board.phase !== 'lobby') return;
  const cfg = BOARD[board.game] || {};
  const min = cfg.min ?? 2;
  const humans = [...board.players.values()].filter((p) => !p.bot);
  if (humans.length >= Math.max(2, min)) {
    if (board.queue?.timer) clearTimeout(board.queue.timer);
    board.queue = null;
    clearTimeout(room.boardQueueTimer);
    broadcastRoom(room);
    return;
  }
  if (board.queue) return;
  board.queue = { startedAt: now(), timer: null };
  board.queue.timer = setTimeout(() => {
    if (room.board !== board || board.phase !== 'lobby') return;
    if (![...board.players.values()].some((p) => !p.bot)) {
      clearBoardTimers(board);
      room.board = null;
      emitBoard(room);
      broadcastRoom(room);
      return;
    }
    fillBoardWithBots(room, board);
    board.queue = null;
    broadcastBoard(room);
    broadcastRoom(room);
    beginBoard(room);
  }, 10000);
  room.boardQueueTimer = board.queue.timer;
  broadcastRoom(room);
}

function fillBoardWithBots(room, board) {
  const cfg = BOARD[board.game] || {};
  const min = cfg.min ?? 2;
  const humans = [...board.players.values()].filter((p) => !p.bot).length;
  const target = Math.max(min, humans + 1);
  let guard = 0;
  while (board.players.size < target && guard++ < 10) addBotToBoard(room, board);
}

function boardPlayWithBot(room, playerId) {
  const board = room.board;
  if (!board) return { error: 'No hay ninguna mesa abierta.' };
  if (!board.players.has(playerId)) return { error: 'No estás sentado en esa mesa.' };
  if (board.phase !== 'lobby') return { error: 'La partida ya empezó.' };
  if (board.queue?.timer) clearTimeout(board.queue.timer);
  board.queue = null;
  fillBoardWithBots(room, board);
  broadcastBoard(room);
  broadcastRoom(room);
  beginBoard(room);
  return { ok: true };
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
      id: player.id, profileId: player.profileId || null, bot: false,
      name: player.name, char: player.char, pet: player.pet, petLevel: player.petLevel,
      bet: b, score: 0, status: 'waiting', hand: [], role: null,
    });
    player.busy = true;
  } else {
    board.players.get(playerId).bet = b;
  }
  board.bet = Math.max(board.bet, b);
  armBoardQueue(room);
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
  const humans = [...board.players.values()].filter((q) => !q.bot);
  if (board.players.size === 0 || (humans.length === 0 && board.phase === 'lobby')) {
    clearBoardTimers(board);
    room.board = null;
    emitBoard(room);
    broadcastRoom(room);
    return true;
  }
  if (board.hostId === playerId) board.hostId = humans[0]?.id || [...board.players.keys()][0];
  if (board.phase !== 'lobby' && board.phase !== 'finished') {
    const min = BOARD[board.game]?.min ?? 2;
    if (humans.length < 1) {
      finishBoard(room, 'Un jugador abandonó la mesa.', [...board.players.keys()]);
      return true;
    }
    if (humans.length < min && board.players.size < min) {
      finishBoard(room, 'Un jugador abandonó la mesa.', [...board.players.keys()]);
      return true;
    }
  }
  if (board.phase === 'lobby') armBoardQueue(room);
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
  if (board.queue?.timer) clearTimeout(board.queue.timer);
  board.queue = null;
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
  return beginBoard(room);
}

function beginBoard(room) {
  const board = room.board;
  if (!board || board.phase !== 'lobby') return { error: 'La mesa no está lista.' };
  if (board.queue?.timer) clearTimeout(board.queue.timer);
  board.queue = null;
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
  const botTurn = isBot(board.turnId);
  const delay = botTurn ? 900 + Math.floor(Math.random() * 900) : BOARD.connect4.turnMs;
  board.turnTimer = setTimeout(() => {
    if (!room.board || room.board !== board || board.phase !== 'playing') return;
    const valid = [];
    for (let c = 0; c < 7; c++) {
      for (let r = 5; r >= 0; r--) if (board.cells[r * 7 + c] == null) { valid.push(c); break; }
    }
    if (valid.length) c4Drop(room, board.turnId, pickOne(valid), true);
  }, delay);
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
  // Los bots eligen en cuanto el humano mueve ficha.
  for (const p of board.players.values()) {
    if (p.bot && !board.choices.has(p.id)) board.choices.set(p.id, pickOne(['rock', 'paper', 'scissors', 'spell']));
  }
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
  scheduleBlackjackBots(room);
  if ([...board.players.values()].every((p) => p.status !== 'playing')) bjDealerPlay(room);
}

function scheduleBlackjackBots(room) {
  const board = room.board;
  if (!board || board.game !== 'blackjack' || board.phase !== 'playing') return;
  for (const p of board.players.values()) {
    if (!p.bot || p.status !== 'playing') continue;
    addBoardTimer(board, () => {
      if (!room.board || room.board !== board || board.phase !== 'playing') return;
      const bot = board.players.get(p.id);
      if (!bot || bot.status !== 'playing') return;
      const total = handTotal(bot.hand || []);
      if (total >= 17 || Math.random() < 0.18) bjStand(room, bot.id);
      else bjHit(room, bot.id);
      scheduleBlackjackBots(room);
    }, 700 + Math.floor(Math.random() * 900));
  }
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
  const botTurn = isBot(current);
  const delay = botTurn ? 900 + Math.floor(Math.random() * 900) : BOARD.impostor.clueMs;
  board.phaseTimer = setTimeout(() => {
    if (!room.board || room.board !== board || board.phase !== 'clues') return;
    const clue = botTurn ? pickOne(['mmm…', 'creo que sí', 'nada sospechoso', 'por aquí huele raro', 'yo diría que no']) : '…';
    impostorClue(room, current, clue, true);
  }, delay);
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
    scheduleImpostorBotVotes(room, board);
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

function scheduleImpostorBotVotes(room, board) {
  if (!board || board.game !== 'impostor' || board.phase !== 'voting') return;
  addBoardTimer(board, () => {
    if (!room.board || room.board !== board || board.phase !== 'voting') return;
    for (const p of board.players.values()) {
      if (p.bot && !board.votes.has(p.id)) {
        const options = [...board.players.keys()].filter((x) => x !== p.id);
        board.votes.set(p.id, pickOne(options));
      }
    }
    if (board.votes.size >= board.players.size) impostorTally(room);
    else broadcastBoard(room);
  }, 2600);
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
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true, matched: !!res.matched, queued: !!res.queued });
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

  socket.on('board:bot', (_payload, ack) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack?.({ ok: false, error: 'No estás en una taberna.' });
    const res = boardPlayWithBot(room, socket.id);
    ack?.(res.error ? { ok: false, error: res.error } : { ok: true });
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
    if (!room) return;
    duelPress(room, socket.id);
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
  const player = room.players.get(playerId);
  if (!player) return;
  removeFromMinigames(room, playerId, reason);
  if (room.duelQueue?.players?.includes(playerId)) {
    room.duelQueue.players = room.duelQueue.players.filter((id) => id !== playerId);
    if (!room.duelQueue.players.length) {
      clearTimeout(room.duelQueue.timer);
      room.duelQueue = null;
    }
  }
  room.players.delete(playerId);
  profileSockets.get(player.profileId)?.delete(playerId);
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
}

// Broadcast de posición a 15 Hz
setInterval(() => {
  for (const room of rooms.values()) broadcastRoom(room);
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

server.listen(PORT, () => {
  console.log(`▶ Taberna Pixel en http://localhost:${PORT}${DEV ? ' (dev)' : ''}`);
});
