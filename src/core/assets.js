/** Carga del manifest y de todos los PNG del juego. */
export class Assets {
  constructor() {
    this.manifest = null;
    this.images = new Map();
    this.failed = [];
  }

  async load(onProgress = () => {}) {
    const res = await fetch('/assets/manifest.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('No pude leer el manifest de assets.');
    this.manifest = await res.json();
    // Compatibilidad con manifests antiguos: el atlas de personajes tenía
    // las filas izquierda/derecha invertidas.
    for (const c of this.manifest.characters || []) {
      if (c.walk && c.walk.left === 3 && c.walk.right === 2) {
        c.walk = { ...c.walk, left: 2, right: 3 };
      }
    }
    this.manifest.food = this.manifest.food || [];
    const paths = [...new Set((this.manifest.files || []).map((f) => f.path))]
      .filter((p) => /\.(png|jpe?g|webp|gif)$/i.test(p));
    let done = 0;
    const total = paths.length;
    onProgress(0, total);
    const concurrency = 10;
    let cursor = 0;
    const worker = async () => {
      while (cursor < paths.length) {
        const p = paths[cursor++];
        try {
          const img = await loadImage(`/assets/${p}`);
          this.images.set(p, img);
        } catch (err) {
          this.failed.push(p);
        }
        done++;
        onProgress(done, total);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, total) }, worker));
    if (this.failed.length) console.warn('Assets no cargados:', this.failed);
    return this.manifest;
  }

  img(rel) {
    return this.images.get(rel) || null;
  }

  character(id) {
    return this.manifest.characters.find((c) => c.id === id) || this.manifest.characters[0];
  }

  pet(id) {
    return this.manifest.pets.find((p) => p.id === id) || this.manifest.pets[0];
  }

  critter(id) {
    return this.manifest.critters.find((c) => c.id === id) || this.manifest.critters[0];
  }

  shopItem(id) {
    return this.manifest.shop.find((s) => s.id === id);
  }

  food(id) {
    return (this.manifest.food || []).find((f) => f.id === id);
  }

  upgrade(id) {
    return this.manifest.upgrades.find((u) => u.id === id);
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`No se pudo cargar ${src}`));
    img.src = src;
  });
}
