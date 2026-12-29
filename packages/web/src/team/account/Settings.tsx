import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SettingsAnswer } from "../../cp.js";
import {
  canResetField, domainsProblem, mailTrouble, seedPublicUrl, senderMismatch, smtpProblem, type ConfigField, type SmtpDraft,
} from "../../instance.js";
import { fleetMachineLimitNotice, HARD_MACHINE_CEILING, machineLimitProblem, MACHINE_LIMIT_KEY } from "../../quota.js";
import { Button, Figure, FormGroup, FormRow, Input, Notice, QuietPick, Stack, Switch, Text } from "@reemoat/ui";
import { toast } from "../../ui/Toast";
import { useAct, useField, type Report } from "../settings/kit.js";
import { GithubAppRow } from "../git/AppRow";
import { AllowGroup } from "./GitAllow";
import { Ask, Pending, TextRow, useAccountApi, useLoad, useRefusal } from "./bits.js";
import { mailPatch } from "./words.js";

const OPEN = "registration.enabled";
const DOMAINS = "registration.email_domains";

type Patch = { set?: Record<string, string>; clear?: string[] };
/** Writes and adopts the answer: null where it was kept, the words where the server refused. */
type Save = (patch: Patch) => Promise<string | null>;

const fieldOf = (answer: SettingsAnswer, key: string): ConfigField | undefined => answer.settings.find((field) => field.key === key);
const valueOf = (answer: SettingsAnswer, key: string): string => fieldOf(answer, key)?.value ?? "";
const patchOf = (key: string, value: string): Patch => (value.trim() === "" ? { clear: [key] } : { set: { [key]: value.trim() } });

export function Settings({ report }: { report: Report }): ReactNode {
  const api = useAccountApi();
  const refusal = useRefusal();
  const settings = useLoad(() => api.settings());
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
  /** A press that is its own act (Reset, Remove): said in the head. */
  const now = async (patch: Patch): Promise<void> => {
    report("saving");
    const words = await save(patch);
    report(words === null ? "saved" : "idle");
    if (words !== null && words !== "") toast("error", words);
  };
  const part = { answer, save, now, report };
  return (
    <Stack gap="s">
      <Signup {...part} />
      <Machines {...part} />
      <Mail {...part} />
      <GithubAppRow />
      <AllowGroup />
    </Stack>
  );
}

/** The way back to the environment's, where this row's own value stands over it; else nothing. */
function reset(answer: SettingsAnswer, key: string, now: (patch: Patch) => Promise<void>): ReactNode {
  const field = fieldOf(answer, key);
  if (field === undefined || !canResetField(field)) return undefined;
  return <Button size="sm" kind="quiet" flush="end" onClick={() => void now({ clear: [key] })}>Reset</Button>;
}

interface Part {
  answer: SettingsAnswer;
  save: Save;
  now: (patch: Patch) => Promise<void>;
  report: Report;
}

function Signup({ answer, save, now, report }: Part): ReactNode {
  const [opening, setOpening] = useState(false);
  const [openFault, act] = useAct(report);
  const domains = useField(valueOf(answer, DOMAINS), async (value) => domainsProblem(value) ?? save(patchOf(DOMAINS, value)), report);
  return (
    <>
      <FormGroup title="Who may sign up" wideLabels>
        <FormRow label="Open registration" {...(openFault !== null && { error: openFault })}>
          <Switch
            label="Open registration"
            on={answer.registration.enabled}
            // Only opening, which widens who gets in, is asked about.
            onChange={(next) => (next ? setOpening(true) : void act(() => save({ set: { [OPEN]: "false" } })))}
          />
        </FormRow>
        <FormRow label="Allowed email domains" {...(domains.error !== null && { error: domains.error })} field={<Input bare verbatim label="Allowed email domains" value={domains.value} onChange={domains.change} onBlur={domains.leave} placeholder="Any" />}>
          {reset(answer, DOMAINS, now)}
        </FormRow>
      </FormGroup>
      {opening && (
        <Ask
          title="Open registration to anyone?"
          label="Open"
          onClose={() => setOpening(false)}
          run={async () => {
            await act(() => save({ set: { [OPEN]: "true" } }));
            setOpening(false);
          }}
        >
          <Text tone="muted" as="p">{answer.mail.configured ? "A new address is confirmed by mail." : "Without email nobody is verified."}</Text>
        </Ask>
      )}
    </>
  );
}

function Machines({ answer, save, now, report }: Part): ReactNode {
  const stored = valueOf(answer, MACHINE_LIMIT_KEY);
  const [confirming, setConfirming] = useState<((yes: boolean) => void) | null>(null);
  const [asked, setAsked] = useState("");
  const costOf = (value: string): string | null => (machineLimitProblem(value) === null ? fleetMachineLimitNotice(stored, value) : null);
  const limit = useField(
    stored,
    async (value) => {
      const problem = machineLimitProblem(value);
      if (problem !== null) return problem;
      const cost = costOf(value);
      if (cost !== null) {
        setAsked(cost);
        if (!(await new Promise<boolean>((resolve) => setConfirming(() => resolve)))) return "Not lowered.";
      }
      return save(patchOf(MACHINE_LIMIT_KEY, value));
    },
    report,
    // A question waits for the whole number, not for its first digit.
    (value) => costOf(value) !== null,
  );
  const answered = (yes: boolean): void => {
    confirming?.(yes);
    setConfirming(null);
  };
  return (
    <>
      <FormGroup title="Machines">
        <FormRow label="Machines per person" {...(limit.error !== null && { error: limit.error })}>
          <Figure>
            <Input bare verbatim label="Machines per person" value={limit.value} onChange={limit.change} onBlur={limit.leave} onKeyDown={(event) => event.key === "Enter" && limit.leave()} placeholder={String(HARD_MACHINE_CEILING)} />
          </Figure>
          {reset(answer, MACHINE_LIMIT_KEY, now)}
        </FormRow>
      </FormGroup>
      {confirming !== null && (
        <Ask title="Lower the limit?" label="Save limit" onClose={() => answered(false)} run={async () => answered(true)}>
          <Text as="p">{asked}</Text>
        </Ask>
      )}
    </>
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

/** Which row a refusal or a problem of the mail form speaks of. */
const mailRow = (words: string): keyof SmtpDraft | "password" =>
  /port/i.test(words) && !/public/i.test(words) ? "port"
  : /from/i.test(words) ? "from"
  : /public|url/i.test(words) ? "publicUrl"
  : /password/i.test(words) ? "password"
  : /user/i.test(words) ? "username"
  : /security|auth/i.test(words) ? "security"
  : "host";

function Mail({ answer, save, now, report }: Part): ReactNode {
  const [edited, setEdited] = useState<Partial<SmtpDraft> | null>(null);
  const [password, setPassword] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fault, setFault] = useState<string | null>(null);
  // An unset public address is offered this page's own, and counts as a change to save.
  const seed = seedPublicUrl(draftOf(answer), fieldOf(answer, "mail.public_url"), window.location.origin);
  const draft: SmtpDraft = { ...seed.draft, ...edited };
  const dirty = edited !== null || password !== "" || (seed.dirty && valueOf(answer, "smtp.host") !== "");
  const problem = smtpProblem(draft);
  const stored = fieldOf(answer, "smtp.password")?.set === true;
  const trouble = mailTrouble(answer.mail.delivery);
  const shown = fault ?? (dirty ? problem : null);
  const errorAt = (row: keyof SmtpDraft | "password"): { error?: string } => (shown !== null && mailRow(shown) === row ? { error: shown } : {});
  const edit = (patch: Partial<SmtpDraft>): void => {
    setFault(null);
    setEdited((typed) => ({ ...typed, ...patch }));
  };
  const submit = async (): Promise<void> => {
    if (problem !== null) return setFault(problem);
    setBusy(true);
    report("saving");
    const words = await save(mailPatch(draft, password));
    setBusy(false);
    report(words === null ? "saved" : "idle");
    setFault(words === "" ? null : words);
    if (words !== null) return;
    setEdited(null);
    setPassword("");
    setReplacing(false);
  };
  /** A Reset drops what was typed over that one row too, or the next Save would write it back. */
  const putBack = (name: keyof SmtpDraft) => async (patch: Patch): Promise<void> => {
    setFault(null);
    setEdited((typed) => {
      const rest = { ...typed };
      delete rest[name];
      return Object.keys(rest).length === 0 ? null : rest;
    });
    await now(patch);
  };
  const field = (name: keyof SmtpDraft, key: string, label: string, placeholder: string, note?: string): ReactNode => (
    <FormRow label={label} {...errorAt(name)} {...(note !== undefined && { note })} field={<Input bare verbatim label={label} value={draft[name]} onChange={(next) => edit({ [name]: next })} placeholder={placeholder} />}>
      {reset(answer, key, putBack(name))}
    </FormRow>
  );
  // A missing setting is said by its empty row, and the sender's mismatch by the From row's note.
  const warnings = answer.mail.problems.filter((sentence) => !sentence.includes("is not set") && !sentence.startsWith("mail.from ("));

  const standing = (trouble !== null || warnings.length > 0) && (
    <div {...(trouble !== null && { role: "alert" })}>
      <Notice tone="warn">
        {trouble?.text}
        {trouble !== null && answer.mail.delivery?.lastError != null && trouble.kind !== "backlog" && <Text as="p" role="small" tone="muted" mono wrap>{answer.mail.delivery.lastError}</Text>}
        {warnings.map((sentence) => <Text key={sentence} as="p" wrap>{sentence}</Text>)}
      </Notice>
    </div>
  );

  return (
    <>
      <FormGroup title="Mail" {...(standing !== false && { lead: standing })}>
        {field("host", "smtp.host", "SMTP server", "smtp.example.com")}
        {field("port", "smtp.port", "Port", "587")}
        <FormRow label="Security" {...errorAt("security")}>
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
        {field("username", "smtp.username", "Username", "post@example.com")}
        {stored && !replacing ? (
          <FormRow label="Mail password" value="Set" {...errorAt("password")}>
            <Button size="sm" kind="quiet" onClick={() => setReplacing(true)}>Replace</Button>
            <Button size="sm" kind="quiet" onClick={() => setRemoving(true)}>Remove</Button>
          </FormRow>
        ) : (
          <FormRow
            label="Mail password"
            {...errorAt("password")}
            field={<Input bare verbatim type="password" autoComplete="new-password" label="Mail password" value={password} onChange={setPassword} placeholder="App password" autoFocus={replacing} />}
          />
        )}
        {field("from", "mail.from", "From address", "post@example.com", senderMismatch(draft) ? "From address differs from the username; many providers refuse that." : undefined)}
        {field("publicUrl", "mail.public_url", "Public address", window.location.origin)}
      </FormGroup>
      <Button wide kind="finish" busy={busy} disabled={!dirty} onClick={() => void submit()}>Save mail</Button>
      {answer.mail.configured && <TestMail />}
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
    </>
  );
}

const TRIES = 20;

/** Sends with what is stored, never with what the form holds. */
function TestMail(): ReactNode {
  const api = useAccountApi();
  const refusal = useRefusal();
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const send = async (): Promise<void> => {
    const queued = await api.testMail(to.trim() === "" ? undefined : to.trim());
    setSaid({ ok: true, text: `Sending to ${queued.to}…` });
    for (let tried = 0; tried < TRIES && alive.current; tried += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      const outcome = await api.mailOutcome(queued.id).catch(() => null);
      if (outcome?.sent === true) return setSaid({ ok: true, text: `Sent to ${queued.to}.` });
      if (outcome !== null && outcome.error !== null) return setSaid({ ok: false, text: `Not sent: ${outcome.error}` });
    }
    setSaid({ ok: true, text: `Queued to ${queued.to}.` });
  };
  const submit = (): void => {
    if (busy) return;
    setBusy(true);
    setSaid(null);
    void send()
      .catch((cause: unknown) => {
        const words = refusal(cause);
        if (words !== null) setSaid({ ok: false, text: words });
      })
      .finally(() => setBusy(false));
  };
  return (
    <FormGroup>
      <TextRow label="Send a test to" type="email" value={to} onChange={setTo} placeholder="Your own address" />
      <FormRow label="Send a test message" kind="act" onPress={submit} />
      {said !== null && <FormRow label={<Text role="small" tone={said.ok ? "muted" : "danger"} wrap>{said.text}</Text>} />}
    </FormGroup>
  );
}
