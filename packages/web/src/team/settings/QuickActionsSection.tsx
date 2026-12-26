import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, DangerButton, FIELD, Icon } from "../../ui/bits";
import { RowActions } from "../../ui/kit/RowActions";
import type { MenuItem } from "../../ui/kit/menuModel";
import { VERBATIM_FIELD } from "../../ui/composing";
import { AREA, Choice, Labelled, Pick } from "../automation/Fields";
import type { QuickAction, QuickBody } from "../chat/model";
import { chatErrorText } from "../chat/words";
import { useApp } from "../context";
import { Modal } from "../parts";
import { rightsOf } from "../roles";
import { SettingsBody, SettingsCard, SettingsGroup } from "./kit";

const SCOPE = { private: "Just me", public: "Team" } as const;

export function QuickActions(): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const staff = rightsOf(state.workspace?.role).settings;
  const [actions, setActions] = useState<QuickAction[]>([]);
  const [editing, setEditing] = useState<QuickAction | "new" | null>(null);
  const [deleting, setDeleting] = useState<QuickAction | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async (): Promise<void> => {
    try {
      setActions(await store.client.chat.quickActions(w));
    } catch (cause) {
      setError(chatErrorText(cause));
    }
  }, [store, w]);
  useEffect(() => void load(), [load]);

  const act = async (work: () => Promise<unknown>): Promise<boolean> => {
    setError(null);
    try {
      await work();
      return true;
    } catch (cause) {
      setError(chatErrorText(cause));
      return false;
    } finally {
      await load();
    }
  };
  const swap = (list: readonly QuickAction[], at: number, to: number): void =>
    void act(async () => {
      await store.client.chat.changeQuick(w, list[at]!.id, { position: list[to]!.position });
      await store.client.chat.changeQuick(w, list[to]!.id, { position: list[at]!.position });
    });
  const runsAs = ({ target }: QuickAction): string =>
    target === null ? "No agent" : target.type === "agent" ? (state.agents.find((one) => one.id === target.id)?.name ?? "An agent") : `Squad ${state.squads.find((one) => one.id === target.id)?.name ?? ""}`;
  const needle = query.trim().toLowerCase();
  const shown = [...actions.filter((one) => one.visibility === "public"), ...actions.filter((one) => one.visibility === "private")].filter((one) => `${one.title} ${one.text}`.toLowerCase().includes(needle));

  return (
    <SettingsBody
      title="Quick actions"
      note="Short requests offered beside a chat's input and on a task. Pressing one sends its words."
      wide
      actions={
        <Button size="sm" tone="primary" onClick={() => setEditing("new")}>
          <Icon as={Plus} size={14} />
          New quick action
        </Button>
      }
    >
      <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search quick actions" placeholder="Search quick actions" className={`mb-4 w-full sm:w-64 ${FIELD}`} />
      {error !== null && <p role="alert" className="mb-3 text-xs text-danger">{error}</p>}
      {shown.length === 0 ? (
        <p className="py-4 text-sm text-muted">{actions.length === 0 ? "No quick actions yet" : "No matching quick actions"}</p>
      ) : (
        <SettingsGroup>
          <SettingsCard>
            <div aria-hidden="true" className="flex items-center gap-3 px-4 py-2 text-2xs font-semibold text-faint">
              <span className="min-w-0 flex-1">Name</span>
              <span className="hidden w-40 sm:block">Runs as</span>
              <span className="w-14">Who</span>
              <span className="w-11" />
            </div>
            <ul className="divide-y divide-edge">
              {shown.map((one) => {
                const may = one.visibility === "private" || staff;
                const list = actions.filter((other) => other.visibility === one.visibility);
                const at = list.indexOf(one);
                return (
                  <li key={one.id} className="group/row relative flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-raised/60 focus-within:bg-raised/60">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{one.title}</p>
                      <p className="truncate text-xs text-muted">{one.text}</p>
                    </div>
                    <span className="hidden w-40 truncate text-xs text-muted sm:block">{runsAs(one)}</span>
                    <span className="w-14 text-xs text-muted">{SCOPE[one.visibility]}</span>
                    <span className="w-11" />
                    {may && (
                      <RowActions
                        label={`Actions for ${one.title}`}
                        items={[
                          { kind: "act", label: "Edit…", onPick: () => setEditing(one) },
                          ...(at > 0 ? ([{ kind: "act", label: "Move up", onPick: () => swap(list, at, at - 1) }] satisfies MenuItem[]) : []),
                          ...(at < list.length - 1 ? ([{ kind: "act", label: "Move down", onPick: () => swap(list, at, at + 1) }] satisfies MenuItem[]) : []),
                          { kind: "line" },
                          { kind: "act", label: "Delete…", danger: true, onPick: () => setDeleting(one) },
                        ]}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </SettingsCard>
        </SettingsGroup>
      )}
      {editing !== null && (
        <Form
          key={editing === "new" ? "new" : editing.id}
          old={editing === "new" ? null : editing}
          staff={staff}
          onCancel={() => setEditing(null)}
          onSave={async (body) => {
            const done = await act(() => (editing === "new" ? store.client.chat.createQuick(w, body) : store.client.chat.changeQuick(w, editing.id, body)));
            if (done) setEditing(null);
          }}
        />
      )}
      {deleting !== null && (
        <Modal
          title={`Delete ${deleting.title}?`}
          onClose={() => setDeleting(null)}
          footer={
            <>
              <Button size="sm" onClick={() => setDeleting(null)}>Cancel</Button>
              <DangerButton size="sm" icon={Trash2} onClick={() => void act(() => store.client.chat.removeQuick(w, deleting.id)).then(() => setDeleting(null))}>Delete</DangerButton>
            </>
          }
        >
          <p className="text-sm">It is offered no more.</p>
        </Modal>
      )}
    </SettingsBody>
  );
}

function Form({ old, staff, onSave, onCancel }: { old: QuickAction | null; staff: boolean; onSave: (body: QuickBody) => Promise<void>; onCancel: () => void }): ReactNode {
  const { state } = useApp();
  const [title, setTitle] = useState(old?.title ?? "");
  const [text, setText] = useState(old?.text ?? "");
  const [visibility, setVisibility] = useState<keyof typeof SCOPE>(old?.visibility ?? "private");
  const [target, setTarget] = useState(old?.target == null ? "" : `${old.target.type}:${old.target.id}`);
  const items = [
    { value: "", label: "No agent" },
    ...state.agents.filter((one) => !one.archived).map((one) => ({ value: `agent:${one.id}`, label: one.name })),
    ...state.squads.map((one) => ({ value: `squad:${one.id}`, label: `Squad ${one.name}` })),
  ];
  const save = (): void => {
    const [type, id] = target.split(":");
    void onSave({ title: title.trim(), text: text.trim(), visibility, target: target === "" ? null : { type: type as "agent" | "squad", id: id! } });
  };
  return (
    <Modal
      title={old === null ? "New quick action" : "Edit quick action"}
      onClose={onCancel}
      footer={
        <>
          <Button size="sm" onClick={onCancel}>Cancel</Button>
          <Button size="sm" tone="primary" disabled={title.trim() === "" || text.trim() === ""} onClick={save}>Save</Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <Labelled label="Name">{(id) => <input id={id} autoFocus maxLength={32} value={title} onChange={(event) => setTitle(event.target.value)} className={`w-full min-w-0 ${FIELD}`} />}</Labelled>
        <Pick label="Runs as" items={items} value={target} onChange={setTarget} />
        {staff && <Choice label="Who can use it" names={SCOPE} value={visibility} onChange={setVisibility} />}
        <Labelled label="Prompt">{(id) => <textarea {...VERBATIM_FIELD} id={id} rows={4} maxLength={4_000} value={text} onChange={(event) => setText(event.target.value)} className={AREA} />}</Labelled>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
