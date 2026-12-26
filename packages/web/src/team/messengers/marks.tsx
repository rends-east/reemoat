import { MessagesSquare } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { channelLabel, deliveryWords } from "./model";
import type { Channel } from "./types";

export function ChannelMark({ channel, short = false }: { channel: Channel; short?: boolean }): ReactNode {
  const label = channelLabel(channel);
  return (
    <span title={`A ${label} chat`} className="inline-flex shrink-0 items-center gap-1 rounded border border-edge px-1 text-2xs font-normal text-muted">
      <Icon as={MessagesSquare} size={11} />
      <span className={short ? "sr-only" : ""}>{label}</span>
    </span>
  );
}

export function Delivery({ delivery, via }: { delivery: "failed" | "unknown"; via: string | undefined }): ReactNode {
  return <p className="mt-1 text-xs text-danger">{deliveryWords(delivery, via)}</p>;
}
