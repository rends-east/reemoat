import { createHash } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";

import type { TeamEvent, TeamMachineMessage, TeamRecovered, TeamRunGiven } from "@reemoat/protocol";
import { withoutTail } from "@reemoat/protocol";

type Finished = Extract<TeamMachineMessage, { type: "run_finished" }>;

export interface KeptRun {
  run: string;
  attempt: number;
  session: string | null;
  started: boolean;
  given: TeamRunGiven | null;
  events: TeamEvent[];
  finish: Omit<Finished, "type" | "id" | "run" | "attempt">;
  refusals: number[];
}

const name = (run: string, attempt: number): string => `${createHash("sha256").update(run).digest("hex").slice(0, 32)}-${attempt}.json`;

export class FinishedRuns {
  private constructor(
    private readonly folder: string,
    private readonly warn: (detail: string) => void,
  ) {}

  static open(options: { root: string; server: string; warn?: (detail: string) => void }): FinishedRuns {
    const server = createHash("sha256").update(withoutTail(options.server.trim(), "/")).digest("hex").slice(0, 16);
    return new FinishedRuns(join(options.root, server), options.warn ?? (() => {}));
  }

  save(kept: KeptRun): void {
    this.try("kept", () => {
      mkdirSync(this.folder, { recursive: true, mode: 0o700 });
      const path = join(this.folder, name(kept.run, kept.attempt));
      rmSync(`${path}.tmp`, { force: true });
      const file = openSync(`${path}.tmp`, "wx", 0o600);
      try {
        writeSync(file, JSON.stringify(kept));
        fsyncSync(file);
      } finally {
        closeSync(file);
      }
      renameSync(`${path}.tmp`, path);
    });
  }

  remove(run: string, attempt: number): void {
    this.try("removed", () => rmSync(join(this.folder, name(run, attempt)), { force: true }));
  }

  aside(run: string, attempt: number): void {
    this.try("put aside", () => {
      mkdirSync(join(this.folder, "aside"), { recursive: true, mode: 0o700 });
      renameSync(join(this.folder, name(run, attempt)), join(this.folder, "aside", name(run, attempt)));
    });
  }

  saveRecovered(items: readonly TeamRecovered[]): void {
    this.try("kept", () => {
      const path = join(this.folder, "recovered.list");
      if (items.length === 0) return rmSync(path, { force: true });
      mkdirSync(this.folder, { recursive: true, mode: 0o700 });
      writeFileSync(`${path}.tmp`, JSON.stringify(items), { mode: 0o600 });
      renameSync(`${path}.tmp`, path);
    });
  }

  loadRecovered(): TeamRecovered[] {
    try {
      const read: unknown = JSON.parse(readFileSync(join(this.folder, "recovered.list"), "utf8"));
      return Array.isArray(read) ? (read as TeamRecovered[]).filter((one) => typeof one?.run === "string" && Number.isSafeInteger(one.attempt) && typeof one.handover === "object") : [];
    } catch {
      return [];
    }
  }

  load(): KeptRun[] {
    let files: string[];
    try {
      files = readdirSync(this.folder).filter((file) => file.endsWith(".json"));
    } catch {
      return [];
    }
    return files.flatMap((file) => {
      try {
        const read = JSON.parse(readFileSync(join(this.folder, file), "utf8")) as KeptRun;
        const whole = typeof read.run === "string" && Number.isSafeInteger(read.attempt) && Array.isArray(read.events) && Array.isArray(read.refusals) && typeof read.finish?.outcome === "string";
        if (whole) return [read];
      } catch {}
      this.warn(`${join(this.folder, file)}: not a kept run, so it is left as it is`);
      return [];
    });
  }

  private try(what: string, work: () => void): void {
    try {
      work();
    } catch (error) {
      this.warn(`a finished run could not be ${what}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
