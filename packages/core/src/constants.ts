/**
 * Unidades: milímetros, segundos e radianos.
 * Eixos da mesa: x ao longo do comprimento, y ao longo da largura, z para cima.
 */

/** Bola oficial de pool: 2 1/4 pol (57,15 mm). */
export const BALL_RADIUS = 28.575;
export const BALL_DIAMETER = BALL_RADIUS * 2;

export interface PhysicsParams {
  /** Aceleração da gravidade (mm/s²). */
  gravity: number;
  /** Coeficiente de atrito de deslizamento bola-feltro. */
  slidingFriction: number;
  /** Coeficiente de resistência ao rolamento. */
  rollingFriction: number;
  /** Amortecimento proporcional à velocidade (1/s), representa perdas no feltro. */
  linearDamping: number;
  /** Desaceleração de R·ωz (mm/s²), independente da parada do centro. */
  sideSpinDecay: number;
  /** Amortecimento casual do giro lateral (1/s), para não prolongar giros fortes. */
  sideSpinDamping: number;
  /** Coeficiente de restituição bola-bola. */
  ballRestitution: number;
  /** Coeficiente de restituição bola-tabela. */
  cushionRestitution: number;
  /** Coeficiente de atrito tangencial bola-borracha (limita o impulso de Coulomb). */
  cushionFriction: number;
  /** Quanto do rolamento normal à tabela se inverte no impacto. */
  cushionRollReversal: number;
}

export const DEFAULT_PHYSICS: PhysicsParams = {
  gravity: 9810,
  slidingFriction: 0.2,
  rollingFriction: 0.014,
  linearDamping: 0.22,
  // Calibração inicial do giro residual, não uma medição do nosso feltro.
  // Referência: pooltool v0.6.0, u_sp=(4/9)·R em SI. Para R=0,028575 m,
  // |dωz/dt|≈10,9 rad/s² e |d(R·ωz)/dt|≈311,5 mm/s².
  // https://github.com/ekiefl/pooltool/blob/v0.6.0/pooltool/objects/ball/params.py
  sideSpinDecay: 312,
  // Ajuste de ritmo do jogo casual, separado da referência de atrito acima.
  // Não é um coeficiente medido: acelera a dissipação dos giros mais fortes.
  sideSpinDamping: 0.8,
  ballRestitution: 0.94,
  cushionRestitution: 0.76,
  cushionFriction: 0.2,
  cushionRollReversal: 0.6,
};

export interface CueParams {
  /** Velocidade da branca na tacada mais fraca (mm/s). */
  minSpeed: number;
  /** Velocidade da branca na tacada mais forte (mm/s). */
  maxSpeed: number;
  /** Afastamento máximo do ponto de contato em relação ao centro, como fração do raio. */
  maxTipOffset: number;
}

export const DEFAULT_CUE: CueParams = {
  minSpeed: 150,
  maxSpeed: 9000,
  maxTipOffset: 0.5,
};

/** Passo fixo da simulação. 1 ms mantém o deslocamento por passo abaixo de 1/3 do raio na tacada máxima. */
export const SIMULATION_STEP = 1 / 1000;

/** Tempo de cada tacada, em segundos. */
export const SHOT_CLOCK_SECONDS = 30;
