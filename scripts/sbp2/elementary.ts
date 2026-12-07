import {
  createBall,
  BALL_DIAMETER as D,
  BALL_RADIUS as R,
  BreakPhysicsContext,
  createPerfectRack,
  createRandom,
  createTableGeometry,
  TABLE_7FT,
  DEFAULT_PHYSICS,
} from '../../packages/core/src';
import {
  advanceCompliant,
  createCompliantEpisode,
  dampingFactor,
} from '../../packages/core/src/physics/compliant';
import { kineticEnergy } from '../../packages/core/src/physics/energy';
import type { Ball } from '../../packages/core/src/ball';
import type { CompliantOptions } from '../../packages/core/src/physics/compliantConfig';
const seed = '0123456789abcdef'.repeat(4);
const momentum = (bs: Ball[]) => [
  bs.reduce((s, b) => s + b.vx, 0),
  bs.reduce((s, b) => s + b.vy, 0),
];
const angular = (bs: Ball[]) =>
  bs.reduce((s, b) => s + b.x * b.vy - b.y * b.vx + 0.4 * R * b.side, 0);
function fixture(kind: string) {
  if (kind === 'rack') {
    const balls = createPerfectRack(createTableGeometry(TABLE_7FT), createRandom(1));
    balls[0]!.x = balls[1]!.x - D;
    balls[0]!.vx = 9000;
    return balls;
  }
  const balls = [createBall(0, -D, 0), createBall(1, 0, 0)];
  balls[0]!.vx = 9000;
  if (kind === 'oblique') {
    balls[0]!.x = (-D * Math.sqrt(3)) / 2;
    balls[0]!.y = D / 2;
    balls[0]!.side = 1000;
  }
  if (kind === 'chain') balls.push(createBall(2, D, 0));
  if (kind === 'triangle')
    balls.push(
      createBall(2, (D * Math.sqrt(3)) / 2, -D / 2),
      createBall(3, (D * Math.sqrt(3)) / 2, D / 2),
    );
  return balls;
}
export function elementary(
  kind: string,
  h: number,
  mu = 0,
  reverse = false,
  e = 0.94,
  speed = 9000,
  options?: Partial<CompliantOptions>,
) {
  const balls = fixture(kind);
  balls[0]!.vx = speed;
  const context = new BreakPhysicsContext(
    balls,
    seed,
    {
      deformable: true,
      restitutionVariation: 0,
      ballFriction: mu,
      contactModel: options,
    },
    { ...DEFAULT_PHYSICS, ballRestitution: e },
  );
  const p = momentum(balls),
    l = angular(balls),
    energy = kineticEnergy(balls);
  const ep = createCompliantEpisode(
    reverse ? [...balls].reverse() : balls,
    context,
    0,
    speed,
    {},
    h,
  );
  for (const pair of ep.pairs) {
    pair.e = e;
    if (!options || options.damping === 'global') pair.alpha = dampingFactor(e, speed);
  }
  const samples: {
    time: number;
    kinetic: number;
    elastic: number;
    maxPenetration: number;
    contacts: number;
    step: number;
  }[] = [];
  while (!ep.finished) advanceCompliant(ep, 0.001, { onCompliantSample: (s) => samples.push(s) });
  const pf = momentum(balls),
    lf = angular(balls);
  return {
    ep,
    balls,
    energy,
    samples,
    momentumError: Math.hypot(pf[0]! - p[0]!, pf[1]! - p[1]!) / speed,
    angularError: Math.abs(lf - l) / Math.max(1, speed * D),
    restitution: (balls[1]!.vx - balls[0]!.vx) / speed,
    velocities: balls.flatMap((b) => [b.vx, b.vy, b.side]),
  };
}
