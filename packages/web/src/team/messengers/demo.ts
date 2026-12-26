import { ApiError } from "../../http";
import type { MessengersApi } from "./api";
import type { AccountLink, Bot, Conversation, KindOffer, SigninState } from "./types";

export interface DemoMessengersDeps {
  me: string;
  linked(botId: string): void;
  changed(botId: string, agentId: string): void;
}

const LINK_MS = 8_000;
const SCAN_MS = 2_500;
const HOUR = 3_600_000;

/** WeCom and WeChat are here to show a sign-in by scanning, which the server does not offer yet. */
const KINDS: KindOffer[] = [
  { kind: "telegram", connect: "keys", keys: ["bot_token"], filesOut: true },
  { kind: "slack", connect: "keys", keys: ["bot_token", "app_token"], filesOut: false },
  { kind: "wecom", connect: "both", keys: ["bot_id", "secret"], filesOut: true },
  { kind: "weixin", connect: "qr", keys: [], filesOut: true },
];

export function demoMessengers(deps: DemoMessengersDeps): MessengersApi {
  let n = 0;
  const id = (prefix: string): string => `${prefix}_demo_m${(n += 1)}`;
  const may = { remove: true, groups: true };
  const bots: Bot[] = [
    { id: "b_demo_telegram", kind: "telegram", agentId: "g_builder", name: "Builder", handle: "acme_builder_bot", status: "active", groups: true, link: "connected", problem: null, installedBy: deps.me, linked: true, may },
    { id: "b_demo_slack", kind: "slack", agentId: "g_reviewer", name: "Reviewer", handle: "reviewer", status: "active", groups: false, link: "failing", problem: "keys_rejected", installedBy: deps.me, linked: false, may },
  ];
  let links: AccountLink[] = [{ id: "l_demo", botId: "b_demo_telegram", accountName: "Rin (@rin)", at: Date.now() - 48 * HOUR }];
  const talks = new Map<string, Conversation[]>([["b_demo_telegram", [{ id: "t_demo", title: "Release crew", group: true, count: 14, lastAt: Date.now() - HOUR }]]]);
  const signins = new Map<string, { agentId: string; kind: string; step: number; verified: boolean; refused: boolean }>();

  const find = (botId: string): Bot => {
    const bot = bots.find((one) => one.id === botId);
    if (bot === undefined) throw new ApiError(404, "not_found", "There is no such bot");
    return bot;
  };
  const view = (bot: Bot): Bot => ({ ...bot, linked: links.some((one) => one.botId === bot.id) });
  const put = (agentId: string, kind: string, name: string): Bot => {
    let bot = bots.find((one) => one.agentId === agentId && one.kind === kind);
    if (bot === undefined) {
      bot = { id: id("b"), kind, agentId, name, handle: `${name.toLowerCase().replace(/\W+/g, "_")}_bot`, status: "active", groups: false, link: "connected", problem: null, installedBy: deps.me, linked: false, may };
      bots.push(bot);
    } else Object.assign(bot, { status: "active", link: "connected", problem: null });
    deps.changed(bot.id, agentId);
    return bot;
  };

  return {
    list: async () => ({ configured: true, kinds: KINDS, bots: bots.map(view) }),
    connect: async (_w, agentId, kind, keys) => {
      if (Object.values(keys).some((value) => value.startsWith("bad"))) throw new ApiError(400, "keys_rejected", "the messenger rejected these keys");
      return view(put(agentId, kind, "Demo"));
    },
    setGroups: async (_w, botId, groups) => {
      const bot = find(botId);
      bot.groups = groups;
      deps.changed(bot.id, bot.agentId);
      return view(bot);
    },
    disconnect: async (_w, botId) => {
      const bot = find(botId);
      Object.assign(bot, { status: "revoked", groups: false, problem: null });
      deps.changed(bot.id, bot.agentId);
    },
    code: async (_w, botId) => {
      if (find(botId).status !== "active") throw new ApiError(409, "not_active", "that bot is not connected");
      setTimeout(() => {
        links = [...links, { id: id("l"), botId, accountName: "Rin on the phone", at: Date.now() }];
        deps.linked(botId);
      }, LINK_MS);
      return { code: "K7QM4XRD", expiresAt: Date.now() + 10 * 60_000 };
    },
    links: async () => links.map((one) => ({ ...one })),
    unlink: async (_w, linkId) => {
      const gone = links.find((one) => one.id === linkId);
      links = links.filter((one) => one.id !== linkId);
      if (gone !== undefined) deps.linked(gone.botId);
    },
    conversations: async (_w, botId) => [...(talks.get(botId) ?? [])],
    forget: async (_w, botId, talkId) => void talks.set(botId, (talks.get(botId) ?? []).filter((one) => one.id !== talkId)),
    signin: async (_w, agentId, kind) => {
      if (bots.some((one) => one.agentId === agentId && one.kind === kind && one.status === "active")) throw new ApiError(409, "other_bot_connected", "disconnect the bot this agent has first");
      const signinId = id("s");
      signins.set(signinId, { agentId, kind, step: 0, verified: false, refused: false });
      return { signinId, qr: `https://example.com/scan/${signinId}`, expiresAt: Date.now() + 5 * 60_000 };
    },
    signinState: async (_w, signinId) => {
      await new Promise((resolve) => setTimeout(resolve, SCAN_MS));
      const held = signins.get(signinId);
      if (held === undefined) throw new ApiError(404, "not_found", "There is no such sign-in");
      held.step += 1;
      const state = (status: SigninState["status"]): SigninState => ({ status });
      if (held.refused) return { status: "error", error: "failed" };
      if (held.step < 3) return state("waiting");
      if (held.step === 3) return state("scanned");
      if (held.kind === "weixin" && !held.verified) return state("need_code");
      const bot = put(held.agentId, held.kind, held.kind === "weixin" ? "WeChat" : "WeCom");
      if (held.kind === "weixin") links = [...links, { id: id("l"), botId: bot.id, accountName: "Rin", at: Date.now() }];
      return { status: "done", botId: bot.id };
    },
    // 000000 stands for a number the messenger refuses.
    verify: async (_w, signinId, code) => {
      const held = signins.get(signinId);
      if (held === undefined) throw new ApiError(404, "not_found", "There is no such sign-in");
      held.verified = true;
      held.refused = code === "000000";
    },
    cancel: async (_w, signinId) => void signins.delete(signinId),
  };
}
