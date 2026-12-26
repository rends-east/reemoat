import { Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, DangerButton, FIELD, Icon, RowAction, RowMenu } from "../../ui/bits";
import { useApp } from "../context";
import { LabelDot, Modal } from "../parts";
import { rightsOf } from "../roles";
import { LABEL_COLORS, type Label, type LabelColor } from "../types";
import { SettingsBody, SettingsCard, SettingsGroup } from "./kit";

function Editor({ label, onClose }: { label: Label | null; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const [name, setName] = useState(label?.name ?? "");
  const [color, setColor] = useState<LabelColor>(label?.color ?? "gray");
  const save = async (): Promise<void> => {
    const typed = name.trim();
    if (typed === "") return;
    const done = label === null ? (await store.createLabel(typed, color)) !== null : await store.act((w) => store.client.patchLabel(w, label.id, { name: typed, color }));
    if (done) onClose();
  };
  return (
    <Modal
      title={label === null ? "New label" : "Edit label"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone="primary" disabled={name.trim() === ""} onClick={() => void save()}>Save label</Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <input autoFocus value={name} maxLength={60} aria-label="Name" placeholder="Name" onChange={(event) => setName(event.target.value)} className={`w-full ${FIELD}`} />
        <div role="radiogroup" aria-label="Colour" className="flex flex-wrap gap-1">
          {LABEL_COLORS.map((one) => (
            <button key={one} type="button" role="radio" aria-checked={color === one} aria-label={one} title={one} onClick={() => setColor(one)} className={`tap press flex h-11 w-11 items-center justify-center rounded-md border ${color === one ? "border-brand bg-raised" : "border-transparent hover:bg-raised"}`}>
              <LabelDot color={one} />
            </button>
          ))}
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function LabelsPage(): ReactNode {
  const { store, state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Label | "new" | null>(null);
  const [deleting, setDeleting] = useState<Label | null>(null);
  const used = (id: string): number => state.tasks.filter((task) => task.labelIds.includes(id)).length;
  const words = (count: number): string => `${count} ${count === 1 ? "task" : "tasks"}`;
  const shown = state.labels.filter((one) => one.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <SettingsBody
      title="Labels"
      wide
      actions={
        writes && (
          <Button tone="primary" onClick={() => setEditing("new")}>
            <Icon as={Plus} size={14} />
            New label
          </Button>
        )
      }
    >
      <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search labels" placeholder="Search labels" className={`mb-4 w-full sm:w-64 ${FIELD}`} />
      {shown.length === 0 ? (
        <p className="py-4 text-sm text-muted">{state.labels.length === 0 ? "No labels yet" : "No matching labels"}</p>
      ) : (
        <SettingsGroup>
          <SettingsCard>
            <div aria-hidden="true" className="flex items-center gap-3 px-4 py-2 text-2xs font-semibold text-faint">
              <span className="min-w-0 flex-1">Name</span>
              <span className="w-24">Used by</span>
              {writes && <span className="w-11" />}
            </div>
            <ul className="divide-y divide-edge">
              {shown.map((label) => (
                <li key={label.id} className="flex min-h-12 items-center gap-3 px-4 py-1">
                  <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                    <LabelDot color={label.color} />
                    <bdi className="truncate">{label.name}</bdi>
                  </span>
                  <span className="w-24 text-xs text-muted tabular-nums">{words(used(label.id))}</span>
                  {writes && (
                    <RowMenu label={`Actions for ${label.name}`}>
                      {(close) => (
                        <>
                          <RowAction label="Edit" onClick={() => (close(), setEditing(label))} />
                          <RowAction label="Delete" danger onClick={() => (close(), setDeleting(label))} />
                        </>
                      )}
                    </RowMenu>
                  )}
                </li>
              ))}
            </ul>
          </SettingsCard>
        </SettingsGroup>
      )}
      {editing !== null && <Editor label={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {deleting !== null && (
        <Modal
          title="Delete label?"
          onClose={() => setDeleting(null)}
          footer={
            <>
              <Button onClick={() => setDeleting(null)}>Cancel</Button>
              <DangerButton icon={Trash2} onClick={() => void store.act((w) => store.client.deleteLabel(w, deleting.id)).then(() => setDeleting(null))}>Delete</DangerButton>
            </>
          }
        >
          <p className="text-sm">
            “{deleting.name}” comes off {words(used(deleting.id))}.
          </p>
        </Modal>
      )}
    </SettingsBody>
  );
}
