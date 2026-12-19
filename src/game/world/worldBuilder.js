import { dist, seeded, hashInt } from '../../core/utils.js';
import { RPG_ZONES, WORLD_GATES } from '../../shared/rpg.js';
import { Save } from '../../core/save.js';

export function buildOpenWorldProps(scene) {
  // 1. Aldea Inicial de Taberna Verde (x: 1120, y: 4680)
  const villageProps = [
    ['rpg/props/tree-0.png', 940, 4520, 3.0], ['rpg/props/tree-1.png', 1320, 4520, 3.0],
    ['rpg/props/tree-2.png', 920, 4860, 2.8], ['rpg/props/tree-3.png', 1340, 4860, 2.8],
    ['rpg/props/crate.png', 1050, 4620, 2.2], ['rpg/props/crate.png', 1190, 4620, 2.2],
    ['rpg/props/sign.png', 1120, 3920, 2.2], ['rpg/props/sign.png', 2780, 4680, 2.2],
    ['rpg/props/sign.png', 1440, 1880, 2.2],
  ];
  for (const [spr, x, y, sc] of villageProps) {
    scene.addProp(spr, x, y, { scale: sc, solidW: 16, solidH: 8 });
  }

  // Carteles interactivos de las 3 Salidas Principales
  const gateSigns = [
    [1120, 3920, 'Salida A → Bosque Encantado', 'Requiere Nivel 2 o derrotar 3 enemigos en Pradera Verde.'],
    [2780, 4680, 'Salida B → Ruinas Antiguas', 'Protegida por el Mecha-Stone Golem en la Fortaleza del Guardián.'],
    [1440, 1880, 'Salida C → Paso de Montaña (Tundra)', 'Necesitas derrotar al NightBorne Warrior para obtener la Llave del Guardián.'],
  ];
  for (const [x, y, title, sub] of gateSigns) {
    scene.baseInteractables.push({
      id: `gate-sign-${x}-${y}`, x, y, radius: 44, priority: 11, icon: '➜',
      label: title, sub, action: () => scene.app.ui.toast(`${title}: ${sub}`, 'info', 4200),
    });
  }

  // 2. Cofres de exploración por las 8 regiones
  const chests = [
    ['pradera', 1, 1210, 4650, true], ['pradera', 1, 680, 5200], ['pradera', 2, 2280, 4420],
    ['bosque', 2, 620, 3300], ['bosque', 2, 1850, 2400], ['bosque', 3, 1180, 1980],
    ['ruinas', 2, 3350, 4950], ['ruinas', 3, 4200, 5300], ['ruinas', 3, 4950, 4100],
    ['tundra', 3, 720, 1350], ['tundra', 3, 2150, 880], ['tundra', 4, 1360, 280],
    ['abismo', 4, 2900, 1520], ['abismo', 4, 4150, 420],
    ['cienaga', 4, 5950, 5100], ['cienaga', 4, 7550, 3400],
    ['volcan', 4, 5120, 1950], ['volcan', 4, 6180, 480],
    ['celestial', 4, 7050, 1650], ['celestial', 4, 7420, 280],
  ];
  for (const [z, tier, x, y, camp] of chests) {
    scene.addChest({ id: `ow-chest-${z}-${x}-${y}`, x, y, tier, world: true, respawn: camp ? 60 : 240 });
  }

  // 3. Vegetación, rocas, columnas y cristales distribuidos por región (sin bloquear caminos ni agua)
  for (const zone of RPG_ZONES) {
    const rnd = seeded(hashInt(7700 + zone.zone * 97));
    const { rect } = zone;
    const count = 95;
    for (let i = 0; i < count; i++) {
      const x = rect.x + 80 + rnd() * (rect.w - 160);
      const y = rect.y + 80 + rnd() * (rect.h - 160);
      if (scene.chunkCache?.isRoad(x, y) || scene.chunkCache?.isWater(x, y)) continue;
      if (scene.nearBossArena(x, y, 170) || dist(x, y, zone.spawn.x, zone.spawn.y) < 160) continue;
      if (zone.id === 'pradera') scene.addProp(`rpg/props/tree-${i % 4}.png`, x, y, { scale: 2.8, solidW: 16, solidH: 8 });
      else if (zone.id === 'bosque') scene.addProp(i % 4 === 0 ? 'rpg/props/rock-1.png' : `rpg/props/dead-tree-${i % 2}.png`, x, y, { scale: 2.8, tint: '140,95,40', tintAlpha: 0.22, solidW: 16, solidH: 8 });
      else if (zone.id === 'ruinas') scene.addProp(i % 3 === 0 ? 'rpg/props/column.png' : `rpg/props/tombstone-${i % 3}.png`, x, y, { scale: 2.3, solidW: 15, solidH: 8 });
      else if (zone.id === 'tundra') scene.addProp(i % 4 === 0 ? 'props/new/crystal-blue.png' : `rpg/props/winter-tree-${i % 4}.png`, x, y, { scale: 2.8, solidW: 16, solidH: 8 });
      else if (zone.id === 'abismo') scene.addProp(i % 2 === 0 ? 'rpg/props/column-wall.png' : 'props/new/crystal-purple.png', x, y, { scale: 2.4, solidW: 15, solidH: 8 });
      else if (zone.id === 'cienaga') scene.addProp(`rpg/props/dead-tree-${i % 2}.png`, x, y, { scale: 2.7, tint: '50,110,55', tintAlpha: 0.3, solidW: 16, solidH: 8 });
      else if (zone.id === 'volcan') scene.addProp(`rpg/props/rock-${i % 4}.png`, x, y, { scale: 2.6, tint: '190,55,30', tintAlpha: 0.35, solidW: 16, solidH: 8 });
      else scene.addProp('rpg/props/column.png', x, y, { scale: 2.5, tint: '255,235,175', tintAlpha: 0.3, solidW: 15, solidH: 8 });
    }
  }

  // 4. Portones de progresión entre regiones
  scene.gateSolids = [];
  for (const gate of WORLD_GATES) {
    const solid = { x: gate.x - gate.w / 2, y: gate.y - gate.h / 2, w: gate.w, h: gate.h, gateId: gate.id };
    scene.solids.push(solid);
    scene.gateSolids.push({ gate, solid });
    scene.objects.push({
      x: gate.x, y: gate.y, sortY: gate.y,
      draw: (ctx) => {
        if (gate.check(Save.rpg())) return;
        ctx.save();
        ctx.fillStyle = '#3b2820';
        ctx.fillRect(Math.round(gate.x - gate.w / 2), Math.round(gate.y - gate.h / 2), gate.w, gate.h);
        ctx.strokeStyle = '#d6a34a';
        ctx.lineWidth = 2;
        ctx.strokeRect(Math.round(gate.x - gate.w / 2 + 1), Math.round(gate.y - gate.h / 2 + 1), gate.w - 2, gate.h - 2);
        ctx.fillStyle = '#ffd45e';
        ctx.font = '8px "Jersey 10", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('BLOQUEADO', Math.round(gate.x), Math.round(gate.y + 3));
        ctx.restore();
      },
    });
  }
}

export function syncWorldGates(scene) {
  if (!scene.gateSolids) return;
  const rpg = Save.rpg();
  for (const entry of scene.gateSolids) {
    const unlocked = entry.gate.check(rpg);
    const idx = scene.solids.indexOf(entry.solid);
    if (unlocked && idx >= 0) {
      scene.solids.splice(idx, 1);
      scene.app.ui.toast(`¡Ruta desbloqueada: ${entry.gate.name}!`, 'good', 4200);
    } else if (!unlocked && dist(scene.player.x, scene.player.y, entry.gate.x, entry.gate.y) < Math.max(entry.gate.w, entry.gate.h) * 0.65) {
      if ((scene._lastGateWarn || 0) < scene.time - 3) {
        scene._lastGateWarn = scene.time;
        scene.app.ui.toast(entry.gate.reqText, 'warn', 4200);
      }
    }
  }
}
