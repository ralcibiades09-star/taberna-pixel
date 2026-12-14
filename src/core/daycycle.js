/**
 * Ciclo ambiental suave: día -> atardecer cálido -> noche estrellada -> amanecer.
 * No depende de la hora del sistema para que la isla siempre se sienta viva.
 */
const TAU = Math.PI * 2;

function smoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export class AmbientCycle {
  constructor({ period = 180, start = 0.33 } = {}) {
    this.period = period;
    this.t = (start % 1) * period;
    this.norm = start % 1;
    this.sunset = 0;
    this.night = 0;
    this.dawn = 0;
    this.label = 'Día';
    this.icon = '☀';
    this._lastLabel = '';
  }

  set(normalized) {
    const n = ((normalized % 1) + 1) % 1;
    this.t = n * this.period;
    this.norm = n;
    this._evaluate();
  }

  update(dt) {
    this.t = (this.t + dt) % this.period;
    this.norm = this.t / this.period;
    this._evaluate();
  }

  _evaluate() {
    const n = this.norm;
    // La noche ocupa la franja central-final del ciclo; el atardecer la precede.
    this.sunset = smoothstep(0.38, 0.53, n) * (1 - smoothstep(0.64, 0.8, n));
    this.night = smoothstep(0.58, 0.72, n) * (1 - smoothstep(0.88, 0.99, n));
    this.dawn = smoothstep(0.84, 0.94, n) * (1 - smoothstep(0.97, 1, n));

    let label = 'Día';
    let icon = '☀';
    if (this.night > 0.52) {
      label = 'Noche';
      icon = '☾';
    } else if (this.sunset > 0.38) {
      label = 'Atardecer';
      icon = '◒';
    } else if (this.dawn > 0.24) {
      label = 'Amanecer';
      icon = '◐';
    }
    if (label !== this._lastLabel) {
      this._lastLabel = label;
      this.label = label;
      this.icon = icon;
      this.changed = true;
    } else {
      this.changed = false;
    }
  }

  /** Pulso lento para luces y luciérnagas. */
  pulse(t) {
    return 0.5 + 0.5 * Math.sin(t * TAU * 0.22);
  }
}

export function starField(seed = 1337, count = 58) {
  let s = seed >>> 0;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return Array.from({ length: count }, () => ({
    x: 0.02 + rnd() * 0.96,
    y: 0.03 + rnd() * 0.52,
    phase: rnd() * TAU,
    size: rnd() > 0.82 ? 2 : 1,
    speed: 0.5 + rnd() * 1.4,
  }));
}
