import { DEFAULT_PHYSICS } from '../../packages/core/src';
/** Independent 1-D free-cloth prediction, not a modification of the match. */
export function freePath(v: number, u: number, distance?: number) {
  const p = DEFAULT_PHYSICS,
    a = p.slidingFriction * p.gravity,
    ar = p.rollingFriction * p.gravity,
    k = p.linearDamping;
  const sign = Math.sign(v) || 1,
    speed = Math.abs(v),
    spin = sign * u,
    slip = speed - spin;
  const acceleration = -Math.sign(slip) * a,
    tSlide = Math.abs(slip) / (3.5 * a),
    rollSpeed = speed + acceleration * tSlide;
  const reverses = rollSpeed < 0,
    slideDistance = reverses
      ? (speed * speed) / (2 * a)
      : speed * tSlide + 0.5 * acceleration * tSlide * tSlide;
  const rollingDistance = (s: number) => s / k - (ar / (k * k)) * Math.log1p((k * s) / ar);
  const maxDistance = slideDistance + (reverses ? 0 : rollingDistance(rollSpeed));
  let arrival: { speed: number; u: number; time: number; phase: string } | null = null;
  if (distance !== undefined && distance <= maxDistance) {
    if (distance <= slideDistance) {
      const s = Math.sqrt(Math.max(0, speed * speed + 2 * acceleration * distance));
      const time = acceleration ? (s - speed) / acceleration : distance / speed;
      arrival = { speed: s, u: sign * (spin - 2.5 * acceleration * time), time, phase: 'sliding' };
    } else {
      const wanted = distance - slideDistance,
        total = rollingDistance(rollSpeed);
      let lo = 0,
        hi = rollSpeed;
      for (let i = 0; i < 60; i++) {
        const mid = (lo + hi) / 2;
        if (total - rollingDistance(mid) > wanted) lo = mid;
        else hi = mid;
      }
      const s = (lo + hi) / 2,
        time = tSlide + Math.log((ar + k * rollSpeed) / (ar + k * s)) / k;
      arrival = { speed: s, u: sign * s, time, phase: 'rolling' };
    }
  }
  return { maxDistance, tSlide, rollSpeed: sign * rollSpeed, reverses, arrival };
}
