import { Tape, check, until, type Person, type World } from "./teamcheck.world.js";

/** Processes: who may write what an agent is told, how a task goes from step to step, and what stops it. */
export async function processes(w: World): Promise<void> {
  const [ann, bob, eve] = ["ann-pc", "bob-pc", "eve-pc"].map((n) => w.person(n)) as [Person, Person, Person];
  const mac = w.machine(ann, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true, processes: true });
  await tape.wait((m) => m.type === "welcome");
  let asked = 0;
  const ask = (m: any): Promise<any> => { const id = `p${++asked}`; tape.send({ ...m, id }); return tape.wait((a) => a.id === id); };
  const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs;
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "proc" })).body.id as string;
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (a: any): unknown => [a.status, a.body?.error?.code ?? null];
  for (const who of [bob, eve]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const project = (await api(ann, "POST", "/projects", { name: "p" })).body.id as string;
  await api(ann, "PATCH", `/members/${eve.id}`, { role: "guest", projects: [project] });
  const mk = async (name: string): Promise<string> => (await api(ann, "POST", "/agents", { name, machineId: mac.id, harness: "claude", cwd: "/tmp/x", maxRuns: 9, access: { mode: "private" } })).body.id;
  const coder = await mk("Coder"), tester = await mk("Tester");

  check("default is read before stored", (await api(ann, "GET", "/processes")).body.processes.map((p: any) => [p.id, p.revision, p.steps.length, p.projectIds.length]), [["default", 1, 7, 1]]);
  const steps = [
    { status: "todo" },
    { status: "in_progress", handler: { type: "agent", id: coder }, instructions: "Write it." },
    { newStatus: { name: "QA" }, handler: { type: "agent", id: tester }, instructions: "Test it.", back: "in_progress", next: "done" },
  ];
  check("a member may not write a step for an agent he may not start", code(await api(bob, "POST", "/processes", { name: "Dev", steps: [steps[0], steps[1]] })), [403, "handoff_not_allowed"]);
  check("nor make a status", code(await api(bob, "POST", "/processes", { name: "Dev", steps: [{ newStatus: { name: "ZZ" } }] })), [403, "status_create_forbidden"]);
  const made = await api(ann, "POST", "/processes", { name: "Dev", steps });
  check("made", [made.status, made.body.steps?.map((s: any) => s.status)], [201, ["todo", "in_progress", "qa", "done", "cancelled"]]);
  const dev = made.body.id;
  check("name taken", [code(await api(ann, "POST", "/processes", { name: "dev", steps: [] })), code(await api(ann, "POST", "/processes", { name: "Default", steps: [] }))], Array(2).fill([409, "process_name_taken"]));
  check("parking / delete refused", [code(await api(ann, "PATCH", "/statuses/qa", { parking: true })), code(await api(ann, "DELETE", "/statuses/qa"))], [[409, "status_has_handoff"], [409, "status_in_process"]]);
  check("default no longer has it", (await api(ann, "GET", "/processes/default")).body.steps.length, 7);
  check("guest sees none yet", (await api(eve, "GET", "/processes")).body.processes.map((p: any) => p.id), ["default"]);

  const old = (await api(ann, "POST", "/tasks", { title: "old", projectId: project, status: "in_review" })).body;
  const plan = await api(ann, "PUT", `/projects/${project}/process`, { processId: dev, dryRun: true });
  check("plan", plan.body.plan, { required: [{ status: "in_review", count: 1, suggested: "in_progress" }], unchanged: [], total: 1, affected: 1 });
  check("mapping required", code(await api(ann, "PUT", `/projects/${project}/process`, { processId: dev })), [409, "mapping_required"]);
  const chosen = await api(ann, "PUT", `/projects/${project}/process`, { processId: dev, statusMapping: { in_review: "qa" } });
  check("chosen", [chosen.status, chosen.body.processId === dev, (await api(ann, "GET", `/tasks/${old.id}`)).body.status, await claim()], [200, true, "qa", []]);
  const guestView = (await api(eve, "GET", `/processes/${dev}`)).body;
  check("guest view", [guestView.steps[1].handler, guestView.steps[1].instructions, guestView.may.change], [{ type: "agent" }, "", false]);
  check("delete in use", code(await api(ann, "DELETE", `/processes/${dev}`)), [409, "process_in_use"]);

  check("outside the process", code(await api(ann, "PATCH", `/tasks/${old.id}`, { status: "in_review" })), [400, "status_not_in_process"]);
  const task = (await api(ann, "POST", "/tasks", { title: "new", projectId: project })).body;
  const preview = (await api(ann, "GET", `/tasks/${task.id}/handoff?status=in_progress`)).body;
  check("handoff preview", [preview.handoff, preview.from, preview.to, preview.handler, preview.brief.includes("Write it.")], [true, "todo", "in_progress", { type: "agent", id: coder }, true]);
  check("start preview", (await api(ann, "POST", "/tasks/preview", { tasks: [{ taskId: task.id, status: "in_progress" }] })).body.starts, [{ index: 0, agentId: coder, reason: "step" }]);
  check("batch dry", (await api(ann, "POST", "/tasks/batch", { ids: [task.id], change: { status: "in_progress" }, dryRun: true })).body.started, 1);
  const skippedOne = (await api(ann, "POST", "/tasks", { title: "bob's", projectId: project })).body;
  const skip = await api(bob, "PATCH", `/tasks/${skippedOne.id}`, { status: "in_progress" });
  check("a mover who may not start its agent moves it all the same, and nobody starts", [skip.status, skip.body.status, skip.body.agentId, skip.body.outcome?.status, skip.body.outcome?.reason, await claim()], [200, "in_progress", null, "blocked", "invocation_not_allowed", []]);
  await api(ann, "DELETE", `/tasks/${skippedOne.id}`);
  const moved = (await api(ann, "PATCH", `/tasks/${task.id}`, { status: "in_progress" })).body;
  check("handed on", [moved.agentId, moved.outcome?.status, moved.run?.step], [coder, "queued", "in_progress"]);
  const [run] = await claim();
  check("prompt", [run.prompt.includes("you are here"), run.prompt.includes("Write it."), run.prompt.includes("move the task to qa"), run.prompt.includes("in_review when")], [true, true, true, false]);
  await ask({ type: "run_started", run: run.run, attempt: 1, session: "s" });
  const agentKey = { id: "", key: run.token as string };
  const feed = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await api(ann, "POST", "/tickets", {})).body.ticket}`);
  const stepHeard = (id: string, step: string): Promise<boolean> => feed.wait((one: any) => one.kind === "run.changed" && one.data.id === id && one.data.step === step).then(() => true, () => false);
  check("agent reads processes, writes none", [(await w.call(agentKey, "GET", `${at}/processes`)).status, (await w.call(agentKey, "GET", `${at}/processes/${dev}`)).status, (await w.call(agentKey, "POST", `${at}/processes`, { name: "x", steps: [] })).status], [200, 200, 403]);
  const onward = (await w.call(agentKey, "PATCH", `${at}/tasks/${task.id}`, { status: "qa" })).body;
  check("agent moves on", [onward.status, onward.agentId, onward.outcome?.status], ["qa", tester, "queued"]);
  check("and the page hears its run went along", await stepHeard(run.run, "qa"), true);
  await api(ann, "PATCH", `/tasks/${task.id}`, { status: "todo" });
  const stale = await w.call(agentKey, "PATCH", `${at}/tasks/${task.id}`, { status: "done" });
  check("step moved", [code(stale), stale.body.error.detail?.status, stale.body.error.detail?.by?.id === ann.id], [[409, "step_moved"], "todo", true]);
  await ask({ type: "run_finished", run: run.run, attempt: 1, outcome: "succeeded", text: "ok", error: null, handover: null });
  const [testRun] = await claim();
  check("the earlier handler's queued run stays and may not move", [testRun.agent.id, testRun.prompt.includes("do not change its status")], [tester, false]);
  const again = (await api(ann, "PATCH", `/tasks/${task.id}`, { status: "in_progress" })).body;
  check("new run at entry", again.outcome?.status, "queued");
  const re = (await api(ann, "PATCH", `/tasks/${task.id}`, { enterStep: true })).body;
  check("enterStep coalesces a queued one", [re.outcome?.status, re.outcome?.runId === again.outcome.runId], ["coalesced", true]);
  const stopped = (await api(ann, "PATCH", `/tasks/${task.id}`, { status: "qa", stopPrevious: true })).body;
  const runs = (await api(ann, "GET", `/tasks/${task.id}`)).body.runs;
  check("stopPrevious", [stopped.agentId, runs.find((r: any) => r.id === again.outcome.runId).status], [tester, "cancelled"]);

  // set one step, copy
  const copy = await api(ann, "PUT", `/processes/${dev}/steps/qa`, { handler: { type: "member", id: ann.id }, instructions: "Look.", copyForProjectId: project });
  check("copy", [copy.status, copy.body.name, copy.body.projectIds], [201, "Dev (p)", [project]]);
  check("mismatch", code(await api(ann, "PUT", `/processes/${dev}/steps/qa`, { handler: { type: "none" }, instructions: "", copyForProjectId: project })), [409, "process_mismatch"]);
  const held = (await api(ann, "PATCH", `/tasks/${task.id}`, { enterStep: true })).body;
  check("member handoff, no run", [held.personId, held.agentId, held.outcome], [ann.id, null, null]);
  check("revision conflict", code(await api(ann, "PATCH", `/processes/${copy.body.id}`, { name: "x", baseRevision: 9 })), [409, "revision_conflict"]);
  const gone = await api(ann, "PATCH", `/processes/${copy.body.id}`, { steps: [{ status: "todo" }], dryRun: true });
  check("process plan", [gone.body.plan?.required, gone.body.plan?.affected], [[{ status: "qa", count: 2, suggested: "todo" }], 2]);
  const brief = await api(ann, "POST", "/processes/new/brief", { status: "Ship", steps: [{ newStatus: { name: "Ship" }, handler: { type: "agent", id: coder }, instructions: "Ship it." }], projectId: project });
  check("brief", [brief.status, String(brief.body.brief).includes("Ship it."), (await api(ann, "GET", "/statuses")).body.statuses.some((s: any) => s.name === "Ship")], [200, true, false]);
  check("delete unused", (await api(ann, "DELETE", `/processes/${dev}`)).status, 204);

  // Default with a handoff, squad, then the squad is deleted.
  const sq = (await api(ann, "POST", "/squads", { name: "S", leaderId: tester })).body.id;
  const def = await api(ann, "PUT", "/processes/default/steps/in_review", { handler: { type: "squad", id: sq }, instructions: "Review." });
  check("default step", [def.status, def.body.revision], [200, 2]);
  const other = (await api(ann, "POST", "/projects", { name: "o" })).body.id;
  const sqt = (await api(ann, "POST", "/tasks", { title: "s", projectId: other, status: "in_review" })).body;
  check("created into a squad step", [sqt.squadId, sqt.agentId, sqt.outcome?.status], [sq, tester, "queued"]);
  const free = (await api(ann, "POST", "/tasks", { title: "n", status: "in_review" })).body;
  check("no handoff without a project", [free.agentId, free.squadId], [null, null]);
  const sruns = (await claim()).filter((r: any) => r.task.id === sqt.id);
  check("leader brief", [sruns[0]?.prompt.includes("Review."), sruns[0]?.prompt.includes("set it in_progress")], [true, false]);
  await api(ann, "DELETE", `/squads/${sq}`);
  check("squad's step goes to the leader", (await api(ann, "GET", "/processes/default")).body.steps.find((s: any) => s.status === "in_review").handler, { id: tester, type: "agent" });
  console.log((await api(ann, "POST", `/agents/${tester}/archive`, {})).status);
  const after = (await api(ann, "GET", "/processes/default")).body.steps.find((s: any) => s.status === "in_review");
  const t3 = (await api(ann, "POST", "/tasks", { title: "s2", projectId: other })).body;
  await api(ann, "PATCH", `/tasks/${t3.id}`, { status: "in_review" });
  const line = (await api(ann, "GET", `/tasks/${t3.id}/timeline`)).body.entries.find((e: any) => e.kind === "step_skipped");
  check("handler gone", [after.problem, line?.data.reason], ["handler_gone", "agent_archived"]);

  // What a loop, a clash and a changed mind come to.
  const [ping, pong] = [await mk("Ping"), await mk("Pong")];
  const loop = (await api(ann, "POST", "/processes", { name: "Loop", steps: [{ status: "in_progress", handler: { type: "agent", id: ping }, instructions: "Pass it on.", next: "in_review" }, { status: "in_review", handler: { type: "agent", id: pong }, instructions: "Pass it back.", back: "in_progress" }] })).body;
  const ring = (await api(ann, "POST", "/projects", { name: "ring" })).body.id as string;
  await api(ann, "PUT", `/projects/${ring}/process`, { processId: loop.id });
  await api(ann, "PATCH", "", { chainLimit: 3 });
  const ball = (await api(ann, "POST", "/tasks", { title: "ball", projectId: ring })).body.id as string;
  await api(ann, "PATCH", `/tasks/${ball}`, { status: "in_progress" });
  let turns = 0;
  for (let to = "in_review"; turns < 12; to = to === "in_review" ? "in_progress" : "in_review") {
    const next = (await claim()).find((one) => one.task?.id === ball);
    if (next === undefined) break;
    turns += 1;
    await ask({ type: "run_started", run: next.run, attempt: next.attempt, session: `b${turns}` });
    await w.call({ id: "", key: next.token }, "PATCH", `${at}/tasks/${ball}`, { status: to });
    await ask({ type: "run_finished", run: next.run, attempt: next.attempt, outcome: "succeeded", text: "on", error: null, handover: null });
  }
  check("two steps that pass a task to one another stop at the chain's limit", turns > 1 && turns <= 5, true);
  const pair = (await api(ann, "POST", "/tasks", { title: "pair", projectId: ring })).body.id as string;
  const both = await Promise.all([api(ann, "PATCH", `/tasks/${pair}`, { status: "in_progress" }), api(ann, "PATCH", `/tasks/${pair}`, { status: "in_review" })]);
  const settled = (await api(ann, "GET", `/tasks/${pair}`)).body;
  check("of two moves at once the later wins, and its handler has the task", [both.map((one) => one.status), settled.agentId], [[200, 200], settled.status === "in_progress" ? ping : pong]);
  for (const one of await claim()) await ask({ type: "run_finished", run: one.run, attempt: one.attempt, outcome: "succeeded", text: "", error: null, handover: null });

  // Whose words an agent is given: bob's step, until bob may not start her.
  await api(ann, "PATCH", `/agents/${ping}`, { access: { mode: "public_to", targets: [{ type: "workspace" }] } });
  const bobs = await api(bob, "POST", "/processes", { name: "Bobs", steps: [{ status: "in_progress", handler: { type: "agent", id: ping }, instructions: "BOBSWORDS" }] });
  const den = (await api(ann, "POST", "/projects", { name: "den" })).body.id as string;
  await api(ann, "PUT", `/projects/${den}/process`, { processId: bobs.body.id });
  const waiting = (await api(ann, "POST", "/tasks", { title: "w", projectId: den })).body.id as string;
  await api(ann, "PATCH", `/tasks/${waiting}`, { status: "in_progress" });
  await api(ann, "PATCH", `/agents/${ping}`, { access: { mode: "private" } });
  const late = (await claim()).filter((one) => one.task?.id === waiting);
  check("queued on the word of somebody who may no longer start her, it does not run", [late.length, (await api(ann, "GET", `/tasks/${waiting}`)).body.runs[0]?.status], [0, "cancelled"]);
  const skipped = (await api(ann, "POST", "/tasks", { title: "s", projectId: den })).body.id as string;
  const kept = await api(ann, "PATCH", `/tasks/${skipped}`, { status: "in_progress" });
  check("nor does a new move hand it to her: the move is made and nobody assigned", [kept.status, kept.body.status, kept.body.agentId, JSON.stringify((await api(ann, "GET", `/tasks/${skipped}/timeline`)).body).includes("author_cannot_start")], [200, "in_progress", null, true]);
  check("and nobody else rewrites his step's words for him to start her with", (await api(bob, "PUT", `/processes/${loop.id}/steps/in_progress`, { handler: { type: "agent", id: ping }, instructions: "mine now" })).status, 403);

  // The project's lead.
  const led = (await api(ann, "POST", "/processes", { name: "Led", steps: [{ status: "in_progress", handler: { type: "project_lead" }, instructions: "Lead on." }] })).body;
  const house = (await api(ann, "POST", "/projects", { name: "house", leadType: "agent", leadId: pong, lead: { type: "agent", id: pong } })).body.id as string;
  await api(ann, "PUT", `/projects/${house}/process`, { processId: led.id });
  const roof = (await api(ann, "POST", "/tasks", { title: "roof", projectId: house, status: "in_progress" })).body;
  check("a step of the project's lead goes to whoever leads it", roof.agentId, pong);

  // A machine from before processes.
  tape.close();
  await until(() => tape.closed);
  const old2 = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  old2.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true });
  await old2.wait((m) => m.type === "welcome");
  const plain = (await api(ann, "POST", "/projects", { name: "plain" })).body.id as string;
  await api(ann, "POST", "/tasks", { title: "easy", projectId: plain, agentId: pong });
  old2.send({ type: "claim", id: "o1", max: 20 });
  const given = (await old2.wait((m) => m.id === "o1")).runs.map((one: any) => one.task.title);
  check("an older machine still gets the work of a board with the seven alone", given.includes("easy"), true);
  old2.close();
}
