import { ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, DangerButton, Empty, Icon, IconButton, Skeleton, TwoStep } from "../../ui/bits";
import { useApp } from "../context";
import { day, PageBody } from "../parts";
import { Section } from "../people/TeamPage";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Trail } from "../shell/Trail";
import { AppForm } from "./AppForm";
import { connect } from "./connect";
import { isStaff, useAct, useAppsHeld } from "./hooks";
import type { Account, AccountScope } from "./types";
import { accountsOf, REMOVAL, STATE_WORDS } from "./words";

const all = (): void => go(href.apps);
const back = <IconButton icon={ChevronLeft} label="All apps" size="nav" onClick={all} />;

export function NewAppPage(): ReactNode {
  const { state } = useApp();
  return (
    <>
      <PageHeader title="New app" back={back} />
      <PageBody>
        {isStaff(state.workspace?.role) ? <AppForm app={null} onSaved={(saved) => go(href.app(saved.id))} onCancel={all} /> : <Empty>Only the workspace's owner and admins add apps.</Empty>}
      </PageBody>
    </>
  );
}

export function AppPage({ id }: { id: string }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const staff = isStaff(state.workspace?.role);
  const { held, failed, load } = useAppsHeld();
  const { busy, error, act } = useAct();
  const [armed, setArmed] = useState(false);
  const [saved, setSaved] = useState(false);
  const app = held?.apps.find((one) => one.id === id);
  const accounts = accountsOf(held?.accounts ?? [], id, state.me?.id);

  const row = (label: string, account: Account | undefined, scope: AccountScope, opens: boolean, may: boolean, connectWords: string): ReactNode => (
    <li className="flex flex-wrap items-center gap-2 px-3 py-2">
      <span className="min-w-0 flex-1 basis-40">
        <span className="block text-sm font-medium">{label}</span>
        <span className={`block text-xs ${account?.state === "expired" ? "text-danger" : "text-muted"}`}>
          {account === undefined ? "Not connected" : `${STATE_WORDS[account.state]}${account.state === "active" ? ` since ${day(account.connectedAt)}` : ""}`}
        </span>
      </span>
      {may && account?.state !== "active" && (
        <Button size="sm" tone="primary" disabled={busy} onClick={() => void act(() => connect(store.client.apps, w, id, scope))}>
          {account === undefined ? connectWords : "Sign in again"}
        </Button>
      )}
      {account !== undefined && opens && (
        <a href={href.appAccount(id, account.id)} aria-label={`Open ${label.toLowerCase()}`} className="tap flex min-h-9 items-center gap-1 text-xs underline underline-offset-2">
          Details
          <Icon as={ChevronRight} size={13} />
        </a>
      )}
    </li>
  );

  return (
    <>
      <PageHeader
        title={
          <Trail parent="Apps" to={href.apps}>
            <span className="truncate">{app?.name ?? "App"}</span>
          </Trail>
        }
        back={back}
      />
      <PageBody>
        {held === null ? (
          failed === null ? <Skeleton rows={4} /> : <Empty failed action={<Button size="sm" onClick={() => void load()}>Retry</Button>}>{failed}</Empty>
        ) : app === undefined ? (
          <Empty>There is no such app. It may have been deleted.</Empty>
        ) : (
          <>
            {app.url != null && <p className="mb-3 font-mono text-xs wrap-anywhere text-muted">{app.url}</p>}
            {saved && <p role="status" className="mb-2 text-sm">Saved.</p>}
            {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
            <ul className="mt-3 divide-y divide-edge rounded-lg border border-edge">
              {row("My account", accounts.mine, "personal", true, true, "Connect my account")}
              {row("The team's account", accounts.team, "team", staff, staff, "Connect for the team")}
            </ul>
            {staff && (
              <>
                <Section title="Settings">
                  <AppForm key={`${app.id}/${app.content}/${app.name}`} app={app} onSaved={() => (setSaved(true), void load())} />
                </Section>
                <Section title="Delete">
                  <p className="mb-2 text-xs text-muted">{REMOVAL}</p>
                  <TwoStep
                    armed={armed}
                    onArm={setArmed}
                    question={`Delete ${app.name}? This cannot be undone.`}
                    act={{ label: "Delete", danger: true, icon: Trash2 }}
                    onAct={async () => {
                      if (await act(() => store.client.apps.remove(w, id))) all();
                    }}
                    rest={<DangerButton icon={Trash2} size="sm" onClick={() => setArmed(true)}>Delete the app</DangerButton>}
                  />
                </Section>
              </>
            )}
          </>
        )}
      </PageBody>
    </>
  );
}
