import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Ball } from '@sinuca/core';
import { orientationToQuaternion } from './coords';

// Centro do número (+X local) para cima; topo do algarismo (+Y local) para o topo da tela.
const FACE_UP = new Quaternion().setFromRotationMatrix(
  new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, -1), new Vector3(-1, 0, 0)),
);
const PORTRAIT = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);

/** Alinhamento visual do rack, sem mudar orientações físicas ou consumir aleatoriedade. */
export class BallOrientation {
  private readonly offsets = new WeakMap<Ball, Quaternion>();
  private readonly physical = new Quaternion();

  quaternion(
    ball: Ball,
    alignRack: boolean,
    portrait: boolean,
    out: Quaternion,
    initialOrientation?: number[],
  ): Quaternion {
    orientationToQuaternion(ball.orientation, this.physical);
    let offset = this.offsets.get(ball);
    if (!offset || alignRack) {
      offset ??= new Quaternion();
      out.copy(FACE_UP);
      if (portrait) out.premultiply(PORTRAIT);
      const initial = initialOrientation
        ? orientationToQuaternion(initialOrientation, new Quaternion())
        : this.physical;
      offset.copy(initial).invert().multiply(out);
      this.offsets.set(ball, offset);
    }
    // Após a saída, mantém o deslocamento inicial: os números rolam com a esfera.
    return out.copy(this.physical).multiply(offset);
  }
}
