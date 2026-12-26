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
  check("what waits for the person is a request", request, ["agent_approval", "app_request"]);
  check("every other kind, and none, is plain", [...kinds.filter((one) => !failed.includes(one) && !request.includes(one)).map(toneOf), toneOf(null), toneOf("unheard_of")], [...kinds.filter((one) => !failed.includes(one) && !request.includes(one)).map(() => "plain"), "plain", "plain"]);
  const inbox = stripComments(srcFile("team/inbox/InboxList.tsx"));
  const chat = stripComments(srcFile("team/chat/ChatPage.tsx"));
  check("both lists draw the row's own menu", [inbox.includes("<RowActions"), chat.includes("<RowActions"), inbox.includes('level === "action_required"')], [true, true, false]);
  check("the keys still find the menu by its label", inbox.includes('[aria-label^="Actions for"]'), true);
}
