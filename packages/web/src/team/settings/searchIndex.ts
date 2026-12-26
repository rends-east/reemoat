/** What the settings' search finds; each title is the words drawn on the setting, which is how it is scrolled to. */
import { GROUP_NAME, sectionsFor, SECTIONS, type SectionId, type Viewer } from "./sections";

export interface Entry {
  section: SectionId;
  title: string;
  note: string;
  /** The part of the section's address where it stands. */
  tab?: string;
}

export const ENTRIES: readonly Entry[] = [
  { section: "profile", title: "Avatar", note: "Your picture" },
  { section: "profile", title: "Name", note: "The name you sign in with" },
  { section: "profile", title: "Email", note: "Where a password reset goes" },
  { section: "profile", title: "Sign-in", note: "Password and Google account" },
  { section: "profile", title: "Two-step verification", note: "Authenticator app, passkeys, recovery codes" },
  { section: "profile", title: "Sessions", note: "Where you are signed in" },
  { section: "profile", title: "Delete account", note: "Danger zone" },
  { section: "appearance", title: "Mode", note: "Light, dark or as the system" },
  { section: "notifications", title: "Inbox", note: "Which events reach your inbox" },
  { section: "notifications", title: "Leaving the inbox", note: "Archive automatically" },
  { section: "access", title: "Connected programs", note: "Programs that act as you" },
  { section: "access", title: "Log", note: "What connected programs called", tab: "log" },
  { section: "access", title: "API keys", note: "Tokens for scripts and the command line", tab: "keys" },
  { section: "general", title: "Workspace picture", note: "The mark of the workspace" },
  { section: "general", title: "Name", note: "What the workspace is called" },
  { section: "general", title: "Description", note: "What the workspace is for" },
  { section: "general", title: "Address", note: "The workspace's own address" },
  { section: "general", title: "Task prefix", note: "The letters in every task's key" },
  { section: "general", title: "Agent context", note: "What every agent here should know" },
  { section: "general", title: "Danger zone", note: "Leave or delete the workspace" },
  { section: "members", title: "Invite member", note: "By email, with a role" },
  { section: "limits", title: "Chain limit", note: "Runs agents may start from one another" },
  { section: "limits", title: "Finished subtasks", note: "Start the parent's agent" },
  { section: "limits", title: "Quiet hours", note: "When no schedule fires" },
  { section: "limits", title: "Spending limits", note: "What runs may cost in a month" },
  { section: "processes", title: "Statuses", note: "The workspace's own, beside the built-in" },
  { section: "code", title: "Code hosting", note: "GitHub and other Git servers" },
  { section: "code", title: "Repositories", note: "What agents are told of" },
  { section: "code", title: "Pull requests", note: "Linking and moving tasks" },
  { section: "server-settings", title: "Who may sign up", note: "Registration and allowed domains" },
  { section: "server-settings", title: "Machines", note: "How many machines a person may have" },
  { section: "server-settings", title: "Mail", note: "The server letters go by" },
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
  const sections: Hit[] = allowed.filter((one) => matches(one.label)).map((one) => ({ section: one.id, setting: null, title: one.label, note: "", path: pathOf(one.id) }));
  const settings: Hit[] = ENTRIES.filter((one) => allowed.some((section) => section.id === one.section))
    // A guest has nothing under Developer access but the keys.
    .filter((one) => !(viewer.role === "guest" && one.section === "access" && one.tab !== "keys"))
    .filter((one) => matches(`${one.title} ${one.note}`))
    .map((one) => ({ section: one.section, setting: one.title, title: one.title, note: one.note, path: pathOf(one.section), ...(one.tab !== undefined && { tab: one.tab }) }));
  return [...sections, ...settings];
}
