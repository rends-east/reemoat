import { Archive, ArrowLeft, Copy, MoreHorizontal, Pause, Play, X, Zap } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, DangerButton, Empty, Icon, IconButton, Skeleton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { ActionMenu, type MenuItem } from "../../ui/kit/ActionMenu";
import { QuietPick } from "../../ui/kit/QuietPick";
import { RowActions } from "../../ui/kit/RowActions";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { copy, Modal, PageBody, PersonAvatar } from "../parts";
import { Section } from "../people/TeamPage";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Trail } from "../shell/Trail";
import type { Detail } from "./api";
import { changedFields, draftOf, draftProblem, mergeDraft, patchBody, type Draft, type Lost } from "./form";
import { AREA } from "./Fields";
import { AutopilotFields } from "./AutopilotFields";
import { Deliveries, Firings, FiringSheet } from "./History";
import { onceKey, useAuto } from "./hooks";
import { Triggers } from "./Triggers";
import type { Autopilot, Firing } from "./types";
import { firingReason, pauseWords, STATUS_WORD } from "./words";

const list = (): void => go(href.section("automations"));

export function AutopilotPage({ id }: { id: string }): ReactNode {
  const { store } = useApp();
  const auto = useAuto();
  useEffect(() => void store.automation.open(id), [store, id]);
  const detail = auto.details.get(id);
  if (typeof detail === "object") return <Opened detail={detail} />;
  return (
    <>
      <PageHeader title={<Trail parent="Automation" to={href.section("automations")} />} back={<IconButton icon={ArrowLeft} label="All autopilots" size="bar" onClick={list} />} />
      <PageBody>
        {detail === undefined ? (
          <Skeleton rows={6} />
        ) : detail === "failed" ? (
          <Empty failed action={<Button size="sm" onClick={() => void store.automation.open(id)}>Retry</Button>}>The autopilot did not load.</Empty>
        ) : (
          <Empty action={<Button size="sm" onClick={list}>All autopilots</Button>}>This autopilot does not exist, or you may not see it.</Empty>
        )}
      </PageBody>
    </>
  );
}

function Opened({ detail }: { detail: Detail }): ReactNode {
  const { store, state } = useApp();
  const { autopilot, triggers } = detail;
  const { id } = autopilot;
  const [archiving, setArchiving] = useState(false);
  const [fired, setFired] = useState<Firing | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const more = useRef<HTMLButtonElement | null>(null);
  const writes = autopilot.may.change && autopilot.status !== "archived";

  const then = async (done: boolean): Promise<void> => {
    if (done) await Promise.all([store.automation.open(id), store.automation.load()]);
  };
  const status = (next: "active" | "paused"): void => void store.act((w) => store.client.automation.patch(w, id, { status: next })).then(then);
  const run = async (): Promise<void> => {
    setBusy(true);
    let made: Firing | null = null;
    await store.act(async (w) => {
      made = await store.client.automation.run(w, id, onceKey());
    });
    setBusy(false);
    const firing = made as Firing | null;
    if (firing === null) return;
    if (firing.status === "skipped") toast("error", `Skipped: ${firingReason(firing)}`);
    else toast("ok", "Started");
    store.automation.heard({ seq: 0, kind: "autopilot.firing", data: { autopilotId: id, fireId: firing.id, status: firing.status } });
  };

  const actions: MenuItem[] = [
    ...(autopilot.status === "active" ? [{ kind: "act", label: "Pause", icon: Pause, onPick: () => status("paused") } satisfies MenuItem] : []),
    ...(autopilot.status === "paused" ? [{ kind: "act", label: "Resume", icon: Play, onPick: () => status("active") } satisfies MenuItem] : []),
    { kind: "line" },
    { kind: "act", label: "Archive…", icon: Archive, danger: true, onPick: () => setArchiving(true) },
  ];

  return (
    <>
      <PageHeader
        back={<IconButton icon={ArrowLeft} label="All autopilots" size="bar" onClick={list} />}
        title={
          <Trail parent="Automation" to={href.section("automations")}>
            <span className="truncate">{autopilot.title}</span>
          </Trail>
        }
      >
        <span className="hidden text-2xs whitespace-nowrap text-muted sm:inline">{STATUS_WORD[autopilot.status]}</span>
        {writes && autopilot.status === "active" && (
          <Button size="sm" tone="primary" disabled={busy} onClick={() => void run()}>
            <Icon as={Zap} size={13} />
            Run now
          </Button>
        )}
        {writes && (
          <>
            <IconButton ref={more} icon={MoreHorizontal} label="Autopilot actions" size="nav" expanded={menu} haspopup="menu" onClick={() => setMenu(!menu)} />
            {menu && <ActionMenu anchor={more} label="Autopilot actions" items={actions} onClose={() => setMenu(false)} />}
          </>
        )}
      </PageHeader>
      <PageBody>
        {autopilot.status === "paused" && (
          <div role="status" className="mb-4 flex flex-wrap items-center gap-2 rounded-md bg-raised px-3 py-2">
            <span className="min-w-0 flex-1 basis-48 text-xs">{pauseWords(autopilot.pauseReason)}</span>
            {writes && <Button size="sm" onClick={() => status("active")}>Resume</Button>}
          </div>
        )}
        {autopilot.status === "archived" && <p role="status" className="mb-4 rounded-md bg-raised px-3 py-2 text-xs">Archived. It fires no more; its history stays.</p>}
        {!autopilot.may.change && <p className="mb-3 text-xs text-muted">Only its maker, its helpers, an owner or an admin changes this autopilot.</p>}
        <Settings autopilot={autopilot} writes={writes} />
        <Section title="Triggers">
          <Triggers autopilot={autopilot} triggers={triggers} writes={writes} />
        </Section>
        <Section title="Helpers">
          <Helpers autopilot={autopilot} />
        </Section>
        <Section title="History">
          <Firings autopilotId={id} onOpen={setFired} />
        </Section>
        <Deliveries autopilot={autopilot} triggers={triggers} />
      </PageBody>
      {fired !== null && <FiringSheet key={fired.id} autopilotId={id} firing={fired} onClose={() => setFired(null)} />}
      {archiving && (
        <Modal
          title={`Archive ${autopilot.title}?`}
          onClose={() => setArchiving(false)}
          footer={
            <>
              <Button size="sm" onClick={() => setArchiving(false)}>Cancel</Button>
              <DangerButton size="sm"
                icon={Archive}
                onClick={() => {
                  setArchiving(false);
                  void store.act((w) => store.client.automation.archive(w, id)).then((done) => {
                    if (!done) return;
                    void store.automation.load();
                    list();
                  });
                }}
              >
                Archive
              </DangerButton>
            </>
          }
        >
          <p className="text-sm">It leaves the list and fires no more. {state.workspace?.name} keeps its history, and work already started goes on.</p>
        </Modal>
      )}
    </>
  );
}

interface Editing {
  base: Draft;
  draft: Draft;
  revision: number;
}

function Settings({ autopilot, writes }: { autopilot: Autopilot; writes: boolean }): ReactNode {
  const { store, state } = useApp();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [lost, setLost] = useState<Lost[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saved = draftOf(autopilot);
  const draft = editing?.draft ?? saved;
  const dirty = editing !== null && changedFields(editing.base, editing.draft).length > 0;
  const problem = draftProblem(draft);

  // Back to what was read is no edit, so the server's later words are shown again.
  const change = (next: Draft): void => {
    const held = editing ?? { base: saved, draft: saved, revision: autopilot.revision };
    setEditing(changedFields(held.base, next).length === 0 ? null : { ...held, draft: next });
  };
  const discard = (): void => {
    setEditing(null);
    setError(null);
  };

  const save = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined || editing === null || problem !== null) return;
    setBusy(true);
    setError(null);
    try {
      await store.client.automation.patch(w, autopilot.id, patchBody(editing.base, editing.draft, editing.revision));
      await store.automation.open(autopilot.id);
      setEditing(null);
      setLost(null);
      void store.automation.load();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else if (ApiError.isApiError(cause) && cause.code === "autopilot_update_conflict") {
        try {
          const latest = (await store.client.automation.get(w, autopilot.id)).autopilot;
          const theirs = draftOf(latest);
          const merged = mergeDraft(editing.base, editing.draft, theirs);
          setEditing({ base: theirs, draft: merged.draft, revision: latest.revision });
          setLost(merged.lost);
          void store.automation.open(autopilot.id);
        } catch (failed) {
          setError(errorText(failed));
        }
      } else setError(errorText(cause));
    }
    setBusy(false);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {lost !== null && (
        <section aria-label="Somebody else's change" className="mb-3 rounded-lg border border-danger/50 p-3">
          <p className="text-sm font-semibold">Somebody else changed this autopilot.</p>
          <p className="text-xs text-muted">
            {lost.length === 0 ? "Your changes are still here. Save again to add them to theirs." : "Where you both changed a field it now holds theirs. Carry over what you want of yours."}
          </p>
          {lost.map((one) => (
            <div key={one.name} className="mt-2">
              <p className="text-xs font-semibold">{one.name}</p>
              {one.text !== "" && (
                <>
                  <textarea {...VERBATIM_FIELD} readOnly value={one.text} aria-label={`Your ${one.name.toLowerCase()}, not saved`} className={`max-h-48 font-mono ${AREA}`} />
                  <Button size="sm" onClick={() => copy(one.text, "Your text")}>
                    <Icon as={Copy} size={12} />
                    Copy
                  </Button>
                </>
              )}
            </div>
          ))}
          <Button size="sm" tone="ghost" onClick={() => setLost(null)}>Dismiss</Button>
        </section>
      )}
      <AutopilotFields draft={draft} writes={writes} onChange={change} />
      {error !== null && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
      {writes && dirty && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" type="submit" tone="primary" disabled={problem !== null || busy}>Save</Button>
          <Button size="sm" tone="ghost" onClick={discard}>Discard changes</Button>
          {problem !== null && <span className="text-xs text-danger">{problem}</span>}
        </div>
      )}
    </form>
  );
}

function Helpers({ autopilot }: { autopilot: Autopilot }): ReactNode {
  const { store, state } = useApp();
  const may = autopilot.may.collaborate && autopilot.status !== "archived";
  const name = (id: string): string => {
    const one = state.members.find((member) => member.userId === id);
    return one?.name || one?.email || "Somebody";
  };
  const outside = state.members.filter((one) => one.role !== "guest" && one.userId !== autopilot.createdBy && !autopilot.collaborators.some((other) => other.userId === one.userId));
  const act = (work: (w: string) => Promise<unknown>): void =>
    void store.act(work).then((done) => {
      if (done) void store.automation.open(autopilot.id);
    });
  return (
    <div>
      <p className="text-xs text-muted">Made by {name(autopilot.createdBy)}. Helpers may change it too.</p>
      <ul aria-label="Helpers">
        {autopilot.collaborators.map((one) => (
          <li key={one.userId} className="group/row relative -mx-2 flex min-h-9 items-center gap-2 rounded-md px-2 pr-10 hover:bg-raised focus-within:bg-raised">
            <PersonAvatar name={name(one.userId)} size={20} />
            <span className="min-w-0 flex-1 truncate text-sm">{name(one.userId)}</span>
            {may && (
              <RowActions
                label={`Actions for ${name(one.userId)}`}
                items={[{ kind: "act", label: "Remove as helper", icon: X, danger: true, onPick: () => act((w) => store.client.automation.removeHelper(w, autopilot.id, one.userId)) }]}
              />
            )}
          </li>
        ))}
      </ul>
      {autopilot.collaborators.length === 0 && <p className="py-1 text-xs text-faint">No helpers.</p>}
      {may && outside.length > 0 && (
        <QuietPick
          look="chip"
          label="Add a helper"
          search
          className="mt-1"
          items={outside.map((one) => ({ value: one.userId, label: one.name || (one.email ?? "Somebody") }))}
          value={null}
          onChange={(userId) => act((w) => store.client.automation.addHelper(w, autopilot.id, userId))}
          trigger={<span className="text-xs">Add a helper</span>}
        />
      )}
    </div>
  );
}
