# @reemoat/cli

`reemoat`, and the library under it: a workspace's tasks, runs, chats, documents and files from your own scripts.
In this repository it runs as `pnpm reemoat`.

```bash
export REEMOAT_SERVER=https://<the address you sign in at>
export REEMOAT_API_KEY=<a personal key made in the app's settings>
export REEMOAT_WORKSPACE=<slug or id>      # only where you are in several; or --workspace
```

The key is sent to that one address as the page sends its session. There is nothing else to set up, and nothing is kept on this computer.

## Commands

```
reemoat workspaces | machines | agents | projects | members
reemoat task add --title <t> [--brief <text> | --brief-file <path|->] [--project <p>] [--assignee <who>] [--status <s>]
                 [--priority <p>] [--label <l>]... [--parent <task>] [--due <YYYY-MM-DD>] [--key <key>] [--no-start]
reemoat task list [--status <s>[,…]] [--priority <p>] [--project <p>] [--assignee <who>] [--mine] [--label <l>]... [--search <words> [--closed]]
reemoat task get | history | rm <task>
reemoat task edit <task> [--title] [--brief | --brief-file] [--project <p|none>] [--priority] [--label]... [--parent <task|none>] [--due <date|none>]
reemoat task move <task> --to <status>
reemoat task assign <task> <who>
reemoat task comment <task> (<text> | --text-file <path|->) [--reply <comment>] [--key <key>]
reemoat task wait <task> --until <status|"run finished">[,…] [--timeout <seconds>] [--interval <seconds>]
reemoat run list <task> | show <run> [--follow] | cancel <run>
reemoat chat <agent> <text> [--chat <id>] [--wait] [--timeout <seconds>]
reemoat doc list | get <doc> | put <file|-> [--doc <doc>] [--title <t>] [--revision <n>]
reemoat file put <task> <path> | get <id> [-o <path|->]
```

- `<task>` is a key like `ID-12`, a number, or an id.
- `<who>` is `none`, `me`, or a person, agent or squad by name, email or id; `person:`, `agent:` and `squad:` say which.
- A task given to an agent starts it, unless `--no-start`.
- `task add --key` with a key already used answers the task it made, and makes nothing.
- `--json` on every command prints the answer, or the error envelope, on stdout. `run show --follow --json` prints one value a line.

| exit | meaning |
| --- | --- |
| 0 | done |
| 1 | refused |
| 2 | usage |
| 5 | the server could not be reached |
| 6 | a wait ran out of time |

## Library

```ts
import { Reemoat } from "@reemoat/cli";

const workspace = await Reemoat.create({ server, apiKey }).workspace();
const task = await workspace.tasks.create({ title: "Fix the flaky test", ...(await workspace.assignee("helper")) }, { key: "ci-1234" });
const done = await workspace.tasks.wait(task.id, { until: ["finished"] });
```

A refusal is a `ReemoatError` with `status`, `code` and `detail`; `isUnreachable` tells a server that was not there.

`pnpm clicheck` drives the command against a stand-in server.
