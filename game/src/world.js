// Sunspill Courier world: a golden-hour archipelago built from a few gaussian
// islands, a flattened home strip, an eight-ring courier course and scattered
// props (pines, harbour houses, a lighthouse, boats, turbines, clouds).
// Everything is deterministic from a seed, so screenshots and replays match.

export const RUNWAY = { x: 0, z0: 680, z1: -580, width: 48, elev: 7 };
export const WORLD_R = 4600;

const ISLANDS = [
  // x, z, radius, height
  [0, 60, 1050, 62],        // home island
  [-560, -420, 460, 175],   // home hill, turbines on top
  [1550, -950, 860, 385],   // east mountain
  [-1550, -1650, 950, 285], // north-west island
  [350, -3050, 1080, 330],  // far north, snow cap
  [-2050, 350, 560, 135],   // west islet
  [2050, 800, 620, 150],    // east islet
  [950, 2050, 640, 120],    // south islet
  [-1150, 1850, 520, 95],
  [2750, -350, 700, 190],
  [-2850, -950, 760, 210],
];

function noise(x, z) {
  return (
    Math.sin(x * 0.0041 + z * 0.0023) * 0.45 +
    Math.sin(x * 0.0017 - z * 0.0052 + 1.7) * 0.35 +
    Math.sin((x + z) * 0.0091) * 0.2
  );
}

export function terrainHeight(x, z) {
  let h = -22;
  for (const [ix, iz, r, ih] of ISLANDS) {
    const dx = x - ix, dz = z - iz;
    const d2 = (dx * dx + dz * dz) / (r * r);
    if (d2 < 4) h += ih * Math.exp(-d2 * 1.55);
  }
  if (h > 2) h *= 1 + noise(x, z) * 0.16;
  // Flatten the home strip and its apron so the runway sits level.
  const rx = Math.abs(x - RUNWAY.x) / 230;
  const rz = Math.abs(z - (RUNWAY.z0 + RUNWAY.z1) / 2) / 820;
  const flat = Math.max(rx, rz);
  if (flat < 1.35) {
    const t = Math.min(1, Math.max(0, (flat - 0.72) / 0.63));
    const s = t * t * (3 - 2 * t);
    h = RUNWAY.elev + (h - RUNWAY.elev) * s;
  }
  return h;
}

export function terrainColor(h, slope, shade) {
  // Returns [r,g,b] for a height band; shade is a 0.72..1.08 sun factor.
  let c;
  if (h < 1.5) c = [214, 196, 150];            // wet sand
  else if (h < 7) c = [236, 214, 158];         // beach
  else if (h < 34) c = [96, 168, 84];          // meadow
  else if (h < 85) c = [62, 138, 72];          // green hills
  else if (h < 195) c = [44, 108, 66];         // forest
  else if (h < 255) c = [112, 104, 96];        // rock
  else if (h < 262) c = [140, 132, 128];       // high rock
  else c = [244, 246, 250];                    // snow
  if (slope > 0.9 && h > 20 && h < 262) c = [128, 116, 104];
  return `rgb(${Math.min(255, c[0] * shade) | 0},${Math.min(255, c[1] * shade) | 0},${Math.min(255, c[2] * shade) | 0})`;
}

// The courier course: eight rings in a loop around the archipelago, then home.
const RING_POINTS = [
  [0, 185, -1080],
  [-880, 265, -1720],
  [-1680, 350, -980],
  [-1820, 285, 260],
  [-980, 225, 1080],
  [180, 200, 1620],
  [1220, 270, 1180],
  [1820, 345, 120],
];

export const RINGS = RING_POINTS.map((p, i) => {
  const prev = RING_POINTS[(i + RING_POINTS.length - 1) % RING_POINTS.length];
  const next = RING_POINTS[(i + 1) % RING_POINTS.length];
  let nx = next[0] - prev[0], ny = (next[1] - prev[1]) * 0.6, nz = next[2] - prev[2];
  const len = Math.hypot(nx, ny, nz) || 1;
  return {
    x: p[0], y: p[1], z: p[2], r: 58,
    nx: nx / len, ny: ny / len, nz: nz / len,
    name: ['Harbour Gate', 'Gullwing Turn', 'Pinecrest', 'Westlight',
           'Lagoon Sweep', 'Southbound', 'Coral Climb', 'Summit Return'][i],
  };
});

// Small deterministic RNG for prop scatter.
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function scatter(seed, count, test) {
  const rand = rng(seed);
  const out = [];
  let guard = count * 40;
  while (out.length < count && guard-- > 0) {
    const x = (rand() * 2 - 1) * 3400;
    const z = (rand() * 2 - 1) * 3400;
    const h = terrainHeight(x, z);
    if (test(x, z, h, rand)) out.push({ x, z, h, v: rand() });
  }
  return out;
}

const nearRunway = (x, z) => Math.abs(x) < 190 && z > -760 && z < 860;

export const TREES = scatter(12345, 1500, (x, z, h) =>
  h > 10 && h < 165 && !nearRunway(x, z));
export const ROCKS = scatter(777, 90, (x, z, h) => h > -4 && h < 60 && !nearRunway(x, z));

// Harbour village on the home island's east shore plus a few outposts.
export const HOUSES = (() => {
  const rand = rng(4242);
  const out = [];
  const clusters = [[430, 240, 16], [520, -60, 10], [-420, 520, 8],
                    [1180, -420, 7], [-1320, -1180, 7], [1720, 560, 6]];
  for (const [cx, cz, n] of clusters) {
    for (let i = 0; i < n; i++) {
      const x = cx + (rand() * 2 - 1) * 150;
      const z = cz + (rand() * 2 - 1) * 150;
      const h = terrainHeight(x, z);
      if (h > 8 && h < 70 && !nearRunway(x, z)) {
        out.push({ x, z, h, v: rand(), rot: rand() * Math.PI });
      }
    }
  }
  return out;
})();

export const LIGHTHOUSE = { x: 640, z: -700 };
LIGHTHOUSE.h = terrainHeight(LIGHTHOUSE.x, LIGHTHOUSE.z);

export const TURBINES = [[-560, -420], [-700, -300], [-430, -560]].map(([x, z]) => ({
  x, z, h: terrainHeight(x, z),
}));

export const BOATS = (() => {
  const rand = rng(99);
  const out = [];
  let guard = 400;
  while (out.length < 14 && guard-- > 0) {
    const x = (rand() * 2 - 1) * 3000;
    const z = (rand() * 2 - 1) * 3000;
    if (terrainHeight(x, z) < -8) out.push({ x, z, v: rand(), rot: rand() * Math.PI * 2 });
  }
  return out;
})();

export const CLOUDS = (() => {
  const rand = rng(31337);
  const out = [];
  for (let i = 0; i < 46; i++) {
    out.push({
      x: (rand() * 2 - 1) * 4200,
      y: 540 + rand() * 300,
      z: (rand() * 2 - 1) * 4200,
      s: 130 + rand() * 260,
      v: rand(),
    });
  }
  return out;
})();

// Pre-built terrain grid (static world), drawn each frame around the camera.
export const GRID_STEP = 80;
export const GRID_EXTENT = 3680;
export const grid = (() => {
  const n = Math.floor((GRID_EXTENT * 2) / GRID_STEP) + 1;
  const heights = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      heights[j * n + i] = terrainHeight(-GRID_EXTENT + i * GRID_STEP, -GRID_EXTENT + j * GRID_STEP);
    }
  }
  return { n, heights };
})();

export function gridHeight(i, j) {
  const { n, heights } = grid;
  if (i < 0 || j < 0 || i >= n || j >= n) return -22;
  return heights[j * n + i];
}
