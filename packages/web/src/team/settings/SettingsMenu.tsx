import {
  Bell, FolderGit2, Gauge, Keyboard, MessagesSquare, Palette, Plug, Search, Server, ServerCog, Settings, SlidersHorizontal, Tags, User, UserCog, Users, Workflow, X, Zap, type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { FIELD, Icon, IconButton } from "../../ui/bits";
import { useApp } from "../context";
import { go, href, useRoute } from "../route";
import { Row } from "../shell/SidePanel";
import { WorkspaceMark } from "../shell/WorkspaceMark";
import { marked } from "../ties";
import { LockMark } from "./kit";
import { reveal } from "./reveal";
import { searchSettings, type Hit } from "./searchIndex";
import { GROUP_NAME, lockedFor, sectionsFor, type GroupId, type SectionId, type Viewer } from "./sections";

export const SECTION_ICON: Record<SectionId, LucideIcon> = {
  profile: User, preferences: SlidersHorizontal, appearance: Palette, notifications: Bell, shortcuts: Keyboard, access: Plug,
  general: Settings, members: Users, limits: Gauge, processes: Workflow, labels: Tags, "quick-actions": Zap,
  code: FolderGit2, messaging: MessagesSquare, mcp: Server, people: UserCog, "server-settings": ServerCog,
};

export function useViewer(): Viewer {
  const { state } = useApp();
  // Identity's answer carries more than `Person` names.
  const admin = (state.me as { isAdmin?: boolean } | null)?.isAdmin === true;
  return { role: state.workspace?.role, admin };
}

const GROUPS: readonly GroupId[] = ["personal", "workspace", "tasks", "integrations", "server"];

function Lit({ text, query }: { text: string; query: string }): ReactNode {
  return marked(text, query).map((part, index) => (part.hit ? <mark key={index} className="rounded-sm bg-raised font-semibold text-fg">{part.text}</mark> : part.text));
}

export function openSetting(hit: Pick<Hit, "section" | "setting" | "tab">): void {
  go(href.setting(hit.section, hit.tab));
  if (hit.setting !== null) reveal(hit.section, hit.setting);
}

/** The menu of the settings: a search over every setting, else the sections by group. */
export function SettingsMenu(): ReactNode {
  const { state } = useApp();
  const route = useRoute();
  const viewer = useViewer();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const allowed = sectionsFor(viewer);
  const workspace = state.workspace;
  const hits = searchSettings(query, viewer, workspace?.name ?? "Workspace");
  const at = Math.min(cursor, Math.max(0, hits.length - 1));
  const choose = (hit: Hit | undefined): void => {
    if (hit === undefined) return;
    setQuery("");
    openSetting(hit);
  };
  return (
    <>
      <div className="relative mb-2">
        <Icon as={Search} size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
        <input
          type="search"
          value={query}
          aria-label="Search settings"
          placeholder="Search settings"
          aria-controls="settings-found"
          onChange={(event) => {
            setQuery(event.target.value);
            setCursor(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") setCursor(Math.min(hits.length - 1, at + 1));
            else if (event.key === "ArrowUp") setCursor(Math.max(0, at - 1));
            else if (event.key === "Enter") choose(hits[at]);
            else if (event.key === "Escape" && query !== "") setQuery("");
            else return;
            event.preventDefault();
          }}
          className={`w-full pr-8! pl-8! [&::-webkit-search-cancel-button]:hidden ${FIELD}`}
        />
        {query !== "" && <span className="absolute top-1/2 right-1 -translate-y-1/2"><IconButton icon={X} label="Clear search" size="sm" onClick={() => setQuery("")} /></span>}
      </div>
      {query.trim() !== "" ? (
        <div id="settings-found">
          <p role="status" className="px-2 py-1 text-2xs text-faint">{hits.length === 0 ? "No matching settings" : hits.length === 1 ? "1 result" : `${hits.length} results`}</p>
          <ul>
            {hits.map((hit, index) => (
              <li key={`${hit.section}/${hit.setting ?? ""}`}>
                <button type="button" onClick={() => choose(hit)} aria-current={index === at ? "true" : undefined} className={`tap mb-0.5 w-full rounded-md px-2 py-1.5 text-left ${index === at ? "bg-raised" : "hover:bg-raised/60"}`}>
                  <span className="block text-sm"><Lit text={hit.title} query={query.trim()} /></span>
                  {hit.note !== "" && <span className="block truncate text-xs text-muted"><Lit text={hit.note} query={query.trim()} /></span>}
                  <span className="block truncate text-2xs text-faint">{hit.path}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <nav aria-label="Settings">
          {GROUPS.map((group) => {
            const own = allowed.filter((one) => one.group === group);
            if (own.length === 0) return null;
            return (
              <div key={group} className="border-t border-edge py-2 first:border-t-0 first:pt-0">
                {group === "workspace" && workspace !== null ? (
                  <h3 className="mb-0.5 flex min-h-8 items-center gap-1.5 px-1.5 text-sm font-semibold">
                    <WorkspaceMark workspace={workspace} size="line" />
                    <span className="min-w-0 truncate">{workspace.name}</span>
                  </h3>
                ) : (
                  <h3 className="flex min-h-6 items-center px-2 text-2xs font-semibold text-faint">{GROUP_NAME[group]}</h3>
                )}
                {own.map((section) => (
                  <Row key={section.id} icon={SECTION_ICON[section.id]} to={href.setting(section.id)} active={route.page === section.id} trailing={lockedFor(section, viewer.role) && <LockMark />}>
                    {section.label}
                  </Row>
                ))}
              </div>
            );
          })}
        </nav>
      )}
    </>
  );
}
