import { createRandom, type ShotInput } from '@sinuca/core';
import { MatchController, type GameAudio } from './MatchController';
import type { MatchSnapshot } from './snapshot';
import { TABLES, type TableId } from './tables';
export interface TimelineInput {
  tableId: TableId;
  seed: string;
  start: MatchSnapshot;
  shot: ShotInput;
}
export interface TimelineEvent {
  time: number;
  kind: keyof GameAudio;
  value?: number;
}
export interface ShotTimeline {
  frames: { time: number; world: MatchSnapshot }[];
  events: TimelineEvent[];
  duration: number;
  computeMs: number;
}
/** Same shared rules/controller and core 1ms step. No client physics or alternative equations. */
export function computeTimeline(input: TimelineInput): ShotTimeline {
  const began = performance.now(),
    events: TimelineEvent[] = [],
    frames: ShotTimeline['frames'] = [];
  let ms = 0;
  const event = (kind: keyof GameAudio, value?: number) => {
    if (events.length >= 20000) throw Error('Shot event budget exceeded');
    events.push({ time: ms / 1000, kind, value });
  };
  const audio: GameAudio = {
    cue: (v) => event('cue', v),
    ball: (v) => event('ball', v),
    cushion: (v) => event('cushion', v),
    pocket: () => event('pocket'),
    drop: () => event('drop'),
    collection: (n) => event('collection', n ? 1 : 0),
  };
  const game = new MatchController(
    audio,
    createRandom(1),
    () => input.seed,
    false,
    undefined,
    TABLES[input.tableId].spec,
  );
  if (input.start.phase !== 'aiming') throw Error('A shot must start from rest');
  game.restore(input.start);
  game.setAim(input.shot.angle);
  game.setPower(input.shot.power);
  game.setSpin(input.shot.spin);
  if (!game.shoot()) throw Error('Rejected shot');
  frames.push({ time: 0, world: game.snapshot() });
  while (game.phase === 'rolling' && ms < 30000) {
    ms++;
    game.tick(0.001);
    if (ms % 40 === 0 || game.phase !== 'rolling')
      frames.push({ time: ms / 1000, world: game.snapshot() });
  }
  if (game.phase === 'rolling') throw Error('Shot failed to settle in30s');
  return { frames, events, duration: ms / 1000, computeMs: performance.now() - began };
}
