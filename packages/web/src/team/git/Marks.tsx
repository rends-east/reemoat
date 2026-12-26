import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from "lucide-react";
import type { ReactNode } from "react";
import { Icon, LINK } from "../../ui/bits";
import { webUrl } from "./model";
import type { PullPair, PullState } from "./types";

const STATE: Record<PullState, { icon: typeof GitPullRequest; tone: string; name: string }> = {
  open: { icon: GitPullRequest, tone: "text-brand", name: "Open" },
  draft: { icon: GitPullRequestDraft, tone: "text-muted", name: "Draft" },
  closed: { icon: GitPullRequestClosed, tone: "text-danger", name: "Closed" },
  merged: { icon: GitMerge, tone: "text-muted", name: "Merged" },
};

export function PullMark({ state, size = 14 }: { state: PullState; size?: number }): ReactNode {
  const look = STATE[state] ?? STATE.open;
  return (
    <span className={`inline-flex shrink-0 ${look.tone}`} title={look.name}>
      <Icon as={look.icon} size={size} />
      <span className="sr-only">{look.name}</span>
    </span>
  );
}

/** Opens outside; an address that is not http or https is drawn as words. */
export function Outside({ url, className = "", children }: { url: string; className?: string; children: ReactNode }): ReactNode {
  const href = webUrl(url);
  return href === null ? (
    <span className={className}>{children}</span>
  ) : (
    <a href={href} target="_blank" rel="noreferrer" className={`tap ${LINK} ${className}`}>
      {children}
    </a>
  );
}

const ON_CARD = 3;

export function CardPulls({ pulls }: { pulls: readonly PullPair[] }): ReactNode {
  return (
    <ul aria-label="Pull requests" className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
      {pulls.slice(0, ON_CARD).map((pull) => (
        <li key={pull.id} title={pull.title} className="inline-flex items-center gap-1 text-2xs text-muted tabular-nums">
          <PullMark state={pull.state} size={11} />#{pull.number}
        </li>
      ))}
      {pulls.length > ON_CARD && <li className="text-2xs text-faint">+{pulls.length - ON_CARD}</li>}
    </ul>
  );
}
