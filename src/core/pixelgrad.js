/**
 * Degradados en bandas duras (pixel art): reemplaza un degradado suave por
 * `steps` franjas de color sólido interpolando las paradas originales.
 *   const g = stepped(ctx.createLinearGradient(0, 0, 0, h), [[0, '#2b2033'], [1, '#5c3b31']], 5);
 */
function parse(c) {
  if (c[0] === '#') {
    let h = c.slice(1);
    if (h.length === 3) h = h.split('').map((x) => x + x).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (!m) return [0, 0, 0, 1];
  const v = m[1].split(',').map((x) => parseFloat(x));
  return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1];
}

export function stepped(grad, stops, steps = 5) {
  const cols = stops.map(([p, c]) => [p, parse(c)]);
  const at = (t) => {
    if (t <= cols[0][0]) return cols[0][1];
    for (let i = 1; i < cols.length; i++) {
      if (t <= cols[i][0]) {
        const [p0, c0] = cols[i - 1];
        const [p1, c1] = cols[i];
        const k = (t - p0) / Math.max(1e-6, p1 - p0);
        return c0.map((v, j) => v + (c1[j] - v) * k);
      }
    }
    return cols[cols.length - 1][1];
  };
  const first = cols[0][0];
  const last = cols[cols.length - 1][0];
  for (let i = 0; i < steps; i++) {
    const t0 = first + ((last - first) * i) / steps;
    const t1 = first + ((last - first) * (i + 1)) / steps;
    const c = at((t0 + t1) / 2);
    const css = `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${(+c[3]).toFixed(3)})`;
    grad.addColorStop(Math.max(0, Math.min(1, t0 + (i ? 1e-4 : 0))), css);
    grad.addColorStop(Math.max(0, Math.min(1, t1 - (i < steps - 1 ? 1e-4 : 0))), css);
  }
  return grad;
}
