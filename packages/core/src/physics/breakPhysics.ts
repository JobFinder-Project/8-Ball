import { CUE_BALL, type Ball } from '../ball';
import { DEFAULT_PHYSICS, type PhysicsParams } from '../constants';
import type { ShotInput } from './strike';
import { breakNormal } from './breakRandom';
import { compliantOptions, type CompliantOptions } from './compliantConfig';

export interface BreakPhysicsConfig {
  restitutionVariation: number;
  /** Experimental, independente do coeficiente das borrachas. Zero desativa. */
  ballFriction: number;
  frictionVariation: number;
  /** Hipóteses exclusivamente offline; produção mantém ambas em zero. */
  speedVariation: number;
  angleVariation: number;
  /** Restituição de Poisson após compressão conjunta, só nesta saída. */
  propagatedRestitution: boolean;
  /** Laboratory only: first contact episode, never the conventional default. */
  deformable: boolean;
  stiffnessVariation: number;
  contactModel?: Partial<CompliantOptions>;
}

export const DEFAULT_BREAK_PHYSICS: Readonly<BreakPhysicsConfig> = Object.freeze({
  restitutionVariation: 0.03,
  ballFriction: 0,
  frictionVariation: 0.15,
  speedVariation: 0,
  angleVariation: 0,
  propagatedRestitution: false,
  deformable: false,
  stiffnessVariation: 0,
});

export interface BreakContact {
  readonly restitution: number;
  readonly friction: number;
  readonly stiffnessMultiplier: number;
  readonly gap: number;
}

/** Uma instância por saída realmente lançada. Pares são fixos até seu descarte. */
export class BreakPhysicsContext {
  readonly contactOptions: Readonly<CompliantOptions>;
  readonly config: Readonly<BreakPhysicsConfig>;
  private readonly slots = new Map<Ball, number>();
  private readonly pairs: readonly (readonly BreakContact[])[];

  constructor(
    balls: readonly Ball[],
    readonly seed: string,
    config: Partial<BreakPhysicsConfig> = {},
    params: PhysicsParams = DEFAULT_PHYSICS,
  ) {
    this.config = Object.freeze({ ...DEFAULT_BREAK_PHYSICS, ...config });
    this.contactOptions = compliantOptions(config.contactModel);
    if (
      !Object.entries(this.config).every(([key, x]) =>
        key === 'contactModel'
          ? true
          : key === 'propagatedRestitution' || key === 'deformable'
            ? typeof x === 'boolean'
            : Number.isFinite(x) && Number(x) >= 0,
      ) ||
      this.config.frictionVariation > 1 ||
      this.config.stiffnessVariation > 0.05 ||
      this.config.speedVariation > 0.005 ||
      this.config.angleVariation > (0.15 * Math.PI) / 180 ||
      !Number.isFinite(params.ballRestitution) ||
      params.ballRestitution < 0 ||
      params.ballRestitution > 1
    )
      throw new Error('Configuração SBP inválida');
    const explicitSlots = balls.some((ball) => ball.physicalSlot !== undefined);
    if (explicitSlots) {
      const tags = balls.map((ball) => ball.physicalSlot);
      if (
        tags.some((tag) => !Number.isInteger(tag) || tag! < 0 || tag! > 15) ||
        new Set(tags).size !== tags.length ||
        balls.some((ball) => (ball.id === CUE_BALL) !== (ball.physicalSlot === 0))
      )
        throw Error('Invalid explicit physical slots');
    }
    const objects = balls
      .filter((b) => b.id !== CUE_BALL)
      .sort(
        explicitSlots
          ? (a, b) => a.physicalSlot! - b.physicalSlot!
          : (a, b) => a.x - b.x || a.y - b.y,
      );
    if (objects.length > 15) throw new Error('SBP suporta 15 bolas-alvo');
    const cue = balls.find((b) => b.id === CUE_BALL);
    if (cue) this.slots.set(cue, 0);
    objects.forEach((b, i) => this.slots.set(b, explicitSlots ? b.physicalSlot! : i + 1));
    // Redução simétrica junto aos extremos: não desloca a média por saturação.
    const delta = Math.min(
      this.config.restitutionVariation,
      params.ballRestitution,
      1 - params.ballRestitution,
    );
    this.pairs = Object.freeze(
      Array.from({ length: 16 }, (_, a) =>
        Object.freeze(
          Array.from({ length: 16 }, (_, b) =>
            Object.freeze({
              restitution:
                params.ballRestitution + (delta / 3) * breakNormal(seed, 'restitution', a, b),
              friction:
                this.config.ballFriction *
                (1 + (this.config.frictionVariation / 3) * breakNormal(seed, 'friction', a, b)),
              stiffnessMultiplier:
                1 + (this.config.stiffnessVariation / 3) * breakNormal(seed, 'stiffness', a, b),
              gap: (this.contactOptions.effectiveGap * (breakNormal(seed, 'gap', a, b) + 3)) / 6,
            }),
          ),
        ),
      ),
    );
  }

  contact(a: Ball, b: Ball): BreakContact {
    const sa = this.slots.get(a),
      sb = this.slots.get(b);
    if (sa === undefined || sb === undefined) throw new Error('Bola não pertence a esta saída');
    return this.pairs[sa]![sb]!;
  }

  /** API de laboratório; não chamada pelo controlador de produção. */
  experimentalLaunch(input: ShotInput, speed: number) {
    return {
      speed: speed * (1 + (this.config.speedVariation / 3) * breakNormal(this.seed, 'speed', 0, 0)),
      angle: input.angle + (this.config.angleVariation / 3) * breakNormal(this.seed, 'angle', 0, 0),
    };
  }
}
