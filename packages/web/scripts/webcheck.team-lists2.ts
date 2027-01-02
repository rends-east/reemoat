import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { toneOf } = await import("../src/team/inbox/tone.js");
const { KIND_NAME } = await import("../src/team/inbox.js");

process.stdout.write("\nthe inbox and the chat list rows\n");
{
  const kinds = [...new Set([...Object.keys(KIND_NAME), "task_failed", "quick_task_failed", "autopilot_paused", "app_request", "agent_approval", "snoozed"])];
  const failed = kinds.filter((one) => toneOf(one) === "failed").sort();
  const request = kinds.filter((one) => toneOf(one) === "request").sort();
  check("only what failed is red", failed, ["autopilot_paused", "quick_task_failed", "task_failed"]);
  check("what waits for the person is a request", request, ["agent_approval", "agent_question", "answer_awaited", "app_request"]);
  check("every other kind, and none, is plain", [...kinds.filter((one) => !failed.includes(one) && !request.includes(one)).map(toneOf), toneOf(null), toneOf("unheard_of")], [...kinds.filter((one) => !failed.includes(one) && !request.includes(one)).map(() => "plain"), "plain", "plain"]);
  const inbox = stripComments(srcFile("team/inbox/InboxList.tsx"));
  const chat = stripComments(srcFile("team/chat/ChatPage.tsx"));
  check("both lists draw the row's own menu", [inbox.includes("<RowActions"), chat.includes("<RowActions"), inbox.includes('level === "action_required"')], [true, true, false]);
  check("the snooze key opens the moments, not the whole menu", inbox.includes('[aria-label^="Actions for"]'), false);
}

process.stdout.write("\none line of a comment, without the marks of markdown\n");
{
  const { plainLine } = await import("../src/team/plainLine.js");
  const table: [string, string][] = [
    ["_Аринусы нет", "Аринусы нет"],
    ["_a_ and *b* and **c**", "a and b and c"],
    ["snake_case and 2 * 3 stay", "snake_case and 2 * 3 stay"],
    ["__init__ is dunder_name_", "init is dunder_name_"],
    ["# Title\n- one\n- two\n1. three\n> quoted", "Title one two three quoted"],
    ["run `pnpm test` now", "run pnpm test now"],
    ["see [the doc](https://x.test/a_b) and ![shot](p.png)", "see the doc and shot"],
    ["~~old~~ new", "old new"],
    ["```ts\nlet a = 1\n```", "let a = 1"],
    ["a  \n\n  b", "a b"],
  ];
  for (const [given, want] of table) check(`"${given.replace(/\n/g, "⏎")}"`, plainLine(given), want);
}
