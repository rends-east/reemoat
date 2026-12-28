import { ApiError } from "../../http";
import type { CallEntry, Connection, ConnectionsApi } from "./api";
import { safeReturn } from "./model";
import { taskId } from "../demoData";

const DAY = 86_400_000;
const PAGE = 8;

/** The stand-in's connections: two of the reader's own and one of somebody else's in the first workspace. */
export function demoConnections(options: { me: string; workspaces: () => Promise<readonly { id: string; slug: string; name: string }[]> }): ConnectionsApi {
  const now = Date.now();
  const { me } = options;
  let held: { connection: Omit<Connection, "workspace" | "person">; mine: boolean; person: string; at: number }[] = [
    { connection: { id: "g_1", client: "Desk assistant", access: "rw", connectedAt: now - 12 * DAY, usedAt: now - 3_600_000 }, mine: true, person: me, at: 0 },
    { connection: { id: "g_2", client: "Report builder", access: "ro", connectedAt: now - 2 * DAY, usedAt: null }, mine: true, person: me, at: 0 },
    { connection: { id: "g_3", client: "Editor on the laptop", access: "rw", connectedAt: now - 5 * DAY, usedAt: now - DAY }, mine: false, person: "Mira", at: 0 },
  ];
  const TOOLS: [string, boolean, CallEntry["outcome"]][] = [["list_tasks", false, "ok"], ["get_task", false, "ok"], ["add_comment", true, "ok"], ["create_task", true, "denied"], ["get_doc", false, "error"]];
  const WHY: Record<string, string> = { denied: "this connection only reads", error: "no such document" };
  const tasks = [null, taskId(1), taskId(3), null, null];
  const entries: CallEntry[] = Array.from({ length: 20 }, (_, at) => {
    const [tool, write, outcome] = TOOLS[at % TOOLS.length]!;
    const mira = at % 7 === 3;
    return { id: 100 - at, at: now - at * 2_700_000, person: { id: mira ? "u_mira" : me, name: mira ? "Mira" : me }, client: mira ? "Editor on the laptop" : at % 5 === 2 ? "Report builder" : "Desk assistant", tool, write, outcome, reason: WHY[outcome] ?? null, targetId: tasks[at % tasks.length]!, workspaceId: "w_demo" };
  });
  const gone = (): ApiError => new ApiError(404, "not_found", "no such thing");
  return {
    screen: async (asked) => {
      if (asked.clientId === "" || asked.clientId === "unknown") throw new ApiError(404, "unknown_client", "no such program is registered");
      if (!safeReturn(asked.redirectUri)) throw new ApiError(400, "invalid_redirect_uri", "that is not a return address the program registered");
      const back = new URL(asked.redirectUri);
      back.searchParams.set("error", "access_denied");
      if (asked.state !== "") back.searchParams.set("state", asked.state);
      const workspaces = (await options.workspaces()).map(({ id, slug, name }) => ({ id, slug, name }));
      return { client: { name: "Desk assistant" }, redirectUri: asked.redirectUri, access: asked.scope === "mcp:read" ? "ro" : "rw", workspaces, pinned: null, denyTo: back.href };
    },
    allow: async (asked, _workspace, access) => {
      held = [{ connection: { id: `g_${held.length + 4}`, client: "Desk assistant", access, connectedAt: Date.now(), usedAt: null }, mine: true, person: me, at: 0 }, ...held];
      const back = new URL(asked.redirectUri);
      back.searchParams.set("code", "demo-code");
      return { redirectTo: back.href };
    },
    list: async (w) => {
      const workspace = (await options.workspaces())[0];
      return {
        address: "https://team.example.com/mcp",
        connections: held
          .filter((one) => w !== null || one.mine)
          .map((one) => (w === null ? { ...one.connection, ...(workspace !== undefined && { workspace: { id: workspace.id, slug: workspace.slug, name: workspace.name } }) } : { ...one.connection, person: { id: one.person, name: one.person } })),
      };
    },
    end: async (w, id) => {
      const found = held.find((one) => one.connection.id === id && (w !== null || one.mine));
      if (found === undefined) throw gone();
      held = held.filter((one) => one !== found);
    },
    log: async (w, before, only = {}) => {
      const seen = entries.filter((one) => w !== null || one.person.id === me);
      const all = seen.filter(
        (one) => (before === null || one.id < before) && (only.writes !== true || one.write) && (only.failed !== true || one.outcome !== "ok") && (only.client === undefined || one.client === only.client),
      );
      const shown = all.slice(0, PAGE);
      return { entries: shown, next: all.length > PAGE ? shown.at(-1)!.id : null, clients: [...new Set(seen.map((one) => one.client))].sort() };
    },
  };
}
