import { ArrowDown, ArrowUp, Pencil, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, FIELD, IconButton, TwoStep } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { AREA, Choice, Labelled, Pick } from "../automation/Fields";
import type { QuickAction, QuickBody } from "../chat/model";
import { chatErrorText } from "../chat/words";
import { useApp } from "../context";
import { rightsOf } from "../roles";

const SCOPE = { private: "Only me", public: "Everybody here" } as const;

export function QuickActions(): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const staff = rightsOf(state.workspace?.role).settings;
  const [actions, setActions] = useState<QuickAction[]>([]);
  const [editing, setEditing] = useState<QuickAction | "new" | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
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
  const groups = [["Everybody's", actions.filter((one) => one.visibility === "public")], ["Yours", actions.filter((one) => one.visibility === "private")]] as const;
  const swap = (list: readonly QuickAction[], at: number, to: number): void =>
    void act(async () => {
      await store.client.chat.changeQuick(w, list[at]!.id, { position: list[to]!.position });
      await store.client.chat.changeQuick(w, list[to]!.id, { position: list[at]!.position });
    });

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted">Short requests offered beside a chat's input and on a task. Pressing one sends its words.</p>
      {groups.map(([heading, list]) =>
        list.length === 0 ? null : (
          <div key={heading}>
            <h3 className="mb-1 text-xs text-muted">{heading}</h3>
            <ul aria-label={heading} className="divide-y divide-edge rounded-lg border border-edge">
              {list.map((one, at) => {
                const may = one.visibility === "private" || staff;
                return (
                  <li key={one.id} className="flex flex-wrap items-center gap-1 px-3 py-1.5">
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="truncate text-sm font-medium">{one.title}</p>
                      <p className="line-clamp-2 text-xs text-muted wrap-anywhere">{one.text}</p>
                    </div>
                    {may && (
                      <>
                        <IconButton icon={ArrowUp} label={`Move ${one.title} up`} size="sm" disabled={at === 0} onClick={() => swap(list, at, at - 1)} />
                        <IconButton icon={ArrowDown} label={`Move ${one.title} down`} size="sm" disabled={at === list.length - 1} onClick={() => swap(list, at, at + 1)} />
                        <IconButton icon={Pencil} label={`Edit ${one.title}`} size="sm" onClick={() => setEditing(one)} />
                        <TwoStep
                          armed={deleting === one.id}
                          onArm={(armed) => setDeleting(armed ? one.id : null)}
                          question="Delete this action?"
                          act={{ label: "Delete", danger: true, icon: Trash2 }}
                          onAct={() => act(() => store.client.chat.removeQuick(w, one.id))}
                          rest={<IconButton icon={Trash2} label={`Delete ${one.title}`} size="sm" onClick={() => setDeleting(one.id)} />}
                        />
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ),
      )}
      {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
      {editing === null ? (
        <Button size="sm" className="self-start" onClick={() => setEditing("new")}>New quick action</Button>
      ) : (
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
    </div>
  );
}

function Form({ old, staff, onSave, onCancel }: { old: QuickAction | null; staff: boolean; onSave: (body: QuickBody) => Promise<void>; onCancel: () => void }): ReactNode {
  const { state } = useApp();
  const [title, setTitle] = useState(old?.title ?? "");
  const [text, setText] = useState(old?.text ?? "");
  const [visibility, setVisibility] = useState<keyof typeof SCOPE>(old?.visibility ?? "private");
  const [target, setTarget] = useState(old?.target == null ? "" : `${old.target.type}:${old.target.id}`);
  const items = [
    { value: "", label: "Nobody in particular" },
    ...state.agents.filter((one) => !one.archived).map((one) => ({ value: `agent:${one.id}`, label: one.name })),
    ...state.squads.map((one) => ({ value: `squad:${one.id}`, label: `Squad ${one.name}` })),
  ];
  const save = (): void => {
    const [type, id] = target.split(":");
    void onSave({ title: title.trim(), text: text.trim(), visibility, target: target === "" ? null : { type: type as "agent" | "squad", id: id! } });
  };
  return (
    <form
      className="flex flex-col gap-3 rounded-lg border border-edge p-3"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <Labelled label="Name">{(id) => <input id={id} autoFocus maxLength={32} value={title} onChange={(event) => setTitle(event.target.value)} className={`w-full min-w-0 ${FIELD}`} />}</Labelled>
      <Labelled label="Text">{(id) => <textarea {...VERBATIM_FIELD} id={id} rows={3} maxLength={4_000} value={text} onChange={(event) => setText(event.target.value)} className={AREA} />}</Labelled>
      {staff && <Choice label="Who has it" names={SCOPE} value={visibility} onChange={setVisibility} />}
      <Pick label="On a task, call" items={items} value={target} onChange={setTarget} />
      <div className="flex justify-end gap-2">
        <Button size="sm" tone="ghost" onClick={onCancel}>Cancel</Button>
        <Button size="sm" type="submit" disabled={title.trim() === "" || text.trim() === ""}>Save</Button>
      </div>
    </form>
  );
}
