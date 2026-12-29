import type { TeamProcess } from "@reemoat/protocol";
import { ActionMenu, Button, carried, Confirm, Dialog, DialogBody, DialogFoot, DialogHead, Empty, Grip, Grow, IconButton, Inline, Input, List, ListRow, MarkPick, RowActions, Section, Segments, Stack, Swatches, Switch, Text, TextArea, useReorder, type MenuItem } from "@reemoat/ui";
import { Plus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { useApp } from "../context";
import { MarkOf, StatusMark, useStatuses } from "../parts";
import { ProcessesPage } from "../processes/ProcessesPage";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { SubPage } from "./SubPage";
import { builtInWords, CATEGORIES, CATEGORY_NAME, finished, ICON_NAME, inUseWords, isSystem, liveStatuses, STATUS_ICONS, STATUS_REFUSALS, type Category, type Status, type StatusIcon } from "../statuses";
import { LABEL_COLORS, type LabelColor } from "../types";
import { openTasks } from "../views/openWith";

/** What a refused write says, with the refusal itself; a signed-out answer leaves the page instead. */
function useWrite(): (work: (w: string) => Promise<unknown>) => Promise<ApiError | string | null> {
  const { store, state } = useApp();
  return async (work) => {
    const w = state.workspace?.id;
    if (w === undefined) return "No workspace is open.";
    try {
      await work(w);
      await store.loadStatuses();
      return null;
    } catch (cause) {
      if (!ApiError.isApiError(cause)) return errorText(cause);
      if (cause.status === 401) store.signedOut();
      return cause;
    }
  };
}

const refusalWords = (refused: ApiError | string): string => (typeof refused === "string" ? refused : (STATUS_REFUSALS[refused.code] ?? errorText(refused)));

/** Where the pages of a status stand, among the processes'. */
const statusPage = (key: string): string => href.process(`status/${key}`);

export interface StatusFields {
  name: string;
  description: string;
  category: Category;
  color: LabelColor;
  parking: boolean;
  icon: StatusIcon | null;
}

export const blankStatus = (category: Category): StatusFields => ({ name: "", description: "", category, color: "gray", parking: false, icon: null });

/** The fields as a status, to be drawn before it is one. */
const drawn = (value: StatusFields): Status => ({ ...value, key: "", archived: false });

function Named({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <Stack gap="2xs">
      <Text role="caption" tone="muted" weight={500}>{label}</Text>
      {children}
    </Stack>
  );
}

/** The one window for a status, wherever one is made or changed. */
export function StatusWindow({
  title, value, onChange, fixedKind = false, error = null, action, busy = false, disabled, onSubmit, onClose,
}: {
  title: string;
  value: StatusFields;
  onChange: (next: StatusFields) => void;
  fixedKind?: boolean;
  error?: string | null;
  action: string;
  busy?: boolean;
  disabled: boolean;
  onSubmit: () => void;
  onClose: () => void;
}): ReactNode {
  const set = (patch: Partial<StatusFields>): void => onChange({ ...value, ...patch });
  const done = finished(value.category);
  return (
    <Dialog title={title} width="sm" onClose={onClose} onSubmit={() => void (disabled || busy || onSubmit())}>
      <DialogHead />
      <DialogBody>
        <Stack gap="2xs">
          <Inline gap="xs">
            <MarkOf held={drawn(value)} size={24} quiet />
            <Grow>
              <Input large autoFocus label="Name" placeholder="Code review" value={value.name} maxLength={64} invalid={error !== null} onChange={(name) => set({ name })} />
            </Grow>
          </Inline>
          {error !== null && <p role="alert"><Text role="caption" tone="danger">{error}</Text></p>}
        </Stack>
        <Named label="Description">
          <TextArea label="Description" placeholder="What it means for the team" value={value.description} maxLength={256} onChange={(description) => set({ description })} />
        </Named>
        {fixedKind ? (
          <Inline justify="between">
            <Text role="caption" tone="muted" weight={500}>Category</Text>
            <Text>{CATEGORY_NAME[value.category]}</Text>
          </Inline>
        ) : (
          <Named label="Category">
            <Segments fill label="Category" items={CATEGORIES.map((one) => ({ value: one, label: CATEGORY_NAME[one] }))} value={value.category} onChange={(category) => set({ category, ...(finished(category) && { parking: false }) })} />
          </Named>
        )}
        {/* Kept in its place when it does not apply, so that nothing under it moves. */}
        <div className={done ? "invisible" : ""}>
          <Inline justify="between">
            <Text>Starts agents</Text>
            <Switch label="Starts agents" on={!value.parking && !done} disabled={done} onChange={(on) => set({ parking: !on })} />
          </Inline>
        </div>
        <Named label="Colour">
          <Swatches label="Colour" items={LABEL_COLORS.map((one) => ({ value: one, name: one.charAt(0).toUpperCase() + one.slice(1), color: `var(--color-label-${one})` }))} value={value.color} onChange={(color) => set({ color })} />
        </Named>
        <Named label="Shape">
          <MarkPick<StatusIcon | "auto">
            label="Shape"
            items={[
              { value: "auto", name: "Automatic", mark: "Automatic" },
              ...STATUS_ICONS.map((icon) => ({ value: icon, name: ICON_NAME[icon], mark: <MarkOf held={drawn({ ...value, icon })} size={20} quiet /> })),
            ]}
            value={value.icon ?? "auto"}
            onChange={(icon) => set({ icon: icon === "auto" ? null : icon })}
          />
        </Named>
      </DialogBody>
      <DialogFoot>
        <Button size="md" kind="quiet" onClick={onClose}>Cancel</Button>
        <Button size="md" kind="finish" type="submit" busy={busy} disabled={disabled}>{action}</Button>
      </DialogFoot>
    </Dialog>
  );
}

/** A status's address: `new-<kind>` and a key open the settings page with the window on it, `archived` lists the ones put away. */
export function StatusPage({ which }: { which: string }): ReactNode {
  const { state } = useApp();
  const statuses = useStatuses();
  if (which === "archived") return <ArchivedStatuses />;
  const made = /^new-(\w+)$/.exec(which)?.[1];
  const category = CATEGORIES.find((one) => one === made);
  const status = statuses.find((one) => one.key === which && !one.archived && !isSystem(one.key));
  if (!rightsOf(state.workspace?.role).settings || (category === undefined && status === undefined)) return <Missing />;
  return (
    <>
      <ProcessesPage id={null} />
      <Editing key={which} status={status ?? null} category={category ?? status!.category} onClose={() => go(href.processes)} />
    </>
  );
}

function Missing(): ReactNode {
  return (
    <SubPage title="Status" back={href.processes} name="Processes">
      <Empty>This status is not here.</Empty>
    </SubPage>
  );
}

function Editing({ status, category, onClose }: { status: Status | null; category: Category; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const write = useWrite();
  const [fields, setFields] = useState<StatusFields>(
    status === null ? blankStatus(category) : { name: status.name, description: status.description, category, color: status.color, parking: status.parking, icon: status.icon ?? null },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (): Promise<void> => {
    setBusy(true);
    const { category: of, ...rest } = fields;
    const sent = { ...rest, name: rest.name.trim(), description: rest.description.trim(), parking: rest.parking && !finished(of) };
    const refused = await write((w) => (status === null ? store.client.createStatus(w, { ...sent, category: of }) : store.client.patchStatus(w, status.key, sent)));
    setBusy(false);
    if (refused === null) onClose();
    else setError(refusalWords(refused));
  };
  return (
    <StatusWindow
      title={status === null ? "New status" : status.name}
      value={fields}
      onChange={(next) => (setError(null), setFields(next))}
      fixedKind={status !== null}
      error={error}
      action={status === null ? "Add status" : "Save"}
      busy={busy}
      disabled={fields.name.trim() === ""}
      onSubmit={() => void save()}
      onClose={onClose}
    />
  );
}

function ArchivedStatuses(): ReactNode {
  const { store, state } = useApp();
  const write = useWrite();
  const gone = useStatuses().filter((one) => one.archived);
  const [error, setError] = useState<{ key: string; words: string } | null>(null);
  const restore = async (status: Status): Promise<void> => {
    setError(null);
    const refused = await write((w) => store.client.patchStatus(w, status.key, { archived: false }));
    if (refused !== null) setError({ key: status.key, words: refusalWords(refused) });
  };
  return (
    <SubPage title="Archived statuses" back={href.processes} name="Processes">
        {gone.length === 0 ? (
          <Empty>Nothing is archived.</Empty>
        ) : (
          <List label="Archived statuses">
            {gone.map((one) => (
              <ListRow marker={false} key={one.key} lead={<StatusMark status={one.key} />} title={one.name} {...(error?.key === one.key && { note: <Text role="small" tone="danger">{error.words}</Text> })}>
                {rightsOf(state.workspace?.role).settings && <Button size="sm" kind="quiet" onClick={() => void restore(one)}>Restore</Button>}
              </ListRow>
            ))}
          </List>
        )}
    </SubPage>
  );
}

/** "2 processes", and on a press which. */
// The default holds whatever no other process does, so it is not counted.
const usedBy = (processes: readonly TeamProcess[] | null, status: Status): TeamProcess[] =>
  (processes ?? []).filter((one) => !one.isDefault && one.steps.some((step) => step.status === status.key));

function Uses({ status }: { status: Status }): ReactNode {
  const { state } = useApp();
  const anchor = useRef<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const using = usedBy(state.processes, status);
  if (using.length === 0) return null;
  const words = `${using.length} ${using.length === 1 ? "process" : "processes"}`;
  return (
    <span ref={anchor}>
      <Button size="sm" kind="quiet" flush="start" onClick={() => setOpen(!open)}>{words}</Button>
      {open && <ActionMenu anchor={anchor} label={words} items={using.map((one): MenuItem => ({ kind: "act", label: one.name, onPick: () => go(href.process(one.id)) }))} onClose={() => setOpen(false)} />}
    </span>
  );
}

type Refused = { status: Status; count: number; processes: { id: string; name: string }[] };

function Archive({ status, onClose }: { status: Status; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const write = useWrite();
  const [held, setHeld] = useState<Refused | null>(() => {
    const count = state.tasks.filter((one) => one.status === status.key).length;
    const processes = usedBy(state.processes, status).map(({ id, name }) => ({ id, name }));
    return count > 0 || processes.length > 0 ? { status, count, processes } : null;
  });
  const [error, setError] = useState<string | null>(null);
  const archive = async (): Promise<void> => {
    const refused = await write((w) => store.client.deleteStatus(w, status.key));
    if (refused === null) return onClose();
    if (typeof refused !== "string" && (refused.code === "status_in_use" || refused.code === "status_in_process")) {
      const detail = (refused.detail ?? {}) as { count?: number; processes?: { id: string; name: string }[] };
      return setHeld({ status, count: detail.count ?? 0, processes: detail.processes ?? [] });
    }
    setError(refusalWords(refused));
  };
  const links = held?.processes.map((one) => (
    <Text key={one.id} as="p"><a href={href.process(one.id)} onClick={onClose} className="underline underline-offset-2">{one.name}</a> uses it.</Text>
  ));
  const first = held?.processes[0];
  return (
    <Confirm
      title={held === null ? `Archive ${status.name}?` : `${status.name} is in use`}
      confirm={held === null ? "Archive" : held.count > 0 ? "View tasks" : "Open process"}
      onClose={onClose}
      onConfirm={() => {
        if (held === null) return void archive();
        onClose();
        if (held.count > 0) openTasks(store, "status", status.key);
        else if (first !== undefined) go(href.process(first.id));
      }}
    >
      <Stack gap="xs">
        {held === null ? <Text as="p">It is offered no more. History keeps its name.</Text> : held.count > 0 && <Text as="p">{inUseWords(status.name, held.count)}</Text>}
        {links}
        {error !== null && <p role="alert"><Text tone="danger">{error}</Text></p>}
      </Stack>
    </Confirm>
  );
}

export function StatusList({ writes }: { writes: boolean }): ReactNode {
  const { store } = useApp();
  const write = useWrite();
  const all = useStatuses();
  const live = liveStatuses(all);
  const archived = all.length - live.length;
  const [archiving, setArchiving] = useState<Status | null>(null);
  const [editing, setEditing] = useState<{ status: Status | null; category: Category } | null>(null);
  const [error, setError] = useState<{ key: string; words: string } | null>(null);
  const [said, setSaid] = useState("");

  const change = async (status: Status, patch: { position?: number; parking?: boolean }): Promise<boolean> => {
    setError(null);
    const refused = await write((w) => store.client.patchStatus(w, status.key, patch));
    if (refused !== null) setError({ key: status.key, words: refusalWords(refused) });
    return refused === null;
  };

  return (
    <>
      <p role="status" className="sr-only">{said}</p>
      <Stack gap="l">
        {CATEGORIES.map((category, at) => (
          <Kind
            key={category}
            category={category}
            list={live.filter((one) => one.category === category)}
            writes={writes}
            column={at === 0}
            error={error}
            onParking={(status, parking) => void change(status, { parking })}
            onMove={async (status, position) => {
              if (await change(status, { position })) setSaid(`Moved ${status.name} to place ${position + 1}`);
            }}
            onArchive={setArchiving}
            onEdit={(status) => setEditing({ status, category })}
          />
        ))}
        {archived > 0 && (
          <List label="Archived">
            <ListRow title="Archived" href={statusPage("archived")}>
              <Text role="small" tone="muted">{archived}</Text>
            </ListRow>
          </List>
        )}
      </Stack>
      {editing !== null && <Editing status={editing.status} category={editing.category} onClose={() => setEditing(null)} />}
      {archiving !== null && <Archive status={archiving} onClose={() => setArchiving(null)} />}
    </>
  );
}

function Kind({
  category, list, writes, column, error, onParking, onMove, onArchive, onEdit,
}: {
  category: Category;
  list: Status[];
  writes: boolean;
  column: boolean;
  error: { key: string; words: string } | null;
  onParking: (status: Status, parking: boolean) => void;
  onMove: (status: Status, position: number) => Promise<void>;
  onArchive: (status: Status) => void;
  onEdit: (status: Status | null) => void;
}): ReactNode {
  const { state } = useApp();
  const github = state.workspace?.github;
  const merged = github?.enabled === true ? github.mergeStatus : undefined;
  const used = (status: Status): boolean => usedBy(state.processes, status).length > 0;
  const [moved, setMoved] = useState<{ of: string; keys: string[] } | null>(null);
  const held = list.map((one) => one.key);
  // Drawn where it was put until the server's answer says the same or otherwise.
  const keys = moved?.of === held.join() ? moved.keys : held;
  const rows = keys.flatMap((key) => list.find((one) => one.key === key) ?? []);
  const put = (status: Status, to: number): void => {
    if (to < 0 || to >= keys.length) return;
    const next = keys.filter((key) => key !== status.key);
    next.splice(to, 0, status.key);
    setMoved({ of: held.join(), keys: next });
    void onMove(status, to).finally(() => setMoved(null));
  };
  const reorder = useReorder({
    ids: keys,
    enabled: writes,
    grip: true,
    onMove: (next) => {
      const key = carried(keys, next);
      const status = list.find((one) => one.key === key);
      if (status !== undefined && !isSystem(status.key)) put(status, next.indexOf(status.key));
    },
  });
  return (
    <Section
      title={CATEGORY_NAME[category]}
      action={
        <Inline gap="xs">
          {column && <Text role="caption" tone="muted">Starts agents</Text>}
          {writes && <IconButton icon={Plus} label={`Add a status: ${CATEGORY_NAME[category]}`} onClick={() => onEdit(null)} />}
        </Inline>
      }
    >
      <List label={CATEGORY_NAME[category]}>
        {rows.map((status, at) => {
          const own = !isSystem(status.key) && writes;
          const locked = !writes || finished(status.category) || (isSystem(status.key) && status.key !== "backlog");
          const words = isSystem(status.key) ? builtInWords(status) : status.description;
          const uses = used(status);
          const moves = status.key === merged;
          return (
            <div key={status.key} {...reorder.item(status.key)}>
              <ListRow
                lead={
                  <Inline gap="2xs">
                    <Grip {...(own && { label: `Move ${status.name}; arrows move it`, press: reorder.press(status.key), onStep: (by: number) => put(status, at + by) })} />
                    <StatusMark status={status.key} />
                  </Inline>
                }
                title={<span className="block truncate" title={status.name}>{status.name}</span>}
                marker={false}
                {...((uses || moves) && {
                  aside: (
                    <Inline gap="s" wrap>
                      {uses && <Uses status={status} />}
                      {moves && <Button size="sm" kind="quiet" flush="start" href={href.setting("code")}>Set when pull requests merge</Button>}
                    </Inline>
                  ),
                })}
                {...(error?.key === status.key ? { note: <Text role="small" tone="danger">{error.words}</Text> } : words !== "" && { note: <span className="block truncate" title={words}>{words}</span> })}
                menu={
                  own ? (
                    <RowActions
                      label={`Actions for ${status.name}`}
                      items={[
                        { kind: "act", label: "Edit…", onPick: () => onEdit(status) },
                        { kind: "act", label: "Move up", disabled: at === 0, onPick: () => put(status, at - 1) },
                        { kind: "act", label: "Move down", disabled: at === rows.length - 1, onPick: () => put(status, at + 1) },
                        { kind: "line" },
                        { kind: "act", label: "Archive…", danger: true, onPick: () => onArchive(status) },
                      ]}
                    />
                  ) : (
                    <span className="absolute" />
                  )
                }
              >
                <Switch label={`Starts agents in ${status.name}`} on={!status.parking && !finished(status.category)} disabled={locked} onChange={(on) => onParking(status, !on)} />
              </ListRow>
            </div>
          );
        })}
      </List>
    </Section>
  );
}
