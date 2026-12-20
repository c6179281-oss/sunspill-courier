// Sunspill Courier — an original golden-hour flight game.
// Take off from the home-island strip, thread eight glowing courier rings
// around the archipelago, then bring the little SP-07 home and land her.
// Chase and cockpit cameras, lit instruments, mouse + keyboard, WebAudio.
// Static files only: no network, no libraries, no external assets.

import {
  RUNWAY, RINGS, TREES, ROCKS, HOUSES, LIGHTHOUSE, TURBINES, BOATS, CLOUDS,
  terrainHeight, terrainColor, grid, gridHeight, GRID_STEP, GRID_EXTENT, rng,
} from './world.js';
import {
  initAudio, setEngine, ringChime, missBuzz, uiClick, gearClunk,
  stallWarn, landingSqueak, crashThud, toggleMute, isMuted,
} from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
function angNorm(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
const headingDeg = (h) => ((Math.round(h * 180 / Math.PI) % 360) + 360) % 360;
const knots = (ms) => Math.round(ms * 1.944);
const feet = (m) => Math.round(m * 3.281);

let W = 1280, H = 800, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 1.6);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- state
const G = {
  mode: 'title', // title | flying | done
  paused: false,
  camera: 'chase',
  x: 0, y: RUNWAY.elev + 3, z: 600,
  heading: 0, pitch: 0, roll: 0,
  speed: 0, throttle: 0, vy: 0,
  gear: true, onGround: true, airborneOnce: false,
  ring: 0, score: 0, time: 0, started: false,
  message: '', messageUntil: 0, subMessage: '',
  result: null, best: 0, stallBeep: 0, missedRing: -1,
  prevRingDist: null, shake: 0, flash: 0,
};
try { G.best = Number(localStorage.getItem('sunspill-best') || 0) || 0; } catch (e) { /* offline file */ }

const keys = new Set();
const mouse = { x: 0, y: 0, active: false, last: -1e9 };
let particles = [];

function say(text, sub, seconds, now) {
  G.message = text; G.subMessage = sub || '';
  G.messageUntil = now + (seconds || 3);
  statusEl.textContent = text + (sub ? ' ' + sub : '');
}

function reset(toTitle) {
  G.mode = toTitle ? 'title' : 'flying';
  G.paused = false;
  G.x = 0; G.y = RUNWAY.elev + 3; G.z = 600;
  G.heading = 0; G.pitch = 0; G.roll = 0;
  G.speed = 0; G.throttle = 0; G.vy = 0;
  G.gear = true; G.onGround = true; G.airborneOnce = false;
  G.ring = 0; G.score = 0; G.time = 0; G.started = false;
  G.result = null; G.prevRingDist = null; G.missedRing = -1;
  G.message = ''; particles = [];
  if (!toTitle) say('Cleared for takeoff, runway 36', 'Shift for throttle · mouse or ←→↑↓ to steer · G gear', 4.5, perfNow());
}

function perfNow() { return SHOT ? 12.34 : performance.now() / 1000; }

function finish(kind, title, lines, bonus) {
  G.mode = 'done';
  G.score += bonus || 0;
  const grade = G.ring >= 8 && kind === 'landed'
    ? (G.score >= 11500 ? 'S' : G.score >= 10000 ? 'A' : 'B')
    : (G.ring >= 5 ? 'C' : '—');
  G.result = { kind, title, lines, grade, rings: G.ring, time: G.time, score: G.score };
  if (G.score > G.best) {
    G.best = G.score;
    try { localStorage.setItem('sunspill-best', String(G.best)); } catch (e) { /* ignore */ }
  }
  setEngine(0, 0, false);
  statusEl.textContent = title + '. Score ' + G.score;
}

function burst(x, y, z, colour, n, spread) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, b = Math.random() * Math.PI - Math.PI / 2;
    const s = (0.4 + Math.random()) * (spread || 16);
    particles.push({
      x, y, z, vx: Math.cos(a) * Math.cos(b) * s, vy: Math.sin(b) * s + 4,
      vz: Math.sin(a) * Math.cos(b) * s, life: 1.1 + Math.random() * 0.7,
      colour, size: 2 + Math.random() * 3,
    });
  }
}

// ---------------------------------------------------------------- input
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  initAudio();
  if (k === 'enter') {
    if (G.mode === 'title' || G.mode === 'done') { uiClick(); reset(false); }
    return;
  }
  if (k === 'r' && G.mode !== 'title') { reset(false); return; }
  if (k === 'm') { say(toggleMute() ? 'Sound off' : 'Sound on', '', 1.4, perfNow()); return; }
  if (k === 'p' && G.mode === 'flying') { G.paused = !G.paused; return; }
  if (k === 'c' && G.mode === 'flying') {
    G.camera = G.camera === 'chase' ? 'cockpit' : 'chase';
    say(G.camera === 'cockpit' ? 'Cockpit view' : 'Chase view', '', 1.4, perfNow());
    return;
  }
  if (k === 'g' && G.mode === 'flying' && !G.onGround) {
    G.gear = !G.gear; gearClunk(G.gear);
    say(G.gear ? 'Gear down — three greens' : 'Gear up', '', 1.6, perfNow());
    return;
  }
  keys.add(k);
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointermove', (e) => {
  mouse.x = (e.clientX / W) * 2 - 1;
  mouse.y = (e.clientY / H) * 2 - 1;
  mouse.active = true; mouse.last = perfNow();
});
canvas.addEventListener('pointerdown', () => {
  initAudio();
  if (G.mode === 'title' || G.mode === 'done') { uiClick(); reset(false); }
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); initAudio();
  if (G.mode === 'flying') G.throttle = clamp(G.throttle - Math.sign(e.deltaY) * 0.07, 0, 1);
}, { passive: false });

// ---------------------------------------------------------------- physics
function step(dt, now) {
  if (G.mode !== 'flying' || G.paused) return;
  const keyPitch = (keys.has('arrowup') || keys.has('w') ? 1 : 0)
                 - (keys.has('arrowdown') || keys.has('s') ? 1 : 0);
  const keyRoll = (keys.has('arrowright') || keys.has('d') ? 1 : 0)
                - (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
  const mouseFresh = mouse.active && now - mouse.last < 4;
  const pitchIn = keyPitch !== 0 ? keyPitch : (mouseFresh ? clamp(-mouse.y * 1.5, -1, 1) : 0);
  const rollIn = keyRoll !== 0 ? keyRoll : (mouseFresh ? clamp(mouse.x * 1.6, -1, 1) : 0);

  if (keys.has('shift') || keys.has('r')) { /* r is restart; shift only */ }
  if (keys.has('shift')) G.throttle = clamp(G.throttle + dt * 0.55, 0, 1);
  if (keys.has('control')) G.throttle = clamp(G.throttle - dt * 0.55, 0, 1);
  if (keys.has('f')) G.throttle = clamp(G.throttle + dt * 0.55, 0, 1);
  if (keys.has('v')) G.throttle = clamp(G.throttle - dt * 0.55, 0, 1);
  const braking = keys.has(' ');
  if (G.throttle > 0.05 && !G.started) { G.started = true; }
  if (G.started) G.time += dt;

  // Attitude eases toward the pilot's ask; the SP-07 is a gentle tourer.
  const pitchTarget = pitchIn * 0.40;
  const rollTarget = rollIn * 1.02;
  G.pitch = lerp(G.pitch, pitchTarget, Math.min(1, dt * 2.6));
  G.roll = lerp(G.roll, rollTarget, Math.min(1, dt * 3.2));

  const groundH = terrainHeight(G.x, G.z);
  const agl = G.y - groundH;

  if (G.onGround) {
    const accel = G.throttle * 13 - G.speed * 0.055 - (braking ? 9 : 0);
    G.speed = Math.max(0, G.speed + accel * dt);
    G.heading += rollIn * dt * 0.22 * Math.min(1, G.speed / 18);
    G.roll = lerp(G.roll, rollIn * 0.06, Math.min(1, dt * 4));
    G.pitch = lerp(G.pitch, pitchIn > 0 && G.speed > 24 ? 0.20 : 0, Math.min(1, dt * 3));
    G.y = groundH + 3;
    G.vy = 0;
    if (G.speed > 29 && pitchIn > 0.15) {
      G.onGround = false; G.airborneOnce = true;
      say('Airborne!', 'Climb to the gold ring — ' + RINGS[0].name, 3.2, now);
    }
  } else {
    // Airspeed: engine pulls toward a throttle speed, climbing bleeds it.
    const target = 16 + G.throttle * 66 - (G.gear ? 4 : 0) - (braking ? 14 : 0);
    G.speed += ((target - G.speed) * 0.30 - Math.sin(G.pitch) * 17) * dt;
    G.speed = clamp(G.speed, 8, 96);
    const turn = Math.sin(G.roll) * 0.62 * clamp(46 / Math.max(G.speed, 24), 0.55, 1.5);
    G.heading = angNorm(G.heading + turn * dt);
    const stall = G.speed < 25;
    let vy = Math.sin(G.pitch) * G.speed * 0.92;
    if (stall) {
      vy -= (25 - G.speed) * 0.85;
      G.pitch = lerp(G.pitch, -0.16, Math.min(1, dt * 1.4));
      if (now - G.stallBeep > 0.85) { G.stallBeep = now; stallWarn(); }
    }
    // Ground effect cushions the last metres over the strip.
    if (agl < 14 && vy < 0) vy *= 0.55 + agl / 30;
    G.vy = vy;
    G.y += vy * dt;
    if (G.y > 980) { G.y = 980; G.pitch = Math.min(G.pitch, 0); }
  }

  const horiz = Math.cos(G.pitch) * G.speed;
  G.x += Math.sin(G.heading) * horiz * dt;
  G.z += -Math.cos(G.heading) * horiz * dt;
  const distHome = Math.hypot(G.x, G.z);
  if (distHome > 4300) { // soft edge of the chart: nudge the nose home
    const home = Math.atan2(-G.x, G.z);
    G.heading = angNorm(G.heading + angNorm(home - G.heading) * dt * 0.5);
    if (now > G.messageUntil) say('Edge of the chart', 'Turning back toward the archipelago', 2.5, now);
  }

  // Exhaust puffs and wingtip ribbons.
  if (G.throttle > 0.15 && Math.random() < 0.75) {
    particles.push({
      x: G.x - Math.sin(G.heading) * 7, y: G.y - 1, z: G.z + Math.cos(G.heading) * 7,
      vx: -Math.sin(G.heading) * 6, vy: -1, vz: Math.cos(G.heading) * 6,
      life: 0.9, colour: 'rgba(255,244,230,0.5)', size: 2.5, puff: true,
    });
  }

  checkRing(now);
  checkGround(now, groundH);
  setEngine(G.throttle, knots(G.speed), G.mode === 'flying');
}

function checkRing(now) {
  if (G.ring >= RINGS.length || G.onGround) { G.prevRingDist = null; return; }
  const r = RINGS[G.ring];
  const dx = G.x - r.x, dy = G.y - r.y, dz = G.z - r.z;
  const along = dx * r.nx + dy * r.ny + dz * r.nz;
  if (G.prevRingDist !== null && Math.sign(along) !== Math.sign(G.prevRingDist)
      && Math.abs(along) < 90) {
    const radial = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along));
    if (radial <= r.r) {
      const centreBonus = Math.round(500 * (1 - radial / r.r));
      G.score += 1000 + centreBonus;
      ringChime(G.ring, radial < r.r * 0.38);
      burst(r.x, r.y, r.z, '#ffd76a', 42, 20);
      burst(r.x, r.y, r.z, '#7ef0d4', 24, 14);
      G.flash = 0.35;
      const doneName = r.name;
      G.ring += 1; G.prevRingDist = null; G.missedRing = -1;
      if (G.ring >= RINGS.length) {
        say('All eight rings — parcels delivered!', 'Now bring her home: gear down (G), land on runway 36', 5, now);
      } else {
        say(doneName + ' ✓  +' + (1000 + centreBonus),
            'Next: ' + RINGS[G.ring].name + '  (' + G.ring + '/8)', 3.2, now);
      }
      return;
    }
    if (radial <= r.r * 2.1 && G.missedRing !== G.ring) {
      G.missedRing = G.ring; missBuzz();
      say('Just outside ' + r.name, 'Loop back and thread the gold ring', 2.8, now);
    }
  }
  G.prevRingDist = along;
}

function checkGround(now, groundH) {
  if (G.onGround || G.mode !== 'flying') return;
  if (G.y > groundH + 3.2) return;
  const onStrip = Math.abs(G.x - RUNWAY.x) < RUNWAY.width / 2 + 7
    && G.z < RUNWAY.z0 + 30 && G.z > RUNWAY.z1 - 30;
  const axisErr = Math.min(Math.abs(angNorm(G.heading)), Math.abs(angNorm(G.heading - Math.PI)));
  const gentle = G.vy > -7.5 && Math.abs(G.roll) < 0.38 && G.pitch > -0.22 && G.pitch < 0.30;
  G.y = groundH + 3;
  if (onStrip && gentle && axisErr < 0.62 && G.speed < 60) {
    if (!G.gear) {
      crashThud(); G.shake = 0.7;
      finish('belly', 'Gear-up arrival', [
        'You slid down the strip on her belly — the parcels survived, the paint did not.',
        'Rings threaded: ' + G.ring + ' / 8',
      ], 400);
      return;
    }
    const smooth = clamp(1 - Math.abs(G.vy) / 7.5, 0, 1);
    const centre = clamp(1 - Math.abs(G.x) / (RUNWAY.width / 2), 0, 1);
    const landingBonus = 1500 + Math.round(1000 * smooth) + Math.round(500 * centre);
    const timeBonus = G.ring >= 8 ? Math.max(0, Math.round((300 - G.time) * 8)) : 0;
    landingSqueak(smooth > 0.55);
    burst(G.x, G.y + 2, G.z, '#ffffff', 26, 9);
    finish('landed', G.ring >= 8 ? 'Home, with every parcel delivered' : 'Safely down on runway 36', [
      'Touchdown ' + (smooth > 0.72 ? 'like a feather' : smooth > 0.42 ? 'firm but fair' : 'with a thump')
        + ' at ' + knots(G.speed) + ' kt, ' + Math.abs(feet(G.vy)) + ' ft/min sink.',
      'Rings threaded: ' + G.ring + ' / 8' + (G.ring >= 8 ? ' — the full courier loop' : ''),
      'Landing bonus +' + landingBonus + (timeBonus ? ' · time bonus +' + timeBonus : ''),
    ], landingBonus + timeBonus);
    G.speed = Math.min(G.speed, 16); G.throttle = 0;
    return;
  }
  crashThud(); G.shake = 1;
  burst(G.x, G.y + 4, G.z, '#ffb27a', 46, 18);
  const where = groundH < 0 ? 'You ditched in the lagoon — the gulls applaud, the parcels swim.'
    : onStrip ? 'You arrived too fast, too steep or sideways for the strip.'
    : 'You met the island the hard way.';
  finish('crashed', 'Down in the archipelago', [
    where,
    'Rings threaded: ' + G.ring + ' / 8 · score kept for the flight home by boat.',
  ], 0);
  G.throttle = 0; G.speed = 0;
}

// ---------------------------------------------------------------- camera
function camera() {
  const chase = G.camera === 'chase' || G.mode === 'title';
  const back = chase ? 46 : 0;
  const up = chase ? 15 : 2.2;
  const fx = Math.sin(G.heading), fz = -Math.cos(G.heading);
  const cx = G.x - fx * back, cy = G.y + up, cz = G.z - fz * back;
  const pitch = chase ? G.pitch * 0.55 - 0.10 : G.pitch * 0.92;
  const f = H * 1.02;
  const F = [fx * Math.cos(pitch), Math.sin(pitch), fz * Math.cos(pitch)];
  const R = [Math.cos(G.heading), 0, Math.sin(G.heading)];
  const U = [-fx * Math.sin(pitch), Math.cos(pitch), -fz * Math.sin(pitch)];
  return {
    x: cx, y: cy, z: cz, pitch, f,
    project(px, py, pz) {
      const dx = px - cx, dy = py - cy, dz = pz - cz;
      const depth = dx * F[0] + dy * F[1] + dz * F[2];
      if (depth < 2) return null;
      const sx = W / 2 + (dx * R[0] + dy * R[1] + dz * R[2]) / depth * f;
      const sy = H / 2 - (dx * U[0] + dy * U[1] + dz * U[2]) / depth * f;
      return { x: sx, y: sy, depth, scale: f / depth };
    },
    projectSoft(px, py, pz) {
      const dx = px - cx, dy = py - cy, dz = pz - cz;
      const depth = Math.max(7, dx * F[0] + dy * F[1] + dz * F[2]);
      return {
        x: W / 2 + (dx * R[0] + dy * R[1] + dz * R[2]) / depth * f,
        y: H / 2 - (dx * U[0] + dy * U[1] + dz * U[2]) / depth * f,
        depth, scale: f / depth,
      };
    },
    depthOf(px, py, pz) {
      return (px - cx) * F[0] + (py - cy) * F[1] + (pz - cz) * F[2];
    },
  };
}

// Pre-coloured terrain cells (static world), culled + sorted per frame.
const CELLS = (() => {
  const cells = [];
  const n = grid.n;
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const x = -GRID_EXTENT + i * GRID_STEP;
      const z = -GRID_EXTENT + j * GRID_STEP;
      const h00 = gridHeight(i, j), h10 = gridHeight(i + 1, j);
      const h01 = gridHeight(i, j + 1), h11 = gridHeight(i + 1, j + 1);
      const h = (h00 + h10 + h01 + h11) / 4;
      if (h < -1.2) continue; // open sea is the water layer
      const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / GRID_STEP;
      const hash = Math.abs(Math.sin(i * 127.1 + j * 311.7)) % 1;
      const shade = clamp((0.86 + (h00 - h11) / GRID_STEP * 0.55 + (h01 - h10) / GRID_STEP * 0.2) * (0.93 + hash * 0.13), 0.62, 1.12);
      cells.push({
        x, z, h, colour: h < 0.5 ? 'rgb(88,178,172)' : (hash > 0.885 && h > 9 && h < 44 ? 'rgb(182,170,98)' : terrainColor(h, slope, shade)),
        corners: [[x, h00, z], [x + GRID_STEP, h10, z],
                  [x + GRID_STEP, h11, z + GRID_STEP], [x, h01, z + GRID_STEP]],
      });
    }
  }
  return cells;
})();

const SUN = { az: -1.18, el: 0.30 }; // west-northwest, golden hour
const sparkleRand = rng(2026);
const SPARKLES = Array.from({ length: 340 }, () => ({
  x: (sparkleRand() * 2 - 1) * 3600, z: (sparkleRand() * 2 - 1) * 3600, v: sparkleRand(),
}));

function poly(points, fill) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawSkyAndSea(cam, now) {
  const horizonY = H / 2 + Math.tan(cam.pitch) * cam.f;
  const sky = ctx.createLinearGradient(0, 0, 0, Math.max(horizonY, 1));
  sky.addColorStop(0, '#2e5aa8');
  sky.addColorStop(0.42, '#6fa8dc');
  sky.addColorStop(0.74, '#f6c177');
  sky.addColorStop(1, '#ffd9a0');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, Math.max(0, horizonY + 2));

  // Sun with a warm halo, wherever the nose points relative to it.
  const sunDir = [Math.sin(SUN.az) * Math.cos(SUN.el), Math.sin(SUN.el), -Math.cos(SUN.az) * Math.cos(SUN.el)];
  const sp = cam.project(cam.x + sunDir[0] * 5000, cam.y + sunDir[1] * 5000, cam.z + sunDir[2] * 5000);
  if (sp && sp.x > -300 && sp.x < W + 300) {
    const glow = ctx.createRadialGradient(sp.x, sp.y, 0, sp.x, sp.y, H * 0.55);
    glow.addColorStop(0, 'rgba(255,236,190,0.95)');
    glow.addColorStop(0.08, 'rgba(255,205,130,0.55)');
    glow.addColorStop(1, 'rgba(255,180,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.beginPath(); ctx.arc(sp.x, sp.y, H * 0.035, 0, TAU);
    ctx.fillStyle = '#fff3d6'; ctx.fill();
  }

  const sea = ctx.createLinearGradient(0, horizonY, 0, H);
  sea.addColorStop(0, '#eeb287');
  sea.addColorStop(0.045, '#6fb2ba');
  sea.addColorStop(0.16, '#3d8aa4');
  sea.addColorStop(0.45, '#22708c');
  sea.addColorStop(1, '#14425e');
  ctx.fillStyle = sea;
  ctx.fillRect(0, Math.max(0, horizonY), W, H - Math.max(0, horizonY));

  // Sun glitter + wave sparkle on the water.
  ctx.lineCap = 'round';
  for (const s of SPARKLES) {
    if (terrainHeight(s.x, s.z) > -3) continue;
    const p = cam.project(s.x, 0.4, s.z);
    if (!p || p.depth > 3400 || p.x < -40 || p.x > W + 40 || p.y < horizonY || p.y > H) continue;
    const tw = 0.5 + 0.5 * Math.sin(now * 2.4 + s.v * 40);
    const len = clamp(p.scale * 9, 2, 26);
    ctx.strokeStyle = `rgba(255,226,170,${0.10 + tw * 0.30 * clamp(900 / p.depth, 0.2, 1)})`;
    ctx.lineWidth = clamp(p.scale * 1.4, 1, 3);
    ctx.beginPath(); ctx.moveTo(p.x - len / 2, p.y); ctx.lineTo(p.x + len / 2, p.y); ctx.stroke();
  }
  return horizonY;
}

function drawTerrain(cam) {
  const visible = [];
  for (const cell of CELLS) {
    const dx = cell.x + GRID_STEP / 2 - cam.x;
    const dz = cell.z + GRID_STEP / 2 - cam.z;
    if (dx * dx + dz * dz > 3900 * 3900) continue;
    const depth = cam.depthOf(cell.x + GRID_STEP / 2, cell.h, cell.z + GRID_STEP / 2);
    if (depth < -GRID_STEP) continue;
    visible.push({ cell, depth });
  }
  visible.sort((a, b) => b.depth - a.depth);
  for (const { cell, depth } of visible) {
    const pts = [];
    let ok = true;
    for (const [x, y, z] of cell.corners) {
      const p = cam.projectSoft(x, Math.max(y, -1.5), z);
      if (!p) { ok = false; break; }
      pts.push(p);
    }
    if (!ok) continue;
    poly(pts, cell.colour);
    ctx.strokeStyle = cell.colour; ctx.lineWidth = 1.1; ctx.stroke();
    if (depth > 1100) { // golden haze with distance
      poly(pts, `rgba(246,193,140,${clamp((depth - 1100) / 4200, 0, 0.52)})`);
    }
  }
}

function drawRunway(cam, now) {
  const { x, z0, z1, width, elev } = RUNWAY;
  const hw = width / 2;
  const P = (px, pz, py) => cam.projectSoft(px, py === undefined ? elev + 0.4 : py, pz);
  // Apron + strip in segments so perspective and haze stay honest.
  const seg = 14;
  for (let i = 0; i < seg; i++) {
    const za = z0 + (z1 - z0) * i / seg;
    const zb = z0 + (z1 - z0) * (i + 1) / seg;
    const apron = [P(x - hw - 15, za), P(x + hw + 15, za), P(x + hw + 15, zb), P(x - hw - 15, zb)];
    if (apron.every(Boolean)) poly(apron, '#8d9291');
    const strip = [P(x - hw, za), P(x + hw, za), P(x + hw, zb), P(x - hw, zb)];
    if (strip.every(Boolean)) poly(strip, i % 2 ? '#3c4148' : '#42474f');
  }
  const line = (a, b, colour, wMeters) => {
    if (!a || !b) return;
    ctx.strokeStyle = colour;
    ctx.lineWidth = clamp(((a.scale + b.scale) / 2) * wMeters, 1, 14);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  };
  line(P(x - hw + 1.5, z0), P(x - hw + 1.5, z1), '#f4f6f8', 0.7);
  line(P(x + hw - 1.5, z0), P(x + hw - 1.5, z1), '#f4f6f8', 0.7);
  for (let z = z0 - 60; z > z1 + 40; z -= 90) { // centreline dashes
    line(P(x, z), P(x, z - 42), '#ffffff', 0.9);
  }
  for (const zEnd of [z0 - 26, z1 + 26]) { // threshold piano keys
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const a = P(x + i * 6 - 1.6, zEnd), b = P(x + i * 6 + 1.6, zEnd);
      const c = P(x + i * 6 + 1.6, zEnd + (zEnd > 0 ? -34 : 34));
      const d = P(x + i * 6 - 1.6, zEnd + (zEnd > 0 ? -34 : 34));
      if (a && b && c && d) poly([a, b, c, d], '#ffffff');
    }
  }
  // Edge lights, PAPI boxes and a windsock: the strip is lit and alive.
  for (let z = z0; z >= z1; z -= 105) {
    for (const side of [-1, 1]) {
      const p = P(x + side * (hw + 5), z, elev + 1.6);
      if (!p) continue;
      const r = clamp(p.scale * 1.5, 1.2, 5);
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.1, 0, TAU);
      ctx.fillStyle = 'rgba(255,214,120,0.28)'; ctx.fill();
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU);
      ctx.fillStyle = '#ffe9a8'; ctx.fill();
    }
  }
  for (let i = 0; i < 4; i++) { // PAPI beside the 36 threshold
    const p = P(x - hw - 14 - i * 7, z0 - 190, elev + 2);
    if (!p) continue;
    ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.scale * 1.7, 1.4, 6), 0, TAU);
    ctx.fillStyle = i < 2 ? '#ffffff' : '#ff5040'; ctx.fill();
  }
  const sockBase = P(x + hw + 34, 420, elev);
  const sockTop = P(x + hw + 34, 420, elev + 17);
  if (sockBase && sockTop) {
    line(sockBase, sockTop, '#e8ecef', 0.5);
    const flutter = Math.sin(now * 3.1) * 0.18;
    const tip = P(x + hw + 34 + Math.sin(SUN.az + flutter) * 13, 420 - Math.cos(SUN.az + flutter) * 13, elev + 15.4);
    if (tip) {
      ctx.strokeStyle = '#ff7a3c';
      ctx.lineWidth = clamp(sockTop.scale * 2.4, 2, 9);
      ctx.beginPath(); ctx.moveTo(sockTop.x, sockTop.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
    }
  }
}

function drawBox(cam, x, z, baseH, w, d, hgt, rot, wall, roof) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const corner = (lx, lz, ly) => cam.project(x + lx * c - lz * s, baseH + ly, z + lx * s + lz * c);
  const b = [corner(-w/2,-d/2,0), corner(w/2,-d/2,0), corner(w/2,d/2,0), corner(-w/2,d/2,0)];
  const t = [corner(-w/2,-d/2,hgt), corner(w/2,-d/2,hgt), corner(w/2,d/2,hgt), corner(-w/2,d/2,hgt)];
  if (b.some(p => !p) || t.some(p => !p)) return;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    poly([b[i], b[j], t[j], t[i]], i % 2 ? wall : shade(wall, 0.78));
  }
  const ridge1 = corner(0, -d/2, hgt + hgt * 0.45);
  const ridge2 = corner(0, d/2, hgt + hgt * 0.45);
  if (ridge1 && ridge2) {
    poly([t[0], t[1], ridge1], roof);
    poly([t[2], t[3], ridge2], shade(roof, 0.85));
    poly([t[1], t[2], ridge2, ridge1], shade(roof, 1.08));
    poly([t[3], t[0], ridge1, ridge2], shade(roof, 0.72));
  }
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(((n >> 16) & 255) * f, 0, 255) | 0;
  const g = clamp(((n >> 8) & 255) * f, 0, 255) | 0;
  const b = clamp((n & 255) * f, 0, 255) | 0;
  return `rgb(${r},${g},${b})`;
}

const HOUSE_WALLS = ['#f6ead2', '#f2d5b8', '#e8f0e4', '#f7e3e3', '#e2ecf7'];
const HOUSE_ROOFS = ['#c2503c', '#a83e32', '#7a5a44', '#4e6e7e', '#b8643c'];

function drawProps(cam, now) {
  const items = [];
  const push = (x, y, z, draw) => {
    const depth = cam.depthOf(x, y, z);
    if (depth > 4 && depth < 3800) items.push({ depth, draw, anchor: cam.project(x, y, z) });
  };
  for (const t of TREES) push(t.x, t.h, t.z, (p) => {
    const s = p.scale;
    if (s < 0.10 || p.depth > 2900) return;
    const hgt = (19 + t.v * 15) * s, wid = (8 + t.v * 5) * s;
    ctx.fillStyle = '#5a4230';
    ctx.fillRect(p.x - s * 0.7, p.y - hgt * 0.16, s * 1.4, hgt * 0.18);
    for (let i = 0; i < 3; i++) {
      const yy = p.y - hgt * (0.14 + i * 0.27);
      const ww = wid * (1 - i * 0.26);
      ctx.beginPath();
      ctx.moveTo(p.x - ww, yy); ctx.lineTo(p.x + ww, yy); ctx.lineTo(p.x, yy - hgt * 0.42);
      ctx.closePath();
      ctx.fillStyle = ['#2c6e46', '#357a4e', '#41905c'][i];
      ctx.fill();
    }
  }, t);
  for (const r of ROCKS) push(r.x, r.h, r.z, (p) => {
    const s = p.scale * (5 + r.v * 7);
    if (s < 1) return;
    ctx.beginPath();
    ctx.moveTo(p.x - s, p.y); ctx.lineTo(p.x - s * 0.3, p.y - s * 0.75);
    ctx.lineTo(p.x + s * 0.55, p.y - s * 0.5); ctx.lineTo(p.x + s, p.y);
    ctx.closePath(); ctx.fillStyle = '#8b8d90'; ctx.fill();
  }, r);
  for (const h of HOUSES) push(h.x, h.h + 8, h.z, () => {
    drawBox(cam, h.x, h.z, h.h, 17 + h.v * 9, 14 + h.v * 7, 10 + h.v * 5, h.rot,
      HOUSE_WALLS[(h.v * 97 | 0) % HOUSE_WALLS.length],
      HOUSE_ROOFS[(h.v * 57 | 0) % HOUSE_ROOFS.length]);
  }, h);
  // Airfield buildings: hangar, tower, fuel drums by the apron.
  push(235, RUNWAY.elev + 10, 290, () =>
    drawBox(cam, 235, 290, RUNWAY.elev, 48, 36, 15, 0.12, '#d5dde2', '#3e7d8c'));
  push(-150, RUNWAY.elev + 26, 260, () => {
    drawBox(cam, -150, 260, RUNWAY.elev, 20, 20, 38, 0.3, '#f2e7d3', '#c2503c');
    const cab = cam.project(-150, RUNWAY.elev + 44, 260);
    if (cab) {
      ctx.fillStyle = 'rgba(140,220,255,0.9)';
      const w = cab.scale * 24;
      ctx.fillRect(cab.x - w / 2, cab.y - cab.scale * 7, w, cab.scale * 9);
    }
  });
  push(LIGHTHOUSE.x, LIGHTHOUSE.h + 62, LIGHTHOUSE.z, (p) => {
    const s = p.scale;
    if (s < 0.05) return;
    const base = cam.project(LIGHTHOUSE.x, LIGHTHOUSE.h, LIGHTHOUSE.z);
    if (!base) return;
    const wBot = 9 * s, wTop = 6 * s, top = p.y + 7 * s;
    for (let i = 0; i < 5; i++) {
      const y0 = lerp(base.y, top, i / 5), y1 = lerp(base.y, top, (i + 1) / 5);
      const wa = lerp(wBot, wTop, i / 5), wb = lerp(wBot, wTop, (i + 1) / 5);
      ctx.beginPath();
      ctx.moveTo(p.x - wa, y0); ctx.lineTo(p.x + wa, y0);
      ctx.lineTo(p.x + wb, y1); ctx.lineTo(p.x - wb, y1);
      ctx.closePath();
      ctx.fillStyle = i % 2 ? '#f6f2ea' : '#d64541';
      ctx.fill();
    }
    ctx.fillStyle = '#2c3440';
    ctx.fillRect(p.x - wTop * 1.25, p.y - 5 * s, wTop * 2.5, 12 * s);
    const lampY = p.y;
    const beamA = now * 0.55;
    const bx = p.x + Math.cos(beamA) * 240 * s, by = lampY + Math.sin(beamA) * 26 * s;
    const grad = ctx.createLinearGradient(p.x, lampY, bx, by);
    grad.addColorStop(0, 'rgba(255,240,180,0.5)');
    grad.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(p.x, lampY); ctx.lineTo(bx, by - 13 * s); ctx.lineTo(bx, by + 13 * s);
    ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(p.x, lampY, Math.max(2, 3.4 * s), 0, TAU);
    ctx.fillStyle = '#fff2b8'; ctx.fill();
  });
  for (const t of TURBINES) push(t.x, t.h + 42, t.z, (p) => {
    const s = p.scale;
    if (s < 0.05) return;
    const base = cam.project(t.x, t.h, t.z);
    if (!base) return;
    ctx.strokeStyle = '#eef2f4'; ctx.lineWidth = Math.max(1, 2.2 * s);
    ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    ctx.lineWidth = Math.max(1, 1.7 * s);
    for (let i = 0; i < 3; i++) {
      const a = now * 1.7 + i * TAU / 3 + t.x;
      ctx.beginPath(); ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(a) * 30 * s, p.y + Math.sin(a) * 30 * s); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.4, 2.6 * s), 0, TAU);
    ctx.fillStyle = '#ffffff'; ctx.fill();
  });
  for (const b of BOATS) push(b.x, 0.5, b.z, (p) => {
    const s = p.scale;
    if (s < 0.08) return;
    ctx.save(); ctx.translate(p.x, p.y);
    ctx.fillStyle = '#7a4a34';
    ctx.beginPath();
    ctx.moveTo(-13 * s, 0); ctx.lineTo(13 * s, 0); ctx.lineTo(8 * s, 4.5 * s); ctx.lineTo(-8 * s, 4.5 * s);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#4a3826'; ctx.lineWidth = Math.max(1, s);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -24 * s); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -24 * s); ctx.lineTo(11 * s, -2 * s); ctx.lineTo(0, -2 * s);
    ctx.closePath(); ctx.fillStyle = 'rgba(255,250,238,0.96)'; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -21 * s); ctx.lineTo(-8 * s, -2 * s); ctx.lineTo(0, -2 * s);
    ctx.closePath(); ctx.fillStyle = '#ff8a5c'; ctx.fill();
    ctx.restore();
  }, b);

  items.sort((a, b) => b.depth - a.depth);
  for (const item of items) {
    // draw callbacks that need a projected point get the item's anchor
    item.draw(item.anchor || null);
  }
}

function ringPoints(r, cam, radiusScale) {
  // Circle in the plane facing the ring's normal.
  let ux = -r.nz, uy = 0, uz = r.nx;
  const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uz /= ul;
  const vx = r.ny * uz - r.nz * uy, vy = r.nz * ux - r.nx * uz, vz = r.nx * uy - r.ny * ux;
  const pts = [];
  for (let i = 0; i <= 44; i++) {
    const a = i / 44 * TAU;
    const rr = r.r * (radiusScale || 1);
    pts.push(cam.project(
      r.x + (ux * Math.cos(a) + vx * Math.sin(a)) * rr,
      r.y + (uy * Math.cos(a) + vy * Math.sin(a)) * rr,
      r.z + (uz * Math.cos(a) + vz * Math.sin(a)) * rr));
  }
  return pts;
}

function drawRings(cam, now) {
  const order = RINGS.map((r, i) => ({ r, i, depth: cam.depthOf(r.x, r.y, r.z) }))
    .filter(o => o.i >= G.ring && o.depth > 6)
    .sort((a, b) => b.depth - a.depth);
  for (const { r, i, depth } of order) {
    const next = i === G.ring;
    const pts = ringPoints(r, cam, 1);
    if (pts.some(p => !p)) continue;
    const pulse = next ? 1 + Math.sin(now * 4.2) * 0.05 : 1;
    ctx.save();
    if (next) {
      ctx.beginPath();
      pts.forEach((p, j) => j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,205,90,0.13)';
      ctx.fill();
      ctx.shadowColor = 'rgba(255,190,60,0.95)';
      ctx.shadowBlur = 26;
    }
    ctx.beginPath();
    pts.forEach((p, j) => j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath();
    ctx.strokeStyle = next ? '#ffd76a' : 'rgba(94,234,212,0.55)';
    ctx.lineWidth = clamp(cam.f / depth * 3.4 * pulse, 2, 30);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = next ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = clamp(cam.f / depth * 1.1, 1, 9);
    ctx.stroke();
    // Courier chevrons orbiting the live ring, pointing the way through.
    if (next) {
      for (let k = 0; k < 4; k++) {
        const a = now * 1.6 + k * TAU / 4;
        const idx = Math.floor(((a % TAU) / TAU) * 44) % 44;
        const p = pts[idx];
        const s = clamp(cam.f / depth * 7, 5, 34);
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(a + Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.55); ctx.lineTo(s * 0.42, s * 0.3); ctx.lineTo(-s * 0.42, s * 0.3);
        ctx.closePath(); ctx.fillStyle = '#fff3c4'; ctx.fill();
        ctx.restore();
      }
      const c = cam.project(r.x, r.y + r.r + 26, r.z);
      if (c && depth < 2600) {
        const dist = Math.round(Math.hypot(G.x - r.x, G.y - r.y, G.z - r.z));
        ctx.font = `700 ${clamp(H * 0.021, 13, 21)}px "Trebuchet MS", Verdana, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(20,26,44,0.55)';
        const label = `${i + 1} · ${r.name} · ${dist} m`;
        const w = ctx.measureText(label).width + 22;
        roundRect(c.x - w / 2, c.y - 17, w, 30, 15); ctx.fill();
        ctx.fillStyle = '#ffe9a8';
        ctx.fillText(label, c.x, c.y + 4);
      }
    }
    ctx.restore();
  }
}

function drawClouds(cam, now) {
  const sorted = CLOUDS.map(c => ({ c, depth: cam.depthOf(c.x, c.y, c.z) }))
    .filter(o => o.depth > 60).sort((a, b) => b.depth - a.depth);
  for (const { c } of sorted) {
    const drift = ((now * 7 + c.v * 900) % 900) - 450;
    const p = cam.project(c.x + drift, c.y, c.z);
    if (!p || p.x < -420 || p.x > W + 420 || p.y < -220 || p.y > H) continue;
    const s = c.s * p.scale;
    if (s < 6) continue;
    ctx.save();
    ctx.globalAlpha = clamp(1500 / p.depth, 0.25, 0.88);
    const puffs = [[0, 0, 1], [-0.62, 0.14, 0.72], [0.6, 0.16, 0.78], [-0.28, -0.2, 0.66], [0.32, -0.18, 0.7]];
    for (const [ox, oy, os] of puffs) {
      const g = ctx.createRadialGradient(p.x + ox * s, p.y + oy * s * 0.4 - s * 0.1, 0,
        p.x + ox * s, p.y + oy * s * 0.4, s * 0.62 * os);
      g.addColorStop(0, 'rgba(255,250,242,0.95)');
      g.addColorStop(0.65, 'rgba(255,226,196,0.55)');
      g.addColorStop(1, 'rgba(255,214,190,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(p.x + ox * s, p.y + oy * s * 0.4, s * 0.66 * os, s * 0.34 * os, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
  // A gull flock circling the harbour.
  ctx.strokeStyle = 'rgba(40,50,70,0.75)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 7; i++) {
    const a = now * 0.24 + i * 0.85;
    const gx = 520 + Math.cos(a) * (150 + i * 22);
    const gz = 160 + Math.sin(a) * (150 + i * 22);
    const p = cam.project(gx, 150 + Math.sin(now + i) * 9, gz);
    if (!p || p.depth > 2200) continue;
    const s = clamp(p.scale * 5.5, 2.5, 15);
    const flap = Math.sin(now * 9 + i * 1.7) * s * 0.45;
    ctx.beginPath();
    ctx.moveTo(p.x - s, p.y + flap);
    ctx.quadraticCurveTo(p.x - s * 0.3, p.y - s * 0.35, p.x, p.y);
    ctx.quadraticCurveTo(p.x + s * 0.3, p.y - s * 0.35, p.x + s, p.y + flap);
    ctx.stroke();
  }
}

function drawParticles(cam, dt) {
  const alive = [];
  for (const p of particles) {
    p.life -= dt;
    if (p.life <= 0) continue;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    p.vy -= (p.puff ? -1.5 : 7) * dt;
    const s = cam.project(p.x, p.y, p.z);
    if (s) {
      ctx.globalAlpha = clamp(p.life, 0, 1) * (p.puff ? 0.5 : 0.95);
      ctx.fillStyle = p.colour;
      ctx.beginPath();
      ctx.arc(s.x, s.y, clamp(p.size * s.scale * (p.puff ? 2.2 : 1), 1, 16), 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    alive.push(p);
  }
  particles = alive.slice(-420);
}

// The SP-07 herself: cream fuselage, coral cheatline, teal tips, drawn as a
// chase-view vector aircraft that banks and pitches with the flight model.
function drawPlane(now) {
  const u = H / 800;
  const cx = W / 2 + Math.sin(G.roll) * 26 * u;
  const cy = H * 0.545 - G.pitch * 130 * u + Math.sin(now * 7) * (G.throttle > 0.1 ? 1.6 : 0.4) * u;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(G.roll * 0.88);
  ctx.scale(u, u);
  const bankShade = clamp(1 - Math.abs(G.roll) * 0.16, 0.8, 1);

  // Propeller blur disc peeking around the cowling.
  ctx.save();
  ctx.globalAlpha = G.throttle > 0.03 || G.speed > 4 ? 0.34 : 0.12;
  ctx.beginPath(); ctx.ellipse(0, -6, 64, 58, 0, 0, TAU);
  ctx.fillStyle = 'rgba(230,238,245,0.5)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 3; ctx.stroke();
  for (let i = 0; i < 3; i++) {
    const a = now * (14 + G.throttle * 42) + i * TAU / 3;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(Math.cos(a) * 60, -6 + Math.sin(a) * 54);
    ctx.strokeStyle = 'rgba(60,64,72,0.4)'; ctx.lineWidth = 7; ctx.stroke();
  }
  ctx.restore();

  // Main wing with dihedral, ailerons and teal tips.
  const wing = (side) => {
    ctx.beginPath();
    ctx.moveTo(side * 16, 8);
    ctx.lineTo(side * 196, -26);
    ctx.quadraticCurveTo(side * 214, -29, side * 212, -16);
    ctx.lineTo(side * 198, 6);
    ctx.lineTo(side * 30, 34);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, -30, 0, 36);
    g.addColorStop(0, '#fff6e6'); g.addColorStop(0.55, '#f3dfC2'); g.addColorStop(1, '#d9b98d');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(120,84,50,0.55)'; ctx.lineWidth = 2; ctx.stroke();
    // Teal tip + coral stripe.
    ctx.beginPath();
    ctx.moveTo(side * 168, -21); ctx.lineTo(side * 196, -26);
    ctx.quadraticCurveTo(side * 214, -29, side * 212, -16);
    ctx.lineTo(side * 198, 6); ctx.lineTo(side * 170, 2);
    ctx.closePath(); ctx.fillStyle = '#1b8a94'; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(side * 40, 26); ctx.lineTo(side * 168, -4); ctx.lineTo(side * 170, 3); ctx.lineTo(side * 44, 33);
    ctx.closePath(); ctx.fillStyle = '#ff7a4d'; ctx.fill();
    // Aileron hinge line, deflects against the bank.
    ctx.beginPath();
    ctx.moveTo(side * 118, 12 + side * Math.sin(G.roll) * 7);
    ctx.lineTo(side * 196, -2 + side * Math.sin(G.roll) * 10);
    ctx.strokeStyle = 'rgba(120,84,50,0.6)'; ctx.lineWidth = 2.4; ctx.stroke();
    // Registration on the wing.
    ctx.save();
    ctx.translate(side * 104, -2); ctx.rotate(side * -0.13);
    ctx.font = '700 17px "Trebuchet MS", Verdana, sans-serif';
    ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(38,64,86,0.82)';
    ctx.fillText(side < 0 ? 'SP-' : '07', 0, 6);
    ctx.restore();
  };
  wing(-1); wing(1);

  // Tailplane + fin (nearest the chase camera).
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 8, 74);
    ctx.lineTo(side * 82, 58);
    ctx.quadraticCurveTo(side * 92, 57, side * 90, 68);
    ctx.lineTo(side * 76, 82);
    ctx.lineTo(side * 12, 90);
    ctx.closePath();
    ctx.fillStyle = '#f7e8cf'; ctx.fill();
    ctx.strokeStyle = 'rgba(120,84,50,0.55)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(side * 62, 62); ctx.lineTo(side * 82, 58);
    ctx.quadraticCurveTo(side * 92, 57, side * 90, 68); ctx.lineTo(side * 74, 80); ctx.lineTo(side * 60, 76);
    ctx.closePath(); ctx.fillStyle = '#ff7a4d'; ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(-7, 92); ctx.lineTo(-5, 30);
  ctx.quadraticCurveTo(0, 12, 9, 26); ctx.lineTo(13, 92);
  ctx.closePath();
  const finG = ctx.createLinearGradient(-8, 0, 14, 0);
  finG.addColorStop(0, '#146a75'); finG.addColorStop(1, '#1fa3ad');
  ctx.fillStyle = finG; ctx.fill();
  ctx.beginPath(); ctx.arc(3, 52, 10, 0, TAU);
  ctx.fillStyle = '#ffd76a'; ctx.fill();
  ctx.fillStyle = '#146a75';
  ctx.font = '900 13px "Trebuchet MS", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('S', 3, 57);

  // Fuselage spine from tail to cowling.
  ctx.beginPath();
  ctx.moveTo(-17, 88);
  ctx.quadraticCurveTo(-26, 34, -24, -2);
  ctx.quadraticCurveTo(-23, -34, -12, -52);
  ctx.lineTo(12, -52);
  ctx.quadraticCurveTo(23, -34, 24, -2);
  ctx.quadraticCurveTo(26, 34, 17, 88);
  ctx.quadraticCurveTo(0, 98, -17, 88);
  ctx.closePath();
  const fus = ctx.createLinearGradient(-26, 0, 26, 0);
  fus.addColorStop(0, shade('#e8cfa8', bankShade));
  fus.addColorStop(0.42, '#fff6e6');
  fus.addColorStop(1, shade('#dcbd92', bankShade));
  ctx.fillStyle = fus; ctx.fill();
  ctx.strokeStyle = 'rgba(120,84,50,0.5)'; ctx.lineWidth = 2; ctx.stroke();
  // Coral cheatlines.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 22, 66);
    ctx.quadraticCurveTo(side * 25, 10, side * 17, -38);
    ctx.lineWidth = 6; ctx.strokeStyle = '#ff7a4d'; ctx.stroke();
  }
  // Canopy glass with sky reflection and the pilot's helmet.
  ctx.beginPath();
  ctx.ellipse(0, -16, 16.5, 30, 0, 0, TAU);
  const glass = ctx.createLinearGradient(-16, -46, 16, 14);
  glass.addColorStop(0, '#bfe8ff'); glass.addColorStop(0.5, '#3d7ea6'); glass.addColorStop(1, '#173d5c');
  ctx.fillStyle = glass; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.arc(0, -4, 8.5, 0, TAU);
  ctx.fillStyle = '#ffcf5c'; ctx.fill(); // helmet
  ctx.beginPath(); ctx.ellipse(-6, -30, 5, 13, 0.5, 0, TAU);
  ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.fill();
  // Cowling + spinner.
  ctx.beginPath(); ctx.ellipse(0, -52, 15, 11, 0, 0, TAU);
  ctx.fillStyle = '#146a75'; ctx.fill();
  ctx.beginPath(); ctx.arc(0, -56, 5.5, 0, TAU);
  ctx.fillStyle = '#ffd76a'; ctx.fill();

  // Landing gear legs + wheels when down.
  if (G.gear) {
    for (const side of [-1, 1]) {
      ctx.strokeStyle = '#39424e'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(side * 42, 26); ctx.lineTo(side * 54, 62); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(side * 56, 70, 9, 13, 0, 0, TAU);
      ctx.fillStyle = '#22262d'; ctx.fill();
      ctx.beginPath(); ctx.ellipse(side * 56, 70, 4, 6, 0, 0, TAU);
      ctx.fillStyle = '#cfd6dd'; ctx.fill();
    }
    ctx.strokeStyle = '#39424e'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, -40); ctx.lineTo(0, -14); ctx.stroke();
  }
  // Navigation lights + strobe.
  const strobe = (now % 1.1) < 0.07;
  const light = (x, y, colour, r) => {
    ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, TAU);
    ctx.fillStyle = colour + '44'; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = colour; ctx.fill();
  };
  light(-210, -16, '#ff4040', 4);
  light(210, -16, '#2eff7a', 4);
  if (strobe) light(0, 94, '#ffffff', 5);
  ctx.restore();
}

function drawShadow(cam) {
  const groundH = Math.max(terrainHeight(G.x, G.z), 0);
  const agl = G.y - groundH;
  if (agl > 420 || agl < 9) return;
  const p = cam.project(G.x + 14, groundH + 0.6, G.z + 10);
  if (!p) return;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(G.heading - camHeading(cam));
  ctx.globalAlpha = clamp(0.42 - agl / 1100, 0.06, 0.42);
  ctx.fillStyle = '#10202e';
  ctx.beginPath(); ctx.ellipse(0, 0, clamp(p.scale * 30, 6, 92), clamp(p.scale * 8, 2, 26), 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(0, 0, clamp(p.scale * 7, 2, 24), clamp(p.scale * 20, 3, 56), 0, 0, TAU); ctx.fill();
  ctx.restore();
}
function camHeading(cam) { return G.heading; }

// ---------------------------------------------------------------- HUD
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(x, y, w, h, alpha) {
  roundRect(x, y, w, h, 14);
  ctx.fillStyle = `rgba(13,22,40,${alpha === undefined ? 0.62 : alpha})`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,215,140,0.45)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

const FONT = '"Trebuchet MS", Verdana, sans-serif';
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

function gauge(cx, cy, r, label, valueText, frac, colour, ticks) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU);
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r);
  g.addColorStop(0, '#2c3e5c'); g.addColorStop(1, '#101a2e');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(255,215,140,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.86, 0, TAU);
  ctx.strokeStyle = 'rgba(255,190,110,0.25)'; ctx.lineWidth = r * 0.1; ctx.stroke();
  for (let i = 0; i <= (ticks || 10); i++) {
    const a = Math.PI * 0.75 + i / (ticks || 10) * Math.PI * 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.72, cy + Math.sin(a) * r * 0.72);
    ctx.lineTo(cx + Math.cos(a) * r * 0.84, cy + Math.sin(a) * r * 0.84);
    ctx.strokeStyle = '#ffe2ae'; ctx.lineWidth = 2; ctx.stroke();
  }
  const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(a) * r * 0.18, cy - Math.sin(a) * r * 0.18);
  ctx.lineTo(cx + Math.cos(a) * r * 0.74, cy + Math.sin(a) * r * 0.74);
  ctx.strokeStyle = colour; ctx.lineWidth = Math.max(2.4, r * 0.07);
  ctx.lineCap = 'round'; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.11, 0, TAU);
  ctx.fillStyle = '#ffd76a'; ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#cfe3ff';
  ctx.font = `700 ${Math.max(9, r * 0.24)}px ${FONT}`;
  ctx.fillText(label, cx, cy + r * 0.52);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${Math.max(10, r * 0.3)}px ${MONO}`;
  ctx.fillText(valueText, cx, cy + r * 0.82);
  ctx.restore();
}

function horizonGauge(cx, cy, r) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.clip();
  ctx.translate(cx, cy); ctx.rotate(-G.roll);
  const pitchPx = G.pitch * r * 1.5;
  ctx.fillStyle = '#4d94c9'; ctx.fillRect(-r * 1.5, -r * 1.5 + pitchPx, r * 3, r * 1.5);
  ctx.fillStyle = '#8a6a48'; ctx.fillRect(-r * 1.5, pitchPx, r * 3, r * 1.5);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(-r * 1.5, pitchPx - 1.2, r * 3, 2.4);
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU);
  ctx.strokeStyle = 'rgba(255,215,140,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.55, cy); ctx.lineTo(cx - r * 0.16, cy); ctx.lineTo(cx, cy + r * 0.14);
  ctx.lineTo(cx + r * 0.16, cy); ctx.lineTo(cx + r * 0.55, cy);
  ctx.stroke();
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${Math.max(9, r * 0.24)}px ${FONT}`;
  ctx.fillText('ATTITUDE', cx, cy + r * 0.78);
  ctx.restore();
}

function drawHUD(now) {
  const u = H / 800;
  // Compass tape across the top.
  const tapeW = Math.min(560, W * 0.46), tapeX = W / 2 - tapeW / 2, tapeY = 14;
  panel(tapeX, tapeY, tapeW, 44 * u + 8, 0.58);
  const hdg = headingDeg(G.heading);
  ctx.save();
  roundRect(tapeX + 4, tapeY + 3, tapeW - 8, 44 * u + 2, 10); ctx.clip();
  ctx.textAlign = 'center';
  for (let abs = Math.floor((hdg - 70) / 5) * 5; abs <= hdg + 70; abs += 5) {
    const d = abs - hdg;
    const deg = ((abs % 360) + 360) % 360;
    const x = W / 2 + d * (tapeW / 130);
    const major = deg % 30 === 0;
    ctx.strokeStyle = major ? '#ffe2ae' : 'rgba(207,227,255,0.55)';
    ctx.lineWidth = major ? 2.2 : 1.2;
    ctx.beginPath(); ctx.moveTo(x, tapeY + 30 * u); ctx.lineTo(x, tapeY + (major ? 16 : 23) * u); ctx.stroke();
    if (major) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[deg] || String(deg / 10).padStart(2, '0');
      ctx.fillStyle = deg === 0 ? '#ffd76a' : '#eaf3ff';
      ctx.font = `800 ${15 * u + 3}px ${FONT}`;
      ctx.fillText(label, x, tapeY + 15 * u + 4);
    }
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 9, tapeY + 46 * u + 8); ctx.lineTo(W / 2 + 9, tapeY + 46 * u + 8);
  ctx.lineTo(W / 2, tapeY + 34 * u + 8); ctx.closePath();
  ctx.fillStyle = '#ffd76a'; ctx.fill();
  ctx.textAlign = 'center';
  ctx.font = `800 ${17 * u + 4}px ${MONO}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText('HDG ' + String(hdg).padStart(3, '0') + '°', W / 2, tapeY + 68 * u + 12);

  // Score / rings / clock, top-left.
  panel(16, 14, 242, 92 * u + 14, 0.6);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd76a';
  ctx.font = `900 ${21 * u + 5}px ${FONT}`;
  ctx.fillText('☀ SUNSPILL', 30, 44 * u + 8);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${15 * u + 4}px ${MONO}`;
  const mm = String(Math.floor(G.time / 60)).padStart(2, '0');
  const ss = String(Math.floor(G.time % 60)).padStart(2, '0');
  ctx.fillText(`SCORE ${G.score}`, 30, 70 * u + 10);
  ctx.fillStyle = '#a8e6d8';
  ctx.fillText(`RINGS ${G.ring}/8   ${mm}:${ss}`, 30, 94 * u + 12);

  // Next objective + guidance arrow, top-right.
  const target = G.ring < RINGS.length
    ? { x: RINGS[G.ring].x, y: RINGS[G.ring].y, z: RINGS[G.ring].z, label: RINGS[G.ring].name }
    : { x: RUNWAY.x, y: RUNWAY.elev + 40, z: 420, label: 'Runway 36 — land' };
  const dist = Math.hypot(G.x - target.x, G.y - target.y, G.z - target.z);
  const bearing = Math.atan2(target.x - G.x, -(target.z - G.z));
  const rel = angNorm(bearing - G.heading);
  panel(W - 266, 14, 250, 92 * u + 14, 0.6);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd76a';
  ctx.font = `800 ${15 * u + 4}px ${FONT}`;
  ctx.fillText(G.ring < RINGS.length ? `NEXT RING ${G.ring + 1}/8` : 'RETURN HOME', W - 252, 42 * u + 8);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${17 * u + 4}px ${FONT}`;
  ctx.fillText(target.label, W - 252, 68 * u + 10);
  ctx.fillStyle = '#a8e6d8';
  ctx.font = `700 ${15 * u + 4}px ${MONO}`;
  ctx.fillText(`${Math.round(dist)} m`, W - 252, 94 * u + 12);
  // Guidance arrow.
  ctx.save();
  ctx.translate(W - 52, 58 * u + 8); ctx.rotate(rel);
  ctx.beginPath();
  ctx.moveTo(0, -19 * u - 4); ctx.lineTo(11 * u + 3, 12 * u + 3); ctx.lineTo(0, 5 * u + 1); ctx.lineTo(-11 * u - 3, 12 * u + 3);
  ctx.closePath();
  ctx.fillStyle = Math.abs(rel) < 0.16 ? '#7ef0a0' : '#ffd76a';
  ctx.fill();
  ctx.restore();

  // Speed + altitude tapes flanking the view.
  const tape = (x, label, value, unit, frac, colour) => {
    const hgt = H * 0.34, y = H * 0.30;
    panel(x, y, 88, hgt, 0.5);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(x + 14, y + 34, 60, hgt - 76);
    ctx.fillStyle = colour;
    const fillH = clamp(frac, 0, 1) * (hgt - 76);
    ctx.fillRect(x + 14, y + 34 + (hgt - 76 - fillH), 60, fillH);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#cfe3ff';
    ctx.font = `800 ${12 * u + 3}px ${FONT}`;
    ctx.fillText(label, x + 44, y + 22);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${19 * u + 4}px ${MONO}`;
    ctx.fillText(value, x + 44, y + hgt - 24);
    ctx.fillStyle = '#a8c6e8';
    ctx.font = `700 ${11 * u + 3}px ${FONT}`;
    ctx.fillText(unit, x + 44, y + hgt - 7);
  };
  tape(16, 'SPEED', String(knots(G.speed)), 'KNOTS', G.speed / 92, G.speed < 25 && !G.onGround ? '#ff7a5c' : '#57c8e8');
  tape(W - 104, 'ALTITUDE', String(feet(G.y)), 'FEET', G.y / 700, '#ffd76a');

  // Flight-path marker + pitch ladder at centre.
  ctx.save();
  ctx.translate(W / 2, H * 0.47);
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 1.6;
  for (const deg of [-10, 10]) {
    const y = -deg * 4.4 * u + G.pitch * 240 * u;
    ctx.beginPath();
    ctx.moveTo(-86 * u, y); ctx.lineTo(-34 * u, y);
    ctx.moveTo(34 * u, y); ctx.lineTo(86 * u, y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#7ef0a0'; ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.arc(0, 0, 13 * u + 3, 0, TAU); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-30 * u - 4, 0); ctx.lineTo(-14 * u - 3, 0);
  ctx.moveTo(14 * u + 3, 0); ctx.lineTo(30 * u + 4, 0);
  ctx.moveTo(0, -13 * u - 3); ctx.lineTo(0, -24 * u - 4);
  ctx.stroke();
  ctx.restore();

  // Lit instrument cluster along the bottom (the panel the brief asks for).
  const panelW = Math.min(660, W * 0.62), panelH = 118 * u + 18;
  const px = W / 2 - panelW / 2, py = H - panelH - 12;
  panel(px, py, panelW, panelH, 0.72);
  const r = panelH * 0.40, cy = py + panelH * 0.47;
  const slots = [0.13, 0.315, 0.5, 0.685, 0.87];
  gauge(px + panelW * slots[0], cy, r, 'AIRSPEED', knots(G.speed) + ' kt', G.speed / 92, '#57c8e8', 12);
  horizonGauge(px + panelW * slots[1], cy, r);
  gauge(px + panelW * slots[2], cy, r, 'ALTIMETER', feet(G.y) + ' ft', (G.y % 305) / 305, '#ffd76a', 10);
  gauge(px + panelW * slots[3], cy, r, 'VERT SPEED',
    (G.vy >= 0 ? '+' : '') + Math.round(G.vy * 197) + '', 0.5 + G.vy / 36, '#7ef0a0', 10);
  gauge(px + panelW * slots[4], cy, r, 'THROTTLE', Math.round(G.throttle * 100) + '%', G.throttle, '#ff9a5c', 10);

  // Gear lights + warnings, bottom-left.
  panel(16, H - 92 * u - 24, 196, 80 * u + 12, 0.62);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#cfe3ff';
  ctx.font = `800 ${13 * u + 3}px ${FONT}`;
  ctx.fillText('GEAR  (G)', 30, H - 66 * u - 14);
  for (let i = 0; i < 3; i++) {
    const gx = 44 + i * 34, gy = H - 38 * u - 12;
    ctx.beginPath(); ctx.arc(gx, gy, 10 * u + 3, 0, TAU);
    ctx.fillStyle = G.gear ? '#2eff7a' : 'rgba(255,90,70,0.25)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.4; ctx.stroke();
  }
  ctx.fillStyle = G.gear ? '#a8e6c8' : '#ffb0a0';
  ctx.font = `800 ${14 * u + 3}px ${FONT}`;
  ctx.fillText(G.gear ? 'DOWN' : 'UP', 152, H - 32 * u - 12);
  const agl = G.y - Math.max(terrainHeight(G.x, G.z), 0);
  if (!G.onGround && G.speed < 25) {
    if ((now * 2.4) % 1 < 0.62) {
      ctx.textAlign = 'center';
      ctx.font = `900 ${26 * u + 7}px ${FONT}`;
      ctx.fillStyle = '#ff5040';
      ctx.fillText('⚠ STALL', W / 2, H * 0.30);
    }
  } else if (!G.onGround && !G.gear && agl < 130 && G.ring >= RINGS.length) {
    if ((now * 2.4) % 1 < 0.62) {
      ctx.textAlign = 'center';
      ctx.font = `900 ${23 * u + 6}px ${FONT}`;
      ctx.fillStyle = '#ffb020';
      ctx.fillText('⚠ GEAR UP — press G', W / 2, H * 0.30);
    }
  }

  drawMinimap(now);

  // Centre message banner.
  if (G.message && now < G.messageUntil) {
    ctx.textAlign = 'center';
    ctx.font = `900 ${24 * u + 6}px ${FONT}`;
    const w = Math.max(ctx.measureText(G.message).width,
      G.subMessage ? ctx.measureText(G.subMessage).width * 0.72 : 0) + 56;
    panel(W / 2 - w / 2, H * 0.155, w, G.subMessage ? 76 * u + 16 : 52 * u + 12, 0.66);
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText(G.message, W / 2, H * 0.155 + 38 * u + 10);
    if (G.subMessage) {
      ctx.font = `600 ${16 * u + 4}px ${FONT}`;
      ctx.fillStyle = '#eaf3ff';
      ctx.fillText(G.subMessage, W / 2, H * 0.155 + 66 * u + 12);
    }
  }
  if (G.flash > 0) {
    ctx.fillStyle = `rgba(255,225,150,${G.flash * 0.5})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (G.paused) {
    ctx.textAlign = 'center';
    ctx.font = `900 ${34 * u + 8}px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText('PAUSED — P to resume', W / 2, H * 0.42);
  }
}

function drawMinimap(now) {
  const u = H / 800;
  const r = 74 * u + 18;
  const cx = W - r - 18, cy = H - r - 18;
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU);
  ctx.fillStyle = 'rgba(16,52,74,0.78)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,215,140,0.65)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.clip();
  const scale = r / 3300;
  const islands = [[0, 60, 1050], [1550, -950, 860], [-1550, -1650, 950], [350, -3050, 1080],
    [-2050, 350, 560], [2050, 800, 620], [950, 2050, 640], [-1150, 1850, 520]];
  for (const [ix, iz, ir] of islands) {
    ctx.beginPath();
    ctx.arc(cx + (ix - G.x) * scale, cy + (iz - G.z) * scale, ir * scale * 0.60, 0, TAU);
    ctx.fillStyle = 'rgba(96,168,84,0.72)'; ctx.fill();
  }
  // Runway tick.
  ctx.save();
  ctx.translate(cx + (RUNWAY.x - G.x) * scale, cy + (50 - G.z) * scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-2.4, -17, 4.8, 34);
  ctx.restore();
  RINGS.forEach((ring, i) => {
    if (i < G.ring) return;
    const x = cx + (ring.x - G.x) * scale, y = cy + (ring.z - G.z) * scale;
    ctx.beginPath(); ctx.arc(x, y, i === G.ring ? 6.5 + Math.sin(now * 5) * 1.6 : 4, 0, TAU);
    ctx.strokeStyle = i === G.ring ? '#ffd76a' : 'rgba(94,234,212,0.8)';
    ctx.lineWidth = 2.4; ctx.stroke();
  });
  // Own ship arrow at centre.
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(G.heading);
  ctx.beginPath();
  ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8);
  ctx.closePath(); ctx.fillStyle = '#ffffff'; ctx.fill();
  ctx.restore();
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe2ae';
  ctx.font = `800 ${12 * u + 3}px ${FONT}`;
  ctx.fillText('N', cx, cy - r + 16);
}

function drawCockpit(now) {
  const u = H / 800;
  // Nose + spinning prop ahead, glareshield and pillars around the view.
  ctx.save();
  ctx.translate(W / 2, H * 0.815);
  ctx.beginPath(); ctx.ellipse(0, 0, 120 * u, 66 * u, 0, Math.PI, TAU);
  const nose = ctx.createLinearGradient(0, -66 * u, 0, 0);
  nose.addColorStop(0, '#1b8a94'); nose.addColorStop(1, '#0f4c57');
  ctx.fillStyle = nose; ctx.fill();
  ctx.globalAlpha = 0.30;
  ctx.beginPath(); ctx.ellipse(0, -58 * u, 150 * u, 128 * u, 0, 0, TAU);
  ctx.fillStyle = 'rgba(230,238,245,0.55)'; ctx.fill();
  ctx.globalAlpha = 1;
  for (let i = 0; i < 3; i++) {
    const a = now * (14 + G.throttle * 42) + i * TAU / 3;
    ctx.beginPath(); ctx.moveTo(0, -58 * u);
    ctx.lineTo(Math.cos(a) * 146 * u, -58 * u + Math.sin(a) * 124 * u);
    ctx.strokeStyle = 'rgba(50,54,62,0.45)'; ctx.lineWidth = 9 * u; ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(0, -58 * u, 13 * u, 0, TAU);
  ctx.fillStyle = '#ffd76a'; ctx.fill();
  ctx.restore();
  // Pillars + dashboard brow.
  ctx.fillStyle = 'rgba(24,30,44,0.92)';
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(0, H * 0.30); ctx.lineTo(W * 0.055, H * 0.52); ctx.lineTo(W * 0.10, H);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W, H); ctx.lineTo(W, H * 0.30); ctx.lineTo(W * 0.945, H * 0.52); ctx.lineTo(W * 0.90, H);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, H * 0.055);
  ctx.quadraticCurveTo(W / 2, H * 0.115, 0, H * 0.055);
  ctx.closePath(); ctx.fill();
}

function wrapText(text, x, y, maxW, lineH) {
  const words = text.split(' ');
  let line = '', yy = y;
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, yy); yy += lineH; line = word;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, yy);
  return yy + lineH;
}

function drawTitle(now) {
  const u = H / 800;
  const w = Math.min(560, W * 0.52), x = 34, y = H * 0.07, h = H * 0.86;
  panel(x, y, w, h, 0.72);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd76a';
  ctx.font = `900 ${54 * u + 12}px ${FONT}`;
  ctx.fillText('SUNSPILL', x + 34, y + 78 * u + 14);
  ctx.fillStyle = '#7ef0d4';
  ctx.fillText('COURIER', x + 34, y + 136 * u + 16);
  ctx.fillStyle = '#eaf3ff';
  ctx.font = `600 ${17.5 * u + 4}px ${FONT}`;
  let yy = wrapText(
    'Golden hour over the archipelago. Take the little SP-07 off runway 36, ' +
    'thread all eight glowing courier rings — harbour, pinecrest, lagoon, summit — ' +
    'then bring her home and land soft for the bonus.',
    x + 34, y + 178 * u + 16, w - 68, 25 * u + 4);
  yy += 8;
  const rows = [
    ['🖱  Mouse', 'steer — move to bank & climb'],
    ['← → ↑ ↓ / WASD', 'roll and pitch'],
    ['Shift / Ctrl · wheel', 'throttle up / down'],
    ['G · C · Space', 'gear · camera · airbrake'],
    ['P · M · R', 'pause · mute · restart'],
  ];
  for (const [k, v] of rows) {
    ctx.fillStyle = '#ffd76a';
    ctx.font = `800 ${15.5 * u + 4}px ${FONT}`;
    ctx.fillText(k, x + 34, yy);
    ctx.fillStyle = '#d7e6f7';
    ctx.font = `600 ${15.5 * u + 4}px ${FONT}`;
    ctx.fillText(v, x + 232 * u + 40, yy);
    yy += 28 * u + 5;
  }
  yy += 6;
  ctx.fillStyle = '#a8e6d8';
  ctx.font = `700 ${15.5 * u + 4}px ${FONT}`;
  yy = wrapText('Ring 1,000 + centre bonus · landing up to 3,000 · ' +
    'stall horn below 49 kt.',
    x + 34, yy, w - 68, 24 * u + 4);
  const pulse = 0.72 + Math.sin(now * 3.4) * 0.28;
  ctx.fillStyle = `rgba(255,215,106,${pulse})`;
  ctx.font = `900 ${24 * u + 6}px ${FONT}`;
  ctx.fillText('▶  Press ENTER or click to fly', x + 34, y + h - 58 * u - 10);
  if (G.best > 0) {
    ctx.fillStyle = '#cfe3ff';
    ctx.font = `700 ${15 * u + 4}px ${MONO}`;
    ctx.fillText('BEST SCORE  ' + G.best, x + 34, y + h - 26 * u - 6);
  }
}

function drawResult(now) {
  const u = H / 800;
  const r = G.result;
  if (!r) return;
  const w = Math.min(600, W * 0.56), h = 330 * u + 54;
  const x = W - w - 36, y = H * 0.10;
  panel(x, y, w, h, 0.78);
  ctx.textAlign = 'center';
  ctx.fillStyle = r.kind === 'landed' ? '#7ef0a0' : r.kind === 'belly' ? '#ffb020' : '#ff8a7a';
  ctx.font = `900 ${33 * u + 8}px ${FONT}`;
  ctx.fillText(r.kind === 'landed' ? '✈  LANDED' : r.kind === 'belly' ? '✈  BELLY LANDING' : '✈  DOWN', x + w / 2, y + 58 * u + 12);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${21 * u + 5}px ${FONT}`;
  ctx.fillText(r.title, x + w / 2, y + 96 * u + 14);
  ctx.fillStyle = '#d7e6f7';
  ctx.font = `600 ${16.5 * u + 4}px ${FONT}`;
  let yy = y + 136 * u + 16;
  for (const line of r.lines) yy = wrapText(line, x + w / 2, yy, w - 90, 26 * u + 5);
  const mm = String(Math.floor(r.time / 60)).padStart(2, '0');
  const ss = String(Math.floor(r.time % 60)).padStart(2, '0');
  ctx.fillStyle = '#ffd76a';
  ctx.font = `900 ${30 * u + 7}px ${MONO}`;
  ctx.fillText('SCORE ' + r.score, x + w / 2, yy + 26 * u + 8);
  ctx.fillStyle = '#a8e6d8';
  ctx.font = `700 ${16 * u + 4}px ${FONT}`;
  ctx.fillText(`Rings ${r.rings}/8 · time ${mm}:${ss} · grade ${r.grade}` +
    (G.best > r.score ? ` · best ${G.best}` : ' · new best!'), x + w / 2, yy + 60 * u + 12);
  const pulse = 0.72 + Math.sin(now * 3.4) * 0.28;
  ctx.fillStyle = `rgba(255,215,106,${pulse})`;
  ctx.font = `900 ${21 * u + 5}px ${FONT}`;
  ctx.fillText('Press ENTER to fly again', x + w / 2, y + h - 30 * u - 8);
}

// ---------------------------------------------------------------- scenes
function placeBeforeRing(index, distance, heightAbove, roll) {
  const r = RINGS[index];
  G.x = r.x - r.nx * distance;
  G.y = r.y + heightAbove;
  G.z = r.z - r.nz * distance;
  G.heading = Math.atan2(r.nx, -r.nz);
  G.pitch = 0.03; G.roll = roll;
  G.speed = 54; G.throttle = 0.8; G.vy = 3;
  G.gear = false; G.onGround = false; G.airborneOnce = true;
  G.ring = index; G.started = true;
}

function setupShot(name) {
  G.mode = 'flying';
  if (name === 'title') {
    reset(true);
    G.throttle = 0.25;
  } else if (name === 'cover') {
    placeBeforeRing(0, 400, 34, -0.20);
    G.score = 0; G.time = 41; G.camera = 'chase';
    say('Airborne!', 'Climb to the gold ring — Harbour Gate', 99, 12.34);
  } else if (name === 'cockpit') {
    placeBeforeRing(2, 330, 8, 0.16);
    G.score = 4960; G.time = 131; G.camera = 'cockpit';
    say('', '', 0, 12.34); G.message = '';
  } else if (name === 'landing') {
    G.mode = 'done';
    G.x = 3; G.y = RUNWAY.elev + 3; G.z = -60;
    G.heading = 0; G.pitch = 0.02; G.roll = 0;
    G.speed = 15; G.throttle = 0.12; G.vy = 0;
    G.gear = true; G.onGround = true; G.ring = 8; G.time = 246; G.score = 12840;
    G.result = {
      kind: 'landed', title: 'Home, with every parcel delivered',
      lines: [
        'Touchdown like a feather at 31 kt, 118 ft/min sink.',
        'Rings threaded: 8 / 8 — the full courier loop',
        'Landing bonus +2870 · time bonus +432',
      ],
      grade: 'S', rings: 8, time: 246, score: 12840,
    };
    G.best = 12840;
  }
}

if (SHOT) setupShot(SHOT);

// ---------------------------------------------------------------- loop
let last = performance.now() / 1000;
function frame() {
  const now = perfNow();
  const dt = SHOT ? 0 : clamp(now - last, 0, 0.05);
  last = now;
  if (!SHOT) step(dt, now);
  if (G.flash > 0) G.flash = Math.max(0, G.flash - dt);
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 1.4);

  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (G.shake > 0) {
    ctx.translate((Math.random() - 0.5) * G.shake * 16, (Math.random() - 0.5) * G.shake * 12);
  }
  const cam = camera();
  drawSkyAndSea(cam, now);
  drawTerrain(cam);
  drawRunway(cam, now);
  drawProps(cam, now);
  drawRings(cam, now);
  drawClouds(cam, now);
  drawShadow(cam);
  drawParticles(cam, SHOT ? 0 : dt);
  if (G.camera === 'cockpit' && G.mode === 'flying') drawCockpit(now);
  else drawPlane(now);
  if (G.mode === 'flying') drawHUD(now);
  else if (G.mode === 'title') drawTitle(now);
  else drawResult(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
