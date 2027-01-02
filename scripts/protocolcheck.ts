#!/usr/bin/env node
import {
  MAX_RUN_COMMAND_BYTES,
  SECRET_MASK,
  argSecrets,
  commandRefusal,
  drawable,
  drawnRuns,
  lastUtf8,
  maskArgs,
  outputMessage,
  parseMachineMessage,
  parseServerMessage,
  screenText,
  unmaskArgs,
  withPrompt,
  withoutPrompt,
  withoutEnds,
  withoutTail,
} from "@reemoat/protocol";

let failures = 0;

function check(name: string, got: unknown, want: unknown): void {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) {
    process.stdout.write(`  ok    ${name}\n`);
    return;
  }
  failures += 1;
  process.stdout.write(`  FAIL  ${name}\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}\n`);
}

process.stdout.write("\na command before it runs\n");
check(
  "what would not show on the card is refused, each by name",
  ["ls", "  ", "a\u0000b", "a\u202eb", "a\u200bb", "x".repeat(MAX_RUN_COMMAND_BYTES + 1)].map(commandRefusal),
  [null, "empty", "control", "bidi", "invisible", "too_long"],
);
check("and is drawn where it stands", drawnRuns("a\u202eb"), [{ text: "a", hidden: false }, { text: "U+202E", hidden: true }, { text: "b", hidden: false }]);
check("a prompt on every line comes off", withoutPrompt("$ ls\n$ pwd"), "ls\npwd");
check("and one on some lines stays", withoutPrompt("$ ls\npwd"), "$ ls\npwd");
check("and goes back on", withPrompt("ls\npwd", "$ "), "$ ls\n$ pwd");

process.stdout.write("\nwhat a command printed\n");
check("a terminal's overwrites and colours are read as a screen", screenText("abc\rz\n\u001b[31mred\u001b[0m\nlong\r\u001b[Kno"), "zbc\nred\nno");
check("the newest bytes are kept, cut on a character", [lastUtf8("abé", 2), lastUtf8("abé", 3)], ["é", "bé"]);
check(
  "the fence is longer than any inside it",
  outputMessage("echo '```'", { code: 0, signal: null }, "```\n").includes("````sh\n"),
  true,
);

process.stdout.write("\nsecrets in an agent's arguments\n");
const held = ["--api-key", "abc123", "--port=80", "GH_TOKEN=zzz", "https://me:pw@host/x"];
check("they are masked by the flag, the name or the address", maskArgs(held), ["--api-key", SECRET_MASK, "--port=80", `GH_TOKEN=${SECRET_MASK}`, `https://me:${SECRET_MASK}@host/x`]);
check("and listed as they were", argSecrets(held), ["abc123", "zzz", "pw"]);
check("a mask sent back keeps what is held", unmaskArgs(maskArgs(held), held), held);
check("and a mask that matches nothing is refused", unmaskArgs(["--secret", SECRET_MASK], held), null);

process.stdout.write("\na name somebody else chose\n");
check("nothing unseen and nothing shaped like a code is drawn", [drawable("Desk\u200b\n one", 32), drawable("P0EBX-PHYWE", 32), drawable(7, 32)], ["Desk one", null, null]);

process.stdout.write("\nends cut off without a pattern\n");
check(
  "the same as the pattern they stand in for",
  ["", "/", "///", "a", "a/", "a//", "/a/b//", "//a", "a\n\n", "é//"].filter((one) => withoutTail(one, "/") !== one.replace(/\/+$/, "") || withoutEnds(one, "/") !== one.replace(/^\/+|\/+$/g, "") || withoutTail(one, "\n") !== one.replace(/\n+$/, "")),
  [],
);

process.stdout.write("\nthe team link's messages\n");
const reason = (parsed: { ok: boolean; reason?: string }): string => (parsed.ok ? "read" : (parsed.reason ?? "?"));
check(
  "what is not a message is malformed, and a type nobody knows is unknown",
  [parseServerMessage("not json"), parseMachineMessage("[1]"), parseServerMessage('{"type":"nothing"}'), parseMachineMessage('{"type":"nothing"}')].map(reason),
  ["malformed", "malformed", "unknown", "unknown"],
);
check(
  "a welcome is read, and one of another protocol is not",
  [parseServerMessage('{"type":"welcome","protocol":1,"machine":"m_1","owner":"u_1"}'), parseServerMessage('{"type":"welcome","protocol":2,"machine":"m_1","owner":"u_1"}')].map(reason),
  ["read", "malformed"],
);

process.stdout.write(failures === 0 ? "\nall green\n" : `\n${failures} failure(s)\n`);
process.exit(failures === 0 ? 0 : 1);
