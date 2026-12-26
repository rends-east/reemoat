import { Plug, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Button, Empty, Icon, Skeleton } from "../../ui/bits";
import { useApp } from "../context";
import { Section } from "../people/TeamPage";
import { go, href } from "../route";
import { isStaff, useAppsHeld } from "./hooks";
import { accountsOf, STATE_WORDS } from "./words";

/** The "Apps" part of the Tools page. */
export function AppsPart(): ReactNode {
  const { state } = useApp();
  const staff = isStaff(state.workspace?.role);
  const { held, failed, load } = useAppsHeld();
  const add = (): void => go(href.app("new"));
  return (
    <Section title="Apps">
      <p className="mb-2 text-xs text-muted">A service people sign in to with their own account, or one account for the team, for agents to use.</p>
      {staff && held !== null && held.apps.length > 0 && (
        <Button size="sm" onClick={add}>
          <Icon as={Plus} size={13} />
          New app
        </Button>
      )}
      {held === null ? (
        failed === null ? <Skeleton rows={2} /> : <Empty failed action={<Button onClick={() => void load()}>Retry</Button>}>{failed}</Empty>
      ) : held.apps.length === 0 ? (
        <Empty action={staff ? <Button onClick={add}>New app</Button> : undefined}>No apps yet.</Empty>
      ) : (
        <ul className="mt-2 divide-y divide-edge rounded-lg border border-edge">
          {held.apps.map((app) => {
            const { mine, team } = accountsOf(held.accounts, app.id, state.me?.id);
            return (
              <li key={app.id}>
                <a href={href.app(app.id)} className="tap flex items-start gap-3 px-3 py-2 hover:bg-raised">
                  <Icon as={Plug} size={16} className="mt-0.5 shrink-0 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium wrap-anywhere">{app.name}</span>
                    <span className="block text-xs text-muted">
                      {[mine && `My account: ${STATE_WORDS[mine.state].toLowerCase()}`, team && `Team's: ${STATE_WORDS[team.state].toLowerCase()}`].filter(Boolean).join(" · ") || "Not connected"}
                    </span>
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
