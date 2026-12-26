import { ApiError } from "../../http";
import type { WorkspacePatch } from "../api";
import type { TeamStore } from "../store";
import { refusalWords } from "./model";

/** Null where it was saved; the page stays as it is, so a secret on it is not lost. */
export async function saveCode(store: TeamStore, w: string, patch: WorkspacePatch): Promise<string | null> {
  try {
    await store.client.patchWorkspace(w, patch);
    await store.rereadWorkspaces();
    return null;
  } catch (cause) {
    if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
    return refusalWords(cause);
  }
}
