/** Modelo aprovado dos cantos; não depende das medidas da moldura. */
export const CORNER_POCKET = { radius: 58, offset: 40 } as const;

// Proporção visual aproximada dos poços na planta enviada (Dimensions.Guide).
// As cotas de 12,7–13,3 / 11,4–11,7 cm medem as BOCAS, não estes diâmetros.
export const SIDE_POCKET_WELL_RATIO = 0.82;

/** Modelo próprio da central: poço menor, boca larga e bicos ligados ao poço. */
export function sidePocketDimensions(jawDepth: number, maxHalfThroat: number) {
  const radius = CORNER_POCKET.radius * SIDE_POCKET_WELL_RATIO;
  // Mesmo limite traseiro dos cantos: preserva a faixa de madeira atrás do poço.
  const offset = CORNER_POCKET.offset + CORNER_POCKET.radius - radius;
  // Interseção da garganta com o círculo. Não reutilizar a largura do poço antigo:
  // isso deixaria os bicos soltos ou apontando para dentro da nova abertura.
  const halfThroat = Math.min(
    maxHalfThroat,
    Math.sqrt(Math.max(0, radius ** 2 - (offset - jawDepth) ** 2)),
  );
  return { radius, offset, halfThroat };
}
