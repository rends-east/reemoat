import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { SettingsAnswer } from "../../cp.js";
import {
  canResetField, fieldOrigin, mailTrouble, originText, secretFieldText, seedPublicUrl, senderMismatch, smtpProblem, type ConfigField, type SmtpDraft,
} from "../../instance.js";
import { fleetMachineLimitNotice, HARD_MACHINE_CEILING, machineLimitProblem, MACHINE_LIMIT_KEY } from "../../quota.js";
import { Button, Foot, FormGroup, FormRow, Inline, Notice, QuietPick, Stack, Switch, Text } from "@reemoat/ui";
import { toast } from "../../ui/Toast";
import { Ask, Pending, Secret, TextRow, useAccountApi, useLoad, useRefusal } from "./bits.js";
import { mailPatch } from "./words.js";

const OPEN = "registration.enabled";
const DOMAINS = "registration.email_domains";

type Patch = { set?: Record<string, string>; clear?: string[] };
/** Writes and adopts the answer: null where it was kept, the words where the server refused. */
type Save = (patch: Patch) => Promise<string | null>;

/** What a part of the page has to say when the page's one Save is pressed: whether it changed, and how to write it. Each part is written by itself, so a refusal of one leaves the others kept. */
interface Entry {
  dirty: boolean;
  run: () => Promise<string | null>;
}
const Collect = createContext<((id: string, entry: Entry) => void) | null>(null);
function useCollect(id: string, entry: Entry): void {
  const register = useContext(Collect);
  const latest = useRef(entry);
  latest.current = entry;
  useEffect(() => {
    register?.(id, { dirty: entry.dirty, run: () => latest.current.run() });
  }, [register, id, entry.dirty]);
}

const fieldOf = (answer: SettingsAnswer, key: string): ConfigField | undefined => answer.settings.find((field) => field.key === key);
const valueOf = (answer: SettingsAnswer, key: string): string => fieldOf(answer, key)?.value ?? "";
const patchOf = (key: string, value: string): Patch => (value.trim() === "" ? { clear: [key] } : { set: { [key]: value.trim() } });

export function Settings(): ReactNode {
  const api = useAccountApi();
  const refusal = useRefusal();
  const settings = useLoad(() => api.settings());
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(0);
  const entries = useRef(new Map<string, Entry>());
  const register = useCallback((id: string, entry: Entry): void => {
    entries.current.set(id, entry);
    setChanged((n) => n + 1);
  }, []);
  const answer = settings.data;
  if (answer === null) return <Pending of={settings} />;
  const save: Save = async (patch) => {
    try {
      settings.set(await api.saveSettings(patch));
      return null;
    } catch (cause) {
      return refusal(cause) ?? "";
    }
  };
  /** A press that is its own act (Reset, Remove): said at once. */
  const now = async (patch: Patch): Promise<void> => {
    setBusy(true);
    const words = await save(patch);
    setBusy(false);
    if (words === null) toast("ok", "Saved.");
    else if (words !== "") toast("error", words);
  };
  const anything = [...entries.current.values()].some((one) => one.dirty);
  const saveAll = async (): Promise<void> => {
    setBusy(true);
    let failed = 0;
    let kept = 0;
    for (const one of entries.current.values()) {
      if (!one.dirty) continue;
      const words = await one.run();
      if (words === null) kept += 1;
      else failed += 1;
    }
    setBusy(false);
    if (failed === 0 && kept > 0) toast("ok", "Saved.");
    else if (failed > 0) toast("error", kept > 0 ? "Some were saved; the rest are marked." : "Nothing was saved; the faults are marked.");
  };
  void changed;
  return (
    <Collect value={register}>
      <Stack gap="s">
        <Signup answer={answer} save={save} now={now} busy={busy} />
        <Machines answer={answer} save={save} now={now} busy={busy} />
        <Mail answer={answer} save={save} now={now} busy={busy} />
        <Provisioning />
        <Foot>
          <Button wide kind="finish" busy={busy} disabled={!anything} onClick={() => void saveAll()}>Save</Button>
        </Foot>
      </Stack>
    </Collect>
  );
}

/** Where a value came from, and the way back to the environment's. */
function Origin({ field, now }: { field: ConfigField | undefined; now: (patch: Patch) => Promise<void> }): ReactNode {
  if (field === undefined || (fieldOrigin(field) !== "env" && !canResetField(field))) return null;
  return (
    <Inline gap="xs">
      <Text role="caption" tone="faint">{originText(fieldOrigin(field))}</Text>
      {canResetField(field) && <Button size="sm" kind="quiet" onClick={() => void now({ clear: [field.key] })}>Reset</Button>}
    </Inline>
  );
}

interface Part {
  answer: SettingsAnswer;
  save: Save;
  now: (patch: Patch) => Promise<void>;
  busy: boolean;
}

function Signup({ answer, save, now, busy }: Part): ReactNode {
  const [opening, setOpening] = useState(false);
  const [open, setOpen] = useState<boolean | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [fault, setFault] = useState<string | null>(null);
  const domains = draft ?? valueOf(answer, DOMAINS);
  const shownOpen = open ?? answer.registration.enabled;
  const dirty = (open !== null && open !== answer.registration.enabled) || (draft !== null && draft !== valueOf(answer, DOMAINS));
  useCollect("signup", {
    dirty,
    run: async () => {
      const set: Record<string, string> = {};
      const clear: string[] = [];
      if (open !== null && open !== answer.registration.enabled) set[OPEN] = String(open);
      if (draft !== null && draft !== valueOf(answer, DOMAINS)) {
        const one = patchOf(DOMAINS, draft);
        Object.assign(set, one.set ?? {});
        clear.push(...(one.clear ?? []));
      }
      const words = await save({ set, clear });
      setFault(words === "" ? null : words);
      if (words === null) {
        setOpen(null);
        setDraft(null);
      }
      return words;
    },
  });
  return (
    <Stack gap="s">
      <FormGroup title="Who may sign up" note="Comma-separated; empty allows any.">
        <FormRow label="Open registration">
          <Switch
            label="Open registration"
            on={shownOpen}
            disabled={busy}
            // Only opening, which widens who gets in, is asked about.
            onChange={(next) => (next ? setOpening(true) : setOpen(false))}
          />
        </FormRow>
        <TextRow label="Allowed email domains" value={domains} onChange={setDraft} placeholder="example.com" error={fault} />
      </FormGroup>
      <Origin field={fieldOf(answer, DOMAINS)} now={now} />
      {opening && (
        <Ask
          title="Open registration to anyone?"
          label="Open"
          onClose={() => setOpening(false)}
          run={async () => {
            setOpen(true);
            setOpening(false);
          }}
        >
          <Text tone="muted" as="p">{answer.mail.configured ? "A new address is confirmed by mail." : "Without email nobody is verified."}</Text>
        </Ask>
      )}
    </Stack>
  );
}

function Machines({ answer, save, now, busy }: Part): ReactNode {
  const stored = valueOf(answer, MACHINE_LIMIT_KEY);
  const [draft, setDraft] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<((yes: boolean) => void) | null>(null);
  const [fault, setFault] = useState<string | null>(null);
  const value = draft ?? stored;
  const problem = machineLimitProblem(value);
  const cost = draft !== null && problem === null ? fleetMachineLimitNotice(stored, value) : null;
  const dirty = draft !== null && draft !== stored;
  useCollect("machines", {
    dirty,
    run: async () => {
      if (problem !== null) return problem;
      if (cost !== null && !(await new Promise<boolean>((resolve) => setConfirming(() => resolve)))) return "";
      const words = await save(patchOf(MACHINE_LIMIT_KEY, value));
      setFault(words === "" ? null : words);
      if (words === null) setDraft(null);
      return words;
    },
  });
  return (
    <Stack gap="s">
      <FormGroup title="Machines" note={problem === null ? `Empty allows ${HARD_MACHINE_CEILING}.` : undefined}>
        <TextRow label="Machines per person" value={value} onChange={setDraft} error={problem ?? fault} />
      </FormGroup>
      <Origin field={fieldOf(answer, MACHINE_LIMIT_KEY)} now={now} />
      {confirming !== null && cost !== null && (
        <Ask
          title="Lower the limit?"
          label="Save limit"
          onClose={() => {
            confirming(false);
            setConfirming(null);
          }}
          run={async () => {
            confirming(true);
            setConfirming(null);
          }}
        >
          <Text as="p">{cost}</Text>
        </Ask>
      )}
      {busy && null}
    </Stack>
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

function Mail({ answer, save, now, busy }: Part): ReactNode {
  const [edited, setEdited] = useState<SmtpDraft | null>(null);
  const [password, setPassword] = useState("");
  const [removing, setRemoving] = useState(false);
  const [fault, setFault] = useState<string | null>(null);
  // An unset public address is offered this page's own, and counts as a change to save.
  const seed = seedPublicUrl(draftOf(answer), fieldOf(answer, "mail.public_url"), window.location.origin);
  const draft = edited ?? seed.draft;
  const dirty = edited !== null || password !== "" || (seed.dirty && valueOf(answer, "smtp.host") !== "");
  const problem = smtpProblem(draft);
  const secret = fieldOf(answer, "smtp.password");
  const trouble = mailTrouble(answer.mail.delivery);
  const edit = (patch: Partial<SmtpDraft>): void => setEdited({ ...draft, ...patch });
  useCollect("mail", {
    dirty,
    run: async () => {
      if (problem !== null) {
        setFault(problem);
        return problem;
      }
      const words = await save(mailPatch(draft, password));
      setFault(words === "" ? null : words);
      if (words === null) {
        setEdited(null);
        setPassword("");
      }
      return words;
    },
  });
  const field = (name: keyof SmtpDraft, label: string, placeholder: string): ReactNode => (
    <TextRow label={label} value={draft[name]} onChange={(next) => edit({ [name]: next })} placeholder={placeholder} />
  );
  const origins = ["smtp.host", "smtp.port", "smtp.username", "mail.from", "mail.public_url"].map((key) => <Origin key={key} field={fieldOf(answer, key)} now={now} />);

  return (
    <>
      <Stack gap="s">
        {trouble !== null && (
          <div role="alert">
            <Notice tone="warn">
              {trouble.text}
              {answer.mail.delivery?.lastError != null && trouble.kind !== "backlog" && <Text role="small" tone="muted" mono wrap>{answer.mail.delivery.lastError}</Text>}
            </Notice>
          </div>
        )}
        <FormGroup title="Mail" note="Links in mail point here.">
          {field("host", "SMTP server", "smtp.example.com")}
          {field("port", "Port", "587")}
          <FormRow label="Security">
            <QuietPick
              label="Security"
              value={draft.security}
              items={SECURITY}
              onChange={(next) => edit({ security: next })}
              trigger={<span>{SECURITY.find((one) => one.value === draft.security)?.label ?? draft.security}</span>}
              align="right"
              look="words"
            />
          </FormRow>
          {field("username", "Username", "post@example.com")}
          <TextRow
            label="Mail password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={setPassword}
            placeholder={secret?.set === true ? "Leave empty to keep it" : "App password"}
          />
          {field("from", "From address", "post@example.com")}
          {field("publicUrl", "Public address", window.location.origin)}
        </FormGroup>
        {secretFieldText(secret) !== null && <Text role="small" tone="muted" as="p">{secretFieldText(secret)}</Text>}
        {secret?.set === true && (
          <Inline>
            <Button size="sm" kind="quiet" onClick={() => setRemoving(true)}>Remove the stored password</Button>
          </Inline>
        )}
        {origins}
        {senderMismatch(draft) && <Text role="small" tone="muted" as="p">From address differs from the username; many providers refuse that.</Text>}
        {(fault ?? problem) !== null && dirty && <Text tone="danger" as="p">{fault ?? problem}</Text>}
        {!answer.mail.configured && edited === null && answer.mail.problems.map((sentence) => <Text key={sentence} role="small" tone="muted" as="p">{sentence}</Text>)}
        <TestMail configured={answer.mail.configured} />
      </Stack>
      {removing && (
        <Ask
          title="Remove the stored password?"
          label="Remove"
          onClose={() => setRemoving(false)}
          run={async () => {
            await now({ clear: ["smtp.password"] });
            setRemoving(false);
          }}
        />
      )}
      {busy && null}
    </>
  );
}

/** Sends with what is stored, never with what the form holds. */
function TestMail({ configured }: { configured: boolean }): ReactNode {
  const api = useAccountApi();
  const refusal = useRefusal();
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = (): void => {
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
    <Stack gap="xs">
      <FormGroup note={!configured ? "Set the server and save first." : undefined}>
        <TextRow label="Send a test to" type="email" value={to} onChange={setTo} placeholder="Your own address" />
        <FormRow label="Send a test message" kind="act" onPress={submit} />
      </FormGroup>
      {said !== null && <Text role="small" tone={said.ok ? "muted" : "danger"} as="p">{said.text}</Text>}
    </Stack>
  );
}

function Provisioning(): ReactNode {
  const api = useAccountApi();
  const has = useLoad(() => api.hasProvisioningKey());
  const [asking, setAsking] = useState(false);
  const [minted, setMinted] = useState<string | null>(null);
  return (
    <>
      {has.data === null ? (
        <Pending of={has} />
      ) : (
        <FormGroup title="Provisioning key" note="For a script that sets up people and their machines.">
          <FormRow label={has.data ? "A key exists." : "None."}>
            <Button size="sm" kind="secondary" flush="end" onClick={() => setAsking(true)}>{has.data ? "Replace" : "Make a key"}</Button>
          </FormRow>
        </FormGroup>
      )}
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
          <Text tone="muted" as="p">{has.data === true ? "The current key stops working, and anything provisioning with it stops." : "It is shown once."}</Text>
        </Ask>
      )}
      {minted !== null && <Secret title="Provisioning key" value={minted} note="Shown once. Never store it on a daemon host." onClose={() => setMinted(null)} />}
    </>
  );
}
