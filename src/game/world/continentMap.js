import { TILE_UNITS } from '../../shared/constants.js';
import { RPG_ZONES } from '../../shared/rpg.js';

export const WORLD_TILES_W = 512;
export const WORLD_TILES_H = 384;
export const WORLD_PX_W = WORLD_TILES_W * TILE_UNITS; // 8192
export const WORLD_PX_H = WORLD_TILES_H * TILE_UNITS; // 6144

function hash(x, y, s = 1) {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise(x, y, scale, seed) {
  const gx = x / scale, gy = y / scale;
  const x0 = Math.floor(gx), y0 = Math.floor(gy);
  const fx = gx - x0, fy = gy - y0;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0, seed), b = hash(x0 + 1, y0, seed);
  const c = hash(x0, y0 + 1, seed), d = hash(x0 + 1, y0 + 1, seed);
  return (a + (b - a) * u) + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm2d(wx, wy, seed = 42) {
  return (
    smoothNoise(wx, wy, 900, seed) * 0.55 +
    smoothNoise(wx, wy, 360, seed + 19) * 0.30 +
    smoothNoise(wx, wy, 130, seed + 53) * 0.15
  );
}

// Centros geográficos orgánicos de las 8 regiones (sin bordes rectos)
const BIOME_SEEDS = [
  { id: 'pradera',   x: 1650, y: 4650, weight: 1.25 },
  { id: 'bosque',    x: 1550, y: 2750, weight: 1.15 },
  { id: 'tundra',    x: 1650, y: 920,  weight: 1.15 },
  { id: 'ruinas',    x: 4100, y: 4750, weight: 1.15 },
  { id: 'abismo',    x: 3750, y: 1650, weight: 1.05 },
  { id: 'cienaga',   x: 6550, y: 4550, weight: 1.15 },
  { id: 'volcan',    x: 5650, y: 1350, weight: 1.05 },
  { id: 'celestial', x: 7250, y: 1150, weight: 0.95 },
];

export const CONTINENT_ROADS = [
  // Carretera Real Norte: Capital -> Bosque Encantado -> Paso de Montaña -> Tundra
  [[1480, 4720], [1520, 4200], [1460, 3680], [1550, 3100], [1480, 2450], [1580, 1850], [1620, 1320], [1520, 680]],
  // Carretera Real Este: Capital -> Fortaleza del Guardián -> Puente del Río -> Ruinas Antiguas -> Ciénaga
  [[1480, 4720], [2150, 4620], [2780, 4680], [3350, 4720], [4120, 4650], [4850, 4520], [5480, 4550], [6450, 4480]],
  // Sendero Norte: Tundra -> Umbral del Abismo -> Volcán Infernal
  [[1620, 1320], [2450, 1380], [3120, 1520], [3850, 1480], [4680, 1420], [5550, 1280]],
  // Ascenso Celestial: Ciénaga -> Senda de Nubes -> Reino Celestial
  [[6450, 4480], [6780, 3550], [7050, 2650], [7220, 1850], [7280, 920]],
  // Ruta Secundaria Central: Bosque -> Ruinas Antiguas (atajo por desfiladero)
  [[1550, 3100], [2480, 3380], [3320, 3880], [4120, 4650]],
];

export function sampleContinent(wx, wy) {
  // 1. Forma orgánica del continente + archipiélagos e islas
  const nx = (wx - WORLD_PX_W * 0.5) / (WORLD_PX_W * 0.46);
  const ny = (wy - WORLD_PX_H * 0.5) / (WORLD_PX_H * 0.45);
  const radial = Math.hypot(nx * 0.92, ny * 1.02);
  const coastNoise = fbm2d(wx, wy, 101);
  let elevation = 1.08 - radial * 0.88 + (coastNoise - 0.5) * 0.52;

  // Islas celestiales y archipiélagos en esquinas
  if (wx > 6400 && wy < 2400) elevation += 0.25;
  if (Math.hypot(wx - 680, wy - 5480) < 340) elevation += 0.35; // Isla del Sur

  // 2. Red de carreteras principales y senderos
  let roadDist = 9999;
  for (const poly of CONTINENT_ROADS) {
    for (let i = 0; i < poly.length - 1; i++) {
      const [x1, y1] = poly[i], [x2, y2] = poly[i + 1];
      const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((wx - x1) * dx + (wy - y1) * dy) / l2));
      const d = Math.hypot(wx - (x1 + t * dx), wy - (y1 + t * dy));
      if (d < roadDist) roadDist = d;
    }
  }
  const onRoad = roadDist < 34;

  // 3. Ríos sinuosos y lagos naturales
  const river1X = 2960 + Math.sin(wy * 0.0018) * 210 + (fbm2d(wx, wy, 211) - 0.5) * 180;
  const river2X = 5280 + Math.cos(wy * 0.0021) * 190 + (fbm2d(wx, wy, 307) - 0.5) * 160;
  const inRiver = (Math.abs(wx - river1X) < 42 && wy > 1100 && wy < 5650) ||
                  (Math.abs(wx - river2X) < 38 && wy > 1600 && wy < 5500);
  const inLake = Math.hypot(wx - 1080, wy - 4980) < 165 || Math.hypot(wx - 4380, wy - 4250) < 150;

  // 4. Selección orgánica de bioma con transición suave por ruido fractal
  const warpX = wx + (fbm2d(wx, wy, 401) - 0.5) * 680;
  const warpY = wy + (fbm2d(wx, wy, 509) - 0.5) * 680;
  let best = BIOME_SEEDS[0], second = BIOME_SEEDS[1];
  let bestD = Infinity, secondD = Infinity;
  for (const s of BIOME_SEEDS) {
    const d = Math.hypot(warpX - s.x, warpY - s.y) / s.weight;
    if (d < bestD) { second = best; secondD = bestD; best = s; bestD = d; }
    else if (d < secondD) { second = s; secondD = d; }
  }
  const transition = Math.min(1, Math.max(0, (secondD - bestD) / 260));
  const zoneObj = RPG_ZONES.find(z => z.id === best.id) || RPG_ZONES[0];

  // 5. Cordilleras montañosas naturales entre regiones (con pasos abiertos en carreteras)
  const ridge = Math.abs(fbm2d(wx * 1.4, wy * 1.4, 613) - 0.5);
  const isCliff = !onRoad && elevation > 0.34 && ridge < 0.032 && transition < 0.35;

  const isOcean = elevation < 0.24 && !onRoad;
  const isWater = !onRoad && (isOcean || inRiver || inLake);
  const isBridge = onRoad && (isOcean || inRiver || inLake);

  return {
    elevation, onRoad, isWater, isOcean, isBridge, isCliff,
    zone: zoneObj, blendZone: second.id, transition,
  };
}
