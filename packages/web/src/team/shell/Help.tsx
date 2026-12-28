import { Inline, Kbd, ListRow, Text } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { FIELD, LINK } from "../../ui/bits";
import { Modal } from "../parts";
import { href, useRoute, type Route } from "../route";
import { SettingsCard, SettingsGroup } from "../settings/kit";
import { capsOf, SHORTCUTS, wordsOfKeys } from "../shortcuts";

/** The group of keys that works on this page. */
function groupHere({ section, page }: Route): string | null {
  if (section !== "work") return null;
  if (page === "task") return "In a task";
  if (page === "inbox") return "In the inbox";
  return ["", "mine", "views", "of"].includes(page) ? "Boards and lists" : null;
}

/** A cap for each key, and "then" between two steps. */
function Caps({ keys }: { keys: string }): ReactNode {
  return (
    <span role="group" aria-label={wordsOfKeys(keys)}>
      <Inline gap="2xs">
        {capsOf(keys).flatMap((caps, step) => [
          ...(step === 0 ? [] : [<Text key="then" role="caption" tone="faint">then</Text>]),
          ...caps.map((cap) => <Kbd key={`${step}${cap}`}>{cap}</Kbd>),
        ])}
      </Inline>
    </span>
  );
}

export function ShortcutList({ query, first = null }: { query: string; first?: string | null }): ReactNode {
  const needle = query.trim().toLowerCase();
  const spoken = (keys: string): string => keys.replace("mod+", "ctrl cmd ").replace(/\+/g, " ");
  const groups = [...SHORTCUTS]
    .sort(([a], [b]) => Number(b === first) - Number(a === first))
    .map(([group, keys]) => [group, keys.filter(([label, words, held]) => `${words} ${label} ${spoken(held)}`.toLowerCase().includes(needle))] as const)
    .filter(([, keys]) => keys.length > 0);
  if (groups.length === 0) return <p className="py-4 text-center text-sm text-muted">No matching shortcut actions.</p>;
  return groups.map(([group, keys]) => (
    <SettingsGroup key={group} title={group} {...(group === first && { action: <span className="text-2xs text-faint">current page</span> })}>
      <SettingsCard>
        {keys.map(([, words, held]) => (
          <ListRow key={words} title={words}>
            <Caps keys={held} />
          </ListRow>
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
