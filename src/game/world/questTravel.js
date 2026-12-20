import { RPG_QUESTS, RPG_ZONES } from '../../shared/rpg.js';
import { Save } from '../../core/save.js';
import { WORLD_LANDMARKS } from './worldBuilder.js';

export function interactNpcQuest(scene, npc) {
  const rpg = Save.rpg();
  rpg.quests = rpg.quests || {};
  const list = RPG_QUESTS.filter((q) => q.npc === npc.id);
  const current = list.find((q) => rpg.quests[q.id] !== 'done') || list.at(0);

  if (!current) {
    scene.app.ui.toast(`${npc.name}: "${npc.msg}"`, 'info', 4500);
    return;
  }

  const state = rpg.quests[current.id];
  if (!state) {
    rpg.quests[current.id] = 'active';
    Save.persist();
    scene.app.ui.toast(`Nueva Misión: ${current.title} — ${current.desc}`, 'good', 5200);
    return;
  }

  const prog = getQuestProgress(rpg, current);
  if (state === 'active' && prog >= current.goal) {
    rpg.quests[current.id] = 'done';
    Save.addCoins(current.reward.coins);
    Save.addXp(current.reward.xp);
    if (current.reward.mat) {
      rpg.materials = rpg.materials || {};
      rpg.materials[current.reward.mat] = (rpg.materials[current.reward.mat] || 0) + current.reward.qty;
    }
    Save.persist();
    scene.recalcStats(true);
    scene.app.ui.toast(`¡Misión Completada: ${current.title}! +${current.reward.coins} oro, +${current.reward.xp} XP`, 'good', 5500);
    return;
  }

  if (state === 'done') {
    scene.app.ui.toast(`${npc.name}: "¡Gran trabajo héroe! Ya completaste todos mis encargos."`, 'info', 4200);
  } else {
    scene.app.ui.toast(`${npc.name} · ${current.title}: Progreso ${prog}/${current.goal} (${current.desc})`, 'info', 4800);
  }
}

export function getQuestProgress(rpg, q) {
  if (q.stat) return Math.min(q.goal, rpg.stats?.[q.stat] || 0);
  if (q.trophy) return rpg.trophies?.[q.trophy] ? 1 : 0;
  return 0;
}

export function drawQuestHud(ctx, viewW) {
  const rpg = Save.rpg();
  const active = RPG_QUESTS.find((q) => rpg.quests?.[q.id] === 'active');
  if (!active) return;
  const prog = getQuestProgress(rpg, active);
  const ready = prog >= active.goal;
  ctx.save();
  const bw = 186, bh = 32, bx = viewW - bw - 10, by = 52;
  ctx.fillStyle = 'rgba(14, 11, 22, 0.78)';
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = ready ? '#66e88a' : '#ffd45e';
  ctx.lineWidth = 1;
  ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
  ctx.fillStyle = ready ? '#66e88a' : '#ffd45e';
  ctx.font = '8px "Jersey 10", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(ready ? `★ ENTREGAR: ${active.title}` : `📜 ${active.title} (${prog}/${active.goal})`, bx + 6, by + 12);
  ctx.fillStyle = '#e2dce8';
  ctx.fillText(active.desc.slice(0, 34), bx + 6, by + 24);
  ctx.restore();
}

export function discoverNearbyLandmark(scene) {
  const rpg = Save.rpg();
  rpg.discoveredShrines = rpg.discoveredShrines || Array.of('capital');
  for (const lm of WORLD_LANDMARKS) {
    if (!rpg.discoveredShrines.includes(lm.id) && Math.hypot(scene.player.x - lm.x, scene.player.y - lm.y) < 190) {
      rpg.discoveredShrines.push(lm.id);
      Save.persist();
      scene.app.ui.toast(`¡Punto de Viaje Rápido descubierto: ${lm.name}!`, 'good', 4200);
    }
  }
}

export function cycleFastTravel(scene) {
  const rpg = Save.rpg();
  const unlocked = WORLD_LANDMARKS.filter((lm) => (rpg.discoveredShrines || Array.of('capital')).includes(lm.id));
  if (unlocked.length <= 1) {
    scene.app.ui.toast('Explora otras ciudades o santuarios para desbloquear Viaje Rápido.', 'info', 4000);
    return;
  }
  scene._ftIdx = ((scene._ftIdx || 0) + 1) % unlocked.length;
  const dest = unlocked.at(scene._ftIdx);
  scene.player.x = dest.x;
  scene.player.y = dest.y + 36;
  scene.snapCamera();
  scene.app.ui.toast(`Viaje Rápido → ${dest.name}`, 'good', 3500);
}

export function triggerCursedChestAmbush(scene, chest) {
  if (!chest || chest.tier < 3 || chest._ambushed) return;
  chest._ambushed = true;
  const z = RPG_ZONES.find((zn) => zn.id === scene.zone?.id) || RPG_ZONES.at(2);
  const pool = z.enemies || Array.of('skeleton');
  scene.app.ui.toast('¡Cofre Maldito! Guardianes de élite aparecen para proteger el tesoro.', 'warn', 4200);
  for (let i = 0; i < 2; i++) {
    const eid = pool.at(i % pool.length);
    const angle = i * Math.PI + 0.6;
    scene.spawnEnemy(eid, chest.x + Math.cos(angle) * 56, chest.y + Math.sin(angle) * 56, z, true);
  }
}
