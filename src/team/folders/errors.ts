export type FolderErrorCode = "folder_missing" | "folder_refused" | "not_a_repository" | "no_commits" | "cannot_copy" | "folder_busy" | "handover_failed";

export class FolderError extends Error {
  constructor(
    readonly code: FolderErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "FolderError";
  }
}

export interface FolderLimits {
  untrackedFiles: number;
  untrackedBytes: number;
  /** How long one holder of a repository is waited for. */
  gitWaitMs: number;
  /** All holders together, taking a copy and handing one over. */
  prepareWaitMs: number;
  handoverWaitMs: number;
}

export const DEFAULT_LIMITS: FolderLimits = {
  untrackedFiles: 2_000,
  untrackedBytes: 200 * 1024 * 1024,
  gitWaitMs: 3 * 60_000,
  prepareWaitMs: 5 * 60_000,
  handoverWaitMs: 15 * 60_000,
};
