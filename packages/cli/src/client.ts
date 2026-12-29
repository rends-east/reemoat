import { ReemoatError } from "./errors.js";
import { Chats, Docs, Files, Runs } from "./more.js";
import { Tasks } from "./tasks.js";
import { Transport, type ReemoatOptions } from "./transport.js";
import type { Agent, Label, Machine, Me, Member, Project, Property, PropertyValue, Squad, WorkspaceRow } from "./types.js";

export class Reemoat {
  private constructor(
    private readonly http: Transport,
    private readonly named: string | null,
  ) {}

  /** Nothing is asked of the server until something is called. */
  static create(options: ReemoatOptions): Reemoat {
    return new Reemoat(Transport.create(options), options.workspace || null);
  }

  me(): Promise<Me> {
    return this.http.json<Me>({ method: "GET", path: "/v1/me" });
  }

  async workspaces(): Promise<WorkspaceRow[]> {
    return (await this.http.json<{ workspaces: WorkspaceRow[] }>({ method: "GET", path: "/team/v1/workspaces" })).workspaces;
  }

  /** The workspace named, else the only one there is. */
  async workspace(ref: string | null = this.named): Promise<Workspace> {
    const rows = await this.workspaces();
    if (ref === null) {
      if (rows.length === 1) return Workspace.of(this.http, this, rows[0] as WorkspaceRow);
      throw ReemoatError.client(
        "workspace_needed",
        rows.length === 0 ? "this account is in no workspace" : `name the workspace: ${rows.map((row) => row.slug).join(", ")}`,
        { workspaces: rows.map((row) => row.slug) },
        rows.length === 0 ? null : "use --workspace or REEMOAT_WORKSPACE",
      );
    }
    const found = rows.find((row) => row.id === ref || row.slug === ref.toLowerCase());
    if (found === undefined) throw ReemoatError.client("not_found", `no workspace ${JSON.stringify(ref)} among yours`);
    return Workspace.of(this.http, this, found);
  }
}

export interface Named {
  id: string;
  name: string;
}

/** One row by its id, else by its name whatever the case; two of one name are refused rather than guessed. */
export function pick<T extends Named>(rows: readonly T[], ref: string, what: string): T {
  const byId = rows.find((row) => row.id === ref);
  if (byId !== undefined) return byId;
  const named = rows.filter((row) => row.name.toLowerCase() === ref.toLowerCase());
  if (named.length === 1) return named[0] as T;
  if (named.length > 1) throw ReemoatError.client("ambiguous", `more than one ${what} is called ${JSON.stringify(ref)}: ${named.map((row) => row.id).join(", ")}`);
  throw ReemoatError.client("not_found", `no ${what} ${JSON.stringify(ref)}`);
}

export interface Assignee {
  agentId?: string | null;
  personId?: string | null;
  squadId?: string | null;
}

export class Workspace {
  readonly tasks: Tasks;
  readonly runs: Runs;
  readonly chats: Chats;
  readonly docs: Docs;
  readonly files: Files;

  private constructor(
    private readonly http: Transport,
    private readonly account: Reemoat,
    readonly row: WorkspaceRow,
  ) {
    const root = `/team/v1/workspaces/${row.id}`;
    this.tasks = Tasks.of(http, root, row.prefix);
    this.runs = Runs.of(http, root, this.tasks);
    this.chats = Chats.of(http, root, this.runs);
    this.docs = Docs.of(http, root);
    this.files = Files.of(http, root, this.tasks);
  }

  static of(http: Transport, account: Reemoat, row: WorkspaceRow): Workspace {
    return new Workspace(http, account, row);
  }

  private async list<T>(name: string): Promise<T[]> {
    return (await this.http.json<Record<string, T[]>>({ method: "GET", path: `/team/v1/workspaces/${this.row.id}/${name}` }))[name] as T[];
  }

  machines(): Promise<Machine[]> {
    return this.list<Machine>("machines");
  }

  agents(): Promise<Agent[]> {
    return this.list<Agent>("agents");
  }

  projects(): Promise<Project[]> {
    return this.list<Project>("projects");
  }

  members(): Promise<Member[]> {
    return this.list<Member>("members");
  }

  squads(): Promise<Squad[]> {
    return this.list<Squad>("squads");
  }

  labels(): Promise<Label[]> {
    return this.list<Label>("labels");
  }

  properties(): Promise<Property[]> {
    return this.list<Property>("properties");
  }

  /** `name=value` pairs as ids and values; an empty value clears. */
  async propertyValues(pairs: readonly string[]): Promise<Record<string, PropertyValue | null>> {
    const living = (await this.properties()).filter((one) => !one.archived);
    const values: Record<string, PropertyValue | null> = {};
    for (const pair of pairs) {
      const at = pair.indexOf("=");
      if (at < 1) throw ReemoatError.client("bad_request", `a property is written name=value, not ${JSON.stringify(pair)}`);
      const property = pick(living, pair.slice(0, at).trim(), "property");
      values[property.id] = await this.propertyValue(property, pair.slice(at + 1).trim());
    }
    return values;
  }

  /** What the server would refuse is sent as written, for its words. */
  private async propertyValue(property: Property, written: string): Promise<PropertyValue | null> {
    if (written === "") return null;
    switch (property.type) {
      case "number":
        return Number.isFinite(Number(written)) ? Number(written) : written;
      case "checkbox":
        return /^(true|yes)$/i.test(written) ? true : /^(false|no)$/i.test(written) ? false : written;
      case "select":
        return pick(property.options, written, `option of ${property.name}`).id;
      case "person": {
        if (written === "me") return (await this.me()).id;
        const members = await this.members();
        const byEmail = members.find((one) => one.email?.toLowerCase() === written.toLowerCase());
        return byEmail?.userId ?? pick(members.map((one) => ({ id: one.userId, name: one.name })), written, "member").id;
      }
      default:
        return written;
    }
  }

  async projectId(ref: string): Promise<string> {
    return pick(await this.projects(), ref, "project").id;
  }

  async labelIds(refs: readonly string[]): Promise<string[]> {
    if (refs.length === 0) return [];
    const labels = await this.labels();
    return refs.map((ref) => pick(labels, ref, "label").id);
  }

  /** `none`, `me`, or a person, an agent or a squad by id, name or email; `agent:`, `person:` and `squad:` say which. */
  async assignee(ref: string): Promise<Assignee> {
    if (ref === "none") return { agentId: null, personId: null, squadId: null };
    if (ref === "me") return { personId: (await this.account.me()).id };
    const [, kind, rest] = /^(?:(person|agent|squad):)?(.*)$/s.exec(ref) as unknown as [string, string | undefined, string];
    type Candidate = Named & { as: Assignee };
    const candidates: Candidate[] = [];
    if (kind === undefined || kind === "agent") candidates.push(...(await this.agents()).map((one) => ({ id: one.id, name: one.name, as: { agentId: one.id } })));
    if (kind === undefined || kind === "squad") candidates.push(...(await this.squads()).map((one) => ({ id: one.id, name: one.name, as: { squadId: one.id } })));
    if (kind === undefined || kind === "person") {
      const members = await this.members();
      const byEmail = members.find((one) => one.email?.toLowerCase() === rest.toLowerCase());
      if (byEmail !== undefined) return { personId: byEmail.userId };
      candidates.push(...members.map((one) => ({ id: one.userId, name: one.name, as: { personId: one.userId } })));
    }
    return pick(candidates, rest, kind ?? "person, agent or squad").as;
  }

  me(): Promise<Me> {
    return this.account.me();
  }
}
