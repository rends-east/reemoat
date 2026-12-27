import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from "lucide-react";
import type { ReactNode } from "react";
import { Icon, LINK } from "../../ui/bits";
import { buttonClasses, Text, type TextTone } from "@reemoat/ui";
import { blockTitle, isMergeRequest, pullNoun, pullNumber, webUrl } from "./model";
import type { PullPair, PullState } from "./types";

const STATE: Record<PullState, { icon: typeof GitPullRequest; tone: TextTone; name: string }> = {
  open: { icon: GitPullRequest, tone: "fg", name: "Open" },
  draft: { icon: GitPullRequestDraft, tone: "muted", name: "Draft" },
  closed: { icon: GitPullRequestClosed, tone: "danger", name: "Closed" },
  merged: { icon: GitMerge, tone: "muted", name: "Merged" },
};

export function PullMark({ state, size = 14, merge = false }: { state: PullState; size?: number; merge?: boolean }): ReactNode {
  const look = STATE[state] ?? STATE.open;
  const name = `${look.name} ${pullNoun(merge)}`;
  return (
    <span className="inline-flex shrink-0" title={name}>
      <Text tone={look.tone}><Icon as={look.icon} size={size} /></Text>
      <span className="sr-only">{name}</span>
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

/** In the same tab, and pressed by the person: GitHub sends them back to the set-up page. */
export function GoOutside({ url, children }: { url: string; children: ReactNode }): ReactNode {
  const href = webUrl(url);
  if (href === null) return null;
  return (
    <a href={href} className={buttonClasses("secondary", "md")}>
      {children}
    </a>
  );
}

const ON_CARD = 3;

export function CardPulls({ pulls }: { pulls: readonly PullPair[] }): ReactNode {
  return (
    <ul aria-label={blockTitle(pulls)} className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
      {pulls.slice(0, ON_CARD).map((pull) => (
        <li key={pull.id} title={pull.title} className="inline-flex items-center gap-1 text-2xs text-muted tabular-nums">
          <PullMark state={pull.state} size={11} merge={isMergeRequest(pull)} />
          {pullNumber(isMergeRequest(pull), pull.number)}
        </li>
      ))}
      {pulls.length > ON_CARD && <li className="text-2xs text-faint">+{pulls.length - ON_CARD}</li>}
    </ul>
  );
}
