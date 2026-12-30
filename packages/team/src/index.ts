import { createServer, STATUS_CODES, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { getRequestListener } from "@hono/node-server";
import { TEAM_LINK_PATH, TEAM_PEERS_PATH, TEAM_STREAM_PATH } from "@reemoat/protocol";
import { WebSocketServer, type WebSocket } from "ws";
import { errorEnvelope } from "../../../src/http.js";
import { Apps } from "./accounts.js";
import { createTeamApp, RELEASE, type FeedTicket } from "./app.js";
import { openDatabase } from "./db.js";
import { accountDeleted, eraseAccounts, requireErasable } from "./erasure.js";
import { sweepKeys } from "./sweeps.js";
import { sweepBuilders } from "./builder.js";
import { sweepLaunches } from "./launches.js";
import { Feed, sweepFeed } from "./feed.js";
import { sweep } from "./files.js";
import { Front, OUTSIDE_PATHS, SETUP_PATH } from "./front.js";
import { sweepOutside } from "./mcpauth.js";
import { GitApp, type AppSettings } from "./gitapp.js";
import { gitAddresses } from "./gitconnections.js";
import { adoptStored, APP_PATH } from "./gitsetup.js";
import { adoptAllowed } from "./gitallow.js";
import { GitOutside } from "./gitoutside.js";
import { GitSync } from "./gitsync.js";
import { Hub } from "./hub.js";
import { Identity } from "./identity.js";
import type { MessengerHooks } from "./messengers/context.js";
import { Messengers } from "./messengers/service.js";
import { Live, type LiveTicket } from "./live.js";
import { Outside, type OutsideHooks } from "./outside.js";
import { Peers } from "./peers.js";
import { rememberPerson } from "./people.js";
import { Refusal } from "./refusal.js";
import { Vault } from "./secrets.js";
import type { WorkspaceCreation } from "./workspaces.js";
import { folderStore } from "./store.js";
import { Tickets } from "./tickets.js";
import type { RunKeys } from "./gitkeys.js";
import { Timers } from "./timers.js";

export interface TeamOptions {
  databaseUrl: string;
  identityUrl: string;
  host?: string;
  port?: number;
  onWarning?: (message: string) => void;
  /** How long a machine may be away before its runs are failed. */
  lostAfterMs?: number;
  identityTtlMs?: number;
  /** What identity is asked with which accounts are live; without it all are taken to be. */
  identityKey?: string | null;
  /** How long to wait for a database that is not answering yet; none by default. */
  waitForDatabaseMs?: number;
  /** The folder files are kept in; null keeps none. */
  filesDir: string | null;
  /** 32 bytes in base64, which agents' secrets are sealed under; without one they are stored plain. */
  secretKey?: string | null;
  /** This server's own address, which nothing it is asked to fetch may name. */
  publicUrl?: string | null;
  /** For tests alone, by messenger: where its API is and which hosts it may hand files from. */
  messengers?: Record<string, MessengerHooks>;
  /** For tests alone: there is no environment switch for these. */
  outside?: OutsideHooks;
  /** The built page's folder; without one only identity and the team answer. */
  pageDir?: string | null;
  /** Where GitHub's API and its web pages are; the public service when absent. */
  githubApiUrl?: string | null;
  githubWebUrl?: string | null;
  /** The operator's GitHub App; any part of it may be absent. */
  githubApp?: AppSettings;
  /** `host[:port]` and CIDRs an address a person gave may reach beside the public internet; the page adds more. */
  gitAllow?: string | null;
  /** How many proxies of the owner's are in front; 0 when absent. */
  trustedProxyHops?: number;
  /** Who may make a workspace; everyone when absent. */
  workspaceCreation?: WorkspaceCreation;
  /** How many workspaces one person may own by making them; 0 or absent is no limit. */
  workspacesPerPerson?: number;
  /** The clock everything due is judged by. */
  now?: () => number;
  /** How often what has fallen due is looked for; 5 seconds by default. */
  tickMs?: number;
}

export interface TeamServer {
  url: string;
  close(): Promise<void>;
}

const LIVE_PATH = /^\/team\/v1\/machines\/(\w{1,100})\/live(\/.*)$/;
const FEED_PATH = /^\/team\/v1\/workspaces\/([\w-]{1,100})\/feed$/;
const FEED_RECHECK_MS = 30_000;
const SWEEP_MS = 60 * 60_000;

/** A refused upgrade answers a real status before the socket goes. */
function refuse(socket: Duplex, refusal: Refusal): void {
  const body = JSON.stringify(errorEnvelope(refusal.code, refusal.message));
  socket.end(
    `HTTP/1.1 ${refusal.status} ${STATUS_CODES[refusal.status]}\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
  );
  setTimeout(() => socket.destroy(), 1_000).unref();
}

export async function startTeam(options: TeamOptions): Promise<TeamServer> {
  const onWarning = options.onWarning ?? ((): void => {});
  const host = options.host ?? "127.0.0.1";
  const vault = Vault.create(options.secretKey);
  const outside = Outside.create({ hooks: options.outside, publicUrl: options.publicUrl });
  const gitApp = GitApp.create(options.githubApp);
  const gitOutside = GitOutside.create(options.gitAllow, options.publicUrl, options.outside);
  // Before anything is opened, so a folder that cannot be made leaves nothing running.
  const store = options.filesDir === null ? null : await folderStore(options.filesDir);
  const gitAt = gitAddresses(options.githubApiUrl, options.githubWebUrl);
  const front = await Front.create({ formTarget: gitAt.webUrl, identityUrl: options.identityUrl, pageDir: options.pageDir ?? null, trustedProxyHops: options.trustedProxyHops ?? 0, onWarning, onRenamed: (credential) => identity.forget(credential),
    beforeDeletion: async (credential, target) => {
      const person = await identity.person(credential).catch(() => null);
      // Anybody else is refused by identity, and is told nothing of another's workspaces here.
      if (person === null || (target !== null && (person.isAdmin !== true || target === person.id))) return null;
      await requireErasable(pool, target ?? person.id);
      return target ?? person.id;
    },
    onDeleted: (userId, credential) => {
      identity.forget(credential);
      return accountDeleted(erasing, userId, onWarning);
    },
  });
  const pool = await openDatabase(options.databaseUrl, onWarning, options.waitForDatabaseMs);
  const identity = Identity.create(options.identityUrl, (person) => rememberPerson(pool, person), options.identityTtlMs, options.identityKey, options.now);
  const feed = Feed.create(pool, onWarning, options.now);
  const hub = Hub.start({ pool, feed, identity, vault, lostAfterMs: options.lostAfterMs ?? 3 * 60 * 60_000, onWarning, version: RELEASE });
  const erasing = { pool, feed, store, tell: { cancel: (machineId: string, runId: string) => hub.cancel(machineId, runId), notify: (machineId: string) => hub.notify(machineId), agentChanged: (agentId: string) => hub.agentChanged(agentId) }, forgetKeys: (workspaceId: string) => identity.forgetKeys(workspaceId) };
  const feedTickets = new Tickets<FeedTicket>();
  const liveTickets = new Tickets<LiveTicket>();
  const live = Live.create({ pool, identity, hub, tickets: liveTickets });
  const peers = Peers.create({ pool, identity, hub });
  hub.onGone = (machineId) => {
    live.drop(machineId);
    peers.drop(machineId);
  };
  feed.onWork = (machineId) => hub.notify(machineId);
  await adoptStored(pool, vault, gitApp, onWarning);
  await adoptAllowed(pool, gitOutside);
  let gitSync: GitSync | null = null;
  let runKeys: RunKeys | null = null;
  const messengers = Messengers.start(
    {
      pool,
      feed,
      store,
      vault,
      publicUrl: options.publicUrl || null,
      hooks: options.messengers ?? {},
      onWarning,
      tell: { cancel: (machineId, runId) => hub.cancel(machineId, runId), notify: (machineId) => hub.notify(machineId), agentChanged: (agentId) => hub.agentChanged(agentId) },
      online: (machineId) => hub.online(machineId),
    },
    options.databaseUrl,
  );
  const apps = Apps.create({ pool, feed, vault, outside, publicUrl: options.publicUrl || null, onWarning });
  const app = createTeamApp({ publicUrl: options.publicUrl || null, apps, pool, feed, hub, identity, feedTickets, liveTickets, onWarning, store, vault, outside, messengers, trustedProxyHops: options.trustedProxyHops ?? 0, gitAddresses: gitAt, gitApp, gitOutside, creation: { who: options.workspaceCreation ?? "everyone", perPerson: options.workspacesPerPerson ?? 0 }, onGit: (git, keys) => ((gitSync = GitSync.create(git)), (runKeys = keys), (hub.git = git)) });
  const answer = getRequestListener(app.fetch);
  const feeds = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 4 * 1024 });

  function follow(socket: WebSocket, ticket: FeedTicket, after: number): void {
    let alive = true;
    socket.on("pong", () => (alive = true));
    // A ws error is followed by its close.
    socket.on("error", () => {});
    const recheck = setInterval(() => {
      if (!alive) return socket.terminate();
      alive = false;
      socket.ping();
      // The feed outlives the request that opened it, so who may read it is asked again.
      identity.person(ticket.credential).catch((error: unknown) => {
        if (error instanceof Refusal && error.status !== 503) socket.close(1008, "signed out");
      });
    }, FEED_RECHECK_MS);
    socket.on("close", () => clearInterval(recheck));
    feed.watch(socket, ticket.workspaceId, ticket.userId, after).catch((error: unknown) => {
      onWarning(`feed: ${String(error)}`);
      socket.terminate();
    });
  }

  async function upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const target = request.url ?? "/";
    const cut = target.indexOf("?");
    const path = cut === -1 ? target : target.slice(0, cut);
    if (path === TEAM_LINK_PATH) return hub.acceptLink(request, socket, head);
    if (path.startsWith(TEAM_STREAM_PATH)) return hub.acceptStream(request, socket, head, path.slice(TEAM_STREAM_PATH.length));
    const person = LIVE_PATH.exec(path);
    if (person !== null) return live.upgrade(request, socket, head, person[1] as string, `${person[2]}${target.slice(path.length)}`);
    const workspace = FEED_PATH.exec(path)?.[1];
    if (workspace === undefined) throw new Refusal(404, "not_found", "not found");
    const query = new URLSearchParams(target.slice(path.length));
    const ticket = feedTickets.take(query.get("ticket"));
    if (ticket === null || (workspace !== ticket.workspaceId && workspace !== ticket.slug)) throw new Refusal(401, "invalid_ticket", "that ticket does not open this");
    const after = Number(query.get("after") ?? 0);
    feeds.handleUpgrade(request, socket, head, (ws) => follow(ws, ticket, Number.isSafeInteger(after) && after > 0 ? after : 0));
  }

  // No request timeout: an upload forwarded to a machine takes as long as it takes.
  const server = createServer({ requestTimeout: 0 }, (request, response) => {
    const target = request.url ?? "/";
    const cut = target.indexOf("?");
    if (OUTSIDE_PATHS.test(cut === -1 ? target : target.slice(0, cut))) return void answer(request, response);
    const named = cut === -1 ? target : target.slice(0, cut);
    if (!target.startsWith("/team/") || named === SETUP_PATH || named === APP_PATH) return front.handle(request, response);
    const path = cut === -1 ? target : target.slice(0, cut);
    if (path === TEAM_PEERS_PATH || path.startsWith(`${TEAM_PEERS_PATH}/`)) return void peers.handle(request, response, path);
    const match = LIVE_PATH.exec(path);
    if (match === null) return void answer(request, response);
    void live.handle(request, response, match[1] as string, `${match[2]}${cut === -1 ? "" : target.slice(cut)}`);
  });
  const sockets = new Set<Duplex>();
  server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    // Node removes its own handler before emitting upgrade.
    socket.on("error", () => socket.destroy());
    upgrade(request, socket, head).catch((error: unknown) => {
      if (!(error instanceof Refusal)) onWarning(`upgrade: ${String(error)}`);
      refuse(socket, error instanceof Refusal ? error : new Refusal(502, "failed", "the upgrade failed"));
    });
  });

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(options.port ?? 7890, host, () => {
        server.off("error", reject);
        resolve();
      });
    });
  } catch (error) {
    await messengers.close();
    await hub.close();
    await pool.end();
    throw error;
  }
  const { port } = server.address() as AddressInfo;
  const env = { tell: { cancel: (machineId: string, runId: string) => hub.cancel(machineId, runId), notify: (machineId: string) => hub.notify(machineId), agentChanged: (agentId: string) => hub.agentChanged(agentId) }, online: (machineId: string) => hub.online(machineId) };
  const git = gitSync as unknown as GitSync;
  const timers = Timers.start({ pool, feed, env, tickMs: options.tickMs ?? 5_000, onWarning, git, apps });

  let sweeping: Promise<void> = Promise.resolve();
  const clear = (): void => {
    sweeping = sweeping.then(() => sweepFeed(pool, feed.now())).catch((error: unknown) => onWarning(`feed: ${String(error)}`));
    sweeping = sweeping.then(() => sweepOutside(pool, feed.now())).catch((error: unknown) => onWarning(`connections: ${String(error)}`));
    sweeping = sweeping.then(() => sweepKeys(pool, feed.now())).catch((error: unknown) => onWarning(`keys: ${String(error)}`));
    sweeping = sweeping.then(() => sweepBuilders({ pool, feed, store, tell: env.tell })).catch((error: unknown) => onWarning(`agent builder: ${String(error)}`));
    sweeping = sweeping.then(() => sweepLaunches(pool, feed.now())).catch((error: unknown) => onWarning(`launches: ${String(error)}`));
    sweeping = sweeping.then(() => eraseAccounts(erasing, onWarning)).catch((error: unknown) => onWarning(`accounts: ${String(error)}`));
    if (store !== null) sweeping = sweeping.then(() => sweep(pool, store)).catch((error: unknown) => onWarning(`files: ${String(error)}`));
  };
  clear();
  const sweeper = setInterval(clear, SWEEP_MS);

  let closing: Promise<void> | null = null;
  const shut = async (): Promise<void> => {
    const stopped = new Promise<void>((resolve) => server.close(() => resolve()));
    clearInterval(sweeper);
    await timers.close();
    await apps.close();
    await messengers.close();
    await git.close();
    await (runKeys as unknown as RunKeys).close();
    await sweeping;
    live.close();
    peers.close();
    await hub.close();
    for (const socket of sockets) socket.destroy();
    server.closeAllConnections();
    await stopped;
    await pool.end();
  };
  return { url: `http://${host.includes(":") ? `[${host}]` : host}:${port}`, close: () => (closing ??= shut()) };
}
