import { check, storage } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { readOauth, takeOauthReturn, keepSignIn, keptSignIn, forgetSignIn } = await import("../src/team/apps/oauth.js");
const { appBody, appFields, appRefusal, requestAct, requestOfRow, accountsOf } = await import("../src/team/apps/words.js");
const { noticeWords } = await import("../src/team/inbox.js");
const { demoApps } = await import("../src/team/apps/demo.js");
const { targetOf, mapping, commentOf, descriptionOf, broughtAs, boardOf, bring, HEADING } = await import("../src/team/machine/bring.js");
const { untried } = await import("../src/team/machine/model.js");
const { parseRoute, href, nameAddresses } = await import("../src/team/route.js");
const { ApiError } = await import("../src/http.js");

process.stdout.write("\nthe team page: the way back from an app's sign-in\n");
{
  check("state and code are read, an error too, another page's address not", [readOauth("#/oauth?state=s&code=c"), readOauth("#/oauth?error=access_denied"), readOauth("#/oauth"), readOauth("#/w/a/team/tools")], [{ kind: "code", state: "s", code: "c" }, { kind: "error", error: "access_denied" }, { kind: "bare" }, null]);
  const said: string[] = [];
  takeOauthReturn({ hash: "#/oauth?state=s&code=c", pathname: "/", search: "?demo=1" }, { replaceState: (_d, _t, url) => void said.push(String(url)) });
  check("they leave the address at once", said, ["/?demo=1"]);
  const main = stripComments(srcFile("team/main.tsx"));
  check("before the page is drawn", main.indexOf("takeOauthReturn(window") < main.indexOf("createRoot(root)"), true);
  const kept = { signinId: "asn_1", workspace: "w_1", where: "#/w/a/team/apps/srv_1" };
  const box = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value), removeItem: (key: string) => void storage.delete(key) };
  keepSignIn(box, kept);
  check("what is kept comes back, and goes", [keptSignIn(box), (forgetSignIn(box), keptSignIn(box))], [kept, null]);
  check("something else under the key is nothing kept", (box.setItem("reemoat.team.signin", "{"), keptSignIn(box)), null);
}

process.stdout.write("\nthe team page: apps in words and forms\n");
{
  nameAddresses(null);
  const to = parseRoute(href.appAccount("srv_1", "acct_1"));
  check("an app and its account have addresses", [to.section, to.page, to.id, to.sub], ["team", "apps", "srv_1", "acct_1"]);
  const app = { id: "srv_1", name: "issues", kind: "app" as const, content: 1, agents: 0, url: "https://a.example/mcp", clientId: "c", clientSecretSet: true };
  check("a saved secret is never in the form", appFields(app).clientSecret, "");
  check("only what changed is sent", appBody({ ...appFields(app), name: "tickets" }, app), { body: { name: "tickets" } });
  check("a new one goes whole", appBody({ name: "x", url: " https://x.example ", clientId: "", clientSecret: "" }, null), { body: { name: "x", url: "https://x.example" } });
  check("a secret needs its client", "error" in appBody({ name: "x", url: "https://x.example", clientId: "", clientSecret: "s" }, null), true);
  const missing = new ApiError(409, "public_url_missing", "x");
  check("the server's own address is named to staff alone", [appRefusal(missing, true).includes("REEMOAT_TEAM_PUBLIC_URL"), appRefusal(missing, false).includes("REEMOAT_TEAM_PUBLIC_URL")], [true, false]);

  const row = { details: { title: "Ada", requestId: "q", serverId: "s", server: "issues", scope: "personal" } };
  check("a request's row says who asks for what", noticeWords({ kind: "app_request", actor: { type: "agent", id: "g" }, details: row.details }, { agent: () => "Ada", person: () => "?", status: () => "?" } as never, "u"), "Ada asks for issues");
  check("its details are read", [requestOfRow(row.details)?.agent, requestOfRow({})], ["Ada", null]);
  const account = { id: "a", serverId: "s", scope: "personal" as const, userId: "u", state: "active" as const, connectedAt: 0, agents: [] };
  check("an account that is there is allowed, not connected again", [requestAct("personal", account, "g", true, false), requestAct("personal", account, "g", false, false), requestAct("personal", { ...account, state: "expired" }, "g", true, false)], ["allow", "connect", "connect"]);
  check("the team's is its staff's", [requestAct("team", undefined, "g", false, false), requestAct("team", undefined, "g", false, true)], ["staff_only", "connect"]);
  check("another person's account is nobody's own", accountsOf([account], "s", "other"), { mine: undefined, team: undefined });
}

process.stdout.write("\nthe team page: the stand-in's apps\n");
{
  let inbox = 0;
  const { api, rows } = demoApps({ me: "Rin", owns: (id) => id === "g_builder", changed: () => {}, inbox: () => (inbox += 1) });
  check("two wishes wait", rows().length, 2);
  await api.allow("", "acct_issues", "g_courier", true);
  check("allowing the agent answers its wish", [rows().map((one) => one.agentId), inbox], [["g_builder"], 1]);
  await api.reject("", "areq_2", "");
  check("saying no does too", rows().length, 0);
  const wider = await api.put("", "g_courier", "srv_calendar", { scope: "team", level: "read" });
  check("given to another's agent, it waits for them", [wider.state, wider.scope, wider.level], ["pending", "team", "read"]);
  check("its calls are paged", [(await api.calls("", "acct_issues", 50, 0)).length, (await api.calls("", "acct_issues", 50, 50)).length], [50, 10]);
  check("no token or secret is in an account", /token|secret|access|refresh/i.test(JSON.stringify(await api.accounts(""))), false);
}

process.stdout.write("\nthe team page: tasks brought from a machine's board\n");
{
  const board = boardOf("version: 1\ncolumns:\n  - { id: ideas, title: Ideas }\n  - { id: build, title: Build, run: {}, next: look }\n  - { id: look, title: Look, holder: you }\n  - { id: parked, title: Parked }\n  - { id: done, title: Done, final: true }\n");
  check("a board is read", board !== null, true);
  const at = (column: string) => targetOf({ status: "review", column }, board);
  check("a status by the column's meaning", ["ideas", "build", "look", "parked", "done"].map(at), ["backlog", "in_progress", "in_review", "todo", "done"]);
  check("without a board, by the task's own", ["ready", "running", "needs_you", "review", "done"].map((status) => targetOf({ status: status as never }, null)), ["backlog", "in_progress", "in_review", "in_review", "done"]);
  check("the dialog counts by column", mapping([{ status: "ready" }, { status: "ready" }] as never, null), [{ column: "ready", status: "backlog", count: 2 }]);
  check("the second press knows a task, and not its neighbour", [broughtAs([{ description: descriptionOf("b", "m", "t1") }], "m", "t1") !== undefined, broughtAs([{ description: descriptionOf("b", "m", "t10") }], "m", "t1")], [true, undefined]);
  const text = commentOf({ summary: "Did it.", summaryAt: Date.UTC(2026, 0, 5, 12) }, [{ at: Date.UTC(2026, 0, 6, 12), author: "you", text: "Thanks" }])!;
  check("summary and comments in one, dates in words", [text.startsWith(HEADING), text.includes("January 5, 2026"), text.includes("You, ")], [true, true, true]);
  check("nothing said, no comment", commentOf({ summary: null, summaryAt: null }, []), null);

  const made: { description: string; id: string; agentId: null }[] = [];
  const posted: string[] = [];
  const sent: unknown[] = [];
  const server = {
    tasks: async () => ({ tasks: made, seq: 0 }),
    labels: async () => [],
    createLabel: async (_w: string, name: string) => ({ id: `l_${name}` }),
    uploadFile: async () => ({ id: "f_1" }),
    createTask: async (_w: string, input: { description: string }, key: string) => {
      sent.push([input, key]);
      made.push({ description: input.description, id: `n${made.length}`, agentId: null });
      return made.at(-1)!;
    },
    patchTask: async () => made.at(-1)!,
    timeline: async () => ({ entries: posted.map((said) => ({ type: "comment", comment: { text: said } })) }),
    comment: async (_w: string, _t: string, input: { text: string }) => (posted.push(input.text), {}),
  };
  const tasks = [{ id: "t1", title: "One", brief: "b", status: "ready", summary: "s", summaryAt: 1, labels: ["docs"], files: [{ id: "x", name: "big", mime: null, bytes: 2 ** 30 }] }];
  const run = () => bring({ server: server as never, machine: { comments: async () => [], file: async () => new Blob([]) }, machineId: "m", workspace: "w", projectId: null, tasks: tasks as never, board: null, words: (cause) => String(cause), progress: () => {} });
  const first = await run();
  check("it comes, and what could not is said", [first.came, first.there, first.failed.length, first.failed[0]?.why.includes("100 MB")], [1, 0, 1, true]);
  const [input, key] = sent[0] as [Record<string, unknown>, string];
  check("nobody is assigned, nothing starts, the key names it", [input["start"], input["agentId"], key, input["labelIds"]], [false, undefined, "board:m:t1", ["l_docs"]]);
  const again = await run();
  check("a second press makes nothing twice", [again.came, again.there, made.length, posted.length], [0, 1, 1, 1]);
  check("nothing on the machine is written", /createTask\(|changeTask|moveTask|deleteTask|addTaskComment/.test(stripComments(srcFile("team/machine/ImportBoard.tsx"))), false);
}

process.stdout.write("\nthe team page: apps load when asked for\n");
{
  const eager = (file: string, pages: string[]): string[] => pages.filter((one) => new RegExp(`^import (?!type)[^;]*/${one}"`, "m").test(stripComments(srcFile(file))));
  check("no page of apps is imported where it is drawn", [eager("team/App.tsx", ["OauthPage", "AppPage", "AppAccount"]), eager("team/tools/ToolsPage.tsx", ["AppsPart"]), eager("team/agents/ToolsTab.tsx", ["AgentApps"]), eager("team/inbox/InboxList.tsx", ["RequestDialog"]), eager("team/task/RunBlock.tsx", ["TaskAppCalls"]), eager("team/machine/MachinePage.tsx", ["ImportBoard"])], [[], [], [], [], [], []]);
  const app = stripComments(srcFile("team/App.tsx"));
  const leaving = stripComments(srcFile("team/apps/connect.ts"));
  check("only a web address is followed out to sign in", leaving.indexOf("/^https?:$/") > 0 && leaving.indexOf("/^https?:$/") < leaving.indexOf("location.assign(url)"), true);
  check("a guest is sent off an app's address", app.includes('route.page === "apps"'), true);
  check("a harness only read about says so", [untried({ proven: "none" } as never), untried({ proven: "handshake" } as never), untried({} as never)], ["not tried with the real program", null, null]);
}
