import { LogOut, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, DangerButton, FIELD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { CHECKBOX, FIELD_LABEL } from "../../ui/kit/Field";
import { toast } from "../../ui/Toast";
import { WorkspaceMark } from "../shell/WorkspaceMark";
import { useApp } from "../context";
import { Modal, PageBody } from "../parts";
import { Section } from "../people/TeamPage";
import { rightsOf } from "../roles";
import { PageHeader } from "../shell/PageHeader";
import { QuietSection } from "../automation/QuietSection";
import { CodeSettings } from "../git/CodeSettings";
import { LabelList } from "./LabelsSection";
import { StatusList } from "./StatusesSection";
import { QuickActions } from "./QuickActionsSection";
import { NotificationsSection } from "./NotificationsSection";
import type { Workspace } from "../types";
import { LimitsSection } from "../usage/LimitsSection";
import { MessengersSection } from "../messengers/MessengersSection";
import { WorkspaceConnections } from "../connections/WorkspaceConnections";

export function SettingsPage({ limits = false }: { limits?: boolean }): ReactNode {
  const { state } = useApp();
  const workspace = state.workspace;
  return (
    <>
      <PageHeader title="Settings" />
      <PageBody>{workspace !== null && <Body key={workspace.id} workspace={workspace} toLimits={limits} />}</PageBody>
    </>
  );
}

function Body({ workspace, toLimits }: { workspace: Workspace; toLimits: boolean }): ReactNode {
  const { store, state } = useApp();
  const rights = rightsOf(workspace.role);
  const [draft, setDraft] = useState<Partial<Record<"name" | "description" | "context" | "prefix", string>>>({});
  const [asking, setAsking] = useState<"leave" | "delete" | null>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [chain, setChain] = useState<string | null>(null);
  const limits = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!toLimits) return;
    const show = (): void => limits.current?.scrollIntoView({ block: "start" });
    show();
    // Once more after the sections above have loaded and grown.
    const later = window.setTimeout(show, 600);
    return () => window.clearTimeout(later);
  }, [toLimits]);
  const limit = Number(chain);
  const chainBad = chain !== null && !(Number.isInteger(limit) && limit >= 1 && limit <= 100);
  const changed = (chain !== null && chain !== String(workspace.chainLimit ?? 10)) || Object.entries(draft).some(([key, value]) => value !== (workspace[key as keyof typeof draft] ?? ""));
  const value = (key: keyof typeof draft): string => draft[key] ?? workspace[key] ?? "";
  const soleOwner = workspace.role === "owner" && state.members.filter((one) => one.role === "owner").length < 2;

  const field = (key: keyof typeof draft, label: string, hint: string, rows = 0, max = 80): ReactNode => {
    const props = {
      id: `setting-${key}`,
      value: value(key),
      maxLength: max,
      readOnly: !rights.settings,
      onChange: (event: { target: { value: string } }) => setDraft({ ...draft, [key]: key === "prefix" ? event.target.value.toUpperCase() : event.target.value }),
    };
    return (
      <div className="mb-3">
        <label htmlFor={props.id} className={FIELD_LABEL}>
          {label}
        </label>
        {rows === 0 ? (
          <input {...props} className={`mt-1 w-full ${FIELD}`} />
        ) : (
          <textarea {...VERBATIM_FIELD} {...props} rows={rows} className="mt-1 w-full resize-y rounded-md border border-edge-strong bg-surface p-3 text-sm outline-none" />
        )}
        {hint !== "" && <p className="mt-1 text-xs text-faint">{hint}</p>}
      </div>
    );
  };

  /** Whether it was taken: what was typed stays until then. */
  const save = async (): Promise<boolean> => {
    setError(null);
    const name = draft.name?.trim();
    if (name === "") {
      setError("A workspace needs a name.");
      return false;
    }
    try {
      await store.client.patchWorkspace(workspace.id, { ...draft, ...(name !== undefined && { name }), ...(chain !== null && { chainLimit: limit }) });
      await store.enter(workspace.slug);
      toast("ok", "Saved");
      return true;
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(errorText(cause));
      return false;
    }
  };

  const confirm = async (): Promise<void> => {
    const act = asking;
    setAsking(null);
    const done = await store.act((w) => (act === "delete" ? store.client.deleteWorkspace(w, typed) : store.client.leaveWorkspace(w)));
    if (done) await store.left(workspace.id, "self");
  };

  return (
    <>
      <Section title="Workspace" first>
        {!rights.settings && <p className="mb-3 text-xs text-muted">Only an owner or an admin changes these.</p>}
        {rights.settings && <Picture workspace={workspace} />}
        {field("name", "Name", "")}
        <p className="mb-3 text-xs text-muted">
          Address: <code>{workspace.slug}</code>
        </p>
        {workspace.description !== undefined && field("description", "Description", "", 3, 32_000)}
        {workspace.context !== undefined && field("context", "Context for agents", "What every agent here should know.", 5, 16_000)}
        {field("prefix", "Task prefix", "Changing it renames every task's key.", 0, 10)}
        {workspace.chainLimit !== undefined && (
          <div className="mb-3">
            <label htmlFor="setting-chain" className={FIELD_LABEL}>
              Chain limit
            </label>
            <input
              id="setting-chain"
              type="number"
              min={1}
              max={100}
              readOnly={!rights.settings}
              value={chain ?? String(workspace.chainLimit)}
              onChange={(event) => setChain(event.target.value)}
              aria-invalid={chainBad}
              className={`mt-1 w-32 ${FIELD} block`}
            />
            <p className={`mt-1 text-xs ${chainBad ? "text-danger" : "text-faint"}`}>How many runs agents may start from one another before a person has to step in: 1 to 100.</p>
          </div>
        )}
        {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
        {rights.settings && (
          <Button tone="primary" disabled={!changed || chainBad} onClick={() => void save().then((taken) => taken && (setDraft({}), setChain(null)))}>
            Save
          </Button>
        )}
      </Section>
      <Section title="Labels">
        <LabelList writes={rights.write} />
      </Section>
      {rights.write && (
        <Section title="Statuses">
          <StatusList writes={rights.settings} />
        </Section>
      )}
      {workspace.childDone !== undefined && (
        <Section title="Automation">
          <label className="flex min-h-9 items-start gap-2 text-sm">
            <input
              type="checkbox"
              className={CHECKBOX}
              checked={workspace.childDone}
              disabled={!rights.settings}
              onChange={(event) => {
                const childDone = event.target.checked;
                void store.act((w) => store.client.patchWorkspace(w, { childDone })).then((done) => {
                  if (done) void store.enter(workspace.slug);
                });
              }}
            />
            <span>Start the parent's agent when its subtasks, or a whole stage of them, are done.</span>
          </label>
        </Section>
      )}
      {rights.write && (
        <Section title="Quick actions">
          <QuickActions />
        </Section>
      )}
      {rights.write && <QuietSection workspace={workspace} />}
      {rights.write && (
        <div ref={limits}>
          <LimitsSection />
        </div>
      )}
      <CodeSettings workspace={workspace} />
      {rights.write && <MessengersSection />}
      {rights.settings && (
        <Section title="Connected programs">
          <WorkspaceConnections w={workspace.id} />
        </Section>
      )}
      <NotificationsSection />
      <Section title="Leave">
        {soleOwner ? (
          <p className="text-sm text-muted">You are the only owner. Make somebody else an owner before leaving.</p>
        ) : (
          <DangerButton icon={LogOut} onClick={() => setAsking("leave")}>Leave workspace</DangerButton>
        )}
      </Section>
      {rights.delete && (
        <Section title="Delete">
          <p className="mb-2 text-sm text-muted">Every task, project and run of it goes. This cannot be undone.</p>
          <DangerButton
            icon={Trash2}
            onClick={() => {
              setTyped("");
              setAsking("delete");
            }}
          >
            Delete workspace
          </DangerButton>
        </Section>
      )}
      {asking !== null && (
        <Modal
          title={asking === "delete" ? `Delete ${workspace.name}?` : `Leave ${workspace.name}?`}
          onClose={() => setAsking(null)}
          footer={
            <>
              <Button onClick={() => setAsking(null)}>Cancel</Button>
              <DangerButton icon={asking === "delete" ? Trash2 : LogOut} disabled={asking === "delete" && typed !== workspace.name} onClick={() => void confirm()}>
                {asking === "delete" ? "Delete" : "Leave"}
              </DangerButton>
            </>
          }
        >
          {asking === "delete" ? (
            <>
              <label htmlFor="delete-name" className={FIELD_LABEL}>
                Type the workspace's name to confirm
              </label>
              <input {...VERBATIM_FIELD} id="delete-name" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder={workspace.name} className={`mt-1 w-full ${FIELD}`} />
            </>
          ) : (
            <p className="text-sm">Your agents here are archived and your runs stopped. You can return by a new invitation.</p>
          )}
        </Modal>
      )}
    </>
  );
}

const PICTURE_BYTES = 256 * 1024;

function Picture({ workspace }: { workspace: Workspace }): ReactNode {
  const { store } = useApp();
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const send = async (work: (w: string) => Promise<void>): Promise<void> => {
    if (await store.act(work)) await store.rereadWorkspaces();
  };
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <WorkspaceMark workspace={workspace} />
      <Button onClick={() => picker.current?.click()}>{workspace.avatar ? "Change picture" : "Upload a picture"}</Button>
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
      {workspace.avatar && (
        <Button tone="ghost" onClick={() => void send((w) => store.client.removeWorkspacePicture(w))}>
          Remove picture
        </Button>
      )}
      {error !== null && <span role="alert" className="text-xs text-danger">{error}</span>}
    </div>
  );
}
