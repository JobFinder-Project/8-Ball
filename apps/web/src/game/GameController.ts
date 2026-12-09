import { MatchController, type GameAudio } from '../../../../packages/game/src/MatchController';
import {
  TABLE_7FT,
  type Ball,
  type BreakPhysicsConfig,
  type TableGeometry,
  type TableSpec,
} from '@sinuca/core';
import { secureBreakSeed } from './breakSeed';
import type { BreakAssemblyOptions } from '../../../../packages/game/src/breakProfiles';
export type {
  GameAudio,
  GameView,
  Phase,
  Toast,
  FallingBall,
} from '../../../../packages/game/src/MatchController';

/** Browser adapter. The server imports the shared controller, never browser code. */
export class GameController extends MatchController {
  recovering = false;
  private readonly audioGate: { enabled: boolean };
  constructor(
    audio?: GameAudio,
    random: () => number = Math.random,
    breakSeed: () => string = secureBreakSeed,
    breakConfig: Partial<BreakPhysicsConfig> | false = false,
    experimentalRack?: (table: TableGeometry, random: () => number) => Ball[],
    tableSpec: TableSpec = TABLE_7FT,
    assembly?: BreakAssemblyOptions,
  ) {
    const gate = { enabled: true };
    const safeAudio: GameAudio | undefined = audio
      ? {
          cue: (s) => {
            if (gate.enabled) audio.cue(s);
          },
          ball: (s) => {
            if (gate.enabled) audio.ball(s);
          },
          cushion: (s) => {
            if (gate.enabled) audio.cushion(s);
          },
          pocket: () => {
            if (gate.enabled) audio.pocket();
          },
          drop: () => {
            if (gate.enabled) audio.drop?.();
          },
          collection: (n) => {
            if (gate.enabled) audio.collection?.(n);
          },
        }
      : undefined;
    super(safeAudio, random, breakSeed, breakConfig, experimentalRack, tableSpec, assembly);
    this.audioGate = gate;
  }
  override get canAct(): boolean {
    return !this.recovering && super.canAct;
  }
  /** Presentation is independent of whose controls are enabled online. */
  get showAim(): boolean {
    return this.canAct;
  }
  setRecovering(value: boolean): void {
    this.recovering = value;
    this.audioGate.enabled = !value;
  }
}
