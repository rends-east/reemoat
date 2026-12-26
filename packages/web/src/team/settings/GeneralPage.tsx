import { Copy, LogOut, Maximize2, Minimize2, Trash2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, DangerButton, FIELD, IconButton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import type { WorkspacePatch } from "../api";
import { useApp } from "../context";
import { copy, Modal } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { WorkspaceMark } from "../shell/WorkspaceMark";
import type { Workspace } from "../types";
import { Read, SaveMark, SettingRow, SettingsBody, SettingsCard, SettingsGroup, useAutosave, useSaveMark, ViewOnly } from "./kit";

const PICTURE_BYTES = 256 * 1024;
const AREA = "w-full resize-y rounded-md border border-edge-strong bg-surface p-3 text-sm outline-none";

export function GeneralPage({ workspace }: { workspace: Workspace }): ReactNode {
  const { store, state } = useApp();
  const rights = rightsOf(workspace.role);
  const [mark, setStatus] = useSaveMark();
  const [tall, setTall] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [typed, setTyped] = useState("");
  const [prefixing, setPrefixing] = useState(false);
  const soleOwner = workspace.role === "owner" && state.members.filter((one) => one.role === "owner").length < 2;

  /** Null once the server has taken it, else its refusal in words. */
  const patch = async (change: WorkspacePatch): Promise<string | null> => {
    try {
      await store.client.patchWorkspace(workspace.id, change);
      await store.rereadWorkspaces();
      return null;
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      return errorText(cause);
    }
  };
  const name = useAutosave(workspace.name, async (value) => (value.trim() === "" ? "A workspace needs a name." : patch({ name: value.trim() })), setStatus);
  const description = useAutosave(workspace.description ?? "", (value) => patch({ description: value }), setStatus);
  const context = useAutosave(workspace.context ?? "", (value) => patch({ context: value }), setStatus);

  const gone = async (work: (w: string) => Promise<unknown>): Promise<void> => {
    if (!(await store.act(work))) return;
    await store.left(workspace.id, "self");
  };

  return (
    <SettingsBody title="General" actions={<SaveMark {...mark} />}>
      {!rights.settings && <ViewOnly />}
      <SettingsGroup>
        <SettingsCard>
          <SettingRow label="Workspace picture">
            {rights.settings ? <Picture workspace={workspace} /> : <WorkspaceMark workspace={workspace} />}
          </SettingRow>
          <SettingRow label="Name" htmlFor="setting-name" stacked>
            {rights.settings ? (
              <input id="setting-name" value={name.value} maxLength={80} onChange={(event) => name.change(event.target.value)} onBlur={name.flush} className={`w-full ${FIELD}`} />
            ) : (
              <Read>{workspace.name}</Read>
            )}
          </SettingRow>
          {workspace.description !== undefined && (
            <SettingRow label="Description" htmlFor="setting-description" stacked>
              {rights.settings ? (
                <textarea {...VERBATIM_FIELD} id="setting-description" rows={3} maxLength={32_000} value={description.value} onChange={(event) => description.change(event.target.value)} onBlur={description.flush} className={AREA} />
              ) : (
                <Read>{workspace.description}</Read>
              )}
            </SettingRow>
          )}
          <SettingRow label="Address">
            <code className="text-sm text-muted">{workspace.slug}</code>
            <IconButton icon={Copy} label="Copy the address" size="sm" onClick={() => copy(workspace.slug, "Address")} />
          </SettingRow>
          <SettingRow label="Task prefix" note="The letters in every task's key.">
            <code className="text-sm text-muted">{workspace.prefix}</code>
            {rights.settings && <Button size="sm" onClick={() => setPrefixing(true)}>Change prefix…</Button>}
          </SettingRow>
        </SettingsCard>
      </SettingsGroup>
      {workspace.context !== undefined && (
        <SettingsGroup
          title="Agent context"
          note="What every agent here should know."
          action={<IconButton icon={tall ? Minimize2 : Maximize2} label={tall ? "Make the field shorter" : "Make the field taller"} size="sm" onClick={() => setTall(!tall)} />}
        >
          {rights.settings ? (
            <textarea {...VERBATIM_FIELD} aria-label="Agent context" rows={tall ? 22 : 7} maxLength={16_000} value={context.value} onChange={(event) => context.change(event.target.value)} onBlur={context.flush} className={AREA} />
          ) : (
            <div className="rounded-lg border border-edge bg-surface px-4 py-3"><Read>{workspace.context}</Read></div>
          )}
        </SettingsGroup>
      )}
      <SettingsGroup title="Danger zone">
        <SettingsCard>
          <SettingRow label="Leave workspace" note={soleOwner ? "You are the only owner. Make somebody else an owner before leaving." : "Your agents here are archived and your runs stopped."}>
            <DangerButton size="sm" icon={LogOut} disabled={soleOwner} onClick={() => setLeaving(true)}>Leave</DangerButton>
          </SettingRow>
          {rights.delete && (
            <div>
              <SettingRow label="Delete workspace" note="Every task, project and run of it goes. This cannot be undone.">
                {!deleting && (
                  <DangerButton size="sm"
                    icon={Trash2}
                    onClick={() => {
                      setTyped("");
                      setDeleting(true);
                    }}
                  >
                    Delete…
                  </DangerButton>
                )}
              </SettingRow>
              {deleting && (
                <form
                  className="flex flex-col gap-2 px-4 pb-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (typed === workspace.name) void gone((w) => store.client.deleteWorkspace(w, typed));
                  }}
                >
                  <label htmlFor="delete-name" className="text-sm">
                    To confirm, type <strong>{workspace.name}</strong> below.
                  </label>
                  <input {...VERBATIM_FIELD} autoFocus id="delete-name" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder={workspace.name} className={`w-full ${FIELD}`} />
                  <div className="flex justify-end gap-2">
                    <Button size="sm" onClick={() => setDeleting(false)}>Cancel</Button>
                    <DangerButton size="sm" icon={Trash2} disabled={typed !== workspace.name} onClick={() => void gone((w) => store.client.deleteWorkspace(w, typed))}>
                      Delete workspace
                    </DangerButton>
                  </div>
                </form>
              )}
            </div>
          )}
        </SettingsCard>
      </SettingsGroup>
      {prefixing && (
        <Prefix
          workspace={workspace}
          onClose={() => setPrefixing(false)}
          onSave={async (prefix) => {
            const refused = await patch({ prefix });
            // Every key moved, so the tasks are read again.
            if (refused === null) {
              await store.enter(workspace.slug);
              go(href.setting("general"));
            }
            return refused;
          }}
        />
      )}
      {leaving && (
        <Modal
          title={`Leave ${workspace.name}?`}
          onClose={() => setLeaving(false)}
          footer={
            <>
              <Button size="sm" onClick={() => setLeaving(false)}>Cancel</Button>
              <DangerButton size="sm"
                icon={LogOut}
                onClick={() => {
                  setLeaving(false);
                  void gone((w) => store.client.leaveWorkspace(w));
                }}
              >
                Leave
              </DangerButton>
            </>
          }
        >
          <p className="text-sm">Your agents here are archived and your runs stopped. You can return by a new invitation.</p>
        </Modal>
      )}
    </SettingsBody>
  );
}

function Prefix({ workspace, onClose, onSave }: { workspace: Workspace; onClose: () => void; onSave: (prefix: string) => Promise<string | null> }): ReactNode {
  const [next, setNext] = useState(workspace.prefix);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = next !== "" && next !== workspace.prefix && !busy;
  const save = async (): Promise<void> => {
    if (!ready) return;
    setBusy(true);
    const refused = await onSave(next);
    if (refused === null) return onClose();
    setBusy(false);
    setError(refused);
  };
  return (
    <Modal
      title="Change task prefix"
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" tone="primary" disabled={!ready} onClick={() => void save()}>Change to {next === "" ? "…" : next}</Button>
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
        <input autoFocus aria-label="Task prefix" value={next} maxLength={10} onChange={(event) => setNext(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} className={`w-full ${FIELD}`} />
        <p className="text-sm">
          <code>{workspace.prefix}-123</code> → <code className="font-semibold">{next || "…"}-123</code>
        </p>
        <p className="text-sm text-muted">Every task's key changes. A key written down or linked under the old letters no longer finds its task.</p>
        {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
      </form>
    </Modal>
  );
}

function Picture({ workspace }: { workspace: Workspace }): ReactNode {
  const { store } = useApp();
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const send = async (work: (w: string) => Promise<void>): Promise<void> => {
    if (await store.act(work)) await store.rereadWorkspaces();
  };
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {error !== null && <span role="alert" className="text-xs text-danger">{error}</span>}
      {workspace.avatar && (
        <Button size="sm" tone="ghost" onClick={() => void send((w) => store.client.removeWorkspacePicture(w))}>
          Remove
        </Button>
      )}
      <Button size="sm" onClick={() => picker.current?.click()}>
        {workspace.avatar ? "Change picture" : "Upload a picture"}
      </Button>
      <WorkspaceMark workspace={workspace} />
      <input
        ref={picker}
        type="file"
        aria-label="Workspace picture"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file === undefined) return;
          if (file.size > PICTURE_BYTES) return setError("A picture is at most 256 KiB.");
          setError(null);
          void send((w) => store.client.putWorkspacePicture(w, file));
        }}
      />
    </div>
  );
}
