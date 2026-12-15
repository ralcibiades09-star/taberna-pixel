/**
 * Sonidos retro ultra-ligeros (< 1 KB cada uno) usando zzfx.
 * Wrapper que expone efectos nombrados y respeta el mute global de Save.
 * Uso: import { sfxRetro } from './core/sound.js'; sfxRetro.coin();
 */
import { zzfx } from 'zzfx';
import { Save } from './save.js';

// Parámetros zzfx: [vol, rand, freq, attack, sustain, release, shape, shapeCurve, slide, deltaSlide, pitchJump, pitchJumpTime, repeatTime, noise, modulation, bitCrush, delay, sustainVol, decay, tremolo, filter]
const SOUNDS = {
  // Moneda: chirrido agudo tipo 8-bit
  coin: [0.35, 0.02, 1320, 0.005, 0.01, 0.06, 2, 1.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.8, 0, 0, 0],

  // Cofre: grave con "pop" satisfactorio
  chest: [0.45, 0.03, 220, 0.01, 0.08, 0.18, 1, 2, 120, 0, 0, 0, 0, 0, 0, 0, 0, 0.6, 0, 0, -800],

  // Golpe de espada: ruido filtrado + tono descendente
  sword: [0.4, 0.15, 440, 0.002, 0.0, 0.1, 4, 1, -800, 0, 0, 0, 0, 0.3, 0, 8, 0, 0, 0, 0, 1200],

  // Botón UI: click suave
  ui: [0.25, 0.01, 880, 0.003, 0.01, 0.05, 0, 1, -100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],

  // Nivel / logro: arpegio ascendente
  level: [0.4, 0.02, 523, 0.02, 0.06, 0.2, 2, 1, 0, 0, 0, 0, 0.15, 0, 0, 0, 0, 0.8, 0, 0, 0],

  // Recoger item / comida
  pickup: [0.3, 0.02, 660, 0.005, 0.02, 0.08, 2, 1.2, 200, 0, 0, 0, 0, 0, 0, 0, 0, 0.7, 0, 0, 0],

  // Daño / golpe recibido
  hit: [0.35, 0.1, 180, 0.005, 0.0, 0.12, 3, 1, -300, 0, 0, 0, 0, 0.4, 0, 4, 0, 0, 0, 0, 600],

  // Victoria / ganar partida
  win: [0.45, 0.03, 659, 0.02, 0.1, 0.3, 2, 1, 0, 0, 0, 0, 0.12, 0, 0, 0, 0, 0.9, 0, 0, 0],

  // Derrota / game over
  lose: [0.4, 0.02, 392, 0.02, 0.08, 0.4, 3, 1, -150, 0, 0, 0, 0.2, 0, 0, 0, 0, 0.5, 0, 0, 0],

  // Notificación / toast
  notify: [0.3, 0.01, 740, 0.005, 0.03, 0.07, 0, 1, 120, 0, 0, 0, 0, 0, 0, 0, 0, 0.6, 0, 0, 0],

  // Emote burbuja
  emote: [0.28, 0.02, 800, 0.008, 0.04, 0.1, 1, 1.5, 150, 0, 0, 0, 0, 0, 0, 0, 0, 0.7, 0, 0, 0],
};

// Estado de mute sincronizado con Save
let _muted = false;
const syncMute = () => { _muted = !!Save.data?.muted; };

/**
 * Reproduce un efecto si no está muteado.
 * @param {keyof typeof SOUNDS} name
 * @param {Object} [opts] - opciones: { volume: 0..1 }
 */
function play(name, opts = {}) {
  syncMute();
  if (_muted) return null;
  const params = SOUNDS[name];
  if (!params) {
    console.warn(`[sound] Efecto desconocido: ${name}`);
    return null;
  }
  const vol = typeof opts.volume === 'number' ? Math.max(0, Math.min(1, opts.volume)) : 1;
  const finalParams = [...params];
  finalParams[0] *= vol; // vol es el primer parámetro
  return zzfx(...finalParams);
}

/**
 * API pública: efectos nombrados listos para usar.
 */
export const sfxRetro = {
  coin: (opts) => play('coin', opts),
  chest: (opts) => play('chest', opts),
  sword: (opts) => play('sword', opts),
  ui: (opts) => play('ui', opts),
  level: (opts) => play('level', opts),
  pickup: (opts) => play('pickup', opts),
  hit: (opts) => play('hit', opts),
  win: (opts) => play('win', opts),
  lose: (opts) => play('lose', opts),
  notify: (opts) => play('notify', opts),
  emote: (opts) => play('emote', opts),

  /** Sincroniza el estado de mute con Save (llamar al cambiar Save.data.muted) */
  syncMute,
};

/** Alias corto para compatibilidad con código existente */
export const sfxR = sfxRetro;

// Inicializar mute al cargar
if (typeof window !== 'undefined') {
  Save.load(); // asegura que Save.data existe
  syncMute();
}