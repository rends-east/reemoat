import type { ReceiveRequest, ReceiveResult, Uploads, UploadRow } from "../uploads.js";
import { MAX_TASK_FILE_BYTES, MAX_TASK_FILES, type TaskFile } from "./store.js";

export const STAGED = "staged";

export type ClaimResult =
  | { ok: true; files: TaskFile[] }
  | { ok: false; code: "unknown_attachment"; uploadId: string }
  | { ok: false; code: "task_files_full" }
  | { ok: false; code: "upload_write_failed"; detail: string };

function fileOf(row: UploadRow): TaskFile {
  return { id: row.uploadId, name: row.name, mime: row.mime, bytes: row.bytes };
}

export class TaskFiles {
  constructor(
    private readonly store: Uploads,
    private readonly sessions: Uploads | null,
  ) {}

  stage(request: ReceiveRequest): Promise<ReceiveResult> {
    return this.store.receive(STAGED, request);
  }

  missing(ids: readonly string[]): string | null {
    const found = this.store.resolve(STAGED, ids);
    return found.ok ? null : found.missing;
  }

  async claim(taskId: string, ids: readonly string[]): Promise<ClaimResult> {
    if (ids.length === 0) return { ok: true, files: [] };
    const found = this.store.resolve(STAGED, ids);
    if (!found.ok) return { ok: false, code: "unknown_attachment", uploadId: found.missing };
    const kept = [...this.store.rowsOf(taskId), ...found.rows];
    if (kept.length > MAX_TASK_FILES || kept.reduce((sum, row) => sum + row.bytes, 0) > MAX_TASK_FILE_BYTES) return { ok: false, code: "task_files_full" };
    const moved = await this.store.claim(STAGED, ids, taskId);
    if (moved.ok) return { ok: true, files: moved.rows.map(fileOf) };
    return "missing" in moved ? { ok: false, code: "unknown_attachment", uploadId: moved.missing } : { ok: false, code: "upload_write_failed", detail: moved.failed };
  }

  async fromSession(taskId: string, rows: readonly UploadRow[]): Promise<ClaimResult> {
    if (rows.length === 0) return { ok: true, files: [] };
    if (this.sessions === null) return { ok: false, code: "upload_write_failed", detail: "this daemon keeps no session files" };
    const kept = [...this.store.rowsOf(taskId), ...rows];
    if (kept.length > MAX_TASK_FILES || kept.reduce((sum, row) => sum + row.bytes, 0) > MAX_TASK_FILE_BYTES) return { ok: false, code: "task_files_full" };
    const files: TaskFile[] = [];
    for (const row of rows) {
      const copy = await this.store.keepCopy(taskId, { path: this.sessions.pathFor(row), name: row.name, mime: row.mime, bytes: row.bytes });
      if (copy === null) return { ok: false, code: "upload_write_failed", detail: `${row.name} could not be given to the task` };
      files.push(fileOf(copy));
    }
    return { ok: true, files };
  }

  find(taskId: string, fileId: string): { path: string; name: string } | null {
    if (taskId === STAGED) return null;
    const row = this.store.find(taskId, fileId);
    return row === null ? null : { path: this.store.pathFor(row), name: row.name };
  }

  async forget(taskId: string): Promise<void> {
    if (taskId !== STAGED) await this.store.forgetSession(taskId);
  }

  async sweep(kept: ReadonlySet<string>): Promise<void> {
    for (const owner of this.store.owners()) {
      if (owner !== STAGED && !kept.has(owner)) await this.store.forgetSession(owner);
    }
  }

  async intoSession(taskId: string, files: readonly TaskFile[], sessionId: string): Promise<UploadRow[]> {
    if (this.sessions === null) return [];
    const rows: UploadRow[] = [];
    for (const file of files) {
      const held = this.store.find(taskId, file.id);
      if (held === null) continue;
      const copy = await this.sessions.keepCopy(sessionId, { path: this.store.pathFor(held), name: held.name, mime: held.mime, bytes: held.bytes });
      if (copy !== null) rows.push(copy);
    }
    return rows;
  }
}
