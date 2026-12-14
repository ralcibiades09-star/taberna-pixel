import { drawCharacter, drawPet, drawSprite } from '../game/sprites.js';

/** Diorama animado de fondo para el menú, dibujado a 480x270 y estirado con pixelado. */
export class MenuBackdrop {
  constructor(assets, canvas) {
    this.assets = assets;
    this.canvas = canvas;
    this.canvas.width = 480;
    this.canvas.height = 270;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.running = false;
    this.raf = null;
    this.startAt = 0;
    this.staticLayer = null;
    this.particles = Array.from({ length: 26 }, (_, i) => ({
      x: (i * 83) % 480, y: 40 + ((i * 53) % 170),
      phase: (i * 1.7) % 6.28, speed: 0.2 + ((i * 13) % 7) / 10,
    }));
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.startAt = performance.now();
    this.buildStatic();
    const loop = (now) => {
      if (!this.running) return;
      this.draw((now - this.startAt) / 1000);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
  }

  buildStatic() {
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 270;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const A = this.assets;
    // pared
    ctx.fillStyle = '#241a2c';
    ctx.fillRect(0, 0, 480, 270);
    const wall = A.img('tiles/wall-panel.png');
    if (wall) {
      for (let x = -24; x < 500; x += 96) ctx.drawImage(wall, x, -8, 96, 96);
    }
    // vigas
    ctx.fillStyle = '#3a2832';
    ctx.fillRect(0, 80, 480, 10);
    ctx.fillStyle = '#5c3b31';
    ctx.fillRect(0, 82, 480, 3);
    // suelo
    const woods = (A.manifest.tiles.wood || []).map((p) => A.img(p)).filter(Boolean);
    for (let y = 128; y < 270; y += 32) {
      for (let x = 0; x < 480; x += 32) {
        const img = woods[(x / 32 + y / 32) % woods.length];
        if (img) ctx.drawImage(img, x, y, 32, 32);
      }
    }
    // alfombra
    const rug = A.img('props/rug-red.png');
    if (rug) ctx.drawImage(rug, 116, 184, 128, 80);
    // chimenea
    const fire = A.img('props/fireplace.png');
    if (fire) ctx.drawImage(fire, 24, 120, 128, 112);
    // barra
    const bar = A.img('props/bar.png');
    if (bar) ctx.drawImage(bar, 260, 114, 352, 112);
    // mesa
    const table = A.img('props/table.png');
    if (table) ctx.drawImage(table, 250, 196, 88, 68);
    // plantas
    const plant = A.img('objects/furniture/furn-plant-tall.png');
    if (plant) { ctx.drawImage(plant, 210, 136, 22, 54); ctx.drawImage(plant, 452, 148, 22, 54); }
    // barriles
    const barrel = A.img('props/barrel.png');
    if (barrel) { ctx.drawImage(barrel, 196, 148, 32, 44); ctx.drawImage(barrel, 170, 150, 32, 44); }
    // candelabro
    const chand = A.img('props/chandelier.png');
    if (chand) ctx.drawImage(chand, 190, 20, 96, 68);
    // letrero colgado
    ctx.fillStyle = '#3a2832';
    ctx.fillRect(60, 8, 4, 54);
    ctx.fillRect(240, 8, 4, 44);
    this.staticLayer = c;
  }

  draw(t) {
    const { ctx } = this;
    if (!this.staticLayer) this.buildStatic();
    ctx.clearRect(0, 0, 480, 270);
    ctx.drawImage(this.staticLayer, 0, 0);
    const A = this.assets;
    // fuego animado
    const fire = A.img(`props/fire-${Math.floor(t * 9) % 6}.png`);
    if (fire) {
      ctx.drawImage(fire, 64, 168, 56, 52);
      const glow = ctx.createRadialGradient(88, 196, 4, 88, 196, 90);
      glow.addColorStop(0, 'rgba(255, 190, 90, 0.18)');
      glow.addColorStop(1, 'rgba(255, 190, 90, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 110, 260, 160);
    }
    // brasas
    for (let i = 0; i < 8; i++) {
      const px = 74 + Math.sin(t * 0.8 + i * 2) * 20;
      const py = 190 - ((t * 18 + i * 23) % 90);
      ctx.globalAlpha = 0.5 + 0.3 * Math.sin(t * 3 + i);
      ctx.fillStyle = i % 2 ? '#f2ce6b' : '#e9a73c';
      ctx.fillRect(px, py, 2, 2);
    }
    ctx.globalAlpha = 1;
    // personaje y mascota
    const charDef = A.character('sprout');
    const petDef = A.pet('cat-orange-0');
    drawCharacter(ctx, A, charDef, 300, 252, 'down', 0, { moving: false, scale: 1, bob: Math.sin(t * 2) * 1.2 });
    drawPet(ctx, A, petDef, 336, 254, 'down', Math.floor(t * 2) % 4, { moving: false, scale: 1, bob: Math.sin(t * 2.3) * 1 });
    // otro cliente
    const char2 = A.character('noche');
    const pet2 = A.pet('cat-white-0');
    drawCharacter(ctx, A, char2, 174, 250, 'down', 0, { moving: false, scale: 1, bob: Math.sin(t * 1.8 + 2) * 1 });
    drawPet(ctx, A, pet2, 142, 254, 'down', Math.floor(t * 1.6 + 1) % 4, { moving: false, scale: 1, bob: Math.sin(t * 2 + 1) * 1 });
    // motas
    for (const p of this.particles) {
      const x = p.x + Math.sin(t * p.speed + p.phase) * 14;
      const y = p.y + Math.cos(t * p.speed * 0.6 + p.phase) * 8;
      ctx.globalAlpha = 0.12 + 0.22 * (0.5 + 0.5 * Math.sin(t * 2 + p.phase));
      ctx.fillStyle = '#ffd98a';
      ctx.fillRect(x, y, 2, 2);
    }
    ctx.globalAlpha = 1;
    // viñeta cálida
    const vign = ctx.createRadialGradient(240, 140, 60, 240, 140, 300);
    vign.addColorStop(0, 'rgba(0,0,0,0)');
    vign.addColorStop(1, 'rgba(15,10,18,0.62)');
    ctx.fillStyle = vign;
    ctx.fillRect(0, 0, 480, 270);
  }
}
