import { openPotionMarket } from "./potionShop.js";
import { useBlacksmithForge, buildDungeonPuzzles, showBestiarySummary } from "./dungeonsAndForge.js";
import { interactNpcQuest, cycleFastTravel } from "./questTravel.js";
import { dist, seeded, hashInt } from '../../core/utils.js';
import { RPG_ZONES } from '../../shared/rpg.js';
import { Save } from '../../core/save.js';
import { sampleContinent } from './continentMap.js';

export const CONTINENT_GATES = [
  { id: 'gate_bosque', name: 'Salida 1 · Bosque Encantado', x: 1520, y: 3820, w: 140, h: 40, reqText: 'Salida 1 Bloqueada: Sube a Nivel 2 o derrota 3 enemigos en Pradera.', check: r => (r?.level || 1) >= 2 || (r?.stats?.kills || 0) >= 3 },
  { id: 'gate_ruinas', name: 'Salida 2 · Ruinas Antiguas', x: 2680, y: 4660, w: 40, h: 140, reqText: 'Salida 2 Bloqueada: Derrota al Mecha-Stone Golem en la Fortaleza.', check: r => !!r?.trophies?.golem },
  { id: 'gate_tundra', name: 'Salida 3 · Paso de Montaña', x: 1580, y: 1850, w: 140, h: 40, reqText: 'Salida 3 Bloqueada: Necesitas la Llave del Guardián (vence al NightBorne).', check: r => !!r?.trophies?.nightborne || !!r?.keys?.guardianKey },
  { id: 'gate_abismo', name: 'Umbral del Abismo', x: 2650, y: 1400, w: 40, h: 140, reqText: 'Derrota al Frost Guardian en la Tundra Helada.', check: r => !!r?.trophies?.frost },
  { id: 'gate_cienaga', name: 'Puente de la Ciénaga', x: 5480, y: 4550, w: 40, h: 140, reqText: 'Derrota al Necromancer en las Ruinas Antiguas.', check: r => !!r?.trophies?.necromancer },
  { id: 'gate_volcan', name: 'Desfiladero del Volcán', x: 4680, y: 1420, w: 40, h: 140, reqText: 'Derrota al Bringer of Death en el Abismo.', check: r => !!r?.trophies?.bringer },
  { id: 'gate_celestial', name: 'Escalera Celestial', x: 7050, y: 2650, w: 140, h: 40, reqText: 'Derrota a la Bruja del Lodo y al Señor del Magma.', check: r => !!r?.trophies?.bogWitch && !!r?.trophies?.magmaLord },
];

export const WORLD_LANDMARKS = [
  { id: 'capital', name: 'Capital Taberna Verde', x: 1480, y: 4720, kind: 'city' },
  { id: 'elf_village', name: 'Aldea Élfica', x: 1550, y: 3100, kind: 'village' },
  { id: 'ancient_temple', name: 'Templo Antiguo', x: 4120, y: 4650, kind: 'dungeon' },
  { id: 'frost_citadel', name: 'Castillo Escarcha', x: 1520, y: 680, kind: 'city' },
  { id: 'abyss_fort', name: 'Ciudadela Oscura', x: 3850, y: 1480, kind: 'dungeon' },
  { id: 'swamp_huts', name: 'Aldea Pantano', x: 6450, y: 4480, kind: 'village' },
  { id: 'volcano_forge', name: 'Fortaleza Infernal', x: 5550, y: 1280, kind: 'dungeon' },
  { id: 'celestial_palace', name: 'Palacio Celestial', x: 7280, y: 920, kind: 'city' },
];

export function buildOpenWorldProps(scene) {
  scene.mapDecor.push({ sortY: -9990, draw: ctx => {
    ctx.save(); ctx.fillStyle = '#9c8f7a'; ctx.fillRect(1340, 4580, 280, 260);
    ctx.strokeStyle = '#5c5244'; ctx.lineWidth = 3; ctx.strokeRect(1340, 4580, 280, 260);
    for (let gy = 4920; gy <= 5040; gy += 24) {
      ctx.fillStyle = '#5c3b24'; ctx.fillRect(1280, gy, 140, 14);
      ctx.fillStyle = '#d6a34a'; for (let gx = 1286; gx < 1414; gx += 12) ctx.fillRect(gx, gy + 2, 6, 8);
    }
    ctx.restore();
  }});

  const buildings = [
    [1400, 4610, 76, 44, '#9e3a2b', '#c9b496', 'TABERNA CENTRAL', () => scene.app.ui.openAdventureExit(scene)],
    [1570, 4610, 68, 40, '#4a5568', '#a0aec0', 'HERRERÍA (+FORJA)', () => useBlacksmithForge(scene)],
    [1580, 4790, 64, 38, '#2f6f4e', '#d6c299', 'TIENDA POCIONES', () => openPotionMarket(scene)],
    [1380, 4790, 62, 36, '#7a4b2a', '#cbb58c', 'POSADA', () => scene.healPlayer(999, true)],
  ];
  for (const [bx, by, bw, bh, rc, wc, lbl, act] of buildings) {
    scene.objects.push({ x: bx, y: by, sortY: by, draw: ctx => {
      ctx.save(); ctx.fillStyle = wc; ctx.fillRect(bx - bw / 2, by - bh, bw, bh);
      ctx.fillStyle = rc; ctx.fillRect(bx - bw / 2 - 4, by - bh - 12, bw + 8, 14);
      ctx.fillStyle = '#2b1d16'; ctx.fillRect(bx - 7, by - 16, 14, 16);
      ctx.fillStyle = '#fff8e0'; ctx.font = '8px "Jersey 10", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(lbl, bx, by - bh - 16); ctx.restore();
    }});
    scene.solids.push({ x: bx - bw / 2, y: by - bh + 10, w: bw, h: bh - 10 });
    scene.baseInteractables.push({ id: `b-${bx}-${by}`, x: bx, y: by + 10, radius: 42, priority: 12, icon: '⌂', label: lbl, sub: 'Servicios de la capital.', action: act });
  }

  for (const d of [
    { id: 'd1', name: 'Catacumbas Subterráneas', x: 4120, y: 4580, dx: 4680, dy: 4340 },
    { id: 'd2', name: 'Cueva Glaciar Secreta', x: 1480, y: 1240, dx: 1360, dy: 620 },
    { id: 'd3', name: 'Mina Infernal', x: 5520, y: 1220, dx: 5720, dy: 820 },
  ]) {
    scene.objects.push({ x: d.x, y: d.y, sortY: d.y, draw: ctx => {
      ctx.save(); ctx.fillStyle = '#2b2433'; ctx.fillRect(d.x - 22, d.y - 30, 44, 30);
      ctx.fillStyle = '#0d0a12'; ctx.fillRect(d.x - 12, d.y - 20, 24, 20);
      ctx.strokeStyle = '#ffd45e'; ctx.strokeRect(d.x - 22, d.y - 30, 44, 30); ctx.restore();
    }});
    scene.baseInteractables.push({ id: d.id, x: d.x, y: d.y + 6, radius: 40, priority: 13, icon: '☠', label: d.name, sub: 'Entrar a la mazmorra.', action: () => { scene.player.x = d.dx; scene.player.y = d.dy; scene.snapCamera(); } });
  }

  for (const [z, tier, x, y, camp] of [
    ['pradera', 1, 1480, 4720, true], ['pradera', 2, 2380, 4420], ['bosque', 2, 1550, 3100], ['bosque', 3, 1980, 2650],
    ['ruinas', 3, 4120, 4720], ['tundra', 3, 1520, 740], ['abismo', 4, 3850, 1540], ['cienaga', 4, 6450, 4540],
    ['volcan', 4, 5550, 1340], ['celestial', 4, 7280, 980],
  ]) scene.addChest({ id: `c-${z}-${x}-${y}`, x, y, tier, world: true, respawn: camp ? 60 : 240 });

  for (const zone of RPG_ZONES) {
    const rnd = seeded(hashInt(8800 + zone.zone * 103));
    for (let i = 0; i < 120; i++) {
      const x = 140 + rnd() * 7900, y = 140 + rnd() * 5860, cell = sampleContinent(x, y);
      if (cell.zone.id !== zone.id || cell.onRoad || cell.isWater || cell.isCliff || cell.elevation < 0.29) continue;
      if (scene.nearBossArena(x, y, 160) || dist(x, y, 1480, 4720) < 260) continue;
      const spr = zone.id === 'pradera' ? `rpg/props/tree-${i % 4}.png` : zone.id === 'bosque' ? `rpg/props/dead-tree-${i % 2}.png` : zone.id === 'ruinas' ? 'rpg/props/column.png' : zone.id === 'tundra' ? `rpg/props/winter-tree-${i % 4}.png` : zone.id === 'volcan' ? `rpg/props/rock-${i % 4}.png` : 'props/new/crystal-purple.png';
      scene.addProp(spr, x, y, { scale: 2.7, solidW: 16, solidH: 8 });
    }
  }

  
  // NPCs interactivos en la Capital Taberna Verde
  const npcs = [
    { id: 'npc-innkeeper', name: 'Tabernero Rufián', x: 1435, y: 4635, color: '#e2a45a', msg: '¡Bienvenido a Taberna Verde! Explora las 3 salidas y trae trofeos de jefes.' },
    { id: 'npc-smith', name: 'Herrero Balin', x: 1545, y: 4635, color: '#8ea4b8', msg: 'Recoge hierro, oro y esencia en tus viajes para reforjar tu equipo.' },
    { id: 'npc-captain', name: 'Capitán de la Guardia', x: 1510, y: 4480, color: '#66e88a', msg: 'Salida 1 (Norte): Bosque Encantado. Salida 2 (Este): Fortaleza del Gólem. Salida 3: Paso Nevado.' },
  ];
  for (const npc of npcs) {
    scene.objects.push({ x: npc.x, y: npc.y, sortY: npc.y, draw: ctx => {
      ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(npc.x, npc.y + 2, 7, 3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = npc.color; ctx.fillRect(npc.x - 5, npc.y - 16, 10, 14);
      ctx.fillStyle = '#f2ccb2'; ctx.fillRect(npc.x - 4, npc.y - 23, 8, 7);
      ctx.fillStyle = '#fff8e0'; ctx.font = '7px "Jersey 10", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(npc.name, npc.x, npc.y - 27); ctx.restore();
    }});
    scene.solids.push({ x: npc.x - 5, y: npc.y - 6, w: 10, h: 6 });
    scene.baseInteractables.push({ id: npc.id, x: npc.x, y: npc.y + 4, radius: 36, priority: 14, icon: '💬', label: `Hablar con ${npc.name}`, sub: npc.msg, action: () => interactNpcQuest(scene, npc) });
  }

  for (const lm of WORLD_LANDMARKS) {
    scene.baseInteractables.push({
      id: "ft-" + lm.id, x: lm.x + 28, y: lm.y + 18, radius: 38, priority: 11, icon: "✦",
      label: "Piedra de Viaje Rápido", sub: "Teletranspórtate entre ciudades descubiertas.",
      action: () => cycleFastTravel(scene),
    });
  }
  buildDungeonPuzzles(scene);
  scene.baseInteractables.push({
    id: "bestiary-stand", x: 1480, y: 4635, radius: 36, priority: 13, icon: "📖",
    label: "Atril del Bestiario", sub: "Consulta tu progreso de caza y jefes derrotados.",
    action: () => showBestiarySummary(scene),
  });
  scene.gateSolids = [];
  for (const gate of CONTINENT_GATES) {
    const solid = { x: gate.x - gate.w / 2, y: gate.y - gate.h / 2, w: gate.w, h: gate.h };
    scene.solids.push(solid);
    scene.gateSolids.push({ gate, solid });
    scene.objects.push({ x: gate.x, y: gate.y, sortY: gate.y, draw: ctx => {
      if (gate.check(Save.rpg())) return;
      ctx.save(); ctx.fillStyle = '#3b2418'; ctx.fillRect(gate.x - gate.w / 2, gate.y - gate.h / 2, gate.w, gate.h);
      ctx.strokeStyle = '#ffd45e'; ctx.strokeRect(gate.x - gate.w / 2, gate.y - gate.h / 2, gate.w, gate.h);
      ctx.fillStyle = '#ffd45e'; ctx.font = '8px "Jersey 10", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('BLOQUEADO', gate.x, gate.y + 3); ctx.restore();
    }});
  }
}

export function syncWorldGates(scene) {
  if (!scene.gateSolids) return;
  const rpg = Save.rpg();
  for (const entry of scene.gateSolids) {
    const unlocked = entry.gate.check(rpg);
    const idx = scene.solids.indexOf(entry.solid);
    if (unlocked && idx >= 0) { scene.solids.splice(idx, 1); scene.app.ui.toast('¡Ruta desbloqueada: ' + entry.gate.name + '!', 'good'); }
    else if (!unlocked && dist(scene.player.x, scene.player.y, entry.gate.x, entry.gate.y) < 90 && (scene._gw || 0) < scene.time - 3) {
      scene._gw = scene.time; scene.app.ui.toast(entry.gate.reqText, 'warn', 4200);
    }
  }
}
