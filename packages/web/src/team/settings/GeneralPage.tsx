import { Copy, LogOut, Maximize2, Minimize2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Button, DangerButton, FIELD } from "../../ui/bits";
import { Button as KitButton, Dialog, FilePick, FormGroup, FormRow, TextArea, DialogBody, DialogFoot, DialogHead, Form, IconButton, Input, Stack, Text } from "@reemoat/ui";
import type { WorkspacePatch } from "../api";
import { useApp } from "../context";
import { copy, Modal } from "../parts";
import { ADMINS_ONLY, rightsOf } from "../roles";
import { go, href } from "../route";
import { WorkspaceMark } from "../shell/WorkspaceMark";
import type { Workspace } from "../types";
import { squared } from "../squared";
import { Read, SaveMark, SettingsBody, SettingsGroup, useAct, useField, useSaveMark, useServer, ViewOnly, type Report } from "./kit";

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

  const server = useServer();
  const patch = (change: WorkspacePatch): Promise<string | null> =>
    server(async () => {
      await store.client.patchWorkspace(workspace.id, change);
      await store.rereadWorkspaces();
    });
  const name = useField(workspace.name, async (value) => (value.trim() === "" ? "A workspace needs a name." : patch({ name: value.trim() })), setStatus);
  const context = useField(workspace.context ?? "", (value) => patch({ context: value }), setStatus);

  const gone = async (work: (w: string) => Promise<unknown>): Promise<void> => {
    if (!(await store.act(work))) return;
    await store.left(workspace.id, "self");
  };

  return (
    <SettingsBody title="General" actions={<SaveMark {...mark} />}>
      {!rights.settings && <ViewOnly />}
      <FormGroup>
        {rights.settings ? <Picture workspace={workspace} report={setStatus} /> : <FormRow label="Workspace picture" locked={ADMINS_ONLY}><WorkspaceMark workspace={workspace} /></FormRow>}
        {rights.settings ? (
          <FormRow label="Name" {...(name.error !== null && { error: name.error })} field={<Input bare verbatim label="Name" placeholder="Name this workspace…" maxLength={80} value={name.value} onChange={name.change} onBlur={name.leave} />} />
        ) : (
          <FormRow label="Name" locked={ADMINS_ONLY}><Read>{workspace.name}</Read></FormRow>
        )}
        <FormRow label="Address">
          <code className="text-sm text-muted">{workspace.slug}</code>
          <IconButton icon={Copy} label="Copy the address" size="sm" onClick={() => copy(workspace.slug, "Address")} />
        </FormRow>
        <FormRow label="Task prefix" {...(!rights.settings && { locked: ADMINS_ONLY })}>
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
              <FormRow whole label="Agent context" {...(context.error !== null && { error: context.error })} field={<TextArea bare verbatim label="Agent context" placeholder="Optional" tall={tall} rows={22} maxLength={16_000} value={context.value} onChange={context.change} onBlur={context.leave} />} />
            ) : (
              <FormRow label={<Read>{workspace.context}</Read>} />
            )}
          </FormGroup>
        </SettingsGroup>
      )}
      <SettingsGroup title="Danger zone">
        <FormGroup>
          {soleOwner ? (
            <FormRow label={<Text tone="faint">Leave workspace</Text>} value="You are the only owner" />
          ) : (
            <FormRow kind="act" label="Leave workspace" onPress={() => setLeaving(true)} />
          )}
          {rights.delete && <FormRow kind="act" label={<Text tone="danger">Delete workspace</Text>} onPress={() => (setTyped(""), setDeleting(true))} />}
        </FormGroup>
      </SettingsGroup>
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
        <p className="text-sm text-muted">Written task numbers stop working. Links stay.</p>
        {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
      </form>
    </Modal>
  );
}

function Picture({ workspace, report }: { workspace: Workspace; report: Report }): ReactNode {
  const { store } = useApp();
  const server = useServer();
  const [fault, act] = useAct(report);
  const picker = useRef<HTMLInputElement>(null);
  const send = (work: (w: string) => Promise<void>): void =>
    void act(() =>
      server(async () => {
        await work(workspace.id);
        await store.rereadWorkspaces();
      }),
    );
  const chosen = (file: File): void =>
    void squared(file).then(
      (small) => send((w) => store.client.putWorkspacePicture(w, small)),
      () => void act(async () => "That file is not a picture."),
    );
  return (
    <FormRow label="Workspace picture" {...(fault !== null && { error: fault })}>
      {workspace.avatar && (
        <Button size="sm" tone="ghost" onClick={() => send((w) => store.client.removeWorkspacePicture(w))}>
          Remove
        </Button>
      )}
      <Button size="sm" onClick={() => picker.current?.click()}>
        {workspace.avatar ? "Change picture" : "Upload a picture"}
      </Button>
      <FilePick
        label="Change workspace picture"
        accept="image/png,image/jpeg,image/gif,image/webp"
        shape="soft"
        badge={false}
        onPick={chosen}
      >
        <WorkspaceMark workspace={workspace} />
      </FilePick>
      <input
        ref={picker}
        type="file"
        aria-label="Workspace picture"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file !== undefined) chosen(file);
        }}
      />
    </FormRow>
  );
}
