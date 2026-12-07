import type { Ball } from '../ball';
import type { Pocket, TableGeometry } from '../table/types';

/** Read-only explanation of detectPocket; deliberately does not decide captures. */
export function explainCapture(ball: Ball, pocket: Pocket, table: TableGeometry) {
  const x = ball.x - pocket.throat.x,
    y = ball.y - pocket.throat.y;
  const along = x * pocket.axis.x + y * pocket.axis.y;
  const lateral = Math.abs(-x * pocket.axis.y + y * pocket.axis.x);
  const radialMargin =
    pocket.radius - Math.hypot(ball.x - pocket.center.x, ball.y - pocket.center.y);
  const throatMargin = pocket.radius - lateral;
  const throat = along > 0 && throatMargin > 0;
  const opening = radialMargin > 0;
  const escape = !throat && !opening;
  const outsideEscape =
    ball.x < -140 ||
    ball.x > table.spec.length + 140 ||
    ball.y < -140 ||
    ball.y > table.spec.width + 140;
  return {
    along,
    lateral,
    radialMargin,
    throatMargin,
    mechanism:
      throat && opening ? 'throat+opening' : throat ? 'throat' : opening ? 'opening' : 'escape',
    escape,
    outsideEscape,
    velocityAlong: ball.vx * pocket.axis.x + ball.vy * pocket.axis.y,
    entryAngle: Math.atan2(
      -ball.vx * pocket.axis.y + ball.vy * pocket.axis.x,
      ball.vx * pocket.axis.x + ball.vy * pocket.axis.y,
    ),
  };
}
