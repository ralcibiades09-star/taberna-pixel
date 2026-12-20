import { clamp, hashInt, petXpNeeded } from './utils.js';
import { PROFILE_ID_PREFIX, PROFILE_ID_ALPHABET, BUFF_DEFS } from '../shared/social.js';
import { DEFAULT_RPG, RPG_GEAR, RPG_MAX_LEVEL, RPG_INVENTORY_SIZE, RPG_HOTBAR_SLOTS, xpNeeded, playerStats, forgeCost, gearValue } from '../shared/rpg.js';

const KEY = 'taberna-pixel-save-v1';

export const UPGRADE_BASE = {
  garden: { price: 81, max: 4 },
  forage: { price: 90, max: 3 },
  boots: { price: 108, max: 3 },
  lucky: { price: 126, max: 3 },
  room: { price: 144, max: 3 },
  chest: { price: 117, max: 3 },
};

const STARTER_INVENTORY = {
  'rug-long': 1,
  'plant-tall': 1,
  chair: 1,
};

export const MISSION_POOL = [
  {
    id: 'harvest', name: 'Cosecha del día', desc: 'Recoge 3 cultivos de tu huerto.',
    goal: 3, reward: 30, icon: 'objects/crops/wheat-item.png', tag: 'Huerto',
  },
  {
    id: 'pet', name: 'Mimos para la mascota', desc: 'Acaricia a tu mascota 3 veces.',
    goal: 3, reward: 25, icon: 'objects/biome/heart.png', tag: 'Cariño',
  },
  {
    id: 'feed', name: 'Hora de comer', desc: 'Dale de comer o de beber 2 veces.',
    goal: 2, reward: 35, icon: 'props/food/food-steak.png', tag: 'Cocina',
  },
  {
    id: 'play', name: 'Una partida más', desc: 'Juega 1 minijuego en la taberna.',
    goal: 1, reward: 40, icon: 'props/table-cards.png', tag: 'Taberna',
  },
  {
    id: 'win', name: 'Campeón de la taberna', desc: 'Gana 1 partida o carrera.',
    goal: 1, reward: 60, icon: 'props/coin.png', tag: 'Gloria',
  },
  {
    id: 'chat', name: 'Vida social', desc: 'Saluda a la sala con un mensaje.',
    goal: 1, reward: 15, icon: 'props/signpost.png', tag: 'Taberna',
  },
  {
    id: 'chest', name: 'Cofre del día', desc: 'Abre el cofre de la isla.',
    goal: 1, reward: 30, icon: 'objects/chest-closed.png', tag: 'Tesoro',
  },
  {
    id: 'greet', name: 'Buenos vecinos', desc: 'Saluda a un animalito del bosque.',
    goal: 1, reward: 20, icon: 'critters/portrait-fox.png', tag: 'Isla',
  },
  {
    id: 'clean', name: 'Barrido del día', desc: 'Limpia 4 hojas, jarras o manchas.',
    goal: 4, reward: 35, icon: 'objects/biome/leaf-sprig.png', tag: 'Limpieza',
  },
];

const MISSION_BY_ID = new Map(MISSION_POOL.map((m) => [m.id, m]));

function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function pickDailyMissions(key) {
  const pool = [...MISSION_POOL];
  let seed = hashInt(Number(key.replace(/-/g, '')) || 1);
  for (let i = pool.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 3).map((m) => ({ id: m.id, progress: 0, claimed: false }));
}

function freshMissions() {
  return { date: dayKey(), list: pickDailyMissions(dayKey()) };
}

function gearUid() {
  return `gear-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeHotbar(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return Array.from({ length: RPG_HOTBAR_SLOTS }, (_, i) => {
    const entry = list[i];
    if (typeof entry !== 'string' || !entry) return null;
    if (entry === 'potion' || entry.startsWith('food:')) return entry;
    return null;
  });
}

function freshData() {
  return {
    v: 1,
    profile: null,
    profileId: null,
    coins: 90,
    pet: { xp: 0, level: 1, lastPetAt: 0, lastFeedAt: 0 },
    clean: { xp: 0, level: 1, total: 0 },
    upgrades: { garden: 0, forage: 0, boots: 0, lucky: 0, room: 0, chest: 0 },
    inventory: { ...STARTER_INVENTORY },
    placed: { island: [], cabin: [] },
    plots: null,
    chestReadyAt: 0,
    stats: { harvests: 0, races: 0, duels: 0, wins: 0, petLevels: 0, litter: 0, boardGames: 0, games: 0 },
    missions: freshMissions(),
    buff: null,
    rpg: JSON.parse(JSON.stringify(DEFAULT_RPG)),
    lastRoom: null,
    muted: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function migrate(raw) {
  const base = freshData();
  if (!raw || typeof raw !== 'object') return base;
  const data = {
    ...base,
    ...raw,
    pet: { ...base.pet, ...(raw.pet || {}) },
    clean: { ...base.clean, ...(raw.clean || {}) },
    upgrades: { ...base.upgrades, ...(raw.upgrades || {}) },
    inventory: { ...base.inventory, ...(raw.inventory || {}) },
    placed: {
      island: Array.isArray(raw.placed?.island) ? raw.placed.island : [],
      cabin: Array.isArray(raw.placed?.cabin) ? raw.placed.cabin : [],
    },
    stats: { ...base.stats, ...(raw.stats || {}) },
    buff: raw.buff && typeof raw.buff === 'object' ? raw.buff : null,
    rpg: {
      ...base.rpg,
      ...(raw.rpg && typeof raw.rpg === 'object' ? raw.rpg : {}),
      materials: { ...base.rpg.materials, ...(raw.rpg?.materials || {}) },
      gear: { ...base.rpg.gear, ...(raw.rpg?.gear || {}) },
      forge: { ...base.rpg.forge, ...(raw.rpg?.forge || {}) },
      trophies: { ...base.rpg.trophies, ...(raw.rpg?.trophies || {}) },
      keys: { ...(raw.rpg?.keys || {}) },
      exploredChunks: Array.isArray(raw.rpg?.exploredChunks) ? raw.rpg.exploredChunks : [],
      quests: { ...(raw.rpg?.quests || {}) },
      discoveredShrines: Array.isArray(raw.rpg?.discoveredShrines) ? raw.rpg.discoveredShrines : ["capital"],
      stats: { ...base.rpg.stats, ...(raw.rpg?.stats || {}) },
      bag: Array.isArray(raw.rpg?.bag) ? raw.rpg.bag.filter((it) => it && RPG_GEAR[it.id]).slice(0, RPG_INVENTORY_SIZE) : [],
      hotbar: normalizeHotbar(raw.rpg?.hotbar),
    },
    missions: raw.missions && typeof raw.missions === 'object'
      ? { date: raw.missions.date || null, list: Array.isArray(raw.missions.list) ? raw.missions.list : [] }
      : base.missions,
  };
  if (!data.profile || !data.profile.char || !data.profile.pet) data.profile = null;
  if (data.profile) {
    data.profile.bio = String(data.profile.bio || '').slice(0, 90);
    data.profile.title = String(data.profile.title || 'Habitual de la taberna').slice(0, 28);
  }
  return data;
}

class SaveStore {
  constructor() {
    this.data = freshData();
    this.listeners = new Set();
  }

  load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) this.data = migrate(JSON.parse(raw));
    } catch (err) {
      console.warn('No pude leer la partida guardada:', err);
      this.data = freshData();
    }
    return this.data;
  }

  persist() {
    this.data.updatedAt = Date.now();
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch (err) {
      console.warn('No pude guardar la partida:', err);
    }
    this.listeners.forEach((fn) => fn(this.data));
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  hasProfile() {
    return !!(this.data.profile && this.data.profile.name);
  }

  setProfile(profile) {
    this.data.profile = {
      name: String(profile.name || 'Tabernero').slice(0, 18),
      char: profile.char || 'sprout',
      pet: profile.pet || 'cat-orange-0',
      bio: String(profile.bio || '').slice(0, 90),
      title: String(profile.title || 'Habitual de la taberna').slice(0, 28),
    };
    this.ensureProfileId();
    this.persist();
  }

  ensureProfileId() {
    if (this.data.profileId && /^#TP-[A-Z0-9]{4}$/.test(this.data.profileId)) return this.data.profileId;
    let body = '';
    for (let i = 0; i < 4; i++) body += PROFILE_ID_ALPHABET[Math.floor(Math.random() * PROFILE_ID_ALPHABET.length)];
    this.data.profileId = `${PROFILE_ID_PREFIX}${body}`;
    this.persist();
    return this.data.profileId;
  }

  profileId() {
    return this.ensureProfileId();
  }

  gamesPlayed() {
    return (this.data.stats.games || 0) + (this.data.stats.races || 0) + (this.data.stats.duels || 0) + (this.data.stats.boardGames || 0);
  }

  /** Instantánea que viaja al servidor para perfiles, ranking y amigos. */
  profileSnapshot() {
    const p = this.data.profile || {};
    return {
      id: this.ensureProfileId(),
      name: p.name || 'Tabernero',
      char: p.char || 'sprout',
      pet: p.pet || 'cat-orange-0',
      bio: p.bio || '',
      title: p.title || 'Habitual de la taberna',
      petLevel: this.petLevel(),
      coins: this.data.coins,
      wins: this.data.stats.wins || 0,
      games: this.gamesPlayed(),
    };
  }

  /* Buffs de comida -------------------------------------------------- */
  setBuff(id, until, source = '') {
    const def = BUFF_DEFS[id];
    if (!def) return null;
    this.data.buff = { id, until: until || Date.now() + def.duration * 1000, source };
    this.persist();
    return this.data.buff;
  }

  activeBuff(at = Date.now()) {
    const b = this.data.buff;
    if (!b || !BUFF_DEFS[b.id]) return null;
    if (b.until <= at) return null;
    return b;
  }

  buffLabel(at = Date.now()) {
    const b = this.activeBuff(at);
    if (!b) return '';
    return BUFF_DEFS[b.id]?.label || '';
  }

  buffMult() {
    const def = BUFF_DEFS[this.activeBuff()?.id];
    return def?.speed || 1;
  }

  buffScale() {
    const def = BUFF_DEFS[this.activeBuff()?.id];
    return def?.scale || 1;
  }

  buffCoinMult() {
    const def = BUFF_DEFS[this.activeBuff()?.id];
    return def?.coinMult || 1;
  }

  clearBuff() {
    if (!this.data.buff) return;
    this.data.buff = null;
    this.persist();
  }

  initializeWorld() {
    if (!this.data.plots) {
      const t = Date.now();
      this.data.plots = [
        { kind: 'tomato', plantedAt: t - 40000 },
        { kind: 'wheat', plantedAt: t - 28000 },
        { kind: 'wheat', plantedAt: t - 6000 },
        null,
        null, null, null, null,
      ];
    }
    this.persist();
  }

  /* Monedas --------------------------------------------------------- */
  addCoins(n) {
    this.data.coins = Math.max(0, Math.floor(this.data.coins + n));
    this.persist();
    return this.data.coins;
  }

  spend(n) {
    if (this.data.coins < n) return false;
    this.data.coins -= n;
    this.persist();
    return true;
  }

  /* Mascota --------------------------------------------------------- */
  petLevel() {
    return this.data.pet.level;
  }

  petXp() {
    return this.data.pet.xp;
  }

  petXpNeeded() {
    return petXpNeeded(this.data.pet.level);
  }

  forageMult() {
    return 1 + 0.25 * (this.data.upgrades.forage || 0);
  }

  addPetXp(amount, source = '') {
    const mult = source === 'pet' || source === 'feed' ? this.forageMult() : 1;
    const gained = Math.max(1, Math.round(amount * mult));
    this.data.pet.xp += gained;
    let levelUps = 0;
    while (this.data.pet.level < 30 && this.data.pet.xp >= petXpNeeded(this.data.pet.level)) {
      this.data.pet.xp -= petXpNeeded(this.data.pet.level);
      this.data.pet.level++;
      levelUps++;
    }
    if (this.data.pet.level >= 30) this.data.pet.xp = Math.min(this.data.pet.xp, petXpNeeded(30) - 1);
    if (levelUps) this.data.stats.petLevels += levelUps;
    this.persist();
    return { gained, levelUps, level: this.data.pet.level };
  }

  canPet(cooldown = 1300) {
    return Date.now() - (this.data.pet.lastPetAt || 0) >= cooldown;
  }

  markPet() {
    this.data.pet.lastPetAt = Date.now();
    this.persist();
  }

  petSpeedBonus() {
    return 1 + Math.min(0.22, (this.data.pet.level - 1) * 0.018);
  }

  /* Limpieza -------------------------------------------------------- */
  cleanLevel() {
    return this.data.clean?.level || 1;
  }

  cleanXp() {
    return this.data.clean?.xp || 0;
  }

  cleanXpNeeded(level = this.cleanLevel()) {
    return 26 + (level - 1) * 18;
  }

  cleanProgress() {
    return clamp(this.cleanXp() / this.cleanXpNeeded(), 0, 1);
  }

  addCleanXp(amount) {
    const gained = Math.max(1, Math.round(amount * (1 + 0.06 * (this.cleanLevel() - 1))));
    const clean = this.data.clean || (this.data.clean = { xp: 0, level: 1, total: 0 });
    clean.xp = (clean.xp || 0) + gained;
    clean.total = (clean.total || 0) + gained;
    let levelUps = 0;
    while (clean.level < 20 && clean.xp >= this.cleanXpNeeded(clean.level)) {
      clean.xp -= this.cleanXpNeeded(clean.level);
      clean.level++;
      levelUps++;
    }
    this.persist();
    return { gained, levelUps, level: clean.level };
  }

  /* Mejoras --------------------------------------------------------- */
  upgradeLevel(id) {
    return this.data.upgrades[id] || 0;
  }

  upgradeMax(id) {
    return UPGRADE_BASE[id]?.max || 0;
  }

  upgradeCost(id) {
    const base = UPGRADE_BASE[id]?.price || 50;
    const lvl = this.upgradeLevel(id);
    return Math.round(base * (1 + lvl * 0.85));
  }

  buyUpgrade(id) {
    const max = this.upgradeMax(id);
    if (this.upgradeLevel(id) >= max) return { ok: false, error: 'Ya está al máximo.' };
    const cost = this.upgradeCost(id);
    if (!this.spend(cost)) return { ok: false, error: 'No tienes suficientes monedas.' };
    this.data.upgrades[id] = this.upgradeLevel(id) + 1;
    this.persist();
    return { ok: true, cost, level: this.data.upgrades[id] };
  }

  speedMult() {
    return 1 + 0.08 * (this.data.upgrades.boots || 0);
  }

  harvestMult() {
    return 1 + 0.2 * (this.data.upgrades.lucky || 0);
  }

  plotCount() {
    return 4 + (this.data.upgrades.garden || 0);
  }

  furnitureCap() {
    return 6 + 6 * (this.data.upgrades.room || 0);
  }

  chestReward() {
    return 25 + 15 * (this.data.upgrades.chest || 0);
  }

  chestReady() {
    return Date.now() >= (this.data.chestReadyAt || 0);
  }

  claimChest() {
    if (!this.chestReady()) return 0;
    const r = Math.round(this.chestReward() * this.buffCoinMult());
    this.data.chestReadyAt = Date.now() + 90000;
    this.data.coins += r;
    this.missionProgress('chest');
    this.persist();
    return r;
  }

  chestRemaining() {
    return Math.max(0, (this.data.chestReadyAt || 0) - Date.now());
  }

  /* Inventario y muebles ------------------------------------------- */
  itemCount(id) {
    return this.data.inventory[id] || 0;
  }

  addItem(id, qty = 1) {
    this.data.inventory[id] = (this.data.inventory[id] || 0) + qty;
    this.persist();
  }

  takeItem(id, qty = 1) {
    if (this.itemCount(id) < qty) return false;
    this.data.inventory[id] -= qty;
    if (this.data.inventory[id] <= 0) delete this.data.inventory[id];
    this.persist();
    return true;
  }

  placed(zone) {
    return this.data.placed[zone] || [];
  }

  placedCount(zone) {
    return this.placed(zone).length;
  }

  placeFurniture(zone, itemId, x, y) {
    if (this.itemCount(itemId) <= 0) return { ok: false, error: 'No tienes ese mueble.' };
    if (this.placedCount(zone) >= this.furnitureCap()) return { ok: false, error: 'Tu sala está llena. Mejora «Sala ampliada».' };
    if (!this.takeItem(itemId)) return { ok: false, error: 'No tienes ese mueble.' };
    const item = { uid: `${itemId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, itemId, x: Math.round(x), y: Math.round(y) };
    this.data.placed[zone].push(item);
    this.persist();
    return { ok: true, item };
  }

  pickupFurniture(zone, uid) {
    const arr = this.data.placed[zone];
    const i = arr.findIndex((p) => p.uid === uid);
    if (i < 0) return null;
    const [item] = arr.splice(i, 1);
    this.addItem(item.itemId, 1);
    this.persist();
    return item;
  }

  /* Parcelas -------------------------------------------------------- */
  ensurePlots() {
    this.initializeWorld();
    const count = this.plotCount();
    if (!Array.isArray(this.data.plots)) this.data.plots = [];
    while (this.data.plots.length < 8) this.data.plots.push(null);
    return this.data.plots.slice(0, count);
  }

  plot(slot) {
    return this.data.plots?.[slot] || null;
  }

  plant(slot, kind = 'wheat') {
    if (slot < 0 || slot >= this.plotCount()) return { ok: false };
    if (this.data.plots[slot]) return { ok: false };
    this.data.plots[slot] = { kind, plantedAt: Date.now() };
    this.persist();
    return { ok: true };
  }

  harvest(slot) {
    const p = this.data.plots?.[slot];
    if (!p) return { ok: false };
    const growth = 22000;
    if (Date.now() - p.plantedAt < growth) return { ok: false, remaining: growth - (Date.now() - p.plantedAt) };
    const base = 1;
    const coins = Math.max(1, Math.round(base * this.harvestMult()));
    this.data.plots[slot] = null;
    this.data.coins += coins;
    this.data.stats.harvests++;
    this.missionProgress('harvest');
    this.persist();
    return { ok: true, coins, kind: p.kind };
  }

  plotProgress(p) {
    if (!p) return 0;
    return clamp((Date.now() - p.plantedAt) / 22000, 0, 1);
  }

  plotReady(p) {
    return !!p && Date.now() - p.plantedAt >= 22000;
  }

  /* Misiones diarias ------------------------------------------------ */
  ensureDailyMissions() {
    const key = dayKey();
    const current = this.data.missions;
    const valid = current
      && current.date === key
      && Array.isArray(current.list)
      && current.list.length === 3
      && current.list.every((m) => MISSION_BY_ID.has(m?.id));
    if (!valid) {
      this.data.missions = { date: key, list: pickDailyMissions(key) };
      this.persist();
    }
    return this.data.missions;
  }

  missionList() {
    const state = this.ensureDailyMissions();
    return state.list.map((entry) => {
      const def = MISSION_BY_ID.get(entry.id);
      const progress = Math.min(def?.goal || 1, Number(entry.progress) || 0);
      return {
        ...def,
        progress,
        goal: def?.goal || 1,
        claimed: !!entry.claimed,
        claimable: !entry.claimed && progress >= (def?.goal || 1),
        percent: Math.min(100, Math.round((progress / (def?.goal || 1)) * 100)),
      };
    });
  }

  missionsClaimableCount() {
    return this.missionList().filter((m) => m.claimable).length;
  }

  missionProgress(id, amount = 1) {
    if (!MISSION_BY_ID.has(id)) return;
    const state = this.ensureDailyMissions();
    const entry = state.list.find((m) => m.id === id);
    if (!entry || entry.claimed) return;
    const def = MISSION_BY_ID.get(id);
    const before = Number(entry.progress) || 0;
    entry.progress = Math.min(def.goal, before + Math.max(0, amount));
    if (entry.progress !== before) this.persist();
  }

  claimMission(id) {
    const state = this.ensureDailyMissions();
    const entry = state.list.find((m) => m.id === id);
    const def = MISSION_BY_ID.get(id);
    if (!entry || !def || entry.claimed) return { ok: false, error: 'Esa misión ya está reclamada.' };
    if ((Number(entry.progress) || 0) < def.goal) return { ok: false, error: 'Aún falta un poco para completarla.' };
    entry.claimed = true;
    this.data.coins += def.reward;
    this.persist();
    return { ok: true, reward: def.reward, mission: def };
  }

  /* RPG ------------------------------------------------------------- */
  rpg() {
    if (!this.data.rpg) this.data.rpg = JSON.parse(JSON.stringify(DEFAULT_RPG));
    const rpg = this.data.rpg;
    rpg.gear = { ...DEFAULT_RPG.gear, ...(rpg.gear || {}) };
    if (!Array.isArray(rpg.bag)) rpg.bag = [];
    rpg.hotbar = normalizeHotbar(rpg.hotbar);
    if (!rpg.materials) rpg.materials = { ...DEFAULT_RPG.materials };
    return rpg;
  }

  rpgLevel() { return Math.max(1, Math.min(RPG_MAX_LEVEL, Number(this.rpg().level) || 1)); }

  rpgXp() { return Math.max(0, Number(this.rpg().xp) || 0); }

  rpgXpNeeded() { return xpNeeded(this.rpgLevel()); }

  setRpgClass(c) { this.data.rpg = this.data.rpg || {}; this.data.rpg.rpgClass = c; this.persist(); }
  setRpgCompanion(c) { this.data.rpg = this.data.rpg || {}; this.data.rpg.companion = c; this.persist(); }
  upgradeTalent(id, max = 10) {
    this.data.rpg = this.data.rpg || {};
    const r = this.data.rpg;
    r.talents = r.talents || {};
    const lvl = Math.max(1, Number(r.level) || 1);
    const spent = Object.values(r.talents).reduce((a, b) => a + (Number(b) || 0), 0);
    if (lvl - spent <= 0 || (r.talents[id] || 0) >= max) return false;
    r.talents[id] = (r.talents[id] || 0) + 1;
    this.persist();
    return true;
  }
  rpgStats() { return playerStats(this.rpg()); }

  addRpgXp(amount) {
    const rpg = this.rpg();
    const gained = Math.max(1, Math.round(amount));
    rpg.xp = (Number(rpg.xp) || 0) + gained;
    let levelUps = 0;
    while (rpg.level < RPG_MAX_LEVEL && rpg.xp >= xpNeeded(rpg.level)) {
      rpg.xp -= xpNeeded(rpg.level);
      rpg.level++;
      levelUps++;
    }
    if (rpg.level >= RPG_MAX_LEVEL) rpg.xp = Math.min(rpg.xp, xpNeeded(RPG_MAX_LEVEL) - 1);
    this.persist();
    return { gained, levelUps, level: rpg.level, xp: rpg.xp };
  }

  addMaterial(id, amount = 1) {
    if (!id || amount <= 0) return;
    const rpg = this.rpg();
    rpg.materials[id] = Math.max(0, (rpg.materials[id] || 0) + amount);
    this.persist();
  }

  materialCount(id) { return this.rpg().materials[id] || 0; }

  addPotion(amount = 1) {
    const rpg = this.rpg();
    rpg.potions = Math.max(0, Math.min(99, (rpg.potions || 0) + amount));
    this.persist();
  }

  usePotion() {
    const rpg = this.rpg();
    if ((rpg.potions || 0) <= 0) return false;
    rpg.potions--;
    this.persist();
    return true;
  }

  addGear(id) {
    const def = RPG_GEAR[id];
    if (!def) return null;
    const rpg = this.rpg();
    const current = rpg.gear[def.type];
    // El primer objeto de cada ranura se equipa directamente. Los demás se
    // guardan en la mochila de 40 huecos para que el jugador decida.
    if (!current) {
      const inBag = rpg.bag.findIndex((it) => it && it.id === id);
      if (inBag >= 0) rpg.bag.splice(inBag, 1);
      rpg.gear[def.type] = id;
      this.persist();
      return { gear: def, equipped: true, slot: def.type };
    }
    if (this.bagUsage() >= RPG_INVENTORY_SIZE) {
      const coins = gearValue(def, 0.5);
      this.data.coins += coins;
      this.persist();
      return { gear: def, equipped: false, sold: true, coins, slot: def.type };
    }
    rpg.bag.push({ uid: gearUid(), id, addedAt: Date.now() });
    this.persist();
    return { gear: def, equipped: false, stored: true, slot: def.type };
  }

  bagGear() {
    return this.rpg().bag.filter((it) => it && RPG_GEAR[it.id]);
  }

  /**
   * Huecos que ocupa la mochila. Cada pieza de equipo, cada stacks distinto de
   * comida, cada material y la poción consumen un hueco, así que el contador
   * del inventario coincide con lo que ve el jugador en la rejilla.
   */
  bagUsage() {
    const rpg = this.rpg();
    const foodIds = new Set();
    const matIds = new Set();
    for (const [id, n] of Object.entries(this.data.inventory || {})) {
      if (n > 0 && String(id).startsWith('food-')) foodIds.add(id);
    }
    for (const [id, n] of Object.entries(rpg.materials || {})) if (n > 0) matIds.add(id);
    const potionSlot = (rpg.potions || 0) > 0 ? 1 : 0;
    return this.bagGear().length + foodIds.size + matIds.size + potionSlot;
  }

  bagCapacity() {
    return RPG_INVENTORY_SIZE;
  }

  equipGear(ref) {
    const rpg = this.rpg();
    let index = rpg.bag.findIndex((it) => it && it.uid === ref);
    if (index < 0) index = rpg.bag.findIndex((it) => it && it.id === ref);
    const direct = index < 0 ? RPG_GEAR[ref] : null;
    if (index < 0 && !direct) {
      return { ok: false, error: 'Ese objeto no está en la mochila.' };
    }
    const item = index >= 0 ? rpg.bag[index] : { uid: gearUid(), id: direct.id, addedAt: Date.now() };
    const def = RPG_GEAR[item.id];
    if (!def) return { ok: false, error: 'Ese objeto no existe.' };
    const previous = rpg.gear[def.type] || null;
    if (index >= 0) {
      // Intercambio en el mismo hueco de la mochila: la pieza anterior vuelve.
      if (previous) rpg.bag[index] = { uid: gearUid(), id: previous, addedAt: Date.now() };
      else rpg.bag.splice(index, 1);
    } else if (previous && this.bagUsage() >= RPG_INVENTORY_SIZE) {
      return { ok: false, error: 'La mochila está llena (40/40).' };
    } else if (previous) {
      rpg.bag.push({ uid: gearUid(), id: previous, addedAt: Date.now() });
    }
    rpg.gear[def.type] = item.id;
    this.persist();
    return { ok: true, gear: def, previous, slot: def.type };
  }

  unequipGear(slot) {
    const rpg = this.rpg();
    const id = rpg.gear[slot];
    if (!id || !RPG_GEAR[id]) return { ok: false, error: 'Esa ranura ya está vacía.' };
    if (this.bagUsage() >= RPG_INVENTORY_SIZE) return { ok: false, error: 'La mochila está llena (40/40).' };
    const def = RPG_GEAR[id];
    rpg.gear[slot] = null;
    rpg.bag.push({ uid: gearUid(), id, addedAt: Date.now() });
    this.persist();
    return { ok: true, gear: def, slot };
  }

  sellBagGear(ref) {
    const rpg = this.rpg();
    let index = rpg.bag.findIndex((it) => it && it.uid === ref);
    if (index < 0) index = rpg.bag.findIndex((it) => it && it.id === ref);
    if (index < 0) return { ok: false, error: 'Ese objeto no está en la mochila.' };
    const [item] = rpg.bag.splice(index, 1);
    const def = RPG_GEAR[item.id];
    const coins = gearValue(def, 0.5);
    this.data.coins += coins;
    this.persist();
    return { ok: true, gear: def, coins };
  }

  sellMaterial(id, amount = 1, coins = 0) {
    const rpg = this.rpg();
    const have = rpg.materials[id] || 0;
    const qty = Math.max(0, Math.min(have, Math.floor(amount)));
    if (!qty) return { ok: false, error: 'No tienes ese material.' };
    rpg.materials[id] = have - qty;
    if (coins > 0) this.data.coins += coins;
    this.persist();
    return { ok: true, qty, coins };
  }

  sellPotion(amount = 1, coins = 0) {
    const rpg = this.rpg();
    const qty = Math.max(0, Math.min(rpg.potions || 0, Math.floor(amount)));
    if (!qty) return { ok: false, error: 'No te quedan pociones.' };
    rpg.potions -= qty;
    if (coins > 0) this.data.coins += coins;
    this.persist();
    return { ok: true, qty, coins };
  }

  sellFood(id, amount = 1, coins = 0) {
    const qty = Math.max(0, Math.min(this.itemCount(id), Math.floor(amount)));
    if (!qty) return { ok: false, error: 'No tienes esa comida.' };
    this.takeItem(id, qty);
    if (coins > 0) this.data.coins += coins;
    this.persist();
    return { ok: true, qty, coins };
  }

  hotbar() {
    return this.rpg().hotbar.slice(0, RPG_HOTBAR_SLOTS);
  }

  assignHotbar(slot, entry) {
    const index = Math.max(0, Math.min(RPG_HOTBAR_SLOTS - 1, Math.floor(slot)));
    const rpg = this.rpg();
    const value = entry || null;
    const clean = value && (value === 'potion' || value.startsWith('food:')) ? value : null;
    if (clean) {
      for (let i = 0; i < rpg.hotbar.length; i++) if (rpg.hotbar[i] === clean) rpg.hotbar[i] = null;
    }
    rpg.hotbar[index] = clean;
    this.persist();
    return rpg.hotbar.slice();
  }

  clearHotbarSlot(slot) {
    return this.assignHotbar(slot, null);
  }

  forgeGear(slot) {
    if (slot !== 'weapon' && slot !== 'armor') return { ok: false, error: 'Solo puedes reforjar armas y armaduras.' };
    const rpg = this.rpg();
    const level = Math.max(0, Math.min(5, Number(rpg.forge[slot]) || 0));
    if (level >= 5) return { ok: false, error: 'Ya está en +5. No da más de sí.' };
    const cost = forgeCost(rpg, slot);
    if (this.materialCount(cost.material) < cost.amount) {
      return { ok: false, error: `Necesitas ${cost.amount} de ${cost.material}.` };
    }
    if (!this.spend(cost.coins)) return { ok: false, error: 'No tienes suficientes monedas.' };
    rpg.materials[cost.material] -= cost.amount;
    rpg.forge[slot] = level + 1;
    this.persist();
    return { ok: true, level: rpg.forge[slot], cost };
  }

  unlockTrophy(bossId) {
    const rpg = this.rpg();
    if (!bossId || rpg.trophies[bossId]) return false;
    rpg.trophies[bossId] = true;
    rpg.stats.bosses = (rpg.stats.bosses || 0) + 1;
    this.persist();
    return true;
  }

  rpgRecordKill() {
    const rpg = this.rpg();
    rpg.stats.kills = (rpg.stats.kills || 0) + 1;
    this.persist();
  }

  rpgRecordChest() {
    const rpg = this.rpg();
    rpg.stats.chests = (rpg.stats.chests || 0) + 1;
    this.persist();
  }

  /* Salas ----------------------------------------------------------- */
  rememberRoom(code) {
    this.data.lastRoom = code || null;
    this.persist();
  }

  /* Ajustes --------------------------------------------------------- */
  toggleMute() {
    this.data.muted = !this.data.muted;
    this.persist();
    return this.data.muted;
  }

  reset() {
    this.data = freshData();
    this.persist();
  }

  addStat(key, n = 1) {
    this.data.stats[key] = (this.data.stats[key] || 0) + n;
    if (key === 'wins') this.missionProgress('win', n);
    if (key === 'races' || key === 'duels' || key === 'boardGames' || key === 'games') {
      this.missionProgress('play', n);
    }
    this.persist();
  }
}

export const Save = new SaveStore();
