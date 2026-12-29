/** The parts of the text that only the app's state can draw. */
import { IconButton } from "@reemoat/ui";
import { ListPlus } from "lucide-react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../context";
import { Attached } from "../docs/Rendered";
import { LinkedChip } from "../LinkedChip";
import { linkedOf } from "../linked";
import { href, parseRoute } from "../route";
import type { Portal } from "./views";

const MENTION = /^mention:\/\/(agent|squad|member|all|skill)\/([\w-]+)$/;

/** A link to something of the workspace with what it is now; one that is gone or unseen keeps its written words. */
function Mention({ url, label }: { url: string; label: string }): ReactNode {
  const { state } = useApp();
  const linked = linkedOf(url, `${window.location.origin}${window.location.pathname}${window.location.search}`, parseRoute(window.location.hash).slug);
  // A bare address says the thing's own name, which for a task is asked by its key.
  const named = linked?.type === "task" && label === url ? (state.tasks.find((one) => one.id === linked.id)?.key ?? label) : label;
  if (linked !== null) return <LinkedChip {...linked}>{named}</LinkedChip>;
  const [, kind, id] = MENTION.exec(url) ?? [];
  const found =
    kind === "agent"
      ? state.agents.find((one) => one.id === id)?.name
      : kind === "squad"
        ? state.squads.find((one) => one.id === id)?.name
        : kind === "member"
          ? state.members.find((one) => one.userId === id)?.name
          : undefined;
  if (kind === "all") return <span data-mention-kind="all">{label}</span>;
  if (found === undefined || found === null || found === "") return <span data-mention-kind={kind}>{label}</span>;
  return (
    <a data-mention-kind={kind} href={kind === "agent" ? href.agent(id!) : kind === "squad" ? href.squad(id!) : href.person(id!)}>
      @{found}
    </a>
  );
}

export function Chips({ portals, onItem }: { portals: readonly Portal[]; onItem: ((portal: Portal) => void) | undefined }): ReactNode {
  return portals.map((one) => {
    if (one.kind === "mention") return createPortal(<Mention url={one.node.attrs["href"] as string} label={one.node.attrs["label"] as string} />, one.dom, one.key);
    if (one.kind === "file") {
      const id = /^attachment:\/\/([\w-]+)$/.exec(one.node.attrs["href"] as string)?.[1];
      return createPortal(id === undefined ? <span>{one.node.attrs["name"] as string}</span> : <Attached id={id} name={one.node.attrs["name"] as string} />, one.dom, one.key);
    }
    const open = one.node.attrs["checked"] === false && onItem !== undefined && !one.node.firstChild!.content.content.some((child) => child.type.name === "mention" && /^mention:\/\/task\//.test(child.attrs["href"] as string));
    return createPortal(open ? <IconButton icon={ListPlus} label="Create a task from this item" title="Create a task from this item" size="sm" onClick={() => onItem(one)} /> : null, one.dom, one.key);
  });
}
