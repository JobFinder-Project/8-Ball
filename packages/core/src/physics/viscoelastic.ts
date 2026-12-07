/** Dimensionless isolated Hertz + sqrt(delta)*deltaDot calibration.
 * Physical viscosity is NOT measured here: choose beta to match e at vReference.
 */
const cache = new Map<number, number>();
export function dimensionlessRestitution(beta: number) {
  const h = 0.002;
  let x = 0,
    v = 1;
  const accel = (delta: number, speed: number) =>
    delta <= 0 ? 0 : -Math.max(0, delta ** 1.5 + beta * Math.sqrt(delta) * speed);
  for (let i = 0; i < 10000; i++) {
    const a = accel(x, v),
      b = accel(x + (h * v) / 2, v + (h * a) / 2),
      c = accel(x + (h * (v + (h * a) / 2)) / 2, v + (h * b) / 2),
      d = accel(x + h * (v + (h * b) / 2), v + h * c);
    x += (h * (v + 2 * (v + (h * a) / 2) + 2 * (v + (h * b) / 2) + (v + h * c))) / 6;
    v += (h * (a + 2 * b + 2 * c + d)) / 6;
    if (i > 2 && x <= 0) return -v;
  }
  throw Error('Viscoelastic calibration failed');
}
export function viscoelasticDamping(e: number, k: number, referenceSpeed: number) {
  let coefficient = cache.get(e);
  if (coefficient === undefined) {
    if (!(e > 0.1 && e <= 1)) throw Error('Unsupported viscoelastic restitution');
    let lo = 0,
      hi = 4;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (dimensionlessRestitution(mid) > e) lo = mid;
      else hi = mid;
    }
    coefficient = e === 1 ? 0 : (lo + hi) / 2;
    cache.set(e, coefficient);
  }
  // deltaScale=(v²/(2k))^(2/5); timeScale=deltaScale/v.
  return coefficient * (2 * k) ** -0.4 * referenceSpeed ** -0.2;
}
