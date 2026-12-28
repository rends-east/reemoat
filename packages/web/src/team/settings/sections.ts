/** The sections of the settings and who sees each; no React, so the checks can run it. */
import type { Role } from "../types";

export type SectionId =
  | "profile" | "preferences" | "appearance" | "notifications" | "shortcuts" | "access"
  | "general" | "members" | "limits"
  | "processes" | "labels" | "quick-actions"
  | "code" | "messaging" | "mcp"
  | "people" | "server-settings";

export type GroupId = "personal" | "workspace" | "tasks" | "integrations" | "server";

export interface SettingsSection {
  id: SectionId;
  group: GroupId;
  label: string;
  /** Only an owner or an admin changes what is here; a member reads it. */
  locks?: true;
}

/** The workspace's group is headed by the workspace's own name. */
export const GROUP_NAME: Record<GroupId, string> = { personal: "Personal", workspace: "Workspace", tasks: "Tasks", integrations: "Integrations", server: "This server" };

export const SECTIONS: readonly SettingsSection[] = [
  { id: "profile", group: "personal", label: "Profile" },
  { id: "preferences", group: "personal", label: "Preferences" },
  { id: "appearance", group: "personal", label: "Appearance" },
  { id: "notifications", group: "personal", label: "Notifications" },
  { id: "shortcuts", group: "personal", label: "Shortcuts" },
  { id: "access", group: "personal", label: "Developer access" },
  { id: "general", group: "workspace", label: "General", locks: true },
  { id: "members", group: "workspace", label: "Members", locks: true },
  { id: "limits", group: "workspace", label: "Agents & limits", locks: true },
  { id: "processes", group: "tasks", label: "Processes & statuses" },
  { id: "labels", group: "tasks", label: "Labels & properties" },
  { id: "quick-actions", group: "tasks", label: "Quick actions" },
  { id: "code", group: "integrations", label: "Code", locks: true },
  { id: "messaging", group: "integrations", label: "Messaging" },
  { id: "mcp", group: "integrations", label: "Shared MCP tools", locks: true },
  { id: "people", group: "server", label: "People" },
  { id: "server-settings", group: "server", label: "Server settings" },
];

export interface Viewer {
  /** Undefined where no workspace is open. */
  role: Role | undefined;
  /** The admin of this server. */
  admin: boolean;
}

export function sectionsFor({ role, admin }: Viewer): readonly SettingsSection[] {
  return SECTIONS.filter((one) => {
    // Its choices are a workspace's own.
    if (one.id === "notifications") return role !== undefined;
    if (one.group === "personal") return true;
    if (role === undefined) return false;
    return one.group === "server" ? admin : role !== "guest";
  });
}

export const lockedFor = (section: SettingsSection, role: Role | undefined): boolean => section.locks === true && role === "member";

/** The one asked for, else the last one used here, else the first; never one that may not be opened. */
export function resolveSection(asked: string, stored: string | null, viewer: Viewer): SettingsSection {
  const allowed = sectionsFor(viewer);
  const wanted = asked === "" ? stored : asked;
  return allowed.find((one) => one.id === wanted) ?? allowed[0]!;
}
