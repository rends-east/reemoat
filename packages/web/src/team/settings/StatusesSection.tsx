import { Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, Dropdown, FIELD } from "../../ui/bits";
import { RowActions } from "../../ui/kit/RowActions";
import type { MenuItem } from "../../ui/kit/menuModel";
import { VERBATIM_FIELD } from "../../ui/composing";
import { CHECKBOX, FIELD_LABEL } from "../../ui/kit/Field";
import { useApp } from "../context";
import { LabelDot, Modal, StatusMark, useStatuses } from "../parts";
import { CATEGORIES, CATEGORY_NAME, finished, inUseWords, isSystem, liveStatuses, STATUS_REFUSALS, type Category, type Status } from "../statuses";
import { LABEL_COLORS, type LabelColor } from "../types";

const colors = LABEL_COLORS.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1), adornment: <LabelDot color={value} /> }));
const categories = CATEGORIES.map((value) => ({ value, label: CATEGORY_NAME[value] }));

/** What a refused write says; a signed-out answer leaves the page instead. */
function useWrite(): (work: (w: string) => Promise<unknown>, name?: string) => Promise<string | null> {
  const { store, state } = useApp();
  return async (work, name = "that status") => {
    const w = state.workspace?.id;
    if (w === undefined) return "No workspace is open.";
    try {
      await work(w);
      await store.loadStatuses();
      return null;
    } catch (cause) {
      if (!ApiError.isApiError(cause)) return errorText(cause);
      if (cause.status === 401) store.signedOut();
      const count = (cause.detail as { count?: unknown } | null)?.count;
      if (cause.code === "status_in_use" && typeof count === "number") return inUseWords(name, count);
      return STATUS_REFUSALS[cause.code] ?? errorText(cause);
    }
  };
}

function Editor({ status, category, onClose }: { status: Status | null; category: Category; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const write = useWrite();
  const [name, setName] = useState(status?.name ?? "");
  const [description, setDescription] = useState(status?.description ?? "");
  const [color, setColor] = useState<LabelColor>(status?.color ?? "gray");
  const [parking, setParking] = useState(status?.parking ?? false);
  const [of, setOf] = useState<Category>(category);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (): Promise<void> => {
    if (name.trim() === "") return setError("A status needs a name.");
    setBusy(true);
    const fields = { name: name.trim(), description: description.trim(), color, ...(!finished(of) && { parking }) };
    const refused = await write((w) => (status === null ? store.client.createStatus(w, { ...fields, category: of }) : store.client.patchStatus(w, status.key, fields)));
    setBusy(false);
    if (refused === null) onClose();
    else setError(refused);
  };
  return (
    <Modal
      title={status === null ? "New status" : `Change ${status.name}`}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" tone="primary" disabled={busy || name.trim() === ""} onClick={() => void save()}>{status === null ? "Add" : "Save"}</Button>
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
        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL}>Name</span>
          <input autoFocus value={name} maxLength={64} onChange={(event) => setName(event.target.value)} className={`w-full ${FIELD}`} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL}>Description</span>
          <textarea {...VERBATIM_FIELD} rows={2} value={description} maxLength={256} onChange={(event) => setDescription(event.target.value)} className="w-full resize-y rounded-md border border-edge-strong bg-surface p-3 text-sm outline-none" />
        </label>
        <div className="flex flex-wrap items-end gap-3">
          {status === null && (
            <div className="flex flex-col items-start gap-1">
              <span className={FIELD_LABEL}>Kind</span>
              <Dropdown variant="chip" label="Kind" items={categories} value={of} onChange={setOf} trigger={<span>{CATEGORY_NAME[of]}</span>} />
            </div>
          )}
          <div className="flex flex-col items-start gap-1">
            <span className={FIELD_LABEL}>Colour</span>
            <Dropdown variant="chip" label="Colour" items={colors} value={color} onChange={setColor} trigger={<LabelDot color={color} />} />
          </div>
        </div>
        {!finished(of) && (
          <label className="flex min-h-9 items-start gap-2 text-sm">
            <input type="checkbox" className={CHECKBOX} checked={parking} onChange={(event) => setParking(event.target.checked)} />
            <span>Parking: no agent starts on a task while it is in this status.</span>
          </label>
        )}
        {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function StatusList({ writes }: { writes: boolean }): ReactNode {
  const { store } = useApp();
  const write = useWrite();
  const live = liveStatuses(useStatuses());
  const [editing, setEditing] = useState<{ status: Status | null; category: Category } | null>(null);
  const [archiving, setArchiving] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState("");

  const move = async (status: Status, position: number): Promise<void> => {
    setError(null);
    const refused = await write((w) => store.client.patchStatus(w, status.key, { position }), status.name);
    if (refused === null) setSaid(`Moved ${status.name} to place ${position + 1}`);
    else setError(refused);
  };
  const archive = async (status: Status): Promise<void> => {
    const refused = await write((w) => store.client.deleteStatus(w, status.key), status.name);
    setError(refused);
    if (refused === null) setArchiving(null);
  };

  return (
    <>
      <p className="mb-3 text-xs text-muted">
        {writes ? "The built-in ones are fixed. Add your own beside them." : "Only an owner or an admin changes these."}
      </p>
      <p role="status" className="sr-only">{said}</p>
      {CATEGORIES.map((category) => {
        const list = live.filter((one) => one.category === category);
        return (
          <div key={category} className="mb-3">
            <h3 className="mb-1 text-sm font-semibold">{CATEGORY_NAME[category]}</h3>
            <ul className="divide-y divide-edge rounded-lg border border-edge bg-surface">
              {list.map((status, at) => (
                <li key={status.key} className="group/row relative flex min-h-11 flex-wrap items-center gap-x-2 px-3 py-1 pr-12 hover:bg-raised/60 focus-within:bg-raised/60">
                  <StatusMark status={status.key} />
                  <span className="min-w-0 flex-1 py-1">
                    <span className="block text-sm wrap-anywhere">{status.name}</span>
                    {(status.description !== "" || (status.parking && !isSystem(status.key))) && (
                      <span className="block text-xs text-muted wrap-anywhere">
                        {[status.parking ? "Parking" : "", status.description].filter((one) => one !== "").join(" · ")}
                      </span>
                    )}
                  </span>
                  {isSystem(status.key) ? (
                    <span className="text-2xs text-faint">Built in</span>
                  ) : (
                    writes && (
                      <RowActions
                        label={`Actions for ${status.name}`}
                        items={[
                          { kind: "act", label: "Change…", onPick: () => setEditing({ status, category }) },
                          ...(at > 0 ? ([{ kind: "act", label: "Move up", onPick: () => void move(status, at - 1) }] satisfies MenuItem[]) : []),
                          ...(at < list.length - 1 ? ([{ kind: "act", label: "Move down", onPick: () => void move(status, at + 1) }] satisfies MenuItem[]) : []),
                          { kind: "line" },
                          { kind: "act", label: "Archive…", danger: true, onPick: () => (setError(null), setArchiving(status)) },
                        ]}
                      />
                    )
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {error !== null && archiving === null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
      {writes && (
        <Button size="sm" tone="ghost" onClick={() => setEditing({ status: null, category: "started" })}>
          <Plus size={14} aria-hidden="true" /> Add status
        </Button>
      )}
      {editing !== null && <Editor status={editing.status} category={editing.category} onClose={() => setEditing(null)} />}
      {archiving !== null && (
        <Modal
          title={`Archive ${archiving.name}?`}
          onClose={() => (setError(null), setArchiving(null))}
          footer={
            <>
              <Button size="sm" onClick={() => (setError(null), setArchiving(null))}>Cancel</Button>
              <Button size="sm" tone="primary" onClick={() => void archive(archiving)}>Archive</Button>
            </>
          }
        >
          <p className="text-sm">It is offered no more, and it cannot be brought back. History keeps its name.</p>
          {error !== null && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
        </Modal>
      )}
    </>
  );
}
