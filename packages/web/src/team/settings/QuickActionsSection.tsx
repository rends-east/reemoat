import { Blocks, Button, carried, Confirm, Empty, Foot, FootActs, FormGroup, FormRow, Grip, Input, List, ListRow, QuietPick, RowActions, SearchInput, Text, useReorder, type MenuItem } from "@reemoat/ui";
import { Plus, ArrowLeft, X, Zap } from "lucide-react";
import { formReset } from "../parts";
import { useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import type { QuickAction, QuickBody } from "../chat/model";
import { placeAt, useQuickActions, useRunnerName } from "../chat/quick";
import { chatErrorText } from "../chat/words";
import { useApp } from "../context";
import { DocText } from "../editor/DocText";
import { Runner } from "../processes/HandlerMark";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { dayWords, localDay } from "../ties";
import { SettingsBody } from "./kit";
import { SubPage } from "./SubPage";

const SCOPE = { private: "Just me", public: "Team" } as const;
const page = (id: string): string => href.setting("quick-actions", id);
const times = (n: number): string => `${n} ${n === 1 ? "time" : "times"}`;

export function QuickActions(): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const staff = rightsOf(state.workspace?.role).settings;
  const { actions, error: unread, load } = useQuickActions();
  const [deleting, setDeleting] = useState<QuickAction | null>(null);
  const [query, setQuery] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const [moved, setMoved] = useState<{ of: QuickAction[]; to: QuickAction[] } | null>(null);
  const runner = useRunnerName();
  const all = actions === null ? [] : moved?.of === actions ? moved.to : actions;
  const needle = query.trim().toLowerCase();
  const shown = all.filter((one) => `${one.title} ${one.text}`.toLowerCase().includes(needle));
  const may = (one: QuickAction): boolean => one.visibility === "private" || staff;
  const live = shown.filter((one) => one.status === "active");

  const act = async (work: () => Promise<unknown>): Promise<void> => {
    setFailed(null);
    try {
      await work();
    } catch (cause) {
      setFailed(chatErrorText(cause));
    }
    await load();
  };
  const move = (one: QuickAction, to: number): void => {
    const from = live.indexOf(one);
    if (to < 0 || to >= live.length || to === from) return;
    const next = [...shown];
    next.splice(from, 1);
    next.splice(to, 0, one);
    setMoved({ of: actions!, to: next });
    void act(() => store.client.chat.changeQuick(w, one.id, { position: placeAt(live, from, to) }));
  };
  const ids = live.map((one) => one.id);
  const reorder = useReorder({
    ids,
    enabled: needle === "",
    grip: true,
    onMove: (next) => {
      const id = carried(ids, next);
      const one = live.find((each) => each.id === id);
      if (one !== undefined && may(one)) move(one, next.indexOf(one.id));
    },
  });

  return (
    <SettingsBody title="Quick actions" wide {...(actions?.length !== 0 && { actions: <Button size="sm" kind="primary" icon={Plus} onClick={() => go(page("new"))}>New quick action</Button> })}>
      <Blocks>
        {actions?.length !== 0 && (
          <div className="w-full sm:w-64">
            <SearchInput label="Search quick actions" placeholder="Search quick actions" value={query} onChange={setQuery} />
          </div>
        )}
        {(failed ?? unread) !== null && <p role="alert"><Text role="small" tone="danger">{failed ?? unread}</Text></p>}
        {actions !== null && actions.length === 0 && <Empty page act={{ icon: Zap, label: "Add a quick action", onPress: () => go(page("new")) }}>There are no quick actions yet</Empty>}
        {actions !== null && actions.length > 0 && shown.length === 0 && <Empty page act={{ icon: X, label: "Clear the search", fill: true, onPress: () => setQuery("") }}>Nothing matches</Empty>}
        {shown.length > 0 && (
          <List label="Quick actions">
            {shown.map((one) => {
              const at = live.indexOf(one);
              const archived = one.status === "archived";
              const carries = may(one) && !archived && needle === "";
              const items: MenuItem[] = [
                { kind: "act", label: "Edit", onPick: () => go(page(one.id)) },
                ...(archived
                  ? ([{ kind: "act", label: "Restore", onPick: () => void act(() => store.client.chat.changeQuick(w, one.id, { status: "active" })) }] satisfies MenuItem[])
                  : ([
                      { kind: "act", label: "Move up", disabled: at === 0, onPick: () => move(one, at - 1) },
                      { kind: "act", label: "Move down", disabled: at === live.length - 1, onPick: () => move(one, at + 1) },
                      { kind: "act", label: "Archive", onPick: () => void act(() => store.client.chat.changeQuick(w, one.id, { status: "archived" })) },
                    ] satisfies MenuItem[])),
                { kind: "line" },
                { kind: "act", label: "Delete…", danger: true, onPick: () => setDeleting(one) },
              ];
              return (
                <div key={one.id} {...reorder.item(one.id)}>
                  <ListRow
                    marker={false}
                    {...(may(one) && { href: page(one.id) })}
                    lead={<Grip {...(carries && { label: `Move ${one.title}; arrows move it`, press: reorder.press(one.id), onStep: (by: number) => move(one, at + by) })} />}
                    title={archived ? <Text tone="muted">{one.title}</Text> : one.title}
                    note={<span className="block truncate">{[archived ? "Archived" : one.visibility === "private" ? SCOPE.private : "", one.text].filter((part) => part !== "").join(" · ")}</span>}
                    menu={may(one) ? <RowActions label={`Actions for ${one.title}`} items={items} /> : <span className="absolute" />}
                  >
                    {one.target !== null && (
                      <span className="relative" title={`Runs as ${runner(one)!}`}>
                        <Runner handler={one.target} />
                      </span>
                    )}
                    {one.uses > 0 && (
                      <span className="relative" {...(one.usedAt !== null && { title: `Last used ${dayWords(localDay(one.usedAt))}` })}>
                        <Text role="small" tone="muted">{times(one.uses)}</Text>
                      </span>
                    )}
                  </ListRow>
                </div>
              );
            })}
          </List>
        )}
      </Blocks>
      {deleting !== null && (
        <Confirm title={`Delete ${deleting.title}?`} confirm="Delete" danger onClose={() => setDeleting(null)} onConfirm={() => void act(() => store.client.chat.removeQuick(w, deleting.id)).then(() => setDeleting(null))}>
          <Text as="p">It is offered no more.</Text>
        </Confirm>
      )}
    </SettingsBody>
  );
}

export function QuickActionPage({ id }: { id: string }): ReactNode {
  const { state } = useApp();
  const staff = rightsOf(state.workspace?.role).settings;
  const { actions, error } = useQuickActions();
  const old = actions?.find((one) => one.id === id) ?? null;
  const gone = id !== "new" && (old === null || (old.visibility === "public" && !staff));
  if (id !== "new" && actions === null && error === null) return null;
  if (gone) {
    return (
      <SubPage title="Quick action" back={href.setting("quick-actions")} name="Quick actions">
        <Empty page act={{ icon: ArrowLeft, label: "Go to quick actions", fill: true, onPress: () => go(href.setting("quick-actions")) }}>{error ?? "This quick action is not here"}</Empty>
      </SubPage>
    );
  }
  return <Editing key={id} old={old} staff={staff} />;
}

function Editing({ old, staff }: { old: QuickAction | null; staff: boolean }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [title, setTitle] = useState(old?.title ?? "");
  const [text, setText] = useState(old?.text ?? "");
  const [visibility, setVisibility] = useState<keyof typeof SCOPE>(old?.visibility ?? "private");
  const [target, setTarget] = useState(old?.target == null ? "" : `${old.target.type}:${old.target.id}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: "runs" | "text"; words: string } | null>(null);
  const items = [
    { value: "", label: "No agent" },
    ...state.agents.filter((one) => !one.archived).map((one) => ({ value: `agent:${one.id}`, label: one.name, adornment: <Runner handler={{ type: "agent", id: one.id }} /> })),
    ...state.squads.map((one) => ({ value: `squad:${one.id}`, label: `Squad ${one.name}`, adornment: <Runner handler={{ type: "squad", id: one.id }} /> })),
  ];
  const leave = (): void => go(href.setting("quick-actions"));
  const changed = title !== (old?.title ?? "") || text !== (old?.text ?? "") || visibility !== (old?.visibility ?? "private") || target !== (old?.target == null ? "" : `${old.target.type}:${old.target.id}`);
  const reset = (): void => {
    const before = { title, text, visibility, target };
    setTitle(old?.title ?? "");
    setText(old?.text ?? "");
    setVisibility(old?.visibility ?? "private");
    setTarget(old?.target == null ? "" : `${old.target.type}:${old.target.id}`);
    setError(null);
    if (old === null) document.querySelector<HTMLInputElement>('input[aria-label="Name"]')?.focus();
    formReset(() => {
      setTitle(before.title);
      setText(before.text);
      setVisibility(before.visibility);
      setTarget(before.target);
    });
  };
  const save = async (): Promise<void> => {
    const [type, id] = target.split(":");
    const body: QuickBody = { title: title.trim(), text: text.trim(), visibility, target: target === "" ? null : { type: type as "agent" | "squad", id: id! } };
    setBusy(true);
    setError(null);
    try {
      await (old === null ? store.client.chat.createQuick(w, body) : store.client.chat.changeQuick(w, old.id, body));
      leave();
    } catch (cause) {
      setError({ field: ApiError.isApiError(cause) && cause.code === "invocation_not_allowed" ? "runs" : "text", words: chatErrorText(cause) });
    }
    setBusy(false);
  };
  return (
    <SubPage title={old === null ? "New quick action" : "Edit quick action"} back={href.setting("quick-actions")} name="Quick actions">
        <Blocks>
          <FormGroup>
            <FormRow label="Name" field={<Input bare label="Name" autoFocus={old === null} placeholder="Name this action…" maxLength={32} value={title} onChange={setTitle} />} />
            <FormRow label="Runs as" {...(error?.field === "runs" && { error: error.words })}>
              <QuietPick look="words" align="right" label="Runs as" search value={target} items={items} onChange={(next) => (setError(null), setTarget(next))} trigger={<span>{items.find((one) => one.value === target)?.label ?? "No agent"}</span>} />
            </FormRow>
            {staff && (
              <FormRow label="Who can use it">
                <QuietPick look="words" align="right" label="Who can use it" value={visibility} items={(Object.keys(SCOPE) as (keyof typeof SCOPE)[]).map((one) => ({ value: one, label: SCOPE[one] }))} onChange={setVisibility} trigger={<span>{SCOPE[visibility]}</span>} />
              </FormRow>
            )}
          </FormGroup>
          <FormGroup title="Prompt">
            <FormRow
              whole
              label="Prompt"
              field={<DocText framed label="Prompt" placeholder="What to ask…" most={4_000} value={text} onChange={(next) => (setError(null), setText(next))} />}
              {...(error?.field === "text" && { error: error.words })}
            />
          </FormGroup>
          <Foot>
            <Button wide kind="finish" busy={busy} disabled={title.trim() === "" || text.trim() === ""} onClick={() => void save()}>Save</Button>
          </Foot>
          <FootActs {...(changed && { cancel: { label: old === null ? "Reset" : "Undo changes", onPress: reset } })} />
        </Blocks>
    </SubPage>
  );
}
