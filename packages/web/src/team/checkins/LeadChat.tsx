import { X } from "lucide-react";
import type { ReactNode } from "react";
import { IconButton, LINK } from "../../ui/bits";
import { href } from "../route";

/** Offered once, when choosing an agent as lead has made a chat with it. */
export function LeadChat({ chatId, project, onClose }: { chatId: string; project: string; onClose: () => void }): ReactNode {
  return (
    <div role="status" className="my-3 flex flex-wrap items-center gap-2 rounded-md bg-raised py-1 pr-1 pl-3">
      <span className="min-w-0 flex-1 basis-48 text-xs wrap-anywhere">The lead of {project} has started a chat with you.</span>
      <a href={href.chat(chatId)} className={`tap text-xs ${LINK}`}>Open the chat</a>
      <IconButton icon={X} label="Dismiss" size="sm" onClick={onClose} />
    </div>
  );
}
