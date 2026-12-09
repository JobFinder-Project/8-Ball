import { createRandom, type PlayerIndex, type Spin, type Vec2 } from '@sinuca/core';
import { Matrix4, Quaternion } from 'three';
import { GameController, type GameAudio } from '../game/GameController';
import type { OnlineClient } from './OnlineClient';
import { isTurnSyncError } from './commandError';
import type { RoomSnapshot, RoomEvent } from '../../../../packages/protocol/src';
import { TABLES, type TableId } from '../../../../packages/game/src/tables';
export class RemoteGameController extends GameController {
  override readonly networkMode: boolean = true;
  official: RoomSnapshot | null = null;
  private seat: PlayerIndex = 0;
  private connected = false;
  private output: GameAudio | undefined;
  private frames: { state: RoomSnapshot; received: number }[] = [];
  private shotPending = false;
  private lastEvent = 0;
  private draftAt = 0;
  private draftTimer: ReturnType<typeof setTimeout> | null = null;
  private positionUntil = 0;
  constructor(
    private readonly client: OnlineClient,
    tableId: TableId,
    seed: string,
  ) {
    super(
      undefined,
      createRandom(parseInt(seed.slice(0, 8), 16)),
      () => seed,
      false,
      undefined,
      TABLES[tableId].spec,
    );
  }
  override newGame(player?: PlayerIndex) {
    if (!this.networkMode) super.newGame(player);
  }
  attachAudio(output: GameAudio) {
    this.output = output;
  }
  setConnection(value: boolean) {
    this.connected = value;
    if (!value) this.cancelDraft();
  }
  override get showAim(): boolean {
    return (
      this.connected &&
      !this.shotPending &&
      !!this.official &&
      this.official.status === 'active' &&
      !this.official.computing &&
      this.phase === 'aiming'
    );
  }
  override get canAct(): boolean {
    return (
      this.connected &&
      !this.shotPending &&
      !!this.official &&
      this.official.status === 'active' &&
      !this.official.computing &&
      this.official.world.match.turn === this.seat &&
      super.canAct
    );
  }
  private guard() {
    return { roomId: this.official!.roomId, turnId: this.official!.turnId };
  }
  private draft() {
    if (!this.canAct) return;
    const remaining = 50 - (performance.now() - this.draftAt);
    if (remaining > 0) {
      this.draftTimer ??= setTimeout(() => {
        this.draftTimer = null;
        this.draft();
      }, remaining);
      return;
    }
    this.cancelDraft();
    this.draftAt = performance.now();
    this.client.fire({
      type: 'aim',
      ...this.guard(),
      angle: this.aim,
      spin: this.spin,
      power: this.power,
    });
  }
  private cancelDraft() {
    if (this.draftTimer !== null) clearTimeout(this.draftTimer);
    this.draftTimer = null;
  }
  override setAim(angle: number) {
    if (!this.canAct) return;
    super.setAim(angle);
    this.draft();
  }
  override nudgeAim(delta: number) {
    if (!this.canAct) return;
    super.nudgeAim(delta);
    this.draft();
  }
  override aimAt(point: Vec2) {
    if (!this.canAct) return;
    super.aimAt(point);
    this.draft();
  }
  override autoAim() {
    if (!this.canAct) return;
    super.autoAim();
    this.draft();
  }
  override setSpin(spin: Spin) {
    if (!this.canAct) return;
    super.setSpin(spin);
    this.draft();
  }
  override setPower(power: number) {
    if (this.canAct) {
      super.setPower(power);
      this.draft();
    }
  }
  override placeCue(position: Vec2) {
    if (!this.canAct || !super.placeCue(position)) return false;
    this.positionUntil = performance.now() + 100;
    this.client.fire({
      type: 'place',
      ...this.guard(),
      position: { x: this.cueBall.x, y: this.cueBall.y },
    });
    return true;
  }
  override callPocket(pocketId: number) {
    if (!this.canAct) return;
    this.client.fire({ type: 'call', ...this.guard(), pocketId });
  }
  override shoot(): boolean {
    if (!this.canAct || this.power < 0.03) return false;
    const body = {
      type: 'shoot' as const,
      ...this.guard(),
      angle: this.aim,
      power: this.power,
      spin: { ...this.spin },
    };
    this.shotPending = true;
    this.cancelDraft();
    super.setPower(0);
    void this.client
      .request(body)
      .then(() => {
        this.shotPending = false;
      })
      .catch((error: unknown) => {
        this.shotPending = false;
        // STALE_TURN already requests an official snapshot in OnlineClient.
        if (!isTurnSyncError(error)) this.client.sync();
      });
    return true;
  }
  ack(_id: string, ok: boolean) {
    if (!ok) this.shotPending = false;
  }
  accept(state: RoomSnapshot, self: PlayerIndex, events: RoomEvent[], reset: boolean) {
    if (
      reset ||
      this.official?.turnId !== state.turnId ||
      state.computing ||
      state.world.phase !== 'aiming'
    )
      this.cancelDraft();
    const ownDraft =
      this.official?.turnId === state.turnId &&
      this.official?.world.match.turn === self &&
      state.world.phase === 'aiming' &&
      !state.computing;
    const draft = {
      aim: this.aim,
      spin: this.spin,
      power: this.power,
      cue: { x: this.cueBall.x, y: this.cueBall.y },
    };
    this.seat = self;
    this.official = structuredClone(state);
    if (reset) this.frames = [];
    this.frames.push({ state: structuredClone(state), received: performance.now() });
    if (this.frames.length > 8) this.frames.shift();
    const world = structuredClone(state.world);
    if (ownDraft) {
      world.aim = draft.aim;
      world.spin = draft.spin;
      world.power = draft.power;
      if (performance.now() < this.positionUntil) Object.assign(world.balls[0]!, draft.cue);
    }
    super.restore(world);
    if (state.computing || state.world.phase !== 'aiming') this.shotPending = false;
    if (reset) this.lastEvent = state.eventId;
    else
      for (const event of events) {
        if (event.id <= this.lastEvent) continue;
        this.lastEvent = event.id;
        if (document.visibilityState === 'hidden' || state.serverTime - event.time > 250) continue;
        const audio = this.output;
        if (!audio) continue;
        switch (event.kind) {
          case 'cue':
            audio.cue(event.value ?? 0);
            break;
          case 'ball':
            audio.ball(event.value ?? 0);
            break;
          case 'cushion':
            audio.cushion(event.value ?? 0);
            break;
          case 'pocket':
            audio.pocket();
            break;
          case 'drop':
            audio.drop?.();
            break;
          case 'collection':
            audio.collection?.(!!event.value);
            break;
        }
      }
  }
  /** Rendering interpolation only. Never calls core.step, advance, or local rule resolution. */
  override tick(_dt: number): void {
    if (!this.official || !this.frames.length) return;
    const latest = this.frames.at(-1)!,
      now = performance.now(),
      elapsed = Math.max(0, (now - latest.received) / 1000);
    this.collection.time = latest.state.world.collection.time + Math.min(0.1, elapsed);
    for (const f of this.falling) {
      const source = latest.state.world.falling.find((s) => s.ballId === f.ball.id);
      if (source) f.t = Math.min(1, source.t + Math.min(0.1, elapsed) / 0.45);
    }
    if (this.phase !== 'rolling') return;
    const target = latest.state.serverTime + (now - latest.received) - 80;
    let a = this.frames[0]!,
      b = latest;
    for (const frame of this.frames) {
      if (frame.state.serverTime <= target) a = frame;
      if (frame.state.serverTime >= target) {
        b = frame;
        break;
      }
    }
    if (
      a.state.world.phase !== 'rolling' ||
      b.state.world.phase !== 'rolling' ||
      a.state.shotId !== b.state.shotId
    )
      return;
    const k = Math.max(
      0,
      Math.min(
        1,
        (target - a.state.serverTime) / Math.max(1, b.state.serverTime - a.state.serverTime),
      ),
    );
    const matrix = (o: number[]) =>
      new Matrix4().set(
        o[0]!,
        o[1]!,
        o[2]!,
        0,
        o[3]!,
        o[4]!,
        o[5]!,
        0,
        o[6]!,
        o[7]!,
        o[8]!,
        0,
        0,
        0,
        0,
        1,
      );
    for (const ball of this.balls) {
      const x = a.state.world.balls[ball.id]!,
        y = b.state.world.balls[ball.id]!;
      if (!ball.active || !x.active || !y.active) continue;
      ball.x = x.x + (y.x - x.x) * k;
      ball.y = x.y + (y.y - x.y) * k;
      const q = new Quaternion()
        .setFromRotationMatrix(matrix(x.orientation))
        .slerp(new Quaternion().setFromRotationMatrix(matrix(y.orientation)), k);
      const e = new Matrix4().makeRotationFromQuaternion(q).elements;
      ball.orientation = [e[0]!, e[4]!, e[8]!, e[1]!, e[5]!, e[9]!, e[2]!, e[6]!, e[10]!];
    }
  }
}
