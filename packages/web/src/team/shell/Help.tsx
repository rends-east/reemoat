import { useState, type ReactNode } from "react";
import { FIELD, LINK } from "../../ui/bits";
import { Modal } from "../parts";
import { href, useRoute, type Route } from "../route";
import { SettingsCard, SettingsGroup } from "../settings/kit";
import { SHORTCUTS } from "../shortcuts";

/** The group of keys that works on this page. */
function groupHere({ section, page }: Route): string | null {
  if (section !== "work") return null;
  if (page === "task") return "In a task";
  if (page === "inbox") return "In the inbox";
  return ["", "mine", "views", "of"].includes(page) ? "Boards and lists" : null;
}

export function ShortcutList({ query, first = null }: { query: string; first?: string | null }): ReactNode {
  const needle = query.trim().toLowerCase();
  const groups = [...SHORTCUTS]
    .sort(([a], [b]) => Number(b === first) - Number(a === first))
    .map(([group, keys]) => [group, keys.filter(([key, words]) => `${words} ${key}`.toLowerCase().includes(needle))] as const)
    .filter(([, keys]) => keys.length > 0);
  if (groups.length === 0) return <p className="py-4 text-center text-sm text-muted">No matching shortcut actions.</p>;
  return groups.map(([group, keys]) => (
    <SettingsGroup key={group} title={group} {...(group === first && { action: <span className="text-2xs text-faint">current page</span> })}>
      <SettingsCard>
        {keys.map(([key, words]) => (
          <div key={key} className="flex min-h-9 items-center gap-3 px-4 py-1 text-sm">
            <span className="min-w-0 flex-1">{words}</span>
            <kbd className="shrink-0 rounded border border-edge bg-raised px-1.5 text-xs text-muted tabular-nums">{key}</kbd>
          </div>
        ))}
      </SettingsCard>
    </SettingsGroup>
  ));
}

/** Opened by `?` and from the palette. */
export function Help({ onClose }: { onClose: () => void }): ReactNode {
  const route = useRoute();
  const [query, setQuery] = useState("");
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      <input autoFocus type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search actions" placeholder="Search actions..." className={`mb-4 w-full ${FIELD}`} />
      <ShortcutList query={query} first={groupHere(route)} />
      <p className="text-xs text-muted">
        All of them are in{" "}
        <a href={href.setting("shortcuts")} onClick={onClose} className={LINK}>
          Settings › Shortcuts
        </a>
        .
      </p>
    </Modal>
  );
}
