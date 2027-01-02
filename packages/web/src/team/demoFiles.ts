import { ApiError } from "../http";
import type { TeamClient } from "./api";
import { ME } from "./demoData";
import type { Comment, Task, TeamFile } from "./types";

type FileCalls = Pick<TeamClient, "uploadFile" | "file" | "taskFiles" | "attachFiles" | "deleteFile" | "fileTicket" | "contentUrl">;

export interface DemoFiles {
  calls: FileCalls;
  seed(comments: readonly Comment[]): void;
  of(commentId: string): TeamFile[];
  setComment(taskId: string, commentId: string, fileIds: readonly string[]): void;
  take(fileIds: readonly string[]): (taskId: string) => void;
}

const STEP_MS = 150;

const TEXTS: Record<string, string> = {
  "daemon-restart.log": Array.from({ length: 60 }, (_one, i) => `2026-12-28T10:${String(i).padStart(2, "0")}:07Z daemon restart: session s_${i} resumed at seq ${1200 + i}`).join("\n"),
  "replay.ts": "export function replay(from: number, events: readonly Event[]): Event[] {\n  const seen = new Set<number>();\n  return events.filter((one) => one.seq >= from && !seen.has(one.seq) && seen.add(one.seq) !== undefined);\n}\n",
  "timings.csv": "step,ms,result\nconnect,120,ok\nreplay,840,ok\nlive,12,ok\n",
  "review.md": "# Review notes\n\nThe replay starts from the **last acknowledged** sequence.\n\n- [x] no line twice\n- [ ] say so in the page\n\n```ts\nconst from = ack + 1;\n```\n\n==Check this== before Friday.\n",
  "acceptance-notes.pdf": "%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 300] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n4 0 obj\n<< /Length 104 >>\nstream\nBT /F1 24 Tf 40 240 Td (Acceptance notes) Tj 0 -40 Td /F1 14 Tf (The replay shows each line once.) Tj ET\nendstream\nendobj\n5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\nxref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000241 00000 n \n0000000396 00000 n \ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n466\n%%EOF\n",
};

const PICTURE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAeAAAAEsCAIAAACUnPcNAAAD9ElEQVR42u3cMQ2AAAxFQZywIAABiGPvWBG1hRQ2SJghUHLJKfhJ39hhnGYAPmgwAYBAAyDQAAINgEADCDQAAg2AQAMINAACDSDQAAg0AAININAACDSAQAMg0AACDYBAAyDQAAINgEADCDQAAg2AQAMINAACDSDQAAg0gEADINAACDSAQAMg0AACDcBPAx1ZQFPiKNCAQCPQgEALtECDQCPQgEALtECDQCPQgEAj0IBACzQg0Ag0INACLdAg0Ag0INACLdCAQAs0INAINCDQAg2AQAMINAACDYBAAwg0AAININAACDSAQAMg0AAINIBAAyDQAAINgEADINAAAg2AQAMINAACDSDQJgAQaAAEGkCgAegX6MiCRuQAgQaBBoEGgUagBRqBBoEGgUagBRqBBoEGgQaBBoFGoAUagQaBBoFGoAUagQaBBoFGoAUaBBqBBoEGgQaBRqABEGgAgQZAoAEQaACBBkCgAQQaAIEGQKABBBoAgQYQaAAEGkCgARBoAAQaQKABEGgAgQZAoAEQaACBBkCgAQQagN6BjiyAjxBogQYEWqABBFqgAYEWaACBFmhAoAUaQKAFGkCgBRoQaIEGEGiBBgRaoAEEWqABBFqgAYEWaACBBkCgARBoAIEGQKABBBoAgQYQaCsACDQAAg0g0AAINIBAAyDQAAg0gEADINAAAg2AQAMg0AACDYBAAwg0AAININAA/D/Q27rA7RwtAi3QCDQINAg0CDQCDQIt0Ag0CDQCDQIt0Ag0CDQINAg0Ag0CDQINAo1Ag0ALNAINAg0CjUALNAINAg0CDa8EGgCBBhBoAAQaQKCtACDQAAg0gEADINAAAg2AQAMg0AACDYBAAwg0AAINgEADCDQAAg0g0AAINIBAAyDQAAg0gEAD0CDQkQU8SsIEWqBBoBFoQKARaBBoBBoQaAQaBBqBFmgQaAQaEGiBFmgQaAQaEGgEGgQagRZoEGgEGhBogRZoEGgEGhBo/IMGEGgABBpAoAEQaACBBkCgARBoAIEGQKABBBoAgQZAoAEEGgCBBhBoAAQaAIEGEGgABBpAoAEQaACBBkCgARBoAIE+RRbAhewKNCDQAi3QgEALNCDQAi3QgEALNCDQCDQg0AIt0IBACzQg0AIt0IBACzQg0Ag0INACDSDQAg0ItEALNCDQ/kEDCDQAAg2AQAMINAACDSDQAAg0AAININAACDSAQAMg0AACDYBAAyDQAAINgEADCDQAAg2AQAMINAACDSDQAAg0gEBbAUCgARBoAIEGQKABBBoAgQZAoAEEGgCBBhBoAAQaAIEGEGgABBpAoAEQaACBBkCgARBoAIEGQKABBBoAgQbgsAOTPpodTBs1CQAAAABJRU5ErkJggg==";

const dataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsDataURL(blob);
  });

export function demoFiles({ find, touch }: { find(taskId: string): Task; touch(taskId: string): void }): DemoFiles {
  const files = new Map<string, TeamFile>();
  const bytes = new Map<string, Blob>();
  const urls = new Map<string, string>();
  let serial = 0;
  const held = (id: string): TeamFile => {
    const file = files.get(id);
    if (file === undefined) throw new ApiError(404, "not_found", "not found");
    return file;
  };
  const make = (name: string, size: number, type: string, owner: Pick<TeamFile, "taskId" | "commentId">): TeamFile => {
    const file: TeamFile = { id: `f_demo${(serial += 1)}`, name, size, type, width: null, height: null, by: { type: "person", id: ME }, createdAt: Date.now(), ...owner };
    files.set(file.id, file);
    return file;
  };
  for (const [id, name, size, type] of [["f_docPicture", "release-board.png", 48_213, "image/png"], ["f_docFile", "rollout.pdf", 231_550, "application/pdf"]] as const)
    files.set(id, { id, name, size, type, width: null, height: null, by: { type: "person", id: ME }, createdAt: Date.now(), taskId: null, commentId: null });
  const free = (ids: readonly string[], commentId: string | null): TeamFile[] =>
    ids.map((id) => {
      const file = held(id);
      if (file.taskId !== null && (commentId === null || file.commentId !== commentId)) throw new ApiError(409, "file_taken", "that file is attached elsewhere");
      return file;
    });

  return {
    seed: (comments) => {
      const at = comments.find((one) => one.id === "c_1");
      if (at === undefined) return;
      make("replay-timeline.png", 48_213, "image/png", { taskId: at.taskId, commentId: at.id });
      const text = (name: string, type: string, commentId: string | null): void => {
        const blob = new Blob([TEXTS[name]!]);
        bytes.set(make(name, blob.size, type, { taskId: at.taskId, commentId }).id, blob);
      };
      text("daemon-restart.log", "text/plain", at.id);
      text("replay.ts", "text/plain", at.id);
      text("timings.csv", "text/plain", at.id);
      text("review.md", "text/plain", at.id);
      text("acceptance-notes.pdf", "application/pdf", null);
    },
    of: (commentId) => [...files.values()].filter((one) => one.commentId === commentId).map((one) => ({ ...one })),
    setComment: (taskId, commentId, ids) => {
      const wanted = free(ids, commentId);
      for (const file of files.values()) if (file.commentId === commentId && !ids.includes(file.id)) files.delete(file.id);
      for (const file of wanted) Object.assign(file, { taskId, commentId });
    },
    take: (ids) => {
      const wanted = free(ids, null);
      return (taskId) => {
        for (const file of wanted) file.taskId = taskId;
      };
    },
    calls: {
      uploadFile: async (_w, blob, name, onProgress, signal) => {
        for (let step = 1; step <= 5; step += 1) {
          await new Promise((resolve) => window.setTimeout(resolve, STEP_MS));
          if (signal.aborted) throw new DOMException("upload cancelled", "AbortError");
          onProgress(step / 5);
        }
        const file = make(name, blob.size, blob.type || "application/octet-stream", { taskId: null, commentId: null });
        bytes.set(file.id, blob);
        return { ...file };
      },
      file: async (_w, id) => ({ ...held(id) }),
      taskFiles: async (_w, taskId) => [...files.values()].filter((one) => one.taskId === taskId).map((one) => ({ ...one })),
      attachFiles: async (_w, taskId, ids) => {
        find(taskId);
        const wanted = free(ids, null);
        for (const file of wanted) file.taskId = taskId;
        touch(taskId);
        return wanted.map((one) => ({ ...one }));
      },
      deleteFile: async (_w, id) => {
        const file = held(id);
        files.delete(id);
        if (file.taskId !== null) touch(file.taskId);
      },
      fileTicket: async (_w, id) => {
        const file = held(id);
        if (!urls.has(id)) {
          const blob = bytes.get(id) ?? new Blob([`demo copy of ${file.name}\n`]);
          const type = file.type === "image/svg+xml" ? "application/octet-stream" : file.type;
          urls.set(id, !bytes.has(id) && file.type === "image/png" ? PICTURE : await dataUrl(new Blob([blob], { type })));
        }
        return { ticket: id, expiresAt: Date.now() + 60_000 };
      },
      contentUrl: (_w, _id, ticket) => urls.get(ticket) ?? "",
    },
  };
}
