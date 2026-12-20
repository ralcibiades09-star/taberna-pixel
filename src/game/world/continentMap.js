import { TILE_UNITS } from '../../shared/constants.js';
import { RPG_ZONES } from '../../shared/rpg.js';

export const WORLD_TILES_W = 512;
export const WORLD_TILES_H = 384;
export const WORLD_PX_W = WORLD_TILES_W * TILE_UNITS;
export const WORLD_PX_H = WORLD_TILES_H * TILE_UNITS;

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
  return smoothNoise(wx, wy, 900, seed) * 0.55 + smoothNoise(wx, wy, 360, seed + 19) * 0.30 + smoothNoise(wx, wy, 130, seed + 53) * 0.15;
}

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
  [[1480, 4720], [1520, 4200], [1480, 3820], [1550, 3100], [1520, 2350], [1580, 1850], [1620, 1320], [1360, 620]],
  [[1480, 4720], [2420, 4580], [2680, 4660], [3250, 4680], [4120, 4650], [4680, 4340], [5480, 4550], [6450, 4480], [7180, 4260]],
  [[1620, 1320], [2650, 1400], [2850, 1450], [3780, 900], [4680, 1420], [4880, 1420], [5720, 820]],
  [[6450, 4480], [7050, 2650], [7120, 2450], [7280, 920], [7420, 680]],
  [[1550, 3100], [2480, 3380], [3320, 3880], [4120, 4650]],
];

const SAFE_HUBS = [, [2420, 4580, 240], [1550, 3100, 260], [1520, 2350, 240],
, [4680, 4340, 240], [1520, 680, 280], [1360, 620, 240],
, [3780, 900, 240], [6450, 4480, 280], [7180, 4260, 240],
, [5720, 820, 240], [7280, 920, 280], [7420, 680, 240],
];

export function sampleContinent(wx, wy) {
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
  const onRoad = roadDist < 42;
  const nearHub = SAFE_HUBS.some(([hx, hy, hr]) => Math.hypot(wx - hx, wy - hy) < hr);

  const nx = (wx - WORLD_PX_W * 0.5) / (WORLD_PX_W * 0.47);
  const ny = (wy - WORLD_PX_H * 0.5) / (WORLD_PX_H * 0.46);
  const radial = Math.hypot(nx * 0.9, ny * 0.98);
  const coastNoise = fbm2d(wx, wy, 101);
  let elevation = 1.15 - radial * 0.82 + (coastNoise - 0.5) * 0.45;
  if (nearHub || onRoad || (wx > 6200 && wy < 2600)) elevation = Math.max(elevation, 0.52);

  const river1X = 2960 + Math.sin(wy * 0.0018) * 190;
  const river2X = 5280 + Math.cos(wy * 0.0021) * 170;
  const inRiver = !nearHub && ((Math.abs(wx - river1X) < 38 && wy > 1200 && wy < 5600) || (Math.abs(wx - river2X) < 36 && wy > 1650 && wy < 5450));
  const inLake = !nearHub && (Math.hypot(wx - 1020, wy - 5040) < 150 || Math.hypot(wx - 4380, wy - 4120) < 130);

  const warpX = wx + (fbm2d(wx, wy, 401) - 0.5) * 580;
  const warpY = wy + (fbm2d(wx, wy, 509) - 0.5) * 580;
  let best = BIOME_SEEDS[0], second = BIOME_SEEDS[1], bestD = Infinity, secondD = Infinity;
  for (const s of BIOME_SEEDS) {
    const d = Math.hypot(warpX - s.x, warpY - s.y) / s.weight;
    if (d < bestD) { second = best; secondD = bestD; best = s; bestD = d; }
    else if (d < secondD) { second = s; secondD = d; }
  }
  const transition = Math.min(1, Math.max(0, (secondD - bestD) / 240));
  const zoneObj = RPG_ZONES.find(z => z.id === best.id) || RPG_ZONES[0];

  const isOcean = elevation < 0.22 && !onRoad && !nearHub;
  const isWater = !onRoad && !nearHub && (isOcean || inRiver || inLake);
  const isBridge = onRoad && (isOcean || inRiver || inLake);
  const isCliff = false; // Sin muros aleatorios que bloqueen el mapa

  return { elevation, onRoad, isWater, isOcean, isBridge, isCliff, zone: zoneObj, blendZone: second.id, transition };
}
