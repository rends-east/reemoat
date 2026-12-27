import { Copy, LogOut, Maximize2, Minimize2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, DangerButton, FIELD } from "../../ui/bits";
import { Button as KitButton, Dialog, FootActs, FormGroup, FormRow, TextArea, DialogBody, DialogFoot, DialogHead, Form, IconButton, Input, Stack, Text } from "@reemoat/ui";
import type { WorkspacePatch } from "../api";
import { useApp } from "../context";
import { copy, Modal } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { WorkspaceMark } from "../shell/WorkspaceMark";
import type { Workspace } from "../types";
import { Read, SaveMark, SettingsBody, SettingsGroup, useAutosave, useSaveMark, ViewOnly } from "./kit";

const PICTURE_BYTES = 256 * 1024;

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
      <FormGroup>
        <FormRow label="Workspace picture">{rights.settings ? <Picture workspace={workspace} /> : <WorkspaceMark workspace={workspace} />}</FormRow>
        {rights.settings ? (
          <FormRow label="Name" field={<Input bare verbatim label="Name" maxLength={80} value={name.value} onChange={name.change} onBlur={name.flush} />} />
        ) : (
          <FormRow label="Name"><Read>{workspace.name}</Read></FormRow>
        )}
        {workspace.description !== undefined &&
          (rights.settings ? (
            <FormRow label="Description" field={<TextArea bare verbatim label="Description" rows={3} maxLength={32_000} value={description.value} onChange={description.change} onBlur={description.flush} />} />
          ) : (
            <FormRow label="Description"><Read>{workspace.description}</Read></FormRow>
          ))}
        <FormRow label="Address">
          <code className="text-sm text-muted">{workspace.slug}</code>
          <IconButton icon={Copy} label="Copy the address" size="sm" onClick={() => copy(workspace.slug, "Address")} />
        </FormRow>
        <FormRow label="Task prefix">
          <code className="text-sm text-muted">{workspace.prefix}</code>
          {rights.settings && <KitButton kind="secondary" size="sm" onClick={() => setPrefixing(true)}>Change prefix</KitButton>}
        </FormRow>
      </FormGroup>
      {workspace.context !== undefined && (
        <SettingsGroup
          title="Agent context"
          note="What every agent here should know."
          action={<IconButton icon={tall ? Minimize2 : Maximize2} label={tall ? "Make the field shorter" : "Make the field taller"} size="sm" onClick={() => setTall(!tall)} />}
        >
          <FormGroup>
            {rights.settings ? (
              <FormRow label={<TextArea bare verbatim label="Agent context" rows={tall ? 22 : 7} maxLength={16_000} value={context.value} onChange={context.change} onBlur={context.flush} />} />
            ) : (
              <FormRow label={<Read>{workspace.context}</Read>} />
            )}
          </FormGroup>
        </SettingsGroup>
      )}
      {soleOwner ? (
        <Text role="small" tone="muted" as="p">You are the only owner. Make somebody else an owner before leaving.</Text>
      ) : (
        <FormGroup>
          <FormRow kind="act" label="Leave workspace" onPress={() => setLeaving(true)} />
        </FormGroup>
      )}
      {rights.delete && <FootActs danger={{ label: "Delete workspace", onPress: () => (setTyped(""), setDeleting(true)) }} />}
      {deleting && (
        <Dialog title={`Delete ${workspace.name}?`} width="sm" onClose={() => setDeleting(false)}>
          <DialogHead />
          <Form onSubmit={() => typed === workspace.name && void gone((w) => store.client.deleteWorkspace(w, typed))}>
            <DialogBody>
              <Stack gap="xs">
                <Text as="p">Every task, project and run of it goes. This cannot be undone. To confirm, type <strong>{workspace.name}</strong> below.</Text>
                <Input verbatim autoFocus label="Workspace name" value={typed} onChange={setTyped} placeholder={workspace.name} />
              </Stack>
            </DialogBody>
            <DialogFoot>
              <KitButton kind="quiet" onClick={() => setDeleting(false)}>Cancel</KitButton>
              <KitButton kind="danger" type="submit" disabled={typed !== workspace.name}>Delete workspace</KitButton>
            </DialogFoot>
          </Form>
        </Dialog>
      )}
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
          <Button size="sm" tone="finish" disabled={!ready} onClick={() => void save()}>Change to {next === "" ? "…" : next}</Button>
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
