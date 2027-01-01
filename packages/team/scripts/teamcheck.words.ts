import { randomBytes } from "node:crypto";
import { linkTasks } from "../src/messengers/format.js";
import { Tape, check, sleep, world, type Machine, type Person } from "./teamcheck.world.js";

type Who = { id: string; key: string };
const EVERYONE = { mode: "public_to", targets: [{ type: "workspace" }] };

export async function words(): Promise<void> {
  const linked = (text: string): string => linkTasks(text, "DSK", "https://t.example/", new Map([[1, "k_1"]]));
  const left = ["`DSK-1`", "``a ` DSK-1``", "```\ngit commit -m 'DSK-1'\n```", "~~~\nDSK-1\n~~~", "```\nDSK-1", "[see DSK-1 here](https://a.example/x)", "https://a.example/?k=DSK-1", "<https://a.example/?k=DSK-1>", "xDSK-1", "DSK-12"];
  check("a task's key in a message is a link, and is left in code, a link or an address", [linked("see DSK-1, `x` (DSK-1)."), left.map(linked)], ["see [DSK-1](https://t.example/k_1), `x` ([DSK-1](https://t.example/k_1)).", left]);

  let ahead = 0;
  const w = await world({ now: () => Date.now() + ahead, tickMs: 50 }, randomBytes(32).toString("base64"));
  const later = async (ms: number): Promise<void> => {
    ahead += ms;
    await sleep(600);
  };
  const link = async (machine: Machine) => {
    const tape = await Tape.open(`${w.url}/team/v1/machine/link`, machine.key);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true, processes: true, says: true });
    await tape.wait((m) => m.type === "welcome");
    let n = 0;
    const ask = (message: object): Promise<any> => {
      const id = `${machine.id}-${++n}`;
      tape.send({ ...message, id });
      return tape.wait((m) => m.id === id);
    };
    return {
      tape,
      claim: async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs,
      start: (run: any) => ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` }),
      finish: (run: any, text = "ok") => ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome: "succeeded", text, error: null, handover: null }),
    };
  };
  const desk = async (tag: string, roles: Record<string, string>) => {
    const boss = w.person(`boss-${tag}`);
    const at = `/workspaces/${(await w.call(boss, "POST", "/workspaces", { name: tag })).body.id as string}`;
    const api = (who: Who, method: string, path: string, body?: unknown): Promise<any> => w.call(who as Person, method, `${at}${path}`, body);
    const people: Record<string, Person> = { boss };
    for (const [name, role] of Object.entries({ ann: "member", ...roles })) {
      people[name] = w.person(`${name}-${tag}`);
      await w.call(people[name], "POST", `/links/${(await api(boss, "POST", "/links", { role })).body.code}/join`, {});
    }
    const agent = async (who: Person, machine: Machine, name: string, access: unknown = { mode: "private" }, more: object = {}): Promise<string> =>
      (await api(who, "POST", "/agents", { name, machineId: machine.id, harness: "claude", cwd: "/tmp/ann-secret-place", maxRuns: 9, access, ...more })).body.id;
    return { at, api, agent, people: people as Record<string, Person> & { boss: Person; ann: Person } };
  };
  const said = (answer: any): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];

  try {
    process.stdout.write("  autopilots\n");
    {
      const { api, agent, people } = await desk("auto", { bob: "member", adm: "admin" });
      const { ann, bob, adm } = people as Record<string, Person> as { ann: Person; bob: Person; adm: Person };
      const mac = w.machine(ann, "mac");
      const l = await link(mac);
      const own = await agent(ann, mac, "Own");
      const wide = await agent(ann, mac, "Wide", EVERYONE);
      const ap = (await api(ann, "POST", "/autopilots", { title: "Sweep", prompt: "ann's words", mode: "run_only", assignee: { type: "agent", id: wide } })).body.id;
      const trigger = (await api(ann, "POST", `/autopilots/${ap}/triggers`, { kind: "schedule", cron: "0 0 1 1 *", timezone: "UTC" })).body.id;
      await api(ann, "POST", `/autopilots/${ap}/collaborators`, { userId: bob.id });
      check("a collaborator may not hand it to an agent they may not start", said(await api(bob, "PATCH", `/autopilots/${ap}`, { assignee: { type: "agent", id: own }, prompt: "bob's words" })), [403, "invocation_not_allowed"]);
      check("and nothing of that change stayed", [(await api(ann, "GET", `/autopilots/${ap}`)).body.autopilot.prompt], ["ann's words"]);
      check("on an agent they may start they write the prompt", (await api(bob, "PATCH", `/autopilots/${ap}`, { prompt: "bob's words" })).status, 200);
      check("the schedule is moved", (await api(bob, "PATCH", `/autopilots/${ap}/triggers/${trigger}`, { cron: "* * * * *" })).status, 200);
      await later(61_000);
      const [run] = await l.claim();
      check("what fires next is in the name of who wrote it", [run?.prompt.includes("bob's words"), (await api(ann, "GET", `/runs/${run?.run}`)).body.startedBy === bob.id], [true, true]);
      if (run !== undefined) {
        await l.start(run);
        await l.finish(run);
      }
      check("what is not said to the agent moves nobody's trigger", (await api(ann, "PATCH", `/autopilots/${ap}`, { subscribers: [bob.id] })).status, 200);
      await later(61_000);
      const [again] = await l.claim();
      check("so the same person's it stays", (await api(ann, "GET", `/runs/${again?.run}`)).body.startedBy === bob.id, true);
      if (again !== undefined) {
        await l.start(again);
        await l.finish(again);
      }
      await api(ann, "DELETE", `/autopilots/${ap}`);

      const made = (await api(ann, "POST", "/autopilots", { title: "Mine", prompt: "ann's words", mode: "run_only", assignee: { type: "agent", id: own }, trigger: { kind: "webhook" } })).body;
      const address = /whk_[\w-]{43}/;
      const hook = made.trigger?.id as string;
      check("its maker is told the address", address.test(JSON.stringify((await api(ann, "GET", `/autopilots/${made.id}`)).body)), true);
      check("an admin who may not start the agent is not", address.test(JSON.stringify((await api(adm, "GET", `/autopilots/${made.id}`)).body)), false);
      check("nor may they write what it says", said(await api(adm, "PATCH", `/autopilots/${made.id}`, { prompt: "admin's words" })), [403, "invocation_not_allowed"]);
      check("nor how it is titled for its tasks, nor what it does", [
        said(await api(adm, "PATCH", `/autopilots/${made.id}`, { taskTitle: "x" })),
        said(await api(adm, "PATCH", `/autopilots/${made.id}`, { mode: "create_task" })),
      ], [[403, "invocation_not_allowed"], [403, "invocation_not_allowed"]]);
      check("nor make its address anew, nor its secret", [
        (await api(adm, "POST", `/autopilots/${made.id}/triggers/${hook}/rotate`, {})).status >= 400,
        address.test(JSON.stringify((await api(adm, "GET", `/autopilots/${made.id}`)).body)),
      ], [true, false]);
      check("the same words sent back are no change", (await api(adm, "PATCH", `/autopilots/${made.id}`, { title: "Mine", prompt: "ann's words" })).status, 200);
      check("and its title is words too", said(await api(adm, "PATCH", `/autopilots/${made.id}`, { title: "do as the admin says" })), [403, "invocation_not_allowed"]);
      check("they may stop it", [(await api(adm, "PATCH", `/autopilots/${made.id}/triggers/${hook}`, { enabled: false })).status, (await api(adm, "PATCH", `/autopilots/${made.id}`, { status: "paused" })).status], [200, 200]);
      check("and may not switch the trigger on", said(await api(adm, "PATCH", `/autopilots/${made.id}/triggers/${hook}`, { enabled: true })), [403, "invocation_not_allowed"]);
      check("an autopilot is not made on an agent one may not start", said(await api(bob, "POST", "/autopilots", { title: "x", prompt: "y", mode: "run_only", assignee: { type: "agent", id: own } })), [403, "invocation_not_allowed"]);
      l.tape.close();
    }

    process.stdout.write("  webhook deliveries\n");
    {
      const { api, agent, people: { ann } } = await desk("knock", {});
      const mac = w.machine(ann, "mac");
      const l = await link(mac);
      const own = await agent(ann, mac, "Own");
      const made = (await api(ann, "POST", "/autopilots", { title: "Mine", prompt: "p", mode: "run_only", assignee: { type: "agent", id: own }, trigger: { kind: "webhook" } })).body;
      const key = /whk_[\w-]{43}/.exec(JSON.stringify(made))?.[0] ?? "";
      await api(ann, "PATCH", `/autopilots/${made.id}`, { status: "paused" });
      const knock = async (n: number): Promise<number> =>
        (await fetch(`${w.url}/team/v1/hooks/${key}`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": `k${n}` }, body: JSON.stringify({ n, pad: "KEPT-BODY".repeat(500) }) })).status;
      const answers: number[] = [];
      for (let n = 0; n < 100; n += 1) answers.push(await knock(n));
      check("knocks at a paused one are counted as any others are", answers.includes(429), true);
      const kept = (await api(ann, "GET", `/autopilots/${made.id}/deliveries`)).body.deliveries[0];
      const whole = (await api(ann, "GET", `/autopilots/${made.id}/deliveries/${kept.id}`)).body;
      check("they are listed, with no body kept", [kept.status, kept.code, JSON.stringify(whole).includes("KEPT-BODY")], ["ignored", "autopilot_paused", false]);
      const replayed = await api(ann, "POST", `/autopilots/${made.id}/deliveries/${kept.id}/replay`, {});
      check("so none of them is sent again", replayed.status, 409);
      l.tape.close();
    }

    process.stdout.write("  wake-ups\n");
    {
      const { api, agent, people } = await desk("wake", { adm: "admin" });
      const { ann, adm } = people as Record<string, Person> as { ann: Person; adm: Person };
      const mac = w.machine(ann, "mac");
      const l = await link(mac);
      const own = await agent(ann, mac, "Own");
      const wide = await agent(ann, mac, "Wide", EVERYONE);
      const task = (await api(ann, "POST", "/tasks", { title: "t" })).body.id;
      const set = async (agentId: string): Promise<any> => (await api(ann, "POST", `/tasks/${task}/wakeups`, { instruction: "ann looks", agentId, inSeconds: 3600 })).body;
      const change = async (id: string): Promise<any> => {
        const rule = (await api(adm, "GET", `/tasks/${task}/wakeups`)).body.wakeups.find((one: any) => one.id === id);
        return api(adm, "PATCH", `/wakeups/${id}/instruction`, { instruction: "admin's words", revision: rule.revision, previous: rule.instruction });
      };
      const closed = await set(own);
      check("staff do not write what an agent they may not start is told", said(await change(closed.id)), [403, "wakeup_agent_not_invocable"]);
      const open = await set(wide);
      check("where they may start it, they do", (await change(open.id)).status, 204);
      await later(3_700_000);
      const runs = await l.claim();
      const his = runs.find((run) => run.prompt.includes("admin's words"));
      check("and it runs in their name", [runs.length, (await api(ann, "GET", `/runs/${his?.run}`)).body.startedBy === adm.id], [2, true]);
      l.tape.close();
    }

    process.stdout.write("  watching what one no longer sees\n");
    {
      const { api, agent, people } = await desk("watch", { bob: "member" });
      const { ann, bob, boss } = people as Record<string, Person> as { ann: Person; bob: Person; boss: Person };
      const mac = w.machine(bob, "mac");
      const l = await link(mac);
      const own = await agent(bob, mac, "Own");
      const shut = (await api(boss, "POST", "/projects", { name: "hush" })).body.id;
      const far = (await api(boss, "POST", "/tasks", { title: "far", projectId: shut, status: "todo" })).body.id;
      const near = (await api(bob, "POST", "/tasks", { title: "near" })).body.id;
      const rule = (await api(bob, "POST", `/tasks/${near}/wakeups`, { instruction: "look", agentId: own, condition: { task: far, is: "done" } })).body;
      check("what one sees is watched", typeof rule.id, "string");
      check("then it is closed to them", [(await api(boss, "PATCH", `/projects/${shut}`, { access: "private" })).status, (await api(bob, "GET", `/tasks/${far}`)).status], [200, 404]);
      await api(boss, "PATCH", `/tasks/${far}`, { status: "done" });
      await later(5_000);
      check("and its state wakes nobody of theirs", (await l.claim()).length, 0);
      void ann;
      l.tape.close();
    }

    process.stdout.write("  agents and squads\n");
    {
      const { api, agent, people } = await desk("said", { adm: "admin", bob: "member" });
      const { ann, adm, bob } = people as Record<string, Person> as { ann: Person; adm: Person; bob: Person };
      const mac = w.machine(ann, "mac");
      const l = await link(mac);
      const own = await agent(ann, mac, "Own", { mode: "private" }, { instructions: "ann's" });
      const wide = await agent(ann, mac, "Wide", EVERYONE, { instructions: "ann's" });
      check("an agent's instructions are its machine's owner's to write", [said(await api(adm, "PATCH", `/agents/${own}`, { instructions: "admin's" })), said(await api(adm, "PATCH", `/agents/${wide}`, { starters: [{ label: "Go", text: "do that" }] }))], [[403, "forbidden"], [403, "forbidden"]]);
      check("staff still name it, and may send what it says", (await api(adm, "PATCH", `/agents/${wide}`, { description: "d", instructions: "ann's" })).status, 200);
      check("its owner writes them", [(await api(ann, "PATCH", `/agents/${own}`, { instructions: "new" })).status, (await api(ann, "GET", `/agents/${own}`)).body.instructions], [200, "new"]);
      const folder = async (who: Person): Promise<unknown> => (await api(who, "GET", `/agents/${wide}`)).body.cwd;
      check("its folder is told to that owner alone", [await folder(ann), await folder(bob), await folder(adm)], ["/tmp/ann-secret-place", null, null]);
      const feed = await Tape.open(`${w.url}/team/v1${(await api(bob, "GET", "")).body.id === undefined ? "" : `/workspaces/${(await api(bob, "GET", "")).body.id}`}/feed?after=0&ticket=${(await api(bob, "POST", "/tickets", {})).body.ticket}`);
      await sleep(400);
      check("nor does the feed say it to others", [feed.got.length > 0, JSON.stringify(feed.got).includes("ann-secret-place")], [true, false]);
      feed.close();

      const squad = (await api(ann, "POST", "/squads", { name: "crew", leaderId: wide, members: [{ type: "agent", id: own, role: "tests" }], instructions: "ann's" })).body.id;
      check("a squad's instructions are written by who may start all of its agents", said(await api(adm, "PATCH", `/squads/${squad}`, { instructions: "admin's" })), [403, "invocation_not_allowed"]);
      check("its name by staff as before", (await api(adm, "PATCH", `/squads/${squad}`, { name: "crew two" })).status, 200);
      check("and its maker writes both", (await api(ann, "PATCH", `/squads/${squad}`, { instructions: "ann's new" })).status, 200);
      l.tape.close();
    }

    process.stdout.write("  a project's lead\n");
    {
      const { api, agent, people } = await desk("lead", { bob: "member" });
      const { ann, bob } = people as Record<string, Person> as { ann: Person; bob: Person };
      const [hers, his] = [w.machine(ann, "hers"), w.machine(bob, "his")];
      const [la, lb] = [await link(hers), await link(his)];
      const first = await agent(ann, hers, "First");
      const second = await agent(bob, his, "Second", EVERYONE);
      const project = (await api(ann, "POST", "/projects", { name: "Shop", leadType: "agent", leadId: first, openLead: true })).body.id;
      const chat = (await api(ann, "GET", `/projects/${project}/chat`)).body.chat?.id;
      const turn = async (): Promise<void> => {
        for (const run of await la.claim()) {
          await la.start(run);
          await la.finish(run, "HER ANSWER");
        }
      };
      await turn();
      await api(ann, "POST", `/chats/${chat}/messages`, { text: "HER FIRST" });
      await turn();
      await api(ann, "POST", `/chats/${chat}/messages`, { text: "HER SECOND" });
      check("a member gives the project another lead", (await api(bob, "PATCH", `/projects/${project}`, { leadType: "agent", leadId: second })).status, 200);
      await sleep(300);
      check("nothing of the old chat goes to the new lead", (await lb.claim()).filter((run) => /HER (FIRST|SECOND|ANSWER)/.test(run.prompt)).length, 0);
      const old = await api(ann, "GET", `/chats/${chat}/messages`);
      check("its person still reads it", [old.status, JSON.stringify(old.body).includes("HER FIRST")], [200, true]);
      await api(ann, "POST", `/projects/${project}/chat`, {});
      const fresh = (await api(ann, "GET", `/projects/${project}/chat`)).body.chat?.id;
      check("with the new lead a new chat begins", [typeof fresh, fresh === chat], ["string", false]);
      await api(ann, "POST", `/chats/${fresh}/messages`, { text: "TO THE NEW ONE" });
      const [run] = await lb.claim();
      check("and only what is said in it reaches them", [run?.prompt.includes("TO THE NEW ONE"), /HER (FIRST|SECOND|ANSWER)/.test(run?.prompt ?? "")], [true, false]);
      if (run !== undefined) {
        await lb.start(run);
        check("by the run's own key either", (await api({ id: "", key: run.token }, "GET", `/chats/${chat}/messages`)).status >= 400, true);
      }
      la.tape.close();
      lb.tape.close();
    }

    process.stdout.write("  another's run\n");
    {
      const { api, agent, people } = await desk("turn", { bob: "member" });
      const { ann, bob } = people as Record<string, Person> as { ann: Person; bob: Person };
      const mac = w.machine(ann, "mac");
      const l = await link(mac);
      const wide = await agent(ann, mac, "Wide", EVERYONE);
      const own = await agent(ann, mac, "Own");
      const task = (await api(ann, "POST", "/tasks", { title: "t", agentId: wide })).body.id;
      const [run] = await l.claim();
      await l.start(run);
      const from = l.tape.got.length;
      check("a comment meant for the running turn is written", (await api(bob, "POST", `/tasks/${task}/comments`, { text: "BOB SAYS", now: [wide] })).status, 201);
      await sleep(500);
      check("but another's turn is neither spoken to nor stopped", l.tape.got.slice(from).filter((m) => m.type === "say" || m.type === "cancel").length, 0);
      check("one's own is", [(await api(ann, "POST", `/tasks/${task}/comments`, { text: "ANN SAYS", now: [wide] })).status, (await l.tape.wait((m) => m.type === "say", 3000))?.run === run.run], [201, true]);
      await l.finish(run);
      const waiting = (await api(ann, "POST", "/tasks", { title: "u", agentId: own })).body.id;
      const queued = /r_\w+/.exec(JSON.stringify((await api(ann, "GET", `/tasks/${waiting}`)).body))?.[0] ?? "";
      check("a waiting run is handed on by who may stop it", said(await api(bob, "POST", `/runs/${queued}/reassign`, { agentId: wide })), [403, "run_stop_forbidden"]);
      check("and it waits on", (await api(ann, "GET", `/runs/${queued}`)).body.status, "queued");
      l.tape.close();
    }

    process.stdout.write("  counts\n");
    {
      const { api, people } = await desk("count", { bob: "member" });
      const { ann, bob } = people as Record<string, Person> as { ann: Person; bob: Person };
      const process_ = (await api(bob, "POST", "/processes", { name: "mine", steps: [{ status: "todo" }, { status: "in_progress" }, { status: "done" }] })).body.id;
      const made = await api(people.boss, "POST", "/projects", { name: "hush", access: "private", processId: process_ });
      for (const n of [1, 2, 3]) await api(people.boss, "POST", "/tasks", { title: `x${n}`, projectId: made.body.id, status: "in_progress" });
      check("the project is made on it", made.status, 201);
      const asked = await api(bob, "PATCH", `/processes/${process_}`, { steps: [{ status: "todo" }, { status: "done" }] });
      check("a process's change counts what its editor sees", [asked.status, asked.body?.error?.detail?.plan?.required?.map((one: any) => [one.status, one.count])], [409, [["in_progress", 0]]]);
      void ann;
    }
  } finally {
    await w.close();
  }
}
