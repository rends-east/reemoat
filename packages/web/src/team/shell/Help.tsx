import { Blocks, Inline, Kbd, KeyCells, KeyHeads, ListRow, Stack, Text } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { FIELD, LINK } from "../../ui/bits";
import { Modal } from "../parts";
import { href, useRoute, type Route } from "../route";
import { SettingsCard, SettingsGroup } from "../settings/kit";
import { apple, capsOf, SHORTCUTS, wordsOfKeys } from "../shortcuts";

function groupHere({ section, page }: Route): string | null {
  if (section !== "work") return null;
  if (page === "task") return "In a task";
  if (page === "inbox") return "In the inbox";
  return ["", "mine", "views", "of"].includes(page) ? "Boards and lists" : null;
}

const SYSTEMS = [
  { mac: true, name: "Mac" },
  { mac: false, name: "Windows" },
] as const;

function Caps({ keys, mac }: { keys: string; mac: boolean }): ReactNode {
  return (
    <Inline gap="2xs">
      {capsOf(keys, mac).flatMap((caps, step) => [
        ...(step === 0 ? [] : [<Text key="then" role="caption" tone="faint">then</Text>]),
        ...caps.map((cap) => <Kbd key={`${step}${cap}`}>{cap}</Kbd>),
      ])}
    </Inline>
  );
}

export function ShortcutList({ query, first = null, narrow = "stack" }: { query: string; first?: string | null; narrow?: "stack" | "own" }): ReactNode {
  const needle = query.trim().toLowerCase();
  const spoken = (keys: string): string => keys.replace("mod+", "ctrl cmd ").replace(/\+/g, " ");
  const groups = [...SHORTCUTS]
    .sort(([a], [b]) => Number(b === first) - Number(a === first))
    .map(([group, keys]) => [group, keys.filter(([, words, held]) => `${words} ${wordsOfKeys(held, true)} ${wordsOfKeys(held, false)} ${spoken(held)}`.toLowerCase().includes(needle))] as const)
    .filter(([, keys]) => keys.length > 0);
  if (groups.length === 0) return <p className="py-4 text-center text-sm text-muted">No matching shortcut actions.</p>;
  const own = apple();
  const at = SYSTEMS.findIndex((one) => one.mac === own);
  const only = narrow === "own" ? { only: at } : {};
  const sections = groups.map(([group, keys]) => (
    <SettingsGroup key={group} title={group} {...(group === first && { action: <span className="text-2xs text-faint">current page</span> })}>
      <SettingsCard>
        {keys.map(([, words, held]) => (
          <ListRow key={words} title={words} stacked={narrow === "stack"}>
            <KeyCells {...only} cells={SYSTEMS.map(({ mac, name }) => ({ label: `${name}: ${wordsOfKeys(held, mac)}`, keys: <Caps keys={held} mac={mac} /> }))} />
          </ListRow>
        ))}
      </SettingsCard>
    </SettingsGroup>
  ));
  return (
    <div className="flex min-w-0 flex-col">
      <KeyHeads names={SYSTEMS.map((one) => one.name)} own={at} {...only} />
      {narrow === "own" ? <Stack gap="m">{sections}</Stack> : <Blocks>{sections}</Blocks>}
    </div>
  );
}

export function Help({ onClose }: { onClose: () => void }): ReactNode {
  const route = useRoute();
  const [query, setQuery] = useState("");
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      <input autoFocus type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search actions" placeholder="Search actions..." className={`mb-4 w-full ${FIELD}`} />
      <ShortcutList query={query} first={groupHere(route)} narrow="own" />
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
