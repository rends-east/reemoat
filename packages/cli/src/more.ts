import { ReemoatError } from "./errors.js";
import type { Tasks } from "./tasks.js";
import type { Transport } from "./transport.js";
import { isFinished, type ChatMessage, type Doc, type FileRow, type Run, type RunEvent } from "./types.js";

export class Runs {
  private constructor(
    private readonly http: Transport,
    private readonly root: string,
    private readonly tasks: Tasks,
  ) {}

  static of(http: Transport, root: string, tasks: Tasks): Runs {
    return new Runs(http, root, tasks);
  }

  async list(task: string): Promise<Run[]> {
    return (await this.tasks.get(task)).runs;
  }

  get(id: string): Promise<Run> {
    return this.http.json({ method: "GET", path: `${this.root}/runs/${encodeURIComponent(id)}` });
  }

  events(id: string, after = 0): Promise<{ events: RunEvent[]; last: number }> {
    return this.http.json({ method: "GET", path: `${this.root}/runs/${encodeURIComponent(id)}/events?after=${after}` });
  }

  cancel(id: string): Promise<Run> {
    return this.http.json({ method: "POST", path: `${this.root}/runs/${encodeURIComponent(id)}/cancel`, body: {} });
  }

  /** Every event to `on` as it arrives, until the run has ended and nothing is left to read. */
  async follow(id: string, on: (event: RunEvent) => void, options: { timeoutMs?: number; intervalMs?: number } = {}): Promise<Run> {
    const deadline = options.timeoutMs === undefined ? Number.POSITIVE_INFINITY : Date.now() + options.timeoutMs;
    const interval = Math.max(500, options.intervalMs ?? 1_000);
    let after = 0;
    let run = await this.get(id);
    for (;;) {
      // Read the run before the events: once it has ended, one more page is all of them.
      const { events } = await this.events(id, after);
      for (const event of events) on(event);
      after = events.at(-1)?.seq ?? after;
      if (events.length === 0 && isFinished(run)) return run;
      if (events.length === 0) {
        if (Date.now() >= deadline) throw ReemoatError.client("wait_timeout", `the run is still ${run.status}`, { run });
        await new Promise((resolve) => setTimeout(resolve, interval));
      }
      run = await this.get(id);
    }
  }

  async finished(id: string, options: { timeoutMs?: number; intervalMs?: number } = {}): Promise<Run> {
    const deadline = Date.now() + (options.timeoutMs ?? 60 * 60_000);
    const interval = Math.max(500, options.intervalMs ?? 1_500);
    for (;;) {
      const run = await this.get(id);
      if (isFinished(run)) return run;
      const left = deadline - Date.now();
      if (left <= 0) throw ReemoatError.client("wait_timeout", `the run is still ${run.status}`, { run });
      await new Promise((resolve) => setTimeout(resolve, Math.min(interval, left)));
    }
  }
}

export class Chats {
  private constructor(
    private readonly http: Transport,
    private readonly root: string,
    private readonly runs: Runs,
  ) {}

  static of(http: Transport, root: string, runs: Runs): Chats {
    return new Chats(http, root, runs);
  }

  /** One message to an agent, in the chat given or in a new one. */
  async send(agentId: string | null, text: string, options: { chat?: string; key?: string } = {}): Promise<{ chatId: string; message: ChatMessage; run: Run }> {
    let chatId = options.chat;
    if (chatId === undefined) {
      if (agentId === null) throw ReemoatError.client("bad_request", "name an agent, or a chat");
      chatId = (await this.http.json<{ id: string }>({ method: "POST", path: `${this.root}/chats`, body: { agentId } })).id;
    }
    const sent = await this.http.json<{ message: ChatMessage; run: Run }>({
      method: "POST",
      path: `${this.root}/chats/${encodeURIComponent(chatId)}/messages`,
      body: { text, ...(options.key === undefined ? {} : { key: options.key }) },
    });
    return { chatId, message: sent.message, run: sent.run };
  }

  /** Waits for the run to end and reads what the agent said in it. */
  async answer(chatId: string, runId: string, options: { timeoutMs?: number; intervalMs?: number } = {}): Promise<{ run: Run; text: string }> {
    const run = await this.runs.finished(runId, options);
    const { messages } = await this.http.json<{ messages: ChatMessage[] }>({ method: "GET", path: `${this.root}/chats/${encodeURIComponent(chatId)}/messages?limit=100` });
    const said = messages.filter((one) => one.by === "agent" && one.runId === runId).map((one) => one.text);
    return { run, text: said.length > 0 ? said.join("\n\n") : (run.text ?? "") };
  }
}

export class Docs {
  private constructor(
    private readonly http: Transport,
    private readonly root: string,
  ) {}

  static of(http: Transport, root: string): Docs {
    return new Docs(http, root);
  }

  async list(): Promise<Doc[]> {
    return (await this.http.json<{ docs: Doc[] }>({ method: "GET", path: `${this.root}/docs` })).docs;
  }

  /** A document's id, from its id or its number. */
  private async id(ref: string): Promise<string> {
    if (!/^\d+$/.test(ref)) return encodeURIComponent(ref);
    const found = (await this.list()).find((doc) => doc.number === Number(ref));
    if (found === undefined) throw ReemoatError.client("not_found", `no document ${ref}`);
    return found.id;
  }

  async get(ref: string): Promise<Doc> {
    return this.http.json({ method: "GET", path: `${this.root}/docs/${await this.id(ref)}` });
  }

  create(title: string, content: string): Promise<Doc> {
    return this.http.json({ method: "POST", path: `${this.root}/docs`, body: { title, content } });
  }

  /** Over the revision given, else the one there now; a document that moved since is refused. */
  async update(ref: string, change: { title?: string; content?: string; revision?: number }): Promise<Doc> {
    const id = await this.id(ref);
    const { revision, ...rest } = change;
    const baseRevision = revision ?? (await this.get(id)).revision;
    return this.http.json({ method: "PATCH", path: `${this.root}/docs/${id}`, body: { ...rest, baseRevision } });
  }
}

export class Files {
  private constructor(
    private readonly http: Transport,
    private readonly root: string,
    private readonly tasks: Tasks,
  ) {}

  static of(http: Transport, root: string, tasks: Tasks): Files {
    return new Files(http, root, tasks);
  }

  /** Uploads and attaches to the task. */
  async put(task: string, name: string, bytes: Uint8Array): Promise<FileRow> {
    const id = await this.tasks.id(task);
    const made = await this.http.json<FileRow>({ method: "POST", path: `${this.root}/files?name=${encodeURIComponent(name)}`, bytes });
    await this.http.json({ method: "POST", path: `${this.root}/tasks/${id}/files`, body: { fileIds: [made.id] } });
    return made;
  }

  info(id: string): Promise<FileRow> {
    return this.http.json({ method: "GET", path: `${this.root}/files/${encodeURIComponent(id)}` });
  }

  download(id: string): Promise<Uint8Array> {
    return this.http.download(`${this.root}/files/${encodeURIComponent(id)}/content?download=1`);
  }
}
