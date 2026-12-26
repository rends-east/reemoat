import { readFileSync } from "node:fs";
import { check, report } from "./webcheck.env.js";
import { snapshot } from "./webcheck.ws.js";
import { stripComments } from "./webcheck.source.js";
import { hasLiveAgent, isTerminal } from "./webcheck.modules.js";

process.stdout.write("\nsessions the daemon interrupted\n");
{
  const {
    AGENT_LIVE_STATUSES,
    DAEMON_EXIT_REASONS,
    FINAL_EXIT_REASONS,
    TERMINAL_STATUSES,
    countsAsLive,
    endedWithDaemon,
    isParked,
    resumeStalled,
    showsAsEnded,
    waitingForDaemon,
  } = await import("../src/wire.js");
  type ExitReason = Parameters<typeof endedWithDaemon>[0] extends { reason: infer R } | null | undefined
    ? R
    : never;

  const REASONS = [
    "stopped",
    "agent_exited",
    "start_failed",
    "start_timeout",
    "daemon_shutdown",
    "agent_kill_failed",
    "daemon_restarted",
    "config_changed",
    "agent_signed_out",
    "parked",
  ] as const;

  // Written out once: the compiler ties these to the client's unions, the checks below tie them to the daemon's source.
  const STATUSES = ["starting", "idle", "running", "blocked", "stopping", "exited", "failed", "interrupted", "parked"] as const;
  const LAG_REASONS = ["evicted", "slow_consumer", "backlog"] as const;

  // wire.ts is a hand-made copy of src/events.ts, so the daemon's side is read off disk and compared.
  {
    const daemon = readFileSync(new URL("../../../src/events.ts", import.meta.url), "utf8");
    const union = daemon.slice(daemon.indexOf("export type ExitReason ="));
    const members = [...union.slice(0, union.indexOf(";")).matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    check("every exit reason the daemon can write is in the client's union", members.sort(), [...REASONS].sort());

    const listed = daemon.slice(daemon.indexOf("export const DAEMON_EXIT_REASONS"));
    const daemonSide = [...listed.slice(0, listed.indexOf(";")).matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    check("and the two sides agree on which of them mean the daemon went away", daemonSide.sort(), [
      ...DAEMON_EXIT_REASONS,
    ].sort());

    // endedWithDaemon tests not-final, so an unknown reason reads as coming back; that holds only while the lists partition the union.
    check(
      "the exit-reason lists partition the daemon's union, with parked its own part",
      [...DAEMON_EXIT_REASONS, ...FINAL_EXIT_REASONS, "parked"].sort(),
      [...members].sort(),
    );
    check(
      "parked is in neither list: not resumed at boot, and not final",
      [
        DAEMON_EXIT_REASONS.includes("parked" as ExitReason),
        FINAL_EXIT_REASONS.includes("parked" as ExitReason),
      ],
      [false, false],
    );
    check(
      "and nothing is in both",
      DAEMON_EXIT_REASONS.filter((reason) => FINAL_EXIT_REASONS.includes(reason)),
      [],
    );
    check(
      "an exit reason from a newer daemon reads as coming back, not as ended",
      endedWithDaemon({ reason: "something_invented_later" as ExitReason }),
      true,
    );

    // Stripped: a docblock inside the SessionStatus union contains a semicolon that would cut the raw slice short.
    const daemonCode = daemon.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    const statusUnion = daemonCode.slice(daemonCode.indexOf("export type SessionStatus ="));
    const statusMembers = [...statusUnion.slice(0, statusUnion.indexOf(";")).matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    check("every status the daemon derives is in the client's union", statusMembers.sort(), [...STATUSES].sort());

    check(
      "and TERMINAL_STATUSES holds exactly the ones isTerminal answers for",
      STATUSES.filter((status) => isTerminal(status)).sort(),
      [...TERMINAL_STATUSES].sort(),
    );
    check(
      "and AGENT_LIVE_STATUSES exactly the ones hasLiveAgent answers for",
      STATUSES.filter((status) => hasLiveAgent(status)).sort(),
      [...AGENT_LIVE_STATUSES].sort(),
    );
    check(
      "and the only statuses that are neither are the two transitional ones",
      STATUSES.filter((status) => isTerminal(status) === hasLiveAgent(status)).sort(),
      ["starting", "stopping"],
    );
  }

  // Stripped because a comment quotes a lagged reason; the daemon writes reasons as literals and in the collapse signature.
  {
    const server = readFileSync(new URL("../../../src/server.ts", import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "");
    const written = [...server.matchAll(/type: "lagged",[\s\S]{0,240}?reason: "([a-z_]+)"/g)].map((m) => m[1]);
    const signature = "private collapse(reason:";
    const sig = server.includes(signature) ? server.slice(server.indexOf(signature)) : "";
    const argued = [...sig.slice(0, sig.indexOf(")")).matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    check("the daemon still writes lagged reasons as literals", written.length > 0, true);
    check("and still names the rest in collapse's own signature", argued.length > 0, true);
    check(
      "every reason the daemon can lag with is in the client's union",
      [...new Set([...written, ...argued])].sort(),
      [...LAG_REASONS].sort(),
    );
  }

  check("a daemon shutdown is the daemon going away", endedWithDaemon({ reason: "daemon_shutdown" }), true);
  check("and so is a crash", endedWithDaemon({ reason: "daemon_restarted" }), true);
  check("a stop is not", endedWithDaemon({ reason: "stopped" }), false);
  check("nor is an agent quitting by itself", endedWithDaemon({ reason: "agent_exited" }), false);
  check("nor a failed start", [endedWithDaemon({ reason: "start_failed" }), endedWithDaemon({ reason: "start_timeout" })], [false, false]);
  check("nor an ambiguous legacy kill", endedWithDaemon({ reason: "agent_kill_failed" }), false);
  check("and a live session has no exit to ask about", [endedWithDaemon(null), endedWithDaemon(undefined)], [false, false]);
  const sessionOf = (over: Record<string, unknown>) => ({ ...snapshot, ...over }) as never;

  check(
    "every reason in the union is accounted for",
    REASONS.filter((reason) => endedWithDaemon({ reason })).sort(),
    [...DAEMON_EXIT_REASONS, "parked"].sort(),
  );
  // endedWithDaemon is true for parked by design (the fail-safe for unknown reasons), so isParked must be tested first.
  check(
    "endedWithDaemon is not exact about parked, and isParked is what runs first",
    [
      endedWithDaemon({ reason: "parked" as ExitReason }),
      waitingForDaemon(sessionOf({ status: "parked", exit: { reason: "parked" }, agentSessionId: "a_1" })),
    ],
    [true, false],
  );

  const matrix: Record<string, unknown>[] = [];
  for (const status of ["running", "idle", "exited", "failed", "interrupted", "parked"]) {
    for (const reason of REASONS) {
      for (const agentSessionId of ["a_1", null]) {
        for (const state of [undefined, "waiting", "running", "failed"]) {
          matrix.push({
            status,
            agentSessionId,
            exit: status === "running" || status === "idle" ? null : { reason },
            resume: state === undefined ? undefined : { state, attempts: 1, error: null, at: 0 },
          });
        }
      }
    }
  }
  const broken = matrix.filter((over) => {
    const session = sessionOf(over);
    const hits = [
      isParked(session),
      waitingForDaemon(session),
      resumeStalled(session),
      showsAsEnded(session),
    ].filter(Boolean).length;
    return (over["status"] === "running" || over["status"] === "idle") ? hits !== 0 : hits !== 1;
  });
  check("exactly one presentation holds for every terminal session", broken.length, 0);

  const deployed = sessionOf({ status: "exited", exit: { reason: "daemon_shutdown" }, agentSessionId: "a_1" });
  check("a graceful restart is waiting, not ended", [waitingForDaemon(deployed), showsAsEnded(deployed)], [true, false]);
  check("and it still counts as live", countsAsLive(deployed), true);

  const givenUp = sessionOf({
    status: "interrupted",
    exit: { reason: "daemon_restarted" },
    agentSessionId: "a_1",
    resume: { state: "failed", attempts: 3, error: { code: "agent_auth_required", message: "x" }, at: 0 },
  });
  check("one the daemon gave up on is stalled", [resumeStalled(givenUp), showsAsEnded(givenUp)], [true, false]);
  check("and stops counting as live", countsAsLive(givenUp), false);

  // An older daemon sends no resume field, so absence must read as waiting, never as failed.
  const older = sessionOf({ status: "interrupted", exit: { reason: "daemon_restarted" }, agentSessionId: "a_1" });
  check("no resume field yet reads as waiting", [waitingForDaemon(older), resumeStalled(older)], [true, false]);

  const nothingToResume = sessionOf({ status: "interrupted", exit: { reason: "daemon_restarted" }, agentSessionId: null });
  check("and nothing to reattach to is stalled, not ended", resumeStalled(nothingToResume), true);

  const { lastSeenText } = await import("../src/wire.js");
  const now = 1_800_000_000_000;

  check("an older control plane says nothing", lastSeenText(undefined, now), null);
  check("and a machine that never dialled in says nothing either", lastSeenText(null, now), null);
  check("nor does one that went away seconds ago", lastSeenText(now - 4_000, now), null);

  check("minutes are minutes", lastSeenText(now - 20 * 60_000, now), "last seen 20 min ago");
  check("hours are hours", lastSeenText(now - 5 * 3_600_000, now), "last seen 5 h ago");
  check("and a machine that has been gone for days says so", lastSeenText(now - 9 * 86_400_000, now), "last seen 9 days ago");
  check(
    "each step hands over cleanly",
    [lastSeenText(now - 5_399_000, now), lastSeenText(now - 5_401_000, now)],
    ["last seen 90 min ago", "last seen 2 h ago"],
  );
  check("and a future stamp is not a negative age", lastSeenText(now + 60_000, now), null);
}

process.stdout.write("\nwhat an interrupted session says\n");
{
  const { resumeFailureText, resumeRetryable, sessionNotice, statusTone } = await import("../src/ui/bits.js");
  const { countsAsLive, resumeStalled, showsAsEnded, waitingForDaemon } = await import("../src/wire.js");
  const sessionOf = (over: Record<string, unknown>) => ({ ...snapshot, ...over }) as never;

  const stopped = sessionOf({
    status: "exited",
    exit: { reason: "stopped", detail: null, agentConfirmedDead: true },
  });
  const deployed = sessionOf({ status: "exited", exit: { reason: "daemon_shutdown" }, agentSessionId: "a_1" });
  const stalled = sessionOf({
    status: "interrupted",
    exit: { reason: "daemon_restarted" },
    agentSessionId: "a_1",
    resume: { state: "failed", attempts: 3, error: { code: "agent_auth_required", message: "x" }, at: 0 },
  });

  const { exitText } = await import("../src/ui/bits.js");
  // Compared with the fallback's exact output, not a substring: the stopped sentence contains its own reason name.
  const reachable = ["stopped", "agent_exited", "start_failed", "start_timeout", "agent_kill_failed"] as const;
  check(
    "every exit reason a person can be shown has a sentence of its own",
    reachable.filter((reason) => exitText(reason) === `ended: ${reason}`),
    [],
  );
  check("a session somebody stopped says who did it", sessionNotice(stopped, "kimi", "box")?.text, "you stopped this conversation");
  const waitingText = sessionNotice(deployed, "kimi", "box")?.text ?? "";
  check("an interrupted one never says ended", waitingText.includes("ended"), false);
  check("nor names an exit reason", /daemon_shutdown|daemon_restarted/.test(waitingText), false);
  check("it says what is actually happening", waitingText, "the daemon restarted — reconnecting the agent");
  check("and offers no button, because nobody needs to press one", sessionNotice(deployed, "kimi", "box")?.action, null);

  const deferredCli = sessionOf({
    status: "interrupted",
    exit: { reason: "daemon_restarted" },
    agentSessionId: "a_1",
    resume: {
      state: "waiting",
      attempts: 0,
      error: { code: "agent_unavailable", message: "kimi is not on this daemon's PATH or in the directories deploy/agents.sh installs into" },
      at: 0,
    },
  });
  const deferredNotice = sessionNotice(deferredCli, "kimi", "box");
  check("a session waiting for its CLI to be installed is waiting, not stalled", [waitingForDaemon(deferredCli), resumeStalled(deferredCli)], [true, false]);
  check("and says so", deferredNotice?.text, "kimi is not installed on box — waiting for it to be installed");
  check("quietly, with no button", [deferredNotice?.tone, deferredNotice?.action], ["quiet", null]);
  check("and never the daemon's own paragraph", deferredNotice?.text.includes("deploy/agents.sh"), false);

  const stalledNotice = sessionNotice(stalled, "kimi", "box");
  check("a stalled one is warn-toned", stalledNotice?.tone, "warn");
  check("says what the daemon said", stalledNotice?.text, "could not reconnect the agent — kimi is not signed in on box");
  check("and offers the sign-in it has actually verified", stalledNotice?.action, "sign_in");
  const stalledOther = sessionOf({
    status: "interrupted",
    exit: { reason: "daemon_restarted" },
    agentSessionId: "a_1",
    resume: { state: "failed", attempts: 3, error: { code: "agent_start_timeout", message: "x" }, at: 0 },
  });
  check("while any other failure still offers the retry", sessionNotice(stalledOther, "kimi", "box")?.action, "reconnect");
  check("a live session says nothing at all", sessionNotice(sessionOf({ status: "running", exit: null }), "kimi", "box"), null);

  const signedOut = sessionOf({
    status: "exited",
    exit: { reason: "agent_signed_out", detail: null, at: 1, agentConfirmedDead: true },
  });
  const out = sessionNotice(signedOut, "claude", "box");
  check("it names the agent and the machine", out?.text, "claude could not authenticate on box, so this conversation stopped.");
  check("never as an internal reason", /agent_signed_out|ended:/.test(out?.text ?? ""), false);
  check(
    "and it asserts nothing about the present",
    /signed in|comes back/.test(out?.text ?? ""),
    false,
  );
  check("and it offers the reconnect, which is the one that works", out?.action, "reconnect");

  const orphaned = sessionOf({
    status: "exited",
    exit: { reason: "stopped", detail: null, agentConfirmedDead: false },
  });
  check("an unconfirmed kill is reported when somebody stopped it", sessionNotice(orphaned, "kimi", "box")?.text, "you stopped this conversation (agent not confirmed dead)");

  check("a stopped session's dot is dim", statusTone(stopped), "ended");
  // The pair that matters: same `status`, opposite tone, decided by the reason.
  check("an interrupted one's is not", statusTone(deployed), "waiting");
  check("a hard restart reads the same as a graceful one", statusTone(sessionOf({ status: "interrupted", exit: { reason: "daemon_restarted" }, agentSessionId: "a_1" })), "waiting");
  check("and one nobody is coming for is loud", statusTone(stalled), "stalled");
  check("a live session keeps its own tone", [
    statusTone(sessionOf({ status: "running", exit: null })),
    statusTone(sessionOf({ status: "blocked", exit: null })),
  ], ["running", "blocked"]);
  check("and a starting one has its own, which is neither", statusTone(sessionOf({ status: "starting", exit: null })), "starting");

  const parked = sessionOf({ status: "parked", exit: { reason: "parked" }, agentSessionId: "a_1" });
  const plainIdle = sessionOf({ status: "idle", exit: null });
  check("a released agent is drawn exactly as a quiet one", statusTone(parked), statusTone(plainIdle));
  check(
    "and never as ended, which is what somebody deciding looks like",
    [statusTone(parked) === "ended", statusTone(parked) === "waiting"],
    [false, false],
  );
  // sessionNotice falls through to exitText, so parked needs its own explicit null.
  check(
    "and says nothing at all, exactly as a live session does",
    [sessionNotice(parked, "claude", "box"), sessionNotice(plainIdle, "claude", "box")],
    [null, null],
  );
  check(
    "it is not live, and not ended",
    [countsAsLive(parked), showsAsEnded(parked)],
    [false, false],
  );
  const stoppedByHand = sessionOf({
    status: "exited",
    exit: { reason: "stopped", detail: null, agentConfirmedDead: true },
    agentSessionId: "a_1",
  });
  check(
    "a released session and a stopped one are filed apart",
    showsAsEnded(parked) === showsAsEnded(stoppedByHand),
    false,
  );
  check(
    "and only one of them says somebody ended it",
    [sessionNotice(parked, "claude", "box"), sessionNotice(stoppedByHand, "claude", "box")?.text],
    [null, "you stopped this conversation"],
  );

  // TONE_DOT is module-private, so it is read off disk; the working row is WorkingMark (formerly WorkingDot) with its own keyframe.
  {
    const bits = readFileSync(new URL("../src/ui/bits.tsx", import.meta.url), "utf8");
    const table = bits.slice(bits.indexOf("const TONE_DOT"));
    const blinking = [...table.slice(0, table.indexOf("\n};")).matchAll(/^\s{2}([a-z]+):.*animate-blink/gm)].map(
      (match) => match[1],
    );
    check("only one tone blinks, and it is the one that means work", blinking, ["running"]);
  }

  check("a missing conversation cannot be retried", resumeRetryable("no_agent_session_id"), false);
  check("nor can an agent that does not support it", resumeRetryable("resume_unsupported"), false);
  check("nor one whose conversation the agent lost", resumeRetryable("agent_forgot_session"), false);
  check(
    "and that says the transcript survived",
    resumeFailureText("agent_forgot_session", "", "claude", "box").includes("intact"),
    true,
  );
  check("an unknown code falls open", resumeRetryable("something_new"), true);
  check("and shows the daemon's own words", resumeFailureText("something_new", "the disk is on fire", "kimi", "box"), "the disk is on fire");
  check("a folder that is gone is still retryable, because it can be put back", resumeRetryable("workspace_missing"), true);
}

process.stdout.write("\nthe routes that spawn a process\n");
{

  // slowRoute sees the sent method, so the client's verbs are read off disk and fed back through it.
  const client = stripComments(readFileSync(new URL("../src/daemon.ts", import.meta.url), "utf8"));
  const writeVerb = (method: string): string =>
    /method: "([A-Z]+)"/.exec(client.slice(client.indexOf(`  ${method}(`)))?.[1] ?? "";
  check(
    "the two writes that assemble an agent send the verbs the table names",
    [writeVerb("addCustomAgent"), writeVerb("updateCustomAgent")],
    ["POST", "PATCH"],
  );
  check(
    "the client promises the discriminator the daemon actually sends",
    /removeCustomAgent\(id: string\): Promise<\{ removed: boolean; id: string \}>/.test(client),
    true,
  );

  // stopping is not live: doStop fans out an emptied config while stopping.
  check(
    "an agent exists in exactly three statuses",
    (["starting", "idle", "running", "blocked", "stopping", "exited", "failed", "interrupted"] as const).filter(
      (status) => hasLiveAgent(status),
    ),
    ["idle", "running", "blocked"],
  );

  // Statuses are read off the daemon rather than copied, so a new status is swept.
  const daemonStatuses = (() => {
    const code = readFileSync(new URL("../../../src/events.ts", import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "");
    const union = code.slice(code.indexOf("export type SessionStatus ="));
    return [...union.slice(0, union.indexOf(";")).matchAll(/"([a-z_]+)"/g)].map((m) => m[1] as string);
  })();
  report("the sweep's statuses came off the daemon, not a copy", daemonStatuses.length > 0, `${daemonStatuses.length} read`);
  const LIVE_SHAPES = [null, [], ["mode"]];
  const HELD_SHAPES = [null, [], ["mode", "model"]];
  const combinations = daemonStatuses.flatMap((status) =>
    LIVE_SHAPES.flatMap((live) => HELD_SHAPES.map((held) => ({ status, live, held }))),
  );
  // The combinations count is a product by construction, so the swept set is compared with wire.ts's classification instead.
  const { AGENT_LIVE_STATUSES, TERMINAL_STATUSES } = await import("../src/wire.js");
  check(
    "the sweep tried every status the daemon derives, and the client classifies no others",
    [...new Set(combinations.map(({ status }) => status))].sort(),
    [...new Set([...AGENT_LIVE_STATUSES, ...TERMINAL_STATUSES, "starting", "stopping"])].sort(),
  );

  {

    // http.ts drops this 409's toast, so a gate narrower than the daemon's would leave its refusal silent.
    const { turnInFlight } = await import("../src/wire.js");
    const idle = { ...snapshot, turn: null, unpromptedSince: null, pendingPermissions: [], pendingElicitations: [] };
    check(
      "and the row's gate is the daemon's: a turn, work nobody prompted, or a request parked between turns",
      [
        turnInFlight(idle as never),
        turnInFlight({ ...idle, turn: 3 } as never),
        turnInFlight({ ...idle, unpromptedSince: 1 } as never),
        turnInFlight({ ...idle, pendingElicitations: [{ elicitationId: "e_1", raisedAt: 1 }] } as never),
      ],
      [false, true, true, true],
    );

  }

}
