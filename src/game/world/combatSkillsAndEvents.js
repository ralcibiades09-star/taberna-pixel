import { Save } from '../../core/save.js';
import { RPG_ZONES } from '../../shared/rpg.js';

export const SKILL_DEFS = [
  { id: 'whirlwind', key: 'Q', name: 'Tajo Giratorio', cd: 2.8, color: '#ffd45e', desc: 'Daño en área alrededor del héroe.' },
  { id: 'firebolt', key: 'E', name: 'Descarga Arcana', cd: 3.5, color: '#ff6a3a', desc: 'Proyectil mágico perforante.' },
  { id: 'aegis', key: 'R', name: 'Aura Sanadora', cd: 10.0, color: '#66e88a', desc: 'Restaura 35% HP y otorga escudo.' },
];

export function initSkillsAndEvents(scene) {
  scene.skillCds = { whirlwind: 0, firebolt: 0, aegis: 0 };
  scene.skillProjectiles = [];
  scene.worldEvent = { active: false, timer: 45, bossName: '', x: 0, y: 0, zoneName: '' };

  scene._onSkillKey = (ev) => {
    if (scene.app.ui.modalOpen || scene.dead) return;
    const k = ev.key.toLowerCase();
    if (k === 'q') castSkill(scene, 'whirlwind');
    else if (k === 'e') castSkill(scene, 'firebolt');
    else if (k === 'r') castSkill(scene, 'aegis');
  };
  window.addEventListener('keydown', scene._onSkillKey);
  scene._onSkillClick = (ev) => {
    if (scene.app.ui.modalOpen || scene.dead) return;
    const rect = scene.app.canvas.getBoundingClientRect();
    const vx = ((ev.clientX - rect.left) / rect.width) * scene.view.w;
    const vy = ((ev.clientY - rect.top) / rect.height) * scene.view.h;
    const startX = Math.round(scene.view.w / 2 - 84);
    const y = scene.view.h - 36;
    if (vy >= y - 4 && vy <= y + 30) {
      SKILL_DEFS.forEach((s, idx) => {
        const bx = startX + idx * 58;
        if (vx >= bx && vx <= bx + 52) castSkill(scene, s.id);
      });
    }
  };
  scene.app.canvas.addEventListener('pointerdown', scene._onSkillClick);
}

export function castSkill(scene, skillId) {
  if (!scene.skillCds || scene.dead) return;
  if (scene.skillCds[skillId] > 0) {
    scene.app.ui.toast(`Habilidad en enfriamiento (${scene.skillCds[skillId].toFixed(1)}s).`, 'info', 1600);
    return;
  }
  const def = SKILL_DEFS.find((s) => s.id === skillId);
  if (!def) return;
  scene.skillCds[skillId] = def.cd;
  const atk = scene.stats?.atk || 18;

  if (skillId === 'whirlwind') {
    const dmg = Math.round(atk * 1.65);
    let hits = 0;
    for (const e of scene.enemies) {
      if (!e.dead && Math.hypot(e.x - scene.player.x, e.y - scene.player.y) <= 78) {
        scene.damageEnemy(e, dmg, true);
        hits++;
      }
    }
    if (scene.boss && !scene.boss.dead && Math.hypot(scene.boss.x - scene.player.x, scene.boss.y - scene.player.y) <= 92) {
      scene.damageBoss(dmg, true);
      hits++;
    }
    scene.addBurst(scene.player.x, scene.player.y - 10, '#ffd45e', 18);
    scene.app.ui.toast(`⚔ ${def.name}: ${hits} objetivos golpeados (${dmg} daño).`, 'good', 2200);
  } else if (skillId === 'firebolt') {
    const dirX = scene.facing || 1;
    scene.skillProjectiles.push({
      x: scene.player.x + dirX * 14, y: scene.player.y - 12,
      vx: dirX * 260, vy: 0, life: 1.4, dmg: Math.round(atk * 1.9),
    });
    scene.addBurst(scene.player.x + dirX * 12, scene.player.y - 12, '#ff6a3a', 10);
  } else if (skillId === 'aegis') {
    const heal = Math.max(15, Math.round((scene.stats?.maxHp || 100) * 0.35));
    scene.healPlayer(heal, true);
    scene.shieldTimer = 4.0;
    scene.addBurst(scene.player.x, scene.player.y - 12, '#66e88a', 16);
    scene.app.ui.toast(`✨ ${def.name}: +${heal} HP y escudo temporal activo.`, 'good', 2500);
  }
}

export function updateSkillsAndEvents(scene, dt) {
  if (!scene.skillCds) return;
  for (const k of Object.keys(scene.skillCds)) {
    if (scene.skillCds[k] > 0) scene.skillCds[k] = Math.max(0, scene.skillCds[k] - dt);
  }
  if (scene.shieldTimer > 0) scene.shieldTimer = Math.max(0, scene.shieldTimer - dt);

  // Actualizar proyectiles mágicos
  for (let i = scene.skillProjectiles.length - 1; i >= 0; i--) {
    const p = scene.skillProjectiles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    let hit = false;
    for (const e of scene.enemies) {
      if (!e.dead && Math.hypot(e.x - p.x, e.y - 12 - p.y) < 22) {
        scene.damageEnemy(e, p.dmg, true);
        hit = true;
        break;
      }
    }
    if (!hit && scene.boss && !scene.boss.dead && Math.hypot(scene.boss.x - p.x, scene.boss.y - 18 - p.y) < 30) {
      scene.damageBoss(p.dmg, true);
      hit = true;
    }
    if (hit || p.life <= 0) {
      scene.addBurst(p.x, p.y, '#ff6a3a', 12);
      scene.skillProjectiles.splice(i, 1);
    }
  }

  // Evento Mundial Errante cada 90 segundos
  const ev = scene.worldEvent;
  ev.timer -= dt;
  if (ev.timer <= 0) {
    ev.timer = 95;
    const z = RPG_ZONES[Math.floor(Math.random() * RPG_ZONES.length)];
    const eid = z.enemies?.[0] || 'orc';
    ev.active = true;
    ev.zoneName = z.name;
    ev.x = z.spawn.x + 80;
    ev.y = z.spawn.y + 40;
    scene.spawnEnemy(eid, ev.x, ev.y, z, true);
    Save.addCoins(25);
    scene.app.ui.toast(`⚡ ¡Evento Mundial! Un Guardián Errante ha aparecido en ${z.name} (+25 oro de exploración).`, 'warn', 5500);
  }
}

export function drawSkillsAndProjectiles(ctx, scene) {
  if (!scene.skillCds) return;
  // Proyectiles arcanos
  for (const p of scene.skillProjectiles || []) {
    ctx.save();
    ctx.fillStyle = '#ff6a3a';
    ctx.beginPath(); ctx.arc(Math.round(p.x), Math.round(p.y), 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff8d8';
    ctx.beginPath(); ctx.arc(Math.round(p.x), Math.round(p.y), 3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // Aura de escudo si está activa
  if (scene.shieldTimer > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(102, 232, 138, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(Math.round(scene.player.x), Math.round(scene.player.y - 12), 18, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
}

export function drawSkillsHud(ctx, scene) {
  if (!scene.skillCds) return;
  const startX = Math.round(scene.view.w / 2 - 84);
  const y = scene.view.h - 36;
  ctx.save();
  SKILL_DEFS.forEach((sk, idx) => {
    const x = startX + idx * 58;
    const cd = scene.skillCds[sk.id] || 0;
    ctx.fillStyle = 'rgba(14, 11, 22, 0.85)';
    ctx.fillRect(x, y, 52, 26);
    ctx.strokeStyle = cd > 0 ? '#555' : sk.color;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 0.5, y + 0.5, 51, 25);
    ctx.fillStyle = cd > 0 ? '#999' : sk.color;
    ctx.font = '8px "Jersey 10", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`[${sk.key}] ${sk.name.split(' ')[0]}`, x + 26, y + 11);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(cd > 0 ? `${cd.toFixed(1)}s` : 'LISTO', x + 26, y + 21);
  });
  ctx.restore();
}
