import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { Reemoat, ReemoatError, isUnreachable, pick, type Filter, type RunEvent, type Task, type TaskChange, type Workspace } from "./index.js";
import { bridge } from "./mcp.js";

// The one file in this package that prints. Exit codes are stable, so a script can branch on them.
const EXIT = { ok: 0, refused: 1, usage: 2, unreachable: 5, waitTimeout: 6 } as const;

const USAGE = `usage: reemoat <command>

  workspaces | machines | agents | projects | members
  task add --title <t> [--brief <text> | --brief-file <path|->] [--project <p>] [--assignee <who>] [--status <s>] [--priority <p>]
           [--label <l>]... [--prop <name=value>]... [--parent <task>] [--due <YYYY-MM-DD>] [--key <idempotency key>] [--no-start]
  task list [--status <s>[,…]] [--priority <p>] [--project <p>] [--assignee <who>] [--mine] [--label <l>]... [--prop <name=value>]... [--search <words> [--closed]]
  task get <task> | history <task> | rm <task>
  task edit <task> [--title <t>] [--brief <text> | --brief-file <path|->] [--project <p|none>] [--priority <p>] [--label <l>]...
           [--prop <name=value>]... [--parent <task|none>] [--due <date|none>]
  task move <task> --to <status>
  task assign <task> <who>
  task comment <task> (<text> | --text-file <path|->) [--reply <comment>]
  task wait <task> --until <status|"run finished">[,…] [--timeout <seconds>] [--interval <seconds>]
  run list <task> | show <run> [--follow] | cancel <run>
  chat <agent> <text> [--chat <id>] [--wait] [--timeout <seconds>]
  doc list | get <doc> | put <file|-> [--doc <doc>] [--title <t>] [--revision <n>]
  file put <task> <path> | get <id> [-o <path|->]
  mcp [--workspace <slug|id>]   the server's tools for a program that starts local tool servers: JSON-RPC on stdin and stdout

  --workspace <slug|id>  (or REEMOAT_WORKSPACE) needed only where you are in several     --json  answers and errors as JSON on stdout

  REEMOAT_SERVER (the address you sign in at) and REEMOAT_API_KEY (a key made in the app's settings) are required.
  <task> is a key like ID-12, a number or an id. <who> is none, me, or a person, agent or squad by name, email or id
  (person:, agent: and squad: say which).`;

class Usage extends Error {}

interface Parsed {
  positional: string[];
  flags: Map<string, string[]>;
}

const BOOLEAN_FLAGS = new Set(["json", "help", "mine", "closed", "no-start", "follow", "wait"]);
const VALUE_FLAGS = new Set([
  ...["workspace", "title", "brief", "brief-file", "project", "assignee", "status", "priority", "label", "prop", "parent", "due", "key"],
  ...["to", "reply", "text-file", "until", "timeout", "interval", "search", "chat", "doc", "revision", "output"],
]);

function parse(argv: readonly string[]): Parsed {
  const positional: string[] = [];
  const flags = new Map<string, string[]>();
  for (let at = 0; at < argv.length; at++) {
    const arg = argv[at] === "-o" ? "--output" : (argv[at] as string);
    if (arg === "--") {
      positional.push(...argv.slice(at + 1));
      break;
    }
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const [name, inline] = arg.slice(2).split(/=(.*)/s, 2) as [string, string | undefined];
    if (BOOLEAN_FLAGS.has(name)) {
      flags.set(name, ["true"]);
      continue;
    }
    if (!VALUE_FLAGS.has(name)) throw new Usage(`there is no --${name}`);
    const value = inline ?? argv[++at];
    if (value === undefined) throw new Usage(`--${name} needs a value`);
    flags.set(name, [...(flags.get(name) ?? []), value]);
  }
  return { positional, flags };
}

const one = (parsed: Parsed, name: string): string | undefined => parsed.flags.get(name)?.at(-1);
const has = (parsed: Parsed, name: string): boolean => parsed.flags.has(name);

function arg(parsed: Parsed, at: number, what: string): string {
  const value = parsed.positional[at];
  if (value === undefined || value.length === 0) throw new Usage(`name ${what}`);
  return value;
}

const readText = (path: string): string => readFileSync(path === "-" ? 0 : path, "utf8");

function textOf(parsed: Parsed, inline: string, file: string): string | undefined {
  const given = one(parsed, inline);
  const path = one(parsed, file);
  if (given !== undefined && path !== undefined) throw new Usage(`--${inline} or --${file}, not both`);
  return path !== undefined ? readText(path) : given;
}

function seconds(parsed: Parsed, name: string): number | undefined {
  const value = one(parsed, name);
  if (value === undefined) return undefined;
  if (!/^\d{1,6}$/.test(value)) throw new Usage(`--${name} is a number of seconds`);
  return Number(value) * 1000;
}

const json = { on: false };

function out(value: unknown, line: () => string): void {
  process.stdout.write(json.on ? `${JSON.stringify(value, null, 2)}\n` : `${line()}\n`);
}

function note(text: string): void {
  if (!json.on) process.stderr.write(`${text}\n`);
}

// A name or a title may hold anything, and a terminal obeys what it is printed.
const plain = (text: string): string => text.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");
const safe = (text: string): string => text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
const rows = <T>(list: readonly T[], line: (row: T) => string[], none: string): (() => string) => () => list.map((row) => line(row).map(plain).join("  ")).join("\n") || none;
const taskLine = (task: Task): string[] => [task.key, task.status, task.priority, task.title];
const shownTask = (task: Task): (() => string) => () => taskLine(task).map(plain).join("  ");

function credentials(): { server: string; apiKey: string } {
  const server = process.env["REEMOAT_SERVER"];
  const apiKey = process.env["REEMOAT_API_KEY"];
  if (!server) throw new Usage("set REEMOAT_SERVER to the address you sign in at");
  if (!apiKey) throw new Usage("set REEMOAT_API_KEY to a key made in the Reemoat app's settings");
  return { server, apiKey };
}

function connect(parsed: Parsed): Reemoat {
  const { server, apiKey } = credentials();
  const workspace = one(parsed, "workspace") ?? process.env["REEMOAT_WORKSPACE"];
  return Reemoat.create({ server, apiKey, ...(workspace ? { workspace } : {}) });
}

async function run(argv: readonly string[]): Promise<number> {
  const parsed = parse(argv);
  json.on = has(parsed, "json");
  const command = parsed.positional[0];
  if (command === undefined || has(parsed, "help")) {
    process.stdout.write(`${USAGE}\n`);
    return has(parsed, "help") ? EXIT.ok : EXIT.usage;
  }
  const commands: Record<string, (w: Workspace, parsed: Parsed) => Promise<void>> = { machines, agents, projects, members, task, run: runs, chat, doc, file };
  if (command === "mcp") {
    const { server, apiKey } = credentials();
    const workspace = one(parsed, "workspace") ?? process.env["REEMOAT_WORKSPACE"];
    await bridge({ server, apiKey, ...(workspace ? { workspace } : {}), input: process.stdin, output: process.stdout });
    return EXIT.ok;
  }
  if (command === "workspaces") {
    const list = await connect(parsed).workspaces();
    out({ workspaces: list }, rows(list, (row) => [row.slug, row.id, row.role, row.name], "(no workspaces)"));
    return EXIT.ok;
  }
  const serve = Object.hasOwn(commands, command) ? commands[command] : undefined;
  if (serve === undefined) throw new Usage(`no command ${JSON.stringify(command)}`);
  await serve(await connect(parsed).workspace(), parsed);
  return EXIT.ok;
}

async function machines(w: Workspace): Promise<void> {
  const list = await w.machines();
  out({ machines: list }, rows(list, (row) => [row.id, row.online ? "online" : "offline", row.name], "(no machines)"));
}

async function agents(w: Workspace): Promise<void> {
  const list = await w.agents();
  out({ agents: list }, rows(list, (row) => [row.id, row.online === true ? "online" : "offline", row.name], "(no agents)"));
}

async function projects(w: Workspace): Promise<void> {
  const list = await w.projects();
  out({ projects: list }, rows(list, (row) => [row.id, row.name], "(no projects)"));
}

async function members(w: Workspace): Promise<void> {
  const list = await w.members();
  out({ members: list }, rows(list, (row) => [row.userId, row.role, row.name, row.email ?? "-"], "(no members)"));
}

/** What `task add` and `task edit` take alike. */
async function fields(w: Workspace, parsed: Parsed): Promise<TaskChange> {
  const change: TaskChange = {};
  const brief = textOf(parsed, "brief", "brief-file");
  const title = one(parsed, "title");
  const project = one(parsed, "project");
  const priority = one(parsed, "priority");
  const parent = one(parsed, "parent");
  const due = one(parsed, "due");
  if (title !== undefined) change.title = title;
  if (brief !== undefined) change.description = brief;
  if (priority !== undefined) change.priority = priority;
  if (project !== undefined) change.projectId = project === "none" ? null : await w.projectId(project);
  if (parent !== undefined) change.parentId = parent === "none" ? null : await w.tasks.id(parent);
  if (due !== undefined) change.dueOn = due === "none" ? null : due;
  if (has(parsed, "label")) change.labelIds = await w.labelIds(parsed.flags.get("label") as string[]);
  if (has(parsed, "prop")) change.properties = await w.propertyValues(parsed.flags.get("prop") as string[]);
  return change;
}

async function filtered(w: Workspace, parsed: Parsed): Promise<Task[]> {
  const filter: Filter = {};
  const status = parsed.flags.get("status");
  const priority = one(parsed, "priority");
  const project = one(parsed, "project");
  const assignee = one(parsed, "assignee");
  if (has(parsed, "mine") && assignee !== undefined) throw new Usage("--mine or --assignee, not both");
  if (status !== undefined) filter.status = status.flatMap((value) => value.split(","));
  if (priority !== undefined) filter.priority = priority;
  if (project !== undefined) filter.projectId = await w.projectId(project);
  if (has(parsed, "label")) filter.labelIds = await w.labelIds(parsed.flags.get("label") as string[]);
  if (has(parsed, "prop")) filter.properties = await w.propertyValues(parsed.flags.get("prop") as string[]);
  if (has(parsed, "mine")) filter.personId = (await w.me()).id;
  if (assignee !== undefined) {
    if (assignee === "none") throw new Usage("--assignee names who; `none` cannot be listed by");
    for (const [key, value] of Object.entries(await w.assignee(assignee))) if (typeof value === "string") Object.assign(filter, { [key]: value });
  }
  const search = one(parsed, "search");
  if (search === undefined) return w.tasks.list(filter);
  const found = await w.tasks.search(search, { closed: has(parsed, "closed"), ...(filter.projectId === undefined ? {} : { projectId: filter.projectId }) });
  const kept = new Set((await w.tasks.list(filter)).map((one) => one.id));
  return found.filter((one) => kept.has(one.id));
}

async function task(w: Workspace, parsed: Parsed): Promise<void> {
  const verb = parsed.positional[1];
  switch (verb) {
    case "add": {
      const change = await fields(w, parsed);
      if (change.title === undefined) throw new Usage("--title says what the task is");
      const assignee = one(parsed, "assignee");
      const status = one(parsed, "status");
      const key = one(parsed, "key");
      const made = await w.tasks.create(
        { ...change, title: change.title, ...(assignee === undefined ? {} : await w.assignee(assignee)), ...(status === undefined ? {} : { status }), ...(has(parsed, "no-start") ? { start: false } : {}) },
        key === undefined ? {} : { key },
      );
      if (made.replayed === true) note("already there under that key");
      return out(made, shownTask(made));
    }
    case "list": {
      const list = await filtered(w, parsed);
      return out({ tasks: list }, rows(list, taskLine, "(no tasks)"));
    }
    case "get": {
      const found = await w.tasks.get(arg(parsed, 2, "the task"));
      return out(found, () => `${shownTask(found)()}${found.description ? `\n\n${safe(found.description)}` : ""}${found.run === null ? "" : `\n\nrun ${found.run.id}  ${found.run.status}`}`);
    }
    case "history": {
      const history = await w.tasks.history(arg(parsed, 2, "the task"));
      return out(history, () => history.entries.map(entryLine).join("\n") || "(nothing yet)");
    }
    case "edit": {
      const ref = arg(parsed, 2, "the task");
      const change = await fields(w, parsed);
      if (Object.keys(change).length === 0) throw new Usage("say what to change");
      const edited = await w.tasks.update(ref, change);
      return out(edited, shownTask(edited));
    }
    case "move": {
      const ref = arg(parsed, 2, "the task");
      const to = one(parsed, "to");
      if (to === undefined) throw new Usage("--to names the status");
      const moved = await w.tasks.move(ref, to);
      return out(moved, shownTask(moved));
    }
    case "assign": {
      const ref = arg(parsed, 2, "the task");
      const who = arg(parsed, 3, "who takes it, or none");
      const changed = await w.tasks.update(ref, await w.assignee(who));
      return out(changed, shownTask(changed));
    }
    case "comment": {
      const ref = arg(parsed, 2, "the task");
      const path = one(parsed, "text-file");
      const text = path !== undefined ? readText(path) : parsed.positional.slice(3).join(" ");
      if (text.trim().length === 0) throw new Usage("say what the comment is");
      const reply = one(parsed, "reply");
      const key = one(parsed, "key");
      const posted = await w.tasks.comment(ref, text, { ...(reply === undefined ? {} : { replyTo: reply }), ...(key === undefined ? {} : { key }) });
      return out(posted, () => posted.comment.id);
    }
    case "rm": {
      const deleted = await w.tasks.delete(arg(parsed, 2, "the task"));
      return out({ deleted }, () => `deleted ${deleted}`);
    }
    case "wait": {
      const ref = arg(parsed, 2, "the task");
      const until = (one(parsed, "until") ?? "").split(",").map((word) => word.trim()).filter((word) => word.length > 0);
      if (until.length === 0) throw new Usage('--until names the statuses to wait for, or "run finished", comma-separated');
      const timeoutMs = seconds(parsed, "timeout");
      const intervalMs = seconds(parsed, "interval");
      const reached = await w.tasks.wait(ref, { until, ...(timeoutMs === undefined ? {} : { timeoutMs }), ...(intervalMs === undefined ? {} : { intervalMs }) });
      return out(reached, () => `${shownTask(reached)()}${reached.run === null ? "" : `\nrun ${reached.run.id}  ${reached.run.status}`}`);
    }
    default:
      throw new Usage(verb === undefined ? "say what to do with tasks" : `no task command ${JSON.stringify(verb)}`);
  }
}

function entryLine(entry: Record<string, unknown>): string {
  const comment = entry["comment"] as { text?: string; createdAt?: number; id?: string } | undefined;
  if (comment !== undefined) return `${new Date(comment.createdAt ?? 0).toISOString()}  comment ${comment.id ?? ""}  ${plain(comment.text ?? "")}`;
  return `${new Date(Number(entry["at"] ?? 0)).toISOString()}  ${plain(String(entry["kind"] ?? ""))}`;
}

function eventLine(event: RunEvent): string {
  const data = (event.data ?? {}) as Record<string, unknown>;
  const said = [data["text"], data["title"], data["message"], data["status"]].find((value) => typeof value === "string" && value.length > 0);
  return `${event.seq}  ${plain(event.kind)}${said === undefined ? "" : `  ${safe(said as string)}`}`;
}

async function runs(w: Workspace, parsed: Parsed): Promise<void> {
  const verb = parsed.positional[1];
  if (verb === "list") {
    const list = await w.runs.list(arg(parsed, 2, "the task"));
    return out({ runs: list }, rows(list, (row) => [row.id, row.status, row.agentId, new Date(row.queuedAt).toISOString()], "(no runs)"));
  }
  if (verb === "cancel") {
    const stopped = await w.runs.cancel(arg(parsed, 2, "the run"));
    return out(stopped, () => `${stopped.id}  ${stopped.status}`);
  }
  if (verb !== "show") throw new Usage("run list <task> | show <run> [--follow] | cancel <run>");
  const id = arg(parsed, 2, "the run");
  if (has(parsed, "follow")) {
    // One JSON value a line while following, the run last.
    const timeoutMs = seconds(parsed, "timeout");
    const done = await w.runs.follow(id, (event) => process.stdout.write(`${json.on ? JSON.stringify(event) : eventLine(event)}\n`), timeoutMs === undefined ? {} : { timeoutMs });
    process.stdout.write(`${json.on ? JSON.stringify(done) : `${done.id}  ${done.status}`}\n`);
    return;
  }
  const shown = await w.runs.get(id);
  out(shown, () => [`${shown.id}  ${shown.status}`, ...(shown.error === null ? [] : [`${plain(shown.error.code)}: ${plain(shown.error.message)}`]), ...(shown.text ? [safe(shown.text)] : [])].join("\n"));
}

async function chat(w: Workspace, parsed: Parsed): Promise<void> {
  const given = one(parsed, "chat");
  // With --chat the agent is the chat's own, so every word is the message.
  const text = parsed.positional.slice(given === undefined ? 2 : 1).join(" ");
  if (text.trim().length === 0) throw new Usage("chat <agent> <text>");
  const agent = given === undefined ? pick(await w.agents(), arg(parsed, 1, "the agent"), "agent").id : null;
  const sent = await w.chats.send(agent, text, given === undefined ? {} : { chat: given });
  if (!has(parsed, "wait")) return out(sent, () => `chat ${sent.chatId}  run ${sent.run.id}  ${sent.run.status}`);
  const timeoutMs = seconds(parsed, "timeout");
  const answer = await w.chats.answer(sent.chatId, sent.run.id, timeoutMs === undefined ? {} : { timeoutMs });
  if (answer.run.status !== "succeeded") {
    throw ReemoatError.client(`run_${answer.run.status}`, answer.run.error?.message ?? `the run ${answer.run.status}`, { chatId: sent.chatId, run: answer.run });
  }
  note(`chat ${sent.chatId}`);
  out({ chatId: sent.chatId, run: answer.run, text: answer.text }, () => safe(answer.text));
}

async function doc(w: Workspace, parsed: Parsed): Promise<void> {
  const verb = parsed.positional[1];
  if (verb === "list") {
    const list = await w.docs.list();
    return out({ docs: list }, rows(list, (row) => [String(row.number), row.id, row.title], "(no documents)"));
  }
  if (verb === "get") {
    const found = await w.docs.get(arg(parsed, 2, "the document"));
    return out(found, () => (found.content ?? "").replace(/\n$/, ""));
  }
  if (verb !== "put") throw new Usage("doc list | get <doc> | put <file|->");
  const path = arg(parsed, 2, "the file, or - for stdin");
  const content = readText(path);
  const title = one(parsed, "title");
  const target = one(parsed, "doc");
  const revision = one(parsed, "revision");
  if (revision !== undefined && !/^\d+$/.test(revision)) throw new Usage("--revision is the number a read answered");
  const made =
    target === undefined
      ? await w.docs.create(title ?? (path === "-" ? "" : basename(path).replace(/\.(md|markdown|txt)$/i, "")), content)
      : await w.docs.update(target, { content, ...(title === undefined ? {} : { title }), ...(revision === undefined ? {} : { revision: Number(revision) }) });
  out(made, () => `${made.number}  ${made.id}  revision ${made.revision}`);
}

async function file(w: Workspace, parsed: Parsed): Promise<void> {
  const verb = parsed.positional[1];
  if (verb === "put") {
    const ref = arg(parsed, 2, "the task");
    const path = arg(parsed, 3, "the file");
    const made = await w.files.put(ref, basename(path), readFileSync(path));
    return out(made, () => `${made.id}  ${made.size}  ${plain(made.name)}`);
  }
  if (verb !== "get") throw new Usage("file put <task> <path> | get <id> [-o <path|->]");
  const id = arg(parsed, 2, "the file's id");
  const info = await w.files.info(id);
  const given = one(parsed, "output");
  // The server's name is a name only: never a path, and never over a file that is there.
  const path = given ?? (basename(plain(info.name)).replace(/^\.+/, "") || info.id);
  if (given === undefined && existsSync(path)) throw ReemoatError.client("file_exists", `${path} is already here`, null, "say where with -o");
  const bytes = await w.files.download(id);
  if (path === "-") return void process.stdout.write(bytes);
  writeFileSync(path, bytes, given === undefined ? { flag: "wx" } : {});
  out({ ...info, path }, () => path);
}

function report(error: ReemoatError): void {
  if (json.on) {
    process.stdout.write(`${JSON.stringify(error.toJSON(), null, 2)}\n`);
    return;
  }
  process.stderr.write(`reemoat: ${plain(error.message)}\n`);
  if (error.remedy !== null) process.stderr.write(`  ${error.remedy}\n`);
}

try {
  process.exitCode = await run(process.argv.slice(2));
} catch (error) {
  if (error instanceof Usage) {
    process.stderr.write(`reemoat: ${error.message}\n\n${USAGE}\n`);
    process.exitCode = EXIT.usage;
  } else if (error instanceof ReemoatError) {
    report(error);
    process.exitCode = error.code === "wait_timeout" ? EXIT.waitTimeout : isUnreachable(error) ? EXIT.unreachable : EXIT.refused;
  } else {
    process.stderr.write(`reemoat: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = EXIT.refused;
  }
}
