import { readFileSync } from "node:fs";
import { DEFAULT_BOARD } from "@reemoat/board";
import { check, report } from "./webcheck.env.js";
import { stripComments } from "./webcheck.source.js";

const { meansRouteAbsent, ApiError } = await import("../src/http.js");
const { showsInTranscript } = await import("../src/ui/tail.js");

const daemonSrc = (rel: string): string => stripComments(readFileSync(new URL(`../../../src/${rel}`, import.meta.url), "utf8"));

// Q3.719 to Q3.738, and the board from config (stage 3, stage 7): tasks live on their own machines, this client gathers them,
// and draws them in the columns the account's YAML names.
process.stdout.write("\nthe task board: gathered by this client, drawn in the columns the account's board names\n");
{
  check(
    "the bare 404 an older daemon answers is what says so, and a refusal with a code is not",
    [meansRouteAbsent(new ApiError(404, "http_404", "Not Found", null)), meansRouteAbsent(new ApiError(503, "tasks_unavailable", "x", null)), meansRouteAbsent(new ApiError(404, "task_not_found", "x", null))],
    [true, false, false],
  );

  process.stdout.write("  an older daemon's tasks, on the default columns\n");
  check("the default preset is today's four columns, the intake first", DEFAULT_BOARD.columns.map((column) => `${column.id}:${column.kind}`), [
    "backlog:wait",
    "running:work",
    "review:wait",
    "done:wait",
  ]);

  process.stdout.write("  what is believed of a row, and what is remembered\n");

  const keyRule = /TASK_KEY = new RegExp\(`\^\[A-Za-z0-9_-\]\{1,\$\{MAX_TASK_KEY_CHARS\}\}\$`\)/.test(daemonSrc("server.ts"));
  const keyMax = Number(/MAX_TASK_KEY_CHARS = (\d+)/.exec(daemonSrc("tasks/store.ts"))?.[1] ?? "NaN");
  report("the daemon's rule for a key was found to compare", keyRule && Number.isFinite(keyMax), `1 to ${String(keyMax)} of [A-Za-z0-9_-]`);

  process.stdout.write("  the proposals card\n");
  const proposals = { type: "tasks_proposed", proposals: [{ id: "tp_1", machineId: null, machine: null, project: "/w/app", agent: "claude", title: "t", brief: "b" }] };
  check("what an agent proposed is drawn", showsInTranscript(proposals as never), true);

  const scroller = () => {
    const heard: (() => void)[] = [];
    return {
      scrollTop: 0,
      scrollLeft: 0,
      addEventListener: (_kind: string, listener: () => void) => void heard.push(listener),
      scroll(top: number) {
        this.scrollTop = top;
        for (const listener of heard) listener();
      },
    };
  };
  const first = scroller();
  first.scroll(420);
}
