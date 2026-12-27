import { Segments } from "@reemoat/ui";
import { useId, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Dropdown, FIELD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { FIELD_LABEL } from "../../ui/kit/Field";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { copy, Modal } from "../parts";
import { rightsOf } from "../roles";
import { KEY_STEPS, keyField, kindName, mayConnect, refusalWords, SCAN_STEPS, SLACK_MANIFEST } from "./model";
import { ScanSignin } from "./ScanSignin";
import type { KindOffer, Messengers } from "./types";

export interface Preset {
  agentId?: string;
  kind?: string;
}

/** Connecting a bot, or replacing the keys of one: the agent and kind preset are then fixed. */
export function ConnectDialog({ data, preset, onClose, onChanged }: { data: Messengers; preset: Preset; onClose: () => void; onChanged: () => void }): ReactNode {
  const { state } = useApp();
  const administers = rightsOf(state.workspace?.role).settings;
  const owns = (agentId: string): boolean => state.agents.find((one) => one.id === agentId)?.owner?.id === state.me?.id;
  const kindsFor = (agentId: string): KindOffer[] => data.kinds.filter((one) => mayConnect(one.kind, administers, owns(agentId)));
  const agents = state.agents.filter((one) => !one.archived && kindsFor(one.id).length > 0);
  const [agentId, setAgentId] = useState(preset.agentId ?? agents[0]?.id ?? "");
  const [chosen, setChosen] = useState(preset.kind ?? "");
  const kinds = kindsFor(agentId);
  const offer = kinds.find((one) => one.kind === chosen) ?? kinds[0];
  const held = data.bots.find((one) => one.agentId === agentId && one.kind === offer?.kind && one.status === "active");
  const replacing = preset.kind !== undefined && held !== undefined;
  const title = replacing ? `New keys for ${kindName(preset.kind!)}` : "Connect a bot";

  return (
    <Modal title={title} onClose={onClose}>
      {agents.length === 0 ? (
        <p className="text-sm text-muted">There is no agent you may connect a bot to. An owner or an admin of the workspace can.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {preset.agentId === undefined && <Choose label="Agent" items={agents.map((one) => ({ value: one.id, label: one.name }))} value={agentId} onChange={setAgentId} />}
          {preset.kind === undefined && offer !== undefined && <Choose label="Messenger" items={kinds.map((one) => ({ value: one.kind, label: kindName(one.kind) }))} value={offer.kind} onChange={setChosen} />}
          {offer === undefined ? (
            <p className="text-sm text-muted">You may not connect a messenger to this agent.</p>
          ) : (
            <Way key={`${agentId} ${offer.kind}`} agentId={agentId} offer={offer} replacing={held !== undefined} onClose={onClose} onChanged={onChanged} />
          )}
        </div>
      )}
    </Modal>
  );
}

function Choose({ label, items, value, onChange }: { label: string; items: { value: string; label: string }[]; value: string; onChange: (next: string) => void }): ReactNode {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span id={id} className={FIELD_LABEL}>{label}</span>
      <Dropdown title={label} labelledBy={id} items={items} value={value} onChange={onChange} trigger={<span className="truncate">{items.find((one) => one.value === value)?.label ?? "Choose…"}</span>} />
    </div>
  );
}

function Way({ agentId, offer, replacing, onClose, onChanged }: { agentId: string; offer: KindOffer; replacing: boolean; onClose: () => void; onChanged: () => void }): ReactNode {
  const [scan, setScan] = useState(offer.connect !== "keys");
  // As it stood when the form opened: the bot it connects must not turn the form into a refusal.
  const [had] = useState(replacing);
  const steps = (scan ? SCAN_STEPS : KEY_STEPS)[offer.kind] ?? [];
  if (scan && had) return <p className="text-sm text-muted">This agent already has a {kindName(offer.kind)} bot. Disconnect it before scanning for another.</p>;
  return (
    <>
      {offer.connect === "both" && (
        <div role="group" aria-label="How to connect" className="flex flex-wrap gap-2">
          <Segments label="Connect by" items={[{ value: "scan", label: "Scan a code" }, { value: "paste", label: "Paste keys" }]} value={scan ? "scan" : "paste"} onChange={(next) => setScan(next === "scan")} />
        </div>
      )}
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {!scan && offer.kind === "slack" && (
        <div className="flex flex-col items-start gap-2">
          <Button size="sm" tone="ghost" onClick={() => copy(SLACK_MANIFEST, "Manifest")}>Copy the app manifest</Button>
          <pre tabIndex={0} aria-label="Slack app manifest" className="max-h-48 w-full overflow-auto rounded-md bg-raised p-3 text-xs">{SLACK_MANIFEST}</pre>
        </div>
      )}
      {!offer.filesOut && <p className="text-xs text-muted">{kindName(offer.kind)} gets no files back from the agent. They stay in reemoat.</p>}
      {scan ? <ScanSignin agentId={agentId} kind={offer.kind} onDone={() => (onChanged(), onClose())} /> : <KeysForm agentId={agentId} offer={offer} replacing={replacing} onClose={onClose} onChanged={onChanged} />}
    </>
  );
}

function KeysForm({ agentId, offer, replacing, onClose, onChanged }: { agentId: string; offer: KindOffer; replacing: boolean; onClose: () => void; onChanged: () => void }): ReactNode {
  const { store, state } = useApp();
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = offer.keys.every((name) => (keys[name] ?? "").trim() !== "");

  const send = async (): Promise<void> => {
    const sent = keys;
    // The page keeps no key once it has gone, whatever the answer.
    setKeys({});
    setBusy(true);
    setError(null);
    try {
      const bot = await store.client.messengers.connect(state.workspace!.id, agentId, offer.kind, sent);
      toast("ok", `${kindName(offer.kind)} bot ${bot.name} connected`);
      onChanged();
      onClose();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(refusalWords(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (full && !busy) void send();
      }}
    >
      {offer.keys.map((name) => {
        const field = keyField(name);
        return (
          <label key={name} className={FIELD_LABEL}>
            {field.label}
            <input
              {...VERBATIM_FIELD}
              type={field.hidden ? "password" : "text"}
              autoComplete="off"
              maxLength={4000}
              value={keys[name] ?? ""}
              onChange={(event) => setKeys({ ...keys, [name]: event.target.value })}
              className={`mt-1 block w-full ${FIELD}`}
            />
          </label>
        );
      })}
      <p className="text-xs text-faint">{replacing ? "The new keys replace the old ones. Saved keys are never shown again." : "Keys are saved sealed on the server and never shown again."}</p>
      {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
      <div className="flex justify-end">
        <Button size="sm" type="submit" tone={replacing ? "finish" : "primary"} disabled={!full || busy}>{busy ? "Checking the keys…" : replacing ? "Replace keys" : "Connect"}</Button>
      </div>
    </form>
  );
}
