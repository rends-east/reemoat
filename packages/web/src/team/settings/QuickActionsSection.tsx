import { Button as KitButton, List, ListRow, SearchInput, Text, Dialog, DialogBody, DialogFoot, DialogHead, Form as KitForm, FormGroup, FormRow, QuietPick, TextArea } from "@reemoat/ui";
import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, DangerButton, Icon } from "../../ui/bits";
import { RowActions } from "../../ui/kit/RowActions";
import type { MenuItem } from "../../ui/kit/menuModel";
import type { QuickAction, QuickBody } from "../chat/model";
import { chatErrorText } from "../chat/words";
import { useApp } from "../context";
import { Modal } from "../parts";
import { rightsOf } from "../roles";
import { SettingsBody } from "./kit";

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
      <SearchInput label="Search quick actions" placeholder="Search quick actions" value={query} onChange={setQuery} />
      {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
      {shown.length === 0 ? (
        <Text tone="muted" as="p">{actions.length === 0 ? "No quick actions yet" : "No matching quick actions"}</Text>
      ) : (
        <List>
          {shown.map((one) => {
            const may = one.visibility === "private" || staff;
            const list = actions.filter((other) => other.visibility === one.visibility);
            const at = list.indexOf(one);
            return (
              <ListRow
                key={one.id}
                title={one.title}
                note={
                  <>
                    <span className="block truncate">{one.text}</span>
                    <span className="block truncate">{runsAs(one)} · {SCOPE[one.visibility]}</span>
                  </>
                }
                {...(may && {
                  menu: (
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
                  ),
                })}
              />
            );
          })}
        </List>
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
    <Dialog title={old === null ? "New quick action" : "Edit quick action"} width="sm" onClose={onCancel}>
      <DialogHead />
      <KitForm onSubmit={save}>
        <DialogBody>
          <FormGroup>
            <FormRow label="Name" field={<TextArea bare verbatim autoFocus rows={1} label="Name" placeholder="Required" maxLength={32} value={title} onChange={(next) => setTitle(next.replace(/\s+/g, " "))} />} />
            <FormRow label="Runs as">
              <QuietPick label="Runs as" value={target} items={items} onChange={setTarget} look="words" align="right" trigger={<span>{items.find((one) => one.value === target)?.label ?? "No agent"}</span>} />
            </FormRow>
            {staff && (
              <FormRow label="Who can use it">
                <QuietPick label="Who can use it" value={visibility} items={(Object.keys(SCOPE) as (keyof typeof SCOPE)[]).map((one) => ({ value: one, label: SCOPE[one] }))} onChange={setVisibility} look="words" align="right" trigger={<span>{SCOPE[visibility]}</span>} />
              </FormRow>
            )}
            <FormRow label="Prompt" field={<TextArea bare verbatim label="Prompt" placeholder="Required" maxLength={4_000} rows={4} value={text} onChange={setText} />} />
          </FormGroup>
        </DialogBody>
        <DialogFoot>
          <KitButton kind="quiet" onClick={onCancel}>Cancel</KitButton>
          <KitButton kind="finish" type="submit" disabled={title.trim() === "" || text.trim() === ""}>Save</KitButton>
        </DialogFoot>
      </KitForm>
    </Dialog>
  );
}
