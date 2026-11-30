import type { TableSpec } from './types';

const base = {
  cornerJaw: 88,
  sideMouth: 70,
  sideThroat: 55,
  jawDepth: 45,
  cushionWidth: 64,
  railWidth: 170,
};

/** Mesa oficial de 9 pés: área de jogo de 100 x 50 pol. */
export const TABLE_9FT: TableSpec = { length: 2540, width: 1270, ...base };

/** Mesa de 8 pés: 88 x 44 pol. */
export const TABLE_8FT: TableSpec = { length: 2235, width: 1118, ...base };

// Ajustes independentes: mudar a tabela verde não aumenta a faixa de madeira.
const CUSHION_WIDTH_7FT = 40;
const WOOD_WIDTH_7FT = 75;

/** Mesa de 7 pés (bar): 78 x 39 pol. */
export const TABLE_7FT: TableSpec = {
  length: 1981,
  width: 991,
  ...base,
  cushionWidth: CUSHION_WIDTH_7FT,
  railWidth: CUSHION_WIDTH_7FT + WOOD_WIDTH_7FT,
};
