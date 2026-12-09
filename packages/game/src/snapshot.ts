import type { Ball, MatchState, Spin, Vec2, ShotOutcome } from '@sinuca/core';
import type { Phase, Toast } from './MatchController';
import type { CollectionSnapshot } from './PocketCollection';
import type { BreakAssembly } from './breakProfiles';
import type { BreakExecution } from './MatchController';
export interface MatchSnapshot {
  balls: Ball[];
  rackOrientations: number[][];
  match: MatchState;
  lastOutcome: ShotOutcome | null;
  phase: Phase;
  aim: number;
  power: number;
  spin: Spin;
  clock: number;
  falling: { ballId: number; pocketId: number; from: Vec2; t: number }[];
  collection: CollectionSnapshot;
  toast: Toast | null;
  winnerText: string | null;
  physics?: BreakAssembly;
  physicsExecution?: BreakExecution;
}
