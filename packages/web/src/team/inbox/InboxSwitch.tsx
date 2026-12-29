import { Archive, CheckCheck, Clock, Inbox, ListFilter, SlidersHorizontal } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Choices, Grow, IconButton, Inline, MoreMenu, type ChoiceItem, type MenuItem } from "@reemoat/ui";
import { useApp } from "../context";
import { go, href } from "../route";
import { useDisplay } from "./display";
import { DisplayCard } from "./DisplayCard";
import { useInboxFilter } from "./useInboxFilter";
import { BOX_WORD, moreRows, type Box } from "./words";

/** The three boxes at the left, always: the word with its unread count, then the two icons. */
export function InboxChoices({ box, onBox }: { box: Box; onBox: (next: Box) => void }): ReactNode {
  const { state } = useApp();
  const unread = state.inbox?.filter((row) => row.unread).length ?? 0;
  const { count } = useDisplay(state.workspace?.id);
  const items: ChoiceItem<Box>[] = [
    { value: "inbox", label: BOX_WORD.inbox, icon: Inbox, name: unread > 0 ? `${BOX_WORD.inbox}, ${unread} unread` : BOX_WORD.inbox, figure: count ? unread : 0 },
    { value: "snoozed", label: BOX_WORD.snoozed, icon: Clock },
    { value: "archive", label: BOX_WORD.archive, icon: Archive },
  ];
  return <Choices label="Inbox boxes" items={items} value={box} onChange={onBox} />;
}

/** The funnel while a filter is on, then the "…" of the inbox, in every box on every page; what cannot be done now is off. */
export function InboxMore({ box, onPage }: { box: Box; onPage: boolean }): ReactNode {
  const { store, state } = useApp();
  const filtering = useInboxFilter();
  const button = useRef<HTMLSpanElement | null>(null);
  const funnel = useRef<HTMLButtonElement | null>(null);
  const [display, setDisplay] = useState(false);
  const boxed = (): MenuItem[] =>
    moreRows({
      onPage,
      box,
      loaded: state.inbox !== null,
      anyUnread: state.inbox?.some((row) => row.unread) === true,
      anyRead: state.inbox?.some((row) => !row.unread) === true,
      none: (state.inbox?.length ?? 0) === 0,
    }).map((row): MenuItem => {
      if (row.kind === "line") return row;
      const run = { open: () => go(href.page("work", "inbox")), "read-all": () => void store.box.all("read-all"), "archive-read": () => void store.box.all("archive-read"), "archive-completed": () => void store.box.all("archive-completed"), "archive-all": () => void store.box.all("archive-all") }[row.id];
      const icon = row.id === "open" ? Inbox : row.id === "read-all" ? CheckCheck : Archive;
      return { kind: "act", label: row.label, icon, disabled: row.disabled, onPick: run };
    });
  const items = (): MenuItem[] => [
    ...boxed(),
    { kind: "line" },
    { kind: "act", label: "Filter", icon: ListFilter, onPick: () => filtering.open(button) },
    { kind: "act", label: "Display", icon: SlidersHorizontal, onPick: () => setDisplay(true) },
  ];
  return (
    <>
      {filtering.count > 0 && <IconButton ref={funnel} icon={ListFilter} label="Filter" active expanded={filtering.expanded} haspopup="menu" onClick={() => filtering.open(funnel)} />}
      <span ref={button} className="flex">
        <MoreMenu label="Inbox actions" items={items} />
      </span>
      {display && <DisplayCard anchor={button} onClose={() => setDisplay(false)} />}
      {filtering.menu}
    </>
  );
}

/** The panel's row: the choices at the left, the "…" at the right end. */
export function InboxSwitch({ box, onBox, onPage }: { box: Box; onBox: (next: Box) => void; onPage: boolean }): ReactNode {
  return (
    <Inline gap="2xs" controls="sm">
      <InboxChoices box={box} onBox={onBox} />
      <Grow />
      <InboxMore box={box} onPage={onPage} />
    </Inline>
  );
}
