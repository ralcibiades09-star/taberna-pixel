/** Sonidos y música ambiental sintetizados, sin archivos externos. */
let ctx = null;
let master = null;
let unlocked = false;
let muted = false;

const ambient = { zone: null, timer: null, step: 0 };

const AMBIENT = {
  island: {
    tempo: 760,
    dur: 1.1,
    notes: [392, 440, 523.25, 587.33, 659.25, 587.33, 523.25, 440],
    bass: [196, 196, 220, 196, 174.61, 174.61, 196, 196],
  },
  adventure: {
    tempo: 520,
    dur: 0.85,
    notes: [329.63, 392, 493.88, 587.33, 523.25, 493.88, 392, 329.63],
    bass: [164.81, 164.81, 196, 164.81, 146.83, 146.83, 164.81, 164.81],
  },
  tavern: {
    tempo: 560,
    dur: 0.9,
    notes: [261.63, 329.63, 392, 329.63, 293.66, 349.23, 440, 349.23],
    bass: [130.81, 130.81, 146.83, 130.81, 110, 110, 130.81, 130.81],
  },
  'tavern-fiesta': {
    tempo: 380,
    dur: 0.62,
    notes: [392, 523.25, 659.25, 587.33, 523.25, 659.25, 783.99, 659.25],
    bass: [196, 196, 261.63, 196, 220, 220, 196, 196],
  },
  'tavern-noche': {
    tempo: 820,
    dur: 1.4,
    notes: [293.66, 349.23, 440, 392, 349.23, 293.66, 261.63, 293.66],
    bass: [146.83, 146.83, 130.81, 146.83, 110, 110, 146.83, 146.83],
  },
  'tavern-folk': {
    tempo: 640,
    dur: 1,
    notes: [392, 440, 493.88, 587.33, 523.25, 493.88, 440, 392],
    bass: [196, 196, 174.61, 196, 220, 220, 196, 196],
  },
};

function ensure() {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.32;
      master.connect(ctx.destination);
    } catch {
      ctx = null;
      return null;
    }
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

export function unlockAudio() {
  if (unlocked) return;
  const c = ensure();
  if (!c) return;
  unlocked = true;
  startAmbient();
}

export function setMuted(value) {
  muted = !!value;
  if (master) master.gain.value = muted ? 0 : 0.32;
  if (muted) stopAmbient();
  else startAmbient();
}

export function isMuted() {
  return muted;
}

export function setAmbient(zone) {
  const next = zone === 'island' || (zone && AMBIENT[zone]) ? zone : null;
  if (ambient.zone === next && (ambient.timer || !next || muted || !unlocked)) return;
  ambient.zone = next;
  ambient.step = 0;
  stopAmbient();
  startAmbient();
}

export function ambientZone() {
  return ambient.zone;
}

function stopAmbient() {
  if (ambient.timer) clearTimeout(ambient.timer);
  ambient.timer = null;
}

function startAmbient() {
  if (!ambient.zone || muted || !unlocked || ambient.timer) return;
  scheduleAmbient();
}

function scheduleAmbient() {
  ambient.timer = null;
  if (!ambient.zone || muted || !unlocked) return;
  const cfg = AMBIENT[ambient.zone];
  if (!cfg) return;
  playAmbientStep(cfg, ambient.step++);
  ambient.timer = setTimeout(scheduleAmbient, cfg.tempo);
}

function playAmbientStep(cfg, step) {
  const note = cfg.notes[step % cfg.notes.length];
  const bass = cfg.bass[step % cfg.bass.length];
  // melodía suave con onda triangular + un bajo cálido cada cuatro pasos
  tone({ freq: note, dur: cfg.dur, type: 'triangle', vol: 0.016 });
  if (step % 4 === 0) {
    tone({ freq: bass, dur: cfg.dur * 3.2, type: 'sine', vol: 0.015 });
    tone({ freq: bass * 2, dur: cfg.dur * 2.2, type: 'sine', vol: 0.006, delay: 0.04 });
  }
  // campanilla pixelada ocasional
  if (step % 8 === 3 || step % 8 === 6) {
    tone({ freq: note * 2, dur: 0.42, type: 'sine', vol: 0.006, delay: 0.08 });
  }
}

function tone({ freq = 440, dur = 0.08, type = 'square', vol = 0.08, slide = 0, delay = 0, curve = 'exp' }) {
  const c = ensure();
  if (!c || muted) return;
  const t0 = c.currentTime + delay;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slide) {
    if (curve === 'exp') osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    else osc.frequency.linearRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  }
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise({ dur = 0.08, vol = 0.03, delay = 0, freq = 1200 } = {}) {
  const c = ensure();
  if (!c || muted) return;
  const t0 = c.currentTime + delay;
  const buffer = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = c.createBufferSource();
  src.buffer = buffer;
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = freq;
  const gain = c.createGain();
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(gain).connect(master);
  src.start(t0);
}

export const sfx = {
  click() {
    tone({ freq: 560, dur: 0.045, type: 'square', vol: 0.035, slide: -80 });
  },
  open() {
    tone({ freq: 330, dur: 0.08, type: 'triangle', vol: 0.06, slide: 120 });
    tone({ freq: 520, dur: 0.1, type: 'triangle', vol: 0.05, slide: 160, delay: 0.05 });
  },
  close() {
    tone({ freq: 400, dur: 0.07, type: 'triangle', vol: 0.05, slide: -160 });
  },
  coin() {
    tone({ freq: 880, dur: 0.07, type: 'square', vol: 0.055 });
    tone({ freq: 1320, dur: 0.1, type: 'square', vol: 0.045, delay: 0.055 });
  },
  harvest() {
    noise({ dur: 0.08, vol: 0.035, freq: 800 });
    tone({ freq: 520, dur: 0.09, type: 'triangle', vol: 0.05, delay: 0.02 });
    tone({ freq: 780, dur: 0.12, type: 'triangle', vol: 0.05, delay: 0.08 });
    tone({ freq: 1040, dur: 0.14, type: 'triangle', vol: 0.04, delay: 0.15 });
  },
  pet() {
    tone({ freq: 620, dur: 0.09, type: 'sine', vol: 0.07, slide: 200 });
    tone({ freq: 880, dur: 0.12, type: 'sine', vol: 0.05, slide: 120, delay: 0.07 });
  },
  feed() {
    noise({ dur: 0.06, vol: 0.03, freq: 900 });
    tone({ freq: 400, dur: 0.08, type: 'triangle', vol: 0.05, slide: 120 });
    tone({ freq: 620, dur: 0.1, type: 'triangle', vol: 0.05, delay: 0.08, slide: 120 });
  },
  level() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => tone({ freq: f, dur: 0.16, type: 'square', vol: 0.05, delay: i * 0.085 }));
  },
  chat() {
    tone({ freq: 700, dur: 0.05, type: 'triangle', vol: 0.045 });
    tone({ freq: 900, dur: 0.06, type: 'triangle', vol: 0.035, delay: 0.05 });
  },
  invite() {
    tone({ freq: 440, dur: 0.12, type: 'sine', vol: 0.06 });
    tone({ freq: 660, dur: 0.12, type: 'sine', vol: 0.05, delay: 0.1 });
    tone({ freq: 880, dur: 0.16, type: 'sine', vol: 0.05, delay: 0.2 });
  },
  join() {
    tone({ freq: 330, dur: 0.08, type: 'triangle', vol: 0.05 });
    tone({ freq: 494, dur: 0.1, type: 'triangle', vol: 0.05, delay: 0.07 });
    tone({ freq: 659, dur: 0.14, type: 'triangle', vol: 0.05, delay: 0.14 });
  },
  leave() {
    tone({ freq: 400, dur: 0.1, type: 'triangle', vol: 0.045, slide: -120 });
  },
  error() {
    tone({ freq: 220, dur: 0.12, type: 'sawtooth', vol: 0.045, slide: -60 });
  },
  countdown(n = 3) {
    tone({ freq: n <= 1 ? 880 : 440, dur: 0.16, type: 'square', vol: 0.06 });
  },
  go() {
    tone({ freq: 660, dur: 0.12, type: 'square', vol: 0.06 });
    tone({ freq: 990, dur: 0.24, type: 'square', vol: 0.06, delay: 0.1 });
  },
  draw() {
    noise({ dur: 0.16, vol: 0.06, freq: 2400 });
    tone({ freq: 1200, dur: 0.22, type: 'sawtooth', vol: 0.055, slide: 500 });
    tone({ freq: 300, dur: 0.3, type: 'square', vol: 0.04, delay: 0.05, slide: -120 });
  },
  win() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => tone({ freq: f, dur: 0.22, type: 'triangle', vol: 0.055, delay: i * 0.11 }));
  },
  lose() {
    [392, 349, 311, 262].forEach((f, i) => tone({ freq: f, dur: 0.2, type: 'triangle', vol: 0.045, delay: i * 0.14 }));
  },
  tap() {
    tone({ freq: 300, dur: 0.035, type: 'square', vol: 0.025, slide: 80 });
  },
  step() {
    noise({ dur: 0.035, vol: 0.012, freq: 420 });
  },
  emote() {
    tone({ freq: 740, dur: 0.07, type: 'triangle', vol: 0.04, slide: 180 });
    tone({ freq: 990, dur: 0.09, type: 'triangle', vol: 0.03, delay: 0.05, slide: 120 });
  },
  mission() {
    tone({ freq: 659, dur: 0.1, type: 'square', vol: 0.05 });
    tone({ freq: 880, dur: 0.12, type: 'square', vol: 0.045, delay: 0.08 });
    tone({ freq: 1175, dur: 0.18, type: 'triangle', vol: 0.05, delay: 0.17 });
  },
  music() {
    [392, 523.25, 659.25, 783.99].forEach((f, i) => tone({ freq: f, dur: 0.16, type: 'triangle', vol: 0.045, delay: i * 0.07 }));
  },
  throw() {
    noise({ dur: 0.09, vol: 0.04, freq: 1600 });
    tone({ freq: 520, dur: 0.1, type: 'square', vol: 0.04, slide: 240 });
  },
  splat() {
    noise({ dur: 0.16, vol: 0.055, freq: 700 });
    tone({ freq: 180, dur: 0.12, type: 'sawtooth', vol: 0.04, slide: -40 });
  },
  pinata() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => tone({ freq: f, dur: 0.18, type: 'square', vol: 0.05, delay: i * 0.07 }));
    noise({ dur: 0.2, vol: 0.05, freq: 2200, delay: 0.05 });
  },
};

if (typeof window !== 'undefined') {
  const unlock = () => {
    unlockAudio();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopAmbient();
    else startAmbient();
  });
}
