import { Confirm, IconButton, Text, type MenuItem } from "@reemoat/ui";
import { Archive, Bot, Copy, Download, ExternalLink, Plus, Upload } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { useApp } from "../context";
import { copy } from "../parts";
import { rightsOf } from "../roles";
import { go, href, shareable } from "../route";
import { useNewTab } from "../views/newTab";
import { ExportDialog } from "./Export";
import type { Squad } from "./types";
import { archiveWords } from "./words";

export const newSquad = (): void => go(href.page("team", "squads/new"));
export const importSquad = (): void => go(href.page("team", "squads/import"));

export const NEW_SQUAD_ITEMS: MenuItem[] = [
  { kind: "act", label: "New squad", icon: Plus, onPick: newSquad },
  { kind: "act", label: "Import squad", icon: Upload, onPick: importSquad },
];

export const newTeamItems = (newAgent: () => void): MenuItem[] => [{ kind: "act", label: "New agent", icon: Bot, onPick: newAgent }, ...NEW_SQUAD_ITEMS];

export function NewSquadButton({ label = "Add a squad" }: { label?: string }): ReactNode {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <IconButton ref={button} icon={Plus} label={label} size="compact" expanded={open} haspopup="menu" onClick={() => setOpen(!open)} />
      {open && <ActionMenu anchor={button} label={label} items={NEW_SQUAD_ITEMS} onClose={() => setOpen(false)} />}
    </>
  );
}

export function useSquadActions(onGone?: () => void): { items: (squad: Squad, at?: "row" | "page") => MenuItem[]; dialogs: ReactNode } {
  const { store, state } = useApp();
  const tab = useNewTab();
  const [archiving, setArchiving] = useState<Squad | null>(null);
  const [exporting, setExporting] = useState<Squad | null>(null);
  const writes = rightsOf(state.workspace?.role).write;
  const leader = (squad: Squad): string => state.agents.find((one) => one.id === squad.leaderId)?.name ?? "the leader";

  const items = (squad: Squad, at: "row" | "page" = "row"): MenuItem[] => {
    const live = squad.archivedAt === null;
    return [
      ...(at === "row" ? [{ kind: "act", label: "Open in new tab", icon: ExternalLink, onPick: () => tab.open(shareable(href.squad(squad.id))) } as const] : []),
      ...(at === "page" ? [{ kind: "act", label: "Copy link", icon: Copy, onPick: () => copy(shareable(href.squad(squad.id)), "Link") } as const] : []),
      ...(writes && live ? [{ kind: "act", label: "Export", icon: Download, onPick: () => setExporting(squad) } as const] : []),
      ...(at === "page" && live && squad.may.change ? [{ kind: "act", label: "Create agent", icon: Bot, onPick: () => go(href.newAgent({ squad: squad.id })) } as const] : []),
      ...(live && squad.may.change ? [{ kind: "line" } as const, { kind: "act", label: "Archive…", icon: Archive, danger: true, onPick: () => setArchiving(squad) } as const] : []),
    ];
  };

  const dialogs = (
    <>
      {tab.link}
      {exporting !== null && <ExportDialog squad={exporting} onClose={() => setExporting(null)} />}
      {archiving !== null && (
        <Confirm
          title={`Archive ${archiving.name}?`}
          confirm="Archive"
          danger
          onClose={() => setArchiving(null)}
          onConfirm={() => {
            const squad = archiving;
            setArchiving(null);
            void store.act((w) => store.client.squads.archive(w, squad.id)).then(async (done) => {
              if (!done) return;
              await store.loadSquads();
              onGone?.();
            });
          }}
        >
          {archiveWords(leader(archiving)).map((line) => (
            <Text key={line} as="p">{line}</Text>
          ))}
        </Confirm>
      )}
    </>
  );
  return { items, dialogs };
}
