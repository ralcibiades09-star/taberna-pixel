import { rand, randInt, pick } from '../core/utils.js';

export class Particles {
  constructor() {
    this.list = [];
    this.floaters = [];
  }

  spawnBurst(kind, x, y, opts = {}) {
    const count = opts.count ?? 8;
    for (let i = 0; i < count; i++) {
      const a = opts.angle != null ? opts.angle + rand(-0.7, 0.7) : rand(0, Math.PI * 2);
      const speed = rand(opts.speedMin ?? 12, opts.speedMax ?? 36);
      this.list.push({
        kind,
        x: x + rand(-3, 3),
        y: y + rand(-3, 3),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - rand(6, 24),
        life: 0,
        ttl: rand(opts.ttlMin ?? 0.45, opts.ttlMax ?? 0.9),
        gravity: opts.gravity ?? 34,
        color: opts.color || null,
        size: opts.size || 1,
      });
    }
  }

  hearts(x, y) {
    this.spawnBurst('heart', x, y - 14, { count: 5, speedMin: 8, speedMax: 20, ttlMin: 0.7, ttlMax: 1.25, gravity: -16, color: '#e97d8c' });
  }

  coins(x, y, count = 5) {
    this.spawnBurst('coin', x, y - 10, { count, speedMin: 18, speedMax: 40, ttlMin: 0.55, ttlMax: 0.95, gravity: 100, color: '#f2ce6b' });
  }

  sparkle(x, y, color = '#f2ce6b', count = 6) {
    this.spawnBurst('spark', x, y, { count, speedMin: 6, speedMax: 20, ttlMin: 0.25, ttlMax: 0.6, gravity: -4, color });
  }

  dust(x, y, color = '#d6bd88') {
    this.spawnBurst('dust', x, y, { count: 4, speedMin: 4, speedMax: 12, ttlMin: 0.25, ttlMax: 0.5, gravity: -2, color });
  }

  leaves(x, y, count = 1) {
    this.spawnBurst('leaf', x, y, {
      count, speedMin: 3, speedMax: 9, ttlMin: 1.2, ttlMax: 2.4, gravity: 8,
      color: pick(['#c9a85a', '#a8c48a', '#d6a36a', '#8f9b5a']), size: 1,
    });
  }

  mote(x, y, color = 'rgba(255,220,150,.65)') {
    this.spawnBurst('mote', x, y, { count: 1, speedMin: 1, speedMax: 4, ttlMin: 1.4, ttlMax: 3.2, gravity: -1, color });
  }

  smoke(x, y, count = 1) {
    this.spawnBurst('smoke', x, y, {
      count, speedMin: 1, speedMax: 5, ttlMin: 1.6, ttlMax: 2.8, gravity: -5,
      color: 'rgba(214,209,198,0.55)', size: 2,
    });
  }

  fire(x, y, count = 1) {
    this.spawnBurst('fire', x, y, {
      count, speedMin: 3, speedMax: 12, ttlMin: 0.28, ttlMax: 0.7, gravity: -22,
      color: pick(['#f08a3c', '#f2ce6b', '#e4556f', '#ffcf6b']), size: 1,
    });
  }

  bubble(x, y, count = 1) {
    this.spawnBurst('bubble', x, y, {
      count, speedMin: 2, speedMax: 9, ttlMin: 0.9, ttlMax: 1.9, gravity: -14,
      color: pick(['#7fbfb0', '#c58cff', '#bcd7ff', '#f2ce6b']), size: 1,
    });
  }

  confetti(x, y, count = 30) {
    const colors = ['#f2ce6b', '#e97d8c', '#7fbfb0', '#a8c48a', '#f3e9c6'];
    for (let i = 0; i < count; i++) {
      this.list.push({
        kind: 'confetti', x: x + rand(-20, 20), y: y + rand(-10, 10),
        vx: rand(-60, 60), vy: rand(-110, -30), life: 0, ttl: rand(0.9, 1.8), gravity: 150,
        color: pick(colors), size: randInt(1, 2), rot: rand(0, 6),
      });
    }
  }

  /** Astillas de píxel que caen con gravedad (muerte de enemigos). */
  shards(x, y, colors, count = 12) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const speed = rand(28, 80);
      this.list.push({
        kind: 'shard', x: x + rand(-3, 3), y: y + rand(-3, 3),
        vx: Math.cos(a) * speed, vy: Math.sin(a) * speed - rand(24, 54),
        life: 0, ttl: rand(0.45, 0.85), gravity: 230, color: pick(colors), size: randInt(1, 2),
      });
    }
  }

  /** Rayos cortos de impacto en píxel duro. */
  impact(x, y, color = '#fff3c9', crit = false) {
    const n = crit ? 8 : 4;
    const base = rand(0, Math.PI);
    for (let i = 0; i < n; i++) {
      this.list.push({
        kind: 'ray', x, y, vx: 0, vy: 0, life: 0, ttl: crit ? 0.17 : 0.11, gravity: 0,
        color, angle: base + (i / n) * Math.PI * 2, len: crit ? 10 : 6,
      });
    }
  }

  float(x, y, text, color = '#f2ce6b') {
    this.floaters.push({ x, y, text, color, life: 0, ttl: 1.1, vy: -18 });
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.life += dt;
      if (p.life >= p.ttl) { this.list.splice(i, 1); continue; }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'confetti') p.rot += dt * 8;
    }
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life += dt;
      if (f.life >= f.ttl) { this.floaters.splice(i, 1); continue; }
      f.y += f.vy * dt;
    }
  }

  draw(ctx) {
    for (const p of this.list) {
      const a = Math.max(0, 1 - p.life / p.ttl);
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      ctx.save();
      ctx.globalAlpha = a;
      if (p.kind === 'heart') {
        ctx.fillStyle = p.color;
        ctx.fillRect(x - 1, y, 3, 2);
        ctx.fillRect(x - 2, y - 1, 1, 1);
        ctx.fillRect(x + 2, y - 1, 1, 1);
        ctx.fillRect(x, y - 2, 1, 1);
      } else if (p.kind === 'coin') {
        ctx.fillStyle = '#f2ce6b';
        ctx.fillRect(x - 1, y - 2, 3, 4);
        ctx.fillStyle = '#b98a2f';
        ctx.fillRect(x, y - 2, 1, 4);
        ctx.fillStyle = '#fff3c9';
        ctx.fillRect(x - 1, y - 2, 1, 1);
      } else if (p.kind === 'spark') {
        ctx.fillStyle = p.color;
        ctx.fillRect(x, y, 1, 1);
        if (p.life < 0.2) { ctx.fillRect(x - 1, y, 1, 1); ctx.fillRect(x + 1, y, 1, 1); }
      } else if (p.kind === 'shard') {
        if (p.life / p.ttl > 0.7 && Math.floor(p.life * 28) % 2) { ctx.restore(); continue; }
        ctx.globalAlpha = 1;
        ctx.fillStyle = p.color;
        ctx.fillRect(x, y, p.size, p.size);
      } else if (p.kind === 'ray') {
        ctx.globalAlpha = 1;
        ctx.fillStyle = p.color;
        const r0 = 2 + (p.life / p.ttl) * p.len;
        const cx = Math.cos(p.angle), cy = Math.sin(p.angle);
        for (let k = 0; k < 3; k++) ctx.fillRect(Math.round(p.x + cx * (r0 + k)), Math.round(p.y + cy * (r0 + k)), 1, 1);
      } else if (p.kind === 'confetti') {
        ctx.fillStyle = p.color;
        ctx.fillRect(x, y, p.size + 1, p.size);
      } else if (p.kind === 'dust') {
        ctx.fillStyle = p.color;
        ctx.fillRect(x, y, p.size, p.size);
      } else if (p.kind === 'leaf') {
        ctx.fillStyle = p.color;
        const wob = Math.sin(p.life * 6 + p.x * 0.2) > 0 ? 1 : 0;
        ctx.fillRect(x, y, 2, 1);
        ctx.fillRect(x + wob, y + 1, 2, 1);
      } else if (p.kind === 'mote') {
        ctx.fillStyle = p.color;
        ctx.fillRect(x, y, 1, 1);
        if (p.life < 0.35) {
          ctx.globalAlpha = a * 0.45;
          ctx.fillRect(x - 1, y, 3, 1);
        }
      } else if (p.kind === 'smoke') {
        const grow = Math.floor(p.life * 2.4);
        const size = Math.max(1, p.size + grow);
        ctx.globalAlpha = a * 0.55;
        ctx.fillStyle = p.color;
        ctx.fillRect(x - (size >> 1), y, size, size);
        ctx.globalAlpha = a * 0.22;
        ctx.fillRect(x - (size >> 1) - 1, y - 1, size + 2, size + 1);
      } else if (p.kind === 'fire') {
        ctx.fillStyle = p.color;
        ctx.fillRect(x, y, 2, 2);
        ctx.globalAlpha = a * 0.5;
        ctx.fillRect(x - 1, y + 1, 1, 1);
        ctx.fillRect(x + 2, y - 1, 1, 1);
      } else if (p.kind === 'bubble') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1;
        ctx.globalAlpha = a * 0.85;
        const r = 1 + Math.floor(p.life * 3);
        ctx.strokeRect(x - r, y - r, r * 2, r * 2);
      }
      ctx.restore();
    }
    for (const f of this.floaters) {
      const a = Math.max(0, Math.min(1, (1 - f.life / f.ttl) * 1.6));
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = '8px "Jersey 10", "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#17121e';
      ctx.lineWidth = 2;
      ctx.strokeText(f.text, Math.round(f.x), Math.round(f.y));
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, Math.round(f.x), Math.round(f.y));
      ctx.restore();
    }
  }

  clear() {
    this.list.length = 0;
    this.floaters.length = 0;
  }
}
