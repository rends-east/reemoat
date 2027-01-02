import { Empty, Confirm, FormGroup, FormRow, Text } from "@reemoat/ui";
import { ChevronLeft, ChevronRight, ArrowLeft, RotateCw } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Icon, IconButton, Skeleton } from "../../ui/bits";
import { useApp } from "../context";
import { day, PageBody } from "../parts";
import { Section } from "../people/TeamPage";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Trail } from "../shell/Trail";
import { AppForm } from "./AppForm";
import { isStaff, useAct, useAppsHeld } from "./hooks";
import type { Account, AccountScope } from "./types";
import { useSignIn } from "./useSignIn";
import { accountsOf, REMOVAL, STATE_WORDS } from "./words";

const all = (): void => go(href.apps);
const back = <IconButton icon={ChevronLeft} label="All apps" size="nav" onClick={all} />;

export function NewAppPage(): ReactNode {
  const { state } = useApp();
  return (
    <>
      <PageHeader title="New app" back={back} />
      <PageBody blocks>
        {isStaff(state.workspace?.role) ? <AppForm app={null} onSaved={(saved) => go(href.app(saved.id))} /> : <Empty page>Only the workspace's owner and admins add apps</Empty>}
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
  const { signIn, asks } = useSignIn(store.client.apps, w);
  const [armed, setArmed] = useState(false);
  const [saved, setSaved] = useState(false);
  const app = held?.apps.find((one) => one.id === id);
  const accounts = accountsOf(held?.accounts ?? [], id, state.me?.id);

  const status = (account: Account): string => `${STATE_WORDS[account.state]}${account.state === "active" ? ` since ${day(account.connectedAt)}` : ""}`;
  const row = (label: string, account: Account | undefined, scope: AccountScope, opens: boolean, may: boolean): ReactNode => (
    <FormRow
      label={
        account !== undefined && opens ? (
          <a href={href.appAccount(id, account.id)} aria-label={`Open ${label.toLowerCase()}`} className="tap block min-w-0 after:absolute after:inset-0">
            <span className="block">{label}</span>
            <span className={`block text-xs ${account.state === "expired" ? "text-danger" : "text-muted"}`}>{status(account)}</span>
          </a>
        ) : (
          <span className="block min-w-0">
            <span className="block">{label}</span>
            <span className="block text-xs text-muted">{account === undefined ? "Not connected" : status(account)}</span>
          </span>
        )
      }
    >
      {may && account?.state !== "active" && (
        <span className="relative z-10 shrink-0">
          <Button size="sm" tone="plain" disabled={busy} onClick={() => void act(() => signIn(id, scope))}>
            {account === undefined ? "Connect" : "Sign in again"}
          </Button>
        </span>
      )}
      {account !== undefined && opens && <Text tone="faint"><Icon as={ChevronRight} size={16} /></Text>}
    </FormRow>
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
      <PageBody blocks>
        {asks}
        {held === null ? (
          failed === null ? <Skeleton rows={4} /> : <Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => void load(), fill: true }}>{failed}</Empty>
        ) : app === undefined ? (
          <Empty page act={{ icon: ArrowLeft, label: "Go to apps", onPress: () => go(href.page("team", "apps")), fill: true }}>There is no such app. It may have been deleted</Empty>
        ) : (
          <>
            {app.url != null && <p className="mb-3 font-mono text-xs wrap-anywhere text-muted">{app.url}</p>}
            {saved && <p role="status" className="mb-2 text-sm">Saved.</p>}
            {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
            <FormGroup>
              {row("My account", accounts.mine, "personal", true, true)}
              {row("The team's account", accounts.team, "team", staff, staff)}
            </FormGroup>
            {staff && (
              <>
                <Section title="Settings">
                  <div data-rows-first="">
                    <AppForm key={`${app.id}/${app.content}/${app.name}`} app={app} onSaved={() => (setSaved(true), void load())} onDelete={() => setArmed(true)} />
                  </div>
                </Section>
                {armed && (
                  <Confirm
                    title={`Delete ${app.name}?`}
                    confirm="Delete"
                    danger
                    onClose={() => setArmed(false)}
                    onConfirm={() => void act(() => store.client.apps.remove(w, id)).then((done) => done && all())}
                  >
                    <Text as="p">{REMOVAL} This cannot be undone.</Text>
                  </Confirm>
                )}
              </>
            )}
          </>
        )}
      </PageBody>
    </>
  );
}
