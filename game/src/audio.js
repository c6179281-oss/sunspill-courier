// Sunspill Courier sound: every noise is synthesised with WebAudio — a
// propeller engine that follows the throttle, wind that follows the airspeed,
// ring chimes, a landing squeak and a soft harbour-pad under the title.
// Nothing loads from the network; the context starts on the first gesture.

let ctx = null;
let master = null;
let engine = null;
let wind = null;
let muted = false;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.55;
  master.connect(ctx.destination);

  // Engine: two detuned saws through a lowpass, pitch set by throttle.
  const eGain = ctx.createGain(); eGain.gain.value = 0;
  const eFilter = ctx.createBiquadFilter();
  eFilter.type = 'lowpass'; eFilter.frequency.value = 520; eFilter.Q.value = 2;
  const osc1 = ctx.createOscillator(); osc1.type = 'sawtooth'; osc1.frequency.value = 55;
  const osc2 = ctx.createOscillator(); osc2.type = 'square'; osc2.frequency.value = 110.5;
  const prop = ctx.createOscillator(); prop.type = 'triangle'; prop.frequency.value = 13;
  const propGain = ctx.createGain(); propGain.gain.value = 0.35;
  const propDepth = ctx.createGain(); propDepth.gain.value = 0.3;
  prop.connect(propDepth); propDepth.connect(propGain.gain);
  osc1.connect(eFilter); osc2.connect(eFilter);
  eFilter.connect(propGain); propGain.connect(eGain); eGain.connect(master);
  osc1.start(); osc2.start(); prop.start();
  engine = { osc1, osc2, prop, gain: eGain, filter: eFilter };

  // Wind: filtered noise, gain follows airspeed.
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  const wFilter = ctx.createBiquadFilter();
  wFilter.type = 'bandpass'; wFilter.frequency.value = 700; wFilter.Q.value = 0.6;
  const wGain = ctx.createGain(); wGain.gain.value = 0;
  src.connect(wFilter); wFilter.connect(wGain); wGain.connect(master);
  src.start();
  wind = { gain: wGain, filter: wFilter };
}

export function setEngine(throttle, speedKnots, flying) {
  if (!ctx || !engine) return;
  const t = ctx.currentTime;
  const rpm = 42 + throttle * 95;
  engine.osc1.frequency.setTargetAtTime(rpm, t, 0.08);
  engine.osc2.frequency.setTargetAtTime(rpm * 2.01, t, 0.08);
  engine.prop.frequency.setTargetAtTime(6 + throttle * 26, t, 0.08);
  engine.filter.frequency.setTargetAtTime(320 + throttle * 900, t, 0.1);
  engine.gain.gain.setTargetAtTime(flying ? 0.05 + throttle * 0.11 : 0, t, 0.12);
  wind.gain.gain.setTargetAtTime(flying ? Math.min(0.14, speedKnots / 1400) : 0, t, 0.2);
  wind.filter.frequency.setTargetAtTime(450 + speedKnots * 4, t, 0.2);
}

function tone(freq, at, dur, type, gain, slideTo) {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, at);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g); g.connect(master);
  o.start(at); o.stop(at + dur + 0.05);
}

export function ringChime(index, centred) {
  if (!ctx) return;
  const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.7, 1318.5];
  const base = scale[Math.min(index, scale.length - 1)];
  const t = ctx.currentTime;
  tone(base, t, 0.5, 'sine', 0.22);
  tone(base * 1.5, t + 0.07, 0.55, 'sine', 0.16);
  if (centred) tone(base * 2, t + 0.14, 0.7, 'triangle', 0.14);
}

export function missBuzz() {
  if (!ctx) return;
  tone(196, ctx.currentTime, 0.28, 'square', 0.05, 164);
}

export function uiClick() {
  if (!ctx) return;
  tone(880, ctx.currentTime, 0.09, 'triangle', 0.1);
}

export function gearClunk(down) {
  if (!ctx) return;
  const t = ctx.currentTime;
  tone(down ? 140 : 180, t, 0.16, 'sine', 0.2, 70);
  tone(1200, t + 0.1, 0.06, 'square', 0.03);
}

export function stallWarn() {
  if (!ctx) return;
  tone(1568, ctx.currentTime, 0.12, 'sine', 0.05);
}

export function landingSqueak(smooth) {
  if (!ctx) return;
  const t = ctx.currentTime;
  tone(2100, t, smooth ? 0.22 : 0.4, 'sine', 0.05, 1400);
  tone(120, t, 0.3, 'sine', 0.22, 55);
  if (smooth) {
    tone(659.25, t + 0.25, 0.5, 'triangle', 0.14);
    tone(783.99, t + 0.4, 0.5, 'triangle', 0.14);
    tone(1046.5, t + 0.55, 0.9, 'triangle', 0.16);
  }
}

export function crashThud() {
  if (!ctx) return;
  const t = ctx.currentTime;
  tone(90, t, 0.7, 'sine', 0.4, 34);
  tone(240, t, 0.35, 'sawtooth', 0.12, 60);
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.55;
  return muted;
}
export function isMuted() { return muted; }
