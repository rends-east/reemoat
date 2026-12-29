import { ExternalLink, GitBranch, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from "lucide-react";
import type { ReactNode } from "react";
import { Icon, LINK } from "../../ui/bits";
import { ListRow, Text, type TextTone } from "@reemoat/ui";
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
export function Outside({ url, className = "", muted = false, children }: { url: string; className?: string; muted?: boolean; children: ReactNode }): ReactNode {
  const href = webUrl(url);
  return href === null ? (
    <span className={className}>{children}</span>
  ) : (
    <a href={href} target="_blank" rel="noreferrer" className={`tap ${muted ? LINK.replace(/^\S+ /, "") : LINK} ${className}`}>
      {children}
    </a>
  );
}

/** GitHub's own mark, which the icon set has not. */
export const GithubMark = (): ReactNode => (
  <svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

export const HostMark = ({ provider }: { provider: string | null }): ReactNode => (provider === "github" ? <GithubMark /> : <Icon as={GitBranch} size={20} />);

/** A row that is a link out: the whole row is the link, and it opens beside this page. */
export function AwayRow({ url, children }: { url: string; children: ReactNode }): ReactNode {
  return (
    <ListRow marker={false} title={<Outside url={url} className="after:absolute after:inset-0">{children}</Outside>}>
      <Text tone="faint"><Icon as={ExternalLink} size={16} /></Text>
    </ListRow>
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
