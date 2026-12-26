import type { FeedEvent } from "./types";

export interface FeedListener {
  event(event: FeedEvent): void;
  state(live: boolean): void;
  /** The server no longer takes this credential. */
  refused(): void;
  /** Put out of the workspace, or it was deleted; nothing is asked again. */
  ended(why: "left" | "deleted"): void;
  /** The role changed, or rows are gone: everything is to be read again and the feed followed anew. */
  restart(): void;
}

export interface FeedSocket {
  onmessage: ((message: { data: unknown }) => void) | null;
  onclose: ((closed?: { code?: number }) => void) | null;
  close(): void;
}

export interface FeedDeps {
  ticket(): Promise<string>;
  open(after: number, ticket: string): FeedSocket;
  /** Answers the call that unschedules it. */
  later(run: () => void, ms: number): () => void;
  /** The same, for giving up on a socket that was opened and says nothing. */
  watch?(run: () => void, ms: number): () => void;
}

/** Stops the following; `wake` dials again at once, from the last number taken. */
export type Following = (() => void) & { wake?(): void };

const LEFT = 4403;
const DELETED = 4404;
const ROLE_CHANGED = 4409;
const BEHIND = 4410;

const RECONNECT_MIN_MS = 500;
const RECONNECT_MAX_MS = 15_000;
const SILENT_MS = 45_000;
/** After the greeting the server says `alive` every 25 s of silence. */
const DEAD_MS = 60_000;

/** Numbers have no gaps and no repeats, so anything but the next one is a repeat or a loss. */
export function feedStep(last: number, seq: number): "take" | "skip" | "gap" {
  return seq <= last ? "skip" : seq === last + 1 ? "take" : "gap";
}

/** Stays caught up across breaks, asking again from the last number taken. */
export function follow(deps: FeedDeps, after: number, listener: FeedListener): Following {
  let last = after;
  let socket: FeedSocket | null = null;
  let unschedule = (): void => {};
  let delay = RECONNECT_MIN_MS;
  let closed = false;
  let unwatch = (): void => {};
  let dial = 0;

  const again = (): void => {
    if (closed) return;
    listener.state(false);
    unschedule();
    unschedule = deps.later(() => void open(), delay);
    delay = Math.min(delay * 2, RECONNECT_MAX_MS);
  };

  const drop = (): void => {
    unwatch();
    if (socket === null) return;
    socket.onmessage = null;
    socket.onclose = null;
    socket.close();
    socket = null;
  };

  const open = async (): Promise<void> => {
    const mine = ++dial;
    let ticket: string;
    try {
      ticket = await deps.ticket();
    } catch (cause) {
      if (closed || mine !== dial) return;
      const status = (cause as { status?: number }).status;
      if (status === 401) listener.refused();
      // Put out while disconnected: the workspace answers as one that does not exist.
      else if (status === 404) end("left");
      else again();
      return;
    }
    if (closed || mine !== dial) return;
    drop();
    socket = deps.open(last, ticket);
    const expect = (ms: number): void => {
      unwatch = deps.watch?.(() => {
        drop();
        again();
      }, ms) ?? unwatch;
    };
    expect(SILENT_MS);
    let greeted = false;
    socket.onmessage = (message) => {
      const data = JSON.parse(String(message.data)) as { type: string } & FeedEvent;
      if (data.type === "hello") greeted = true;
      if (greeted) {
        unwatch();
        expect(DEAD_MS);
      }
      if (data.type === "hello") {
        delay = RECONNECT_MIN_MS;
        listener.state(true);
        return;
      }
      if (data.type !== "event") return;
      const step = feedStep(last, data.seq);
      if (step === "gap") {
        drop();
        again();
      } else if (step === "take") {
        last = data.seq;
        listener.event(data);
      }
    };
    socket.onclose = (gone) => {
      if (gone?.code === LEFT) end("left");
      else if (gone?.code === DELETED) end("deleted");
      else if (gone?.code === ROLE_CHANGED || gone?.code === BEHIND) {
        stop();
        listener.restart();
      } else again();
    };
  };

  const stop = (): void => {
    closed = true;
    unschedule();
    drop();
  };

  const end = (why: "left" | "deleted"): void => {
    stop();
    listener.ended(why);
  };

  void open();
  return Object.assign(() => stop(), {
    wake: (): void => {
      if (closed) return;
      drop();
      unschedule();
      delay = RECONNECT_MIN_MS;
      void open();
    },
  });
}
