import { Save } from '../../core/save.js';
import { RPG_ENEMIES, RPG_BOSSES } from '../../shared/rpg.js';

export function useBlacksmithForge(scene) {
  // Alterna reforja entre Arma y Armadura o abre equipo si ambas están al máximo (+5)
  const rpg = Save.rpg();
  const wLvl = rpg.forge?.weapon || 0;
  const aLvl = rpg.forge?.armor || 0;
  const targetSlot = wLvl <= aLvl && wLvl < 5 ? 'weapon' : aLvl < 5 ? 'armor' : null;

  if (!targetSlot) {
    scene.app.ui.toast('¡Tu Arma y Armadura ya están reforjadas al máximo (+5)!', 'good');
    scene.app.ui.openEquipment(scene);
    return;
  }

  const res = Save.forgeGear(targetSlot);
  if (res.ok) {
    scene.recalcStats(true);
    const label = targetSlot === 'weapon' ? 'Arma' : 'Armadura';
    scene.app.ui.toast(`¡Forja exitosa! ${label} subida a +${res.level} (-${res.cost.amount} ${res.cost.material}, -${res.cost.coins} oro).`, 'good', 4800);
  } else {
    scene.app.ui.toast(`Herrería (${targetSlot === 'weapon' ? 'Arma' : 'Armadura'}): ${res.error} Abriendo equipo...`, 'warn', 4200);
    scene.app.ui.openEquipment(scene);
  }
}

export function buildDungeonPuzzles(scene) {
  // 3 Cámaras de Mazmorra con Palanca + Reja + Cofre Legendario
  const puzzles = [
    { id: 'puz_ruinas', lx: 4580, ly: 4420, gx: 4680, gy: 4420, chestX: 4740, chestY: 4420, tier: 4 },
    { id: 'puz_tundra', lx: 1260, ly: 700, gx: 1360, gy: 700, chestX: 1420, chestY: 700, tier: 4 },
    { id: 'puz_volcan', lx: 5620, ly: 900, gx: 5720, gy: 900, chestX: 5780, chestY: 900, tier: 4 },
  ];

  for (const p of puzzles) {
    const state = { pulled: false };
    const gateSolid = { x: p.gx - 12, y: p.gy - 28, w: 24, h: 56 };
    scene.solids.push(gateSolid);

    // Reja visual
    scene.objects.push({
      x: p.gx, y: p.gy, sortY: p.gy,
      draw: (ctx) => {
        if (state.pulled) return;
        ctx.save();
        ctx.fillStyle = '#3a3545';
        ctx.fillRect(p.gx - 10, p.gy - 26, 20, 52);
        ctx.strokeStyle = '#ffd45e';
        ctx.strokeRect(p.gx - 10, p.gy - 26, 20, 52);
        ctx.restore();
      },
    });

    // Palanca interactiva
    scene.objects.push({
      x: p.lx, y: p.ly, sortY: p.ly,
      draw: (ctx) => {
        ctx.save();
        ctx.fillStyle = '#5c3b24'; ctx.fillRect(p.lx - 8, p.ly - 6, 16, 8);
        ctx.strokeStyle = state.pulled ? '#66e88a' : '#ff5a5a';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(p.lx, p.ly - 4);
        ctx.lineTo(p.lx + (state.pulled ? 8 : -8), p.ly - 18); ctx.stroke();
        ctx.restore();
      },
    });

    scene.baseInteractables.push({
      id: p.id, x: p.lx, y: p.ly, radius: 36, priority: 14, icon: '⚙',
      label: 'Accionar Palanca Antigua', sub: 'Abre la reja de la cámara del tesoro.',
      action: () => {
        if (state.pulled) { scene.app.ui.toast('La palanca ya está activada.', 'info'); return; }
        state.pulled = true;
        const idx = scene.solids.indexOf(gateSolid);
        if (idx >= 0) scene.solids.splice(idx, 1);
        scene.app.ui.toast('¡Mecanismo activado! Se ha abierto la reja de la cámara secreta.', 'good', 4500);
      },
    });

    scene.addChest({ id: `legend-${p.id}`, x: p.chestX, y: p.chestY, tier: p.tier, world: true, respawn: 300 });
  }
}

export function showBestiarySummary(scene) {
  const rpg = Save.rpg();
  const totalEnemies = Object.keys(RPG_ENEMIES).length;
  const totalBosses = Object.keys(RPG_BOSSES).length;
  const defeatedBosses = Object.keys(rpg.trophies || {}).filter((k) => rpg.trophies[k]).length;
  const kills = rpg.stats?.kills || 0;
  scene.app.ui.toast(`📖 Bestiario: ${kills} monstruos cazados (${totalEnemies} especies) · Jefes derrotados: ${defeatedBosses}/${totalBosses}`, 'info', 5500);
}
