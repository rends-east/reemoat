/** Words and rules of the messenger pages. No React. */
import { ApiError, errorText } from "../../http";
import type { AccountLink, Bot, Channel, SigninState } from "./types";

const NAMES: Record<string, string> = { telegram: "Telegram", slack: "Slack", lark: "Lark", dingtalk: "DingTalk", wecom: "WeCom" };

export const kindName = (kind: string): string => NAMES[kind] ?? kind;

/** The server does not say this per kind, so it is written here as the contract has it. */
const OWNER_CONNECTS = new Set(["slack", "lark", "dingtalk"]);

export const mayConnect = (kind: string, administers: boolean, ownsAgent: boolean): boolean => administers || (ownsAgent && OWNER_CONNECTS.has(kind));

const FIELDS: Record<string, string> = { bot_token: "Bot token", app_token: "App-level token", client_id: "Client ID", client_secret: "Client secret", bot_id: "Bot ID", secret: "Secret", bot_name: "Bot name" };
const OPEN_FIELDS = new Set(["client_id", "bot_id", "bot_name"]);

export const keyField = (name: string): { label: string; hidden: boolean } => ({ label: FIELDS[name] ?? name, hidden: !OPEN_FIELDS.has(name) });

export const KEY_STEPS: Record<string, readonly string[]> = {
  telegram: [
    "In Telegram, open a chat with @BotFather.",
    "Send /newbot. Give the bot a name, then a username that ends in “bot”.",
    "BotFather answers with a token like 123456789:AAF… Copy all of it and paste it below.",
    "One bot serves one agent. A bot that already has a webhook is refused, so use a new one or remove the webhook first.",
  ],
  slack: [
    "At api.slack.com/apps choose Create New App, then From a manifest. Pick your Slack workspace and paste the manifest below.",
    "Under Basic Information, make an app-level token with the connections:write scope. It starts with xapp-.",
    "Install the app to your Slack workspace and copy the bot token. It starts with xoxb-.",
    "Paste both tokens below. Both are needed: the bot token reads and writes messages, the app-level token holds the connection open.",
  ],
  dingtalk: ["Create an internal app in DingTalk and add a robot to it.", "Turn on Stream mode for the robot.", "Paste the app's client ID and client secret below."],
  wecom: ["In WeCom, create an AI bot that connects over a long connection.", "Paste its bot ID and secret below."],
};

const SLACK_COMMANDS: readonly (readonly [string, string])[] = [
  ["link", "Link your account with a code"],
  ["new", "Start a new chat"],
  ["clear", "Forget this chat"],
  ["issue", "Make a task"],
  ["help", "What can be typed here"],
];

export const SLACK_MANIFEST = `display_information:
  name: reemoat
features:
  app_home:
    messages_tab_enabled: true
    messages_tab_read_only_enabled: false
  bot_user:
    display_name: reemoat
  slash_commands:
${SLACK_COMMANDS.map(([name, words]) => `    - command: /${name}\n      description: ${words}`).join("\n")}
oauth_config:
  scopes:
    bot:
${["app_mentions:read", "channels:history", "channels:read", "chat:write", "commands", "files:read", "groups:history", "groups:read", "im:history", "mpim:history", "mpim:read", "reactions:write", "users:read"].map((one) => `      - ${one}`).join("\n")}
settings:
  socket_mode_enabled: true
  event_subscriptions:
    bot_events:
${["app_mention", "message.channels", "message.groups", "message.im", "message.mpim"].map((one) => `      - ${one}`).join("\n")}
`;

/** A bot made by a scanned code has no keys to paste, so its keys are not replaced while it is connected. */
export const takesKeys = (kind: string, status: string, kinds: readonly { kind: string; connect: string }[]): boolean =>
  status !== "active" || kinds.find((one) => one.kind === kind)?.connect !== "qr";

export const SCAN_STEPS: Record<string, readonly string[]> = {
  lark: ["Choose Feishu or Lark, the one your organisation uses.", "Scan the code with that app and confirm. It makes the bot for you, and your account is linked."],
  wecom: ["Scan the code with WeCom and confirm the new bot."],
};

export interface StateWords {
  word: string;
  tone: "on" | "pending" | "off";
  detail: string | null;
}

const PROBLEMS: Record<string, string> = {
  keys_rejected: "The messenger rejected the keys. Replace them.",
  unreachable: "The messenger cannot be reached. It is tried again by itself.",
  conflict: "Something else is reading this bot's messages with the same keys. Stop it, or make new keys.",
  secret_unreadable: "The server can no longer open the saved keys. Replace them.",
  rate_limited: "The messenger asks to slow down. It is tried again by itself.",
  unknown: "The connection broke for a reason nobody was told. It is tried again by itself.",
  garbage: "The messenger answered with something that could not be read. It is tried again by itself.",
  expired: "The sign-in has expired. Connect it again.",
  failed: "The connection failed. It is tried again by itself.",
};

export function stateWords(bot: Pick<Bot, "status" | "link" | "problem" | "waitingFirstMessage">): StateWords {
  const detail = bot.problem === null ? null : (PROBLEMS[bot.problem] ?? `Not working (${bot.problem.replaceAll("_", " ")}).`);
  if (bot.status === "revoked") return { word: "Disconnected", tone: "off", detail: null };
  if (bot.status === "expired") return { word: "Sign-in expired", tone: "off", detail: detail ?? PROBLEMS["expired"]! };
  if (bot.problem !== null || bot.link === "failing") return { word: "Not working", tone: "off", detail };
  if (bot.waitingFirstMessage === true) return { word: "Waiting for the first message", tone: "pending", detail: null };
  return bot.link === "connected" ? { word: "Connected", tone: "on", detail: null } : { word: "Connecting", tone: "pending", detail: null };
}

const REFUSALS: Record<string, string> = {
  bad_request: "Something in that was missing or too long.",
  keys_rejected: "The messenger rejected these keys. Copy them again, whole.",
  webhook_set: "This bot has a webhook set. Remove it, or make a new bot.",
  messenger_unreachable: "The messenger could not be reached. Nothing was saved; try again.",
  not_found: "That is no longer here.",
  forbidden: "You may not do this. Ask an owner or an admin of the workspace, or the owner of the agent's machine.",
  run_forbidden: "Only a person can do this.",
  agent_archived: "That agent is archived.",
  secrets_not_configured: "This server has no key to keep secrets under, so no bot can be connected.",
  bot_taken_here: "Another agent in this workspace already uses this bot. Disconnect it there first.",
  bot_taken_archived: "An archived agent holds this bot. Disconnect it there first.",
  bot_taken_elsewhere: "This bot is already connected on this server. Use another bot.",
  not_active: "That bot is not connected, so there is nothing to link to.",
  bot_exists: "This agent already has a bot of that kind.",
  other_bot_connected: "This agent already has a bot here. Disconnect it first.",
  too_many: "Too many sign-ins in a few minutes. Wait a little and try again.",
  channel_chat: "This chat is written to from its messenger.",
};

export function refusalWords(cause: unknown): string {
  return (ApiError.isApiError(cause) ? REFUSALS[cause.code] : undefined) ?? errorText(cause);
}

export function signinWords(state: SigninState, kind: string): string {
  const name = kindName(kind);
  if (state.status === "waiting") return `Waiting for you to scan the code with ${name}.`;
  if (state.status === "scanned") return `Scanned. Confirm on your phone.`;
  if (state.status === "done") return "Connected.";
  const known = state.error === undefined ? undefined : (REFUSALS[state.error] ?? PROBLEMS[state.error]);
  return known ?? "The sign-in failed. Get a new code and try again.";
}

export function timeLeft(expiresAt: number, now: number): string | null {
  const seconds = Math.ceil((expiresAt - now) / 1000);
  return seconds <= 0 ? null : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export const linkCommand = (code: string): string => `/link ${code}`;

export const botAddress = (bot: Pick<Bot, "kind" | "name" | "handle">): string => (bot.kind === "telegram" && bot.handle !== "" ? `@${bot.handle}` : bot.name || bot.handle);

/** A link to this bot that was not there when the code was taken. */
export const linkedNow = (before: ReadonlySet<string>, links: readonly AccountLink[], botId: string): AccountLink | undefined => links.find((one) => one.botId === botId && !before.has(one.id));

export const channelLabel = (channel: Pick<Channel, "kind" | "group">): string => `${kindName(channel.kind)}${channel.group ? " group" : ""}`;

export function channelNote(channel: Channel): string {
  const name = kindName(channel.kind);
  const earlier = channel.current ? "" : ` ${name} now continues in a newer chat.`;
  if (channel.group) return `This chat belongs to a group in ${name}. People write to it there, and everybody there reads the answers, so there is nothing to type here.${earlier}`;
  return `This chat started in ${name}. What you write here is answered here only.${earlier}`;
}

export const deliveryWords = (delivery: "failed" | "unknown", via: string | undefined): string => {
  const where = via === undefined ? "the messenger" : kindName(via);
  return delivery === "failed" ? `Not delivered to ${where}` : `Not known whether it was delivered to ${where}`;
};

/** The bot's own chat in its messenger; null where nothing here says where that is. */
export function botLink(kind: string, handle: string): string | null {
  if (handle === "") return null;
  if (kind === "telegram") return `https://t.me/${encodeURIComponent(handle.replace(/^@/, ""))}`;
  if (kind === "lark" && handle.startsWith("cli_")) return `https://applink.feishu.cn/client/bot/open?appId=${encodeURIComponent(handle)}`;
  return null;
}
