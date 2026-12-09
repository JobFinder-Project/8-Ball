/** Rejected commands stay rejected; a refreshed turn must not imply the action ran. */
export class CommandRejectedError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CommandRejectedError';
  }
}

export function isTurnSyncError(error: unknown): boolean {
  return error instanceof CommandRejectedError && error.code === 'STALE_TURN';
}
