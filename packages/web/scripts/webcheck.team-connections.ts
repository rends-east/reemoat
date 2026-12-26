import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { readAsked, askedFields, safeReturn, consentRefusal, snippets, callWords } = await import("../src/team/connections/model.js");
const { demoConnections } = await import("../src/team/connections/demo.js");

process.stdout.write("\nthe team page: a program's browser arrives\n");
{
  const search = "?client_id=c&redirect_uri=http%3A%2F%2F127.0.0.1%3A9%2Fcb&response_type=code&code_challenge=x&code_challenge_method=S256&scope=mcp%3Aread&state=s";
  const asked = readAsked("/oauth/authorize", search)!;
  check("the request is read from the consent address alone", [asked.clientId, asked.redirectUri, asked.scope, readAsked("/", search)], ["c", "http://127.0.0.1:9/cb", "mcp:read", null]);
  check("and goes back by the server's names, empty ones left out", askedFields(asked), { client_id: "c", redirect_uri: "http://127.0.0.1:9/cb", response_type: "code", code_challenge: "x", code_challenge_method: "S256", scope: "mcp:read", state: "s" });
  check("the page is never sent to a script", ["https://a.example/cb", "editor://done", "javascript:alert(1)", "data:text/html,x", "nothing"].map(safeReturn), [true, true, false, false, false]);
  check("a refusal in words, an unknown one as sent", [consentRefusal("unknown_client", "x").includes("does not know"), consentRefusal("other", "as sent")], [true, "as sent"]);
  const main = stripComments(srcFile("team/main.tsx"));
  check("taken before the page is drawn", main.indexOf("takeConsent(window") < main.indexOf("createRoot(root)"), true);
  const app = stripComments(srcFile("team/App.tsx"));
  check("asked only of somebody signed in, after a password that is owed", [app.indexOf("<PasswordWall") < app.indexOf("<ConsentPage"), app.includes('asked !== null && (state.phase === "ready" || state.phase === "noworkspace")')], [true, true]);
  check("the sign-in form says why it is there", app.includes("you are asked about the program"), true);
}

process.stdout.write("\nthe team page: connected programs\n");
{
  const { command, json } = snippets("https://team.example.com/mcp");
  check("how to connect carries the address", [command.endsWith(" https://team.example.com/mcp"), JSON.parse(json).mcpServers.reemoat.url], [true, "https://team.example.com/mcp"]);
  check("a call in words", callWords({ tool: "create_task", write: true, outcome: "denied" }), "create_task · write · refused");
  const api = demoConnections({ me: "Rin", workspaces: async () => [{ id: "w", slug: "a", name: "A" }] });
  const mine = (await api.list(null)).connections;
  const theirs = (await api.list("w")).connections;
  check("one's own carry the workspace, the workspace's the person", [mine.every((one) => one.workspace !== undefined && one.person === undefined), theirs.length > mine.length, theirs.every((one) => one.person !== undefined)], [true, true, true]);
  await api.end(null, mine[0]!.id);
  check("an ended one is gone", (await api.list(null)).connections.length, mine.length - 1);
  const first = await api.log(null, null);
  const rest = await api.log(null, first.next);
  check("the log goes back by pages", [first.next !== null, rest.entries.every((one) => one.id < first.next!)], [true, true]);
  const asked = readAsked("/oauth/authorize", "?client_id=c&redirect_uri=http%3A%2F%2F127.0.0.1%3A9%2Fcb&scope=mcp%3Aread&state=s")!;
  const screen = await api.screen(asked);
  check("the lesser rights are preset where only that was asked, and no carries the state", [screen.access, new URL(screen.denyTo).searchParams.get("state")], ["ro", "s"]);
  const settings = stripComments(srcFile("team/settings/SettingsPage.tsx"));
  check("the workspace's list is its owner's and admins'", /rights\.settings && \(\s*<Section title="Connected programs">/.test(settings), true);
}
