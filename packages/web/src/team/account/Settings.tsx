import { useState, type FormEvent, type ReactNode } from "react";
import type { SettingsAnswer } from "../../cp.js";
import {
  canResetField, fieldOrigin, mailTrouble, originText, secretFieldText, seedPublicUrl, senderMismatch, smtpProblem, type ConfigField, type SmtpDraft,
} from "../../instance.js";
import { controlPlaneOrigin } from "../../native.js";
import { fleetMachineLimitNotice, HARD_MACHINE_CEILING, machineLimitProblem, MACHINE_LIMIT_KEY } from "../../quota.js";
import { Button, Dropdown, Spinner } from "../../ui/bits";
import { CHECKBOX, Field } from "../../ui/kit/Field";
import { toast } from "../../ui/Toast";
import { Section } from "../people/TeamPage.js";
import { Ask, Pending, ROW, Secret, TextField, useAccountApi, useLoad, useRefusal } from "./bits.js";
import { mailPatch } from "./words.js";

const OPEN = "registration.enabled";
const DOMAINS = "registration.email_domains";

type Patch = { set?: Record<string, string>; clear?: string[] };
/** Writes and adopts the answer; false where the server refused, which has then been said. */
type Save = (patch: Patch) => Promise<boolean>;

const fieldOf = (answer: SettingsAnswer, key: string): ConfigField | undefined => answer.settings.find((field) => field.key === key);
const valueOf = (answer: SettingsAnswer, key: string): string => fieldOf(answer, key)?.value ?? "";
const patchOf = (key: string, value: string): Patch => (value.trim() === "" ? { clear: [key] } : { set: { [key]: value.trim() } });

export function Settings(): ReactNode {
  const api = useAccountApi();
  const refusal = useRefusal();
  const settings = useLoad(() => api.settings());
  const [busy, setBusy] = useState(false);
  const answer = settings.data;
  if (answer === null) {
    return (
      <Section title="Sign-up, machines and mail">
        <Pending of={settings} />
      </Section>
    );
  }
  const save: Save = async (patch) => {
    setBusy(true);
    try {
      settings.set(await api.saveSettings(patch));
      toast("ok", "Saved.");
      return true;
    } catch (cause) {
      const words = refusal(cause);
      if (words !== null) toast("error", words);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Signup answer={answer} save={save} busy={busy} />
      <Machines answer={answer} save={save} busy={busy} />
      <Mail answer={answer} save={save} busy={busy} />
      <Provisioning />
    </>
  );
}

/** Where a value came from, and the way back to the environment's. */
function Origin({ field, save }: { field: ConfigField | undefined; save: Save }): ReactNode {
  if (field === undefined || (fieldOrigin(field) !== "env" && !canResetField(field))) return null;
  return (
    <span className="text-2xs text-faint">
      {originText(fieldOrigin(field))}
      {canResetField(field) && (
        <button type="button" onClick={() => void save({ clear: [field.key] })} className="tap ml-2 underline underline-offset-2 hover:text-fg">
          Reset
        </button>
      )}
    </span>
  );
}

interface Part {
  answer: SettingsAnswer;
  save: Save;
  busy: boolean;
}

function Signup({ answer, save, busy }: Part): ReactNode {
  const [opening, setOpening] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const domains = draft ?? valueOf(answer, DOMAINS);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (draft !== null) void save(patchOf(DOMAINS, draft)).then((done) => done && setDraft(null));
  };
  return (
    <Section title="Who may sign up">
      <label className="flex min-h-9 items-start gap-2 text-sm">
        <input
          type="checkbox"
          className={CHECKBOX}
          checked={answer.registration.enabled}
          disabled={busy}
          // Only opening, which widens who gets in, is asked about.
          onChange={(event) => (event.target.checked ? setOpening(true) : void save({ set: { [OPEN]: "false" } }))}
        />
        <span>
          Open registration
          <span className="block text-xs text-muted">{answer.registration.enabled ? "Anyone who reaches this server may make an account." : "Only an admin adds people."}</span>
        </span>
      </label>
      <form onSubmit={submit} className="mt-3 flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <TextField label="Allowed email domains" value={domains} onChange={setDraft} placeholder="example.com" hint="Comma-separated; empty allows any." />
        </div>
        <Button type="submit" disabled={busy || draft === null || draft === valueOf(answer, DOMAINS)} className="mb-5">Save</Button>
      </form>
      <Origin field={fieldOf(answer, DOMAINS)} save={save} />
      {opening && (
        <Ask
          title="Open registration to anyone?"
          label="Open"
          onClose={() => setOpening(false)}
          run={async () => {
            await save({ set: { [OPEN]: "true" } });
            setOpening(false);
          }}
        >
          <p className="text-sm text-muted">{answer.mail.configured ? "A new address is confirmed by mail." : "Without email nobody is verified."}</p>
        </Ask>
      )}
    </Section>
  );
}

function Machines({ answer, save, busy }: Part): ReactNode {
  const stored = valueOf(answer, MACHINE_LIMIT_KEY);
  const [draft, setDraft] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const value = draft ?? stored;
  const problem = machineLimitProblem(value);
  const cost = draft !== null && problem === null ? fleetMachineLimitNotice(stored, value) : null;
  const write = (): Promise<void> => save(patchOf(MACHINE_LIMIT_KEY, value)).then((done) => {
    if (done) setDraft(null);
  });
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (draft === null || problem !== null) return;
    if (cost === null) void write();
    else setConfirming(true);
  };
  return (
    <Section title="Machines">
      <form onSubmit={submit} className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <TextField label="Machines per person" value={value} onChange={setDraft} error={problem} hint={`Empty allows ${HARD_MACHINE_CEILING}.`} />
        </div>
        <Button type="submit" disabled={busy || draft === null || draft === stored || problem !== null} className="mb-5">Save</Button>
      </form>
      <Origin field={fieldOf(answer, MACHINE_LIMIT_KEY)} save={save} />
      {confirming && cost !== null && (
        <Ask
          title="Lower the limit?"
          label="Save limit"
          onClose={() => setConfirming(false)}
          run={async () => {
            await write();
            setConfirming(false);
          }}
        >
          <p className="text-sm">{cost}</p>
        </Ask>
      )}
    </Section>
  );
}

const SECURITY: readonly { value: string; label: string }[] = [
  { value: "starttls", label: "STARTTLS (port 587)" },
  { value: "implicit_tls", label: "TLS (port 465)" },
  { value: "plaintext", label: "None (local relay only)" },
];

const draftOf = (answer: SettingsAnswer): SmtpDraft => ({
  host: valueOf(answer, "smtp.host"), port: valueOf(answer, "smtp.port"), security: valueOf(answer, "smtp.security") || "starttls",
  username: valueOf(answer, "smtp.username"), from: valueOf(answer, "mail.from"), publicUrl: valueOf(answer, "mail.public_url"),
});

function Mail({ answer, save, busy }: Part): ReactNode {
  const [edited, setEdited] = useState<SmtpDraft | null>(null);
  const [password, setPassword] = useState("");
  const [removing, setRemoving] = useState(false);
  // An unset public address is offered this page's own, and counts as a change to save.
  const seed = seedPublicUrl(draftOf(answer), fieldOf(answer, "mail.public_url"), controlPlaneOrigin());
  const draft = edited ?? seed.draft;
  const dirty = edited !== null || password !== "" || (seed.dirty && valueOf(answer, "smtp.host") !== "");
  const problem = smtpProblem(draft);
  const secret = fieldOf(answer, "smtp.password");
  const trouble = mailTrouble(answer.mail.delivery);
  const edit = (patch: Partial<SmtpDraft>): void => setEdited({ ...draft, ...patch });
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (busy || problem !== null || !dirty) return;
    void save(mailPatch(draft, password)).then((done) => {
      if (!done) return;
      setEdited(null);
      setPassword("");
    });
  };
  const field = (key: string, name: keyof SmtpDraft, label: string, placeholder: string, hint?: string): ReactNode => (
    <div>
      <TextField label={label} value={draft[name]} onChange={(next) => edit({ [name]: next })} placeholder={placeholder} hint={hint} />
      <Origin field={fieldOf(answer, key)} save={save} />
    </div>
  );

  return (
    <Section title="Mail">
      {trouble !== null && (
        <p role="alert" className="mb-3 rounded-md border border-edge-strong bg-raised p-3 text-sm">
          {trouble.text}
          {answer.mail.delivery?.lastError != null && trouble.kind !== "backlog" && <span className="mt-1 block font-mono text-xs wrap-anywhere text-muted">{answer.mail.delivery.lastError}</span>}
        </p>
      )}
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {field("smtp.host", "host", "SMTP server", "smtp.example.com")}
          {field("smtp.port", "port", "Port", "587")}
          <Field label="Security">
            {({ id, labelledBy, describedBy }) => (
              <Dropdown
                id={id}
                labelledBy={labelledBy}
                describedBy={describedBy}
                items={SECURITY}
                value={draft.security}
                onChange={(next) => edit({ security: next })}
                trigger={<span className="truncate">{SECURITY.find((one) => one.value === draft.security)?.label ?? draft.security}</span>}
              />
            )}
          </Field>
          {field("smtp.username", "username", "Username", "post@example.com")}
          <div>
            <TextField
              label="Mail password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={setPassword}
              hint={secretFieldText(secret) ?? undefined}
              placeholder={secret?.set === true ? "Leave empty to keep it" : "App password"}
            />
            {secret?.set === true && (
              <button type="button" onClick={() => setRemoving(true)} className="tap text-2xs text-muted underline underline-offset-2 hover:text-fg">
                Remove the stored password
              </button>
            )}
          </div>
          {field("mail.from", "from", "From address", "post@example.com")}
          {field("mail.public_url", "publicUrl", "Public address", controlPlaneOrigin(), "Links in mail point here.")}
        </div>
        {senderMismatch(draft) && <p className="text-xs text-muted">From address differs from the username; many providers refuse that.</p>}
        {problem !== null && <p className="text-sm text-danger">{problem}</p>}
        {!answer.mail.configured && edited === null && answer.mail.problems.map((sentence) => <p key={sentence} className="text-xs text-muted">{sentence}</p>)}
        <div className="flex justify-end">
          <Button type="submit" tone="primary" disabled={busy || problem !== null || !dirty}>{busy ? <Spinner /> : "Save mail settings"}</Button>
        </div>
      </form>
      <TestMail configured={answer.mail.configured} />
      {removing && (
        <Ask
          title="Remove the stored password?"
          label="Remove"
          onClose={() => setRemoving(false)}
          run={async () => {
            await save({ clear: ["smtp.password"] });
            setRemoving(false);
          }}
        />
      )}
    </Section>
  );
}

/** Sends with what is stored, never with what the form holds. */
function TestMail({ configured }: { configured: boolean }): ReactNode {
  const api = useAccountApi();
  const refusal = useRefusal();
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (busy || !configured) return;
    setBusy(true);
    setSaid(null);
    void api
      .testMail(to.trim() === "" ? undefined : to.trim())
      .then(
        (queued) => setSaid({ ok: true, text: `Queued to ${queued.to}.` }),
        (cause: unknown) => {
          const words = refusal(cause);
          if (words !== null) setSaid({ ok: false, text: words });
        },
      )
      .finally(() => setBusy(false));
  };
  return (
    <form onSubmit={submit} className="mt-4 flex items-end gap-2 border-t border-edge pt-4">
      <div className="min-w-0 flex-1">
        <TextField
          label="Send a test to"
          type="email"
          value={to}
          onChange={setTo}
          placeholder="Your own address"
          hint={!configured ? "Set the server and save first." : said === null ? undefined : <span className={said.ok ? "" : "text-danger"}>{said.text}</span>}
        />
      </div>
      <Button type="submit" disabled={busy || !configured}>{busy ? <Spinner /> : "Send"}</Button>
    </form>
  );
}

function Provisioning(): ReactNode {
  const api = useAccountApi();
  const has = useLoad(() => api.hasProvisioningKey());
  const [asking, setAsking] = useState(false);
  const [minted, setMinted] = useState<string | null>(null);
  return (
    <Section title="Provisioning key">
      {has.data === null ? (
        <Pending of={has} />
      ) : (
        <div className={ROW}>
          <span className="min-w-0 flex-1 text-sm">{has.data ? "A key exists." : "None."}</span>
          <Button size="sm" onClick={() => setAsking(true)}>{has.data ? "Replace" : "Make a key"}</Button>
        </div>
      )}
      <p className="mt-1 text-xs text-muted">For a script that sets up people and their machines.</p>
      {asking && (
        <Ask
          title={has.data === true ? "Replace the provisioning key?" : "Make a provisioning key?"}
          label={has.data === true ? "Replace" : "Make a key"}
          onClose={() => setAsking(false)}
          run={async () => {
            setMinted((await api.mintProvisioningKey()).key);
            setAsking(false);
            has.reload();
          }}
        >
          <p className="text-sm text-muted">{has.data === true ? "The current key stops working, and anything provisioning with it stops." : "It is shown once."}</p>
        </Ask>
      )}
      {minted !== null && <Secret title="Provisioning key" value={minted} note="Shown once. Never store it on a daemon host." onClose={() => setMinted(null)} />}
    </Section>
  );
}
