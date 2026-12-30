import {
  Bell, FolderGit2, Gauge, Keyboard, MessagesSquare, Palette, Plug, Server, ServerCog, Settings, SlidersHorizontal, Tags, User, UserCog, Users, Workflow, Zap, type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { PanelDetail, PanelNote, PanelRow, PanelSearch, PanelSection } from "@reemoat/ui";
import { useApp } from "../context";
import { go, href, useRoute } from "../route";
import { marked } from "../ties";
import { slugOf } from "./address";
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

export function Lit({ text, query }: { text: string; query: string }): ReactNode {
  return marked(text, query).map((part, index) => (part.hit ? <mark key={index} className="rounded-sm bg-raised font-semibold text-fg">{part.text}</mark> : part.text));
}

export const settingHref = (hit: Pick<Hit, "section" | "setting" | "tab">): string => href.setting(hit.section, hit.tab, hit.setting === null ? undefined : slugOf(hit.setting));

export function openSetting(hit: Pick<Hit, "section" | "setting" | "tab">): void {
  const to = settingHref(hit);
  // The same address changes nothing, so the row is shown again by hand.
  if (window.location.hash === to && hit.setting !== null) reveal(hit.section, slugOf(hit.setting));
  else go(to);
}

/** The words searched for, kept until × or Escape: the menu is drawn anew in a drawer and on a phone. */
let kept = "";

/** The menu of the settings: a search over every setting, else the sections by group. */
export function SettingsMenu(): ReactNode {
  const { state } = useApp();
  const route = useRoute();
  const viewer = useViewer();
  const [query, setTyped] = useState(kept);
  const setQuery = (next: string): void => setTyped((kept = next));
  const [cursor, setCursor] = useState(0);
  const allowed = sectionsFor(viewer);
  const workspace = state.workspace;
  const hits = searchSettings(query, viewer, workspace?.name ?? "Workspace");
  const at = Math.min(cursor, Math.max(0, hits.length - 1));
  const choose = (hit: Hit | undefined): void => {
    if (hit !== undefined) openSetting(hit);
  };
  return (
    <>
      <PanelSearch
        value={query}
        label="Search settings"
        placeholder="Search settings"
        controls="settings-found"
        clearLabel="Clear search"
        onChange={(next) => {
          setQuery(next);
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
      />
      {query.trim() !== "" ? (
        <PanelSection label="Found">
          <div
            id="settings-found"
            className="contents"
            onClick={(event) => {
              const to = (event.target as Element).closest("a")?.getAttribute("href");
              const hit = hits.find((one) => settingHref(one) === to);
              if (hit?.setting != null && window.location.hash === to) reveal(hit.section, slugOf(hit.setting));
            }}
          >
            <PanelNote>{hits.length === 0 ? "No matching settings" : hits.length === 1 ? "1 result" : `${hits.length} results`}</PanelNote>
            {hits.map((hit, index) => (
              <PanelRow
                key={`${hit.section}/${hit.setting ?? ""}`}
                to={settingHref(hit)}
                active={index === at}
                label={<Lit text={hit.title} query={query.trim()} />}
                detail={
                  <>
                    {hit.note !== "" && <PanelDetail><Lit text={hit.note} query={query.trim()} /></PanelDetail>}
                    <PanelDetail tone="faint">{hit.path}</PanelDetail>
                  </>
                }
              />
            ))}
          </div>
        </PanelSection>
      ) : (
        <nav aria-label="Settings" className="contents">
          {GROUPS.map((group) => {
            const own = allowed.filter((one) => one.group === group);
            if (own.length === 0) return null;
            return (
              <PanelSection key={group} title={group === "workspace" && workspace !== null ? workspace.name : GROUP_NAME[group]}>
                {own.map((section) => (
                  <PanelRow
                    key={section.id}
                    icon={SECTION_ICON[section.id]}
                    to={href.setting(section.id)}
                    active={route.page === section.id}
                    note={lockedFor(section, viewer.role) ? <LockMark /> : undefined}
                    label={section.label}
                  />
                ))}
              </PanelSection>
            );
          })}
        </nav>
      )}
    </>
  );
}
