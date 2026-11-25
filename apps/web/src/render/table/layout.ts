import type { Pocket } from '@sinuca/core';

/** Alturas em mm, com o feltro em y = 0. */
export const HEIGHTS = {
  cushionTop: 37,
  railTop: 50,
  railBottom: -60,
  pocketDepth: 150,
};

export const POCKET_SEGMENTS = 192;

/** A abertura, o acabamento e o destaque precisam coincidir também em altura. */
export function pocketLayout(pocket: Pocket) {
  return {
    center: pocket.center,
    radius: pocket.radius,
    // Um plano único mantém a abertura circular na câmera superior em perspectiva.
    top: 0.6,
    cutRadius: pocket.radius + 3,
    selectionInnerRadius: pocket.radius + 0.5,
    selectionOuterRadius: pocket.radius + 5,
    selectionLift: 0.2,
  };
}
