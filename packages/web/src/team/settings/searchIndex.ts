/** What the settings' search finds; each title is the words drawn on the setting, which is how it is scrolled to. */
import { ACTIONS } from "../shortcuts";
import { GROUP_NAME, sectionsFor, SECTIONS, type SectionId, type Viewer } from "./sections";

export interface Entry {
  section: SectionId;
  title: string;
  note: string;
  /** The part of the section's address where it stands. */
  tab?: string;
}

const rows = (section: SectionId, own: readonly (readonly [string, string])[]): Entry[] => own.map(([title, note]) => ({ section, title, note }));

export const ENTRIES: readonly Entry[] = [
  ...rows("profile", [
    ["Avatar", "Your picture"], ["Name", "The name you sign in with"], ["Email", "Where a password reset goes"], ["About you", "What agents you work with are told"],
    ["Commits", "Who your runs commit as"], ["Commit name", "Git author name"], ["Commit email", "Git author email"], ["Sign-in", "Password and Google account"],
    ["Password", "Change it"], ["Google", "Sign in with a Google account"], ["Two-step verification", "Authenticator app, recovery codes"],
    ["Authenticator app", "A code from your phone"], ["Recovery codes", "In place of the second step"], ["Sessions", "Where you are signed in"],
    ["Delete account", "Danger zone"],
  ]),
  ...rows("preferences", [
    ["Time zone", "Dates, times and what today is"], ["Time", ""], ["Chat & agents", ""],
    ["When replying to a running agent", "Add to the current run or start after it"], ["Chat window", "Ask an agent over any page"], ["Agent", "Which one the chat window starts with"], ["Comments", ""], ["Images in comments", "Thumbnails or full size"],
    ["Fold long comments", ""], ["Keep the comment field at the bottom", ""], ["Tasks", ""], ["Clicking a task opens", "Full page or side preview"],
    ["Fields shown when creating a task", "Status, priority, labels, project, dates"],
  ]),
  ...rows("appearance", [
    ["Mode", "Light, dark or as the system"], ["Increase contrast", "Stronger lines and words"], ["Text", ""], ["Text size", "The interface's words"],
    ["Reading text", "Descriptions, comments and chat"], ["Line height", "Compact, default or relaxed"], ["Code font", "Monospace"], ["Layout", ""],
    ["Page width", "Standard, wide or full"], ["Density", "Room in rows and cards"],
  ]),
  ...rows("notifications", [
    ["Assignments", ""], ["Mentions", ""], ["Reactions", ""], ["Tasks created in your name", ""], ["Other people's tasks", ""], ["Status changes", ""],
    ["Squad hand-offs", ""], ["Priority and date changes", ""], ["New tasks", ""], ["Failed runs", ""], ["Show notifications", ""], ["Chat replies", ""],
    ["Browser permission", ""], ["Permission", "Whether this browser may show them"], ["Comments", "Notifications of comments"],
    ["When dealt with", "When a task goes to the archive"], ["Archived", "The inbox's archive"],
  ]),
  { section: "access", title: "Connected programs", note: "Programs that act as you" }, { section: "access", title: "Log", note: "What connected programs called", tab: "log" }, { section: "access", title: "API keys", note: "Tokens for scripts and the command line", tab: "keys" },
  ...rows("general", [
    ["Workspace picture", "The mark of the workspace"], ["Name", "What the workspace is called"], ["Address", "The workspace's own address"],
    ["Task prefix", "The letters in every task's key"], ["Agent context", "What every agent here should know"], ["Danger zone", "Leave or delete the workspace"],
  ]),
  ...rows("members", [
    ["Invite member", "By email, with a role"],
  ]),
  ...rows("limits", [
    ["Agents", ""], ["Runs in a row without a person", "Chain limit"], ["Start the parent's agent when subtasks are done", "Finished subtasks"],
    ["Quiet hours", "When no schedule fires"], ["Pause schedules", ""], ["Limits", "Spending limits for a month"],
  ]),
  ...rows("shortcuts", [...new Set(ACTIONS.map((one) => one.group))].map((group) => [group, ""] as const)),
  ...rows("shortcuts", [...new Map(ACTIONS.map((one) => [one.words, [one.words, one.group] as const])).values()]),
  ...rows("processes", [
    ["Statuses", "The workspace's own, beside the built-in"], ["Not started", ""], ["Started", ""], ["Closed", ""], ["Done", ""],
  ]),
  { section: "labels", title: "Properties", note: "Custom fields of a task", tab: "properties" },
  ...rows("code", [
    ["Repositories", "Where the code is"], ["Add repositories", ""], ["Accounts", "Through whom it is seen"], ["Connect an account", ""], ["Pull requests", "Linking and moving tasks"],
    ["Let pull requests link to tasks and move them", ""], ["Link a pull request that names a task's code", ""], ["Show pull requests on tasks", ""],
    ["When all are merged, move the task to", ""],
  ]),
  ...rows("messaging", [
    ["Telegram", ""], ["Slack", ""], ["WeCom", ""], ["Connect another bot", ""],
  ]),
  ...rows("mcp", [
    ["Shared servers", "Tool servers for every agent"],
  ]),
  ...rows("server-settings", [
    ["Open registration", "Who may sign up"], ["Allowed email domains", "Who may sign up"], ["Machines per person", "How many machines a person may have"],
    ["SMTP server", "Mail"], ["Port", "Mail"], ["Security", "Mail"], ["Username", "Mail"], ["Mail password", "Mail"], ["From address", "Mail"],
    ["Public address", "Mail"], ["Send a test to", "Mail"], ["Send a test message", "Mail"], ["GitHub App", "GitHub"], ["Private Git servers", "Code hosting"],
  ]),
];

export interface Hit {
  section: SectionId;
  /** Null for a section found by its own name. */
  setting: string | null;
  title: string;
  note: string;
  path: string;
  tab?: string;
}

export function searchSettings(query: string, viewer: Viewer, workspace: string): Hit[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter((one) => one !== "");
  if (words.length === 0) return [];
  const allowed = sectionsFor(viewer);
  const pathOf = (id: SectionId): string => {
    const section = SECTIONS.find((one) => one.id === id)!;
    return `${section.group === "workspace" ? workspace : GROUP_NAME[section.group]} › ${section.label}`;
  };
  const matches = (text: string): boolean => words.every((word) => text.toLowerCase().includes(word));
  const phrase = words.join(" ");
  /** The title begins with it, a word of it does, it stands inside, or only the note has it. */
  const rank = (title: string): number => {
    const low = title.toLowerCase();
    const own = low.split(/[^\p{L}\p{N}]+/u);
    if (low.startsWith(phrase)) return 0;
    if (words.every((word) => own.some((one) => one.startsWith(word)))) return 1;
    return words.every((word) => low.includes(word)) ? 2 : 3;
  };
  const sections: Hit[] = allowed.filter((one) => matches(one.label)).map((one) => ({ section: one.id, setting: null, title: one.label, note: "", path: pathOf(one.id) }));
  const settings: Hit[] = ENTRIES.filter((one) => allowed.some((section) => section.id === one.section))
    // A guest has nothing under Developer access but the keys.
    .filter((one) => !(viewer.role === "guest" && one.section === "access" && one.tab !== "keys"))
    .filter((one) => matches(`${one.title} ${one.note}`))
    .map((one) => ({ section: one.section, setting: one.title, title: one.title, note: one.note, path: pathOf(one.section), ...(one.tab !== undefined && { tab: one.tab }) }));
  return [...sections, ...settings].sort((a, b) => rank(a.title) - rank(b.title));
}
