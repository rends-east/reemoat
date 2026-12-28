import { Button, Foot, Form, FormGroup, FormRow, GrowArea, Input, QuietPick, Segments, Stack, Text } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Empty } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { copy } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { KEY_STEPS, keyField, kindName, mayConnect, refusalWords, SCAN_STEPS, SLACK_MANIFEST } from "./model";
import { ScanSignin } from "./ScanSignin";
import type { KindOffer, Messengers } from "./types";

/** Connecting: the platform and the agent first, then the key or the code. Only agents without a bot of that kind. */
export function ConnectPage({ data, kind, agentId: preset, onChanged }: { data: Messengers; kind: string | null; agentId: string | undefined; onChanged: () => void }): ReactNode {
  const { state } = useApp();
  const administers = rightsOf(state.workspace?.role).settings;
  const may = (agentId: string, of: string): boolean => mayConnect(of, administers, state.agents.find((one) => one.id === agentId)?.owner?.id === state.me?.id);
  const has = (agentId: string, of: string): boolean => data.bots.some((one) => one.agentId === agentId && one.kind === of && one.status === "active");
  const free = (of: string): typeof state.agents => state.agents.filter((one) => !one.archived && may(one.id, of) && !has(one.id, of));
  const offered = data.kinds.filter((one) => free(one.kind).length > 0 && (preset === undefined || free(one.kind).some((agent) => agent.id === preset)));
  const [chosenKind, setKind] = useState(kind);
  const [chosenAgent, setAgent] = useState<string | null>(preset ?? null);
  const offer = data.kinds.find((one) => one.kind === (chosenKind ?? (offered.length === 1 ? offered[0]!.kind : null)));
  const agents = offer === undefined ? [] : free(offer.kind);
  const agentId = chosenAgent !== null && agents.some((one) => one.id === chosenAgent) ? chosenAgent : agents.length === 1 ? agents[0]!.id : null;
  // Said as it stood on arriving: the bot just made must not turn the page into a refusal.
  const [none] = useState(() => {
    const kinds = kind === null ? data.kinds : data.kinds.filter((one) => one.kind === kind);
    if (kinds.some((one) => free(one.kind).length > 0)) return null;
    return kinds.some((one) => state.agents.some((agent) => !agent.archived && may(agent.id, one.kind))) ? "Every agent has one" : "There is no agent you may connect a bot to.";
  });

  if (!data.configured) return <Empty>This server has no key to keep secrets under, so no bot can be connected.</Empty>;
  if (none !== null) return <Empty>{none}</Empty>;
  return (
    <Stack gap="s">
      <FormGroup>
        {kind === null && (
          <FormRow label="Messenger">
            <QuietPick label="Messenger" look="words" align="right" value={offer?.kind ?? null} items={offered.map((one) => ({ value: one.kind, label: kindName(one.kind) }))} onChange={setKind} trigger={<span>{offer === undefined ? "Choose" : kindName(offer.kind)}</span>} />
          </FormRow>
        )}
        <FormRow label="Agent">
          <QuietPick
            label="Agent"
            look="words"
            align="right"
            value={agentId}
            disabled={offer === undefined}
            items={agents.map((one) => ({ value: one.id, label: one.name }))}
            onChange={setAgent}
            trigger={<span>{agents.find((one) => one.id === agentId)?.name ?? "Choose"}</span>}
          />
        </FormRow>
      </FormGroup>
      {offer !== undefined && agentId !== null && <Way key={`${agentId} ${offer.kind}`} agentId={agentId} offer={offer} replace={false} onChanged={onChanged} />}
    </Stack>
  );
}

/** How a bot is reached, by keys or by a scanned code; `replace` puts the new keys over a living one. */
export function Way({ agentId, offer, replace, onChanged }: { agentId: string; offer: KindOffer; replace: boolean; onChanged: () => void }): ReactNode {
  const [scan, setScan] = useState(!replace && offer.connect !== "keys");
  const steps = (scan ? SCAN_STEPS : KEY_STEPS)[offer.kind] ?? [];
  return (
    <Stack gap="s">
      {offer.connect === "both" && !replace && (
        <Segments label="Connect by" items={[{ value: "scan", label: "Scan a code" }, { value: "paste", label: "Paste keys" }]} value={scan ? "scan" : "paste"} onChange={(next) => setScan(next === "scan")} />
      )}
      <Stack gap="2xs">
        {steps.map((step, at) => (
          <Text key={step} role="small" tone="muted" as="p">{at + 1}. {step}</Text>
        ))}
      </Stack>
      {!scan && offer.kind === "slack" && !replace && (
        <Stack gap="xs">
          <GrowArea {...VERBATIM_FIELD} readOnly aria-label="Slack app manifest" value={SLACK_MANIFEST} look="mono" most={8} />
          <Button size="sm" kind="secondary" onClick={() => copy(SLACK_MANIFEST, "Manifest")}>Copy the app manifest</Button>
        </Stack>
      )}
      {!offer.filesOut && <Text role="small" tone="muted" as="p">{kindName(offer.kind)} gets no files back from the agent.</Text>}
      {scan ? (
        <ScanSignin agentId={agentId} kind={offer.kind} onDone={() => (onChanged(), go(href.setting("messaging")))} />
      ) : (
        <KeysForm agentId={agentId} offer={offer} replace={replace} onChanged={onChanged} />
      )}
    </Stack>
  );
}

function KeysForm({ agentId, offer, replace, onChanged }: { agentId: string; offer: KindOffer; replace: boolean; onChanged: () => void }): ReactNode {
  const { store, state } = useApp();
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = offer.keys.every((name) => (keys[name] ?? "").trim() !== "");

  const send = async (): Promise<void> => {
    if (!full || busy) return;
    const sent = keys;
    // The page keeps no key once it has gone, whatever the answer.
    setKeys({});
    setBusy(true);
    setError(null);
    try {
      const bot = await store.client.messengers.connect(state.workspace!.id, agentId, offer.kind, sent, replace);
      toast("ok", `${kindName(offer.kind)} bot ${bot.name} connected`);
      onChanged();
      go(href.setting("messaging", bot.id));
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(refusalWords(cause));
    }
    setBusy(false);
  };

  return (
    <Form onSubmit={() => void send()}>
      <Stack gap="s">
        <FormGroup note="Never shown again.">
          {offer.keys.map((name, at) => {
            const field = keyField(name);
            return (
              <FormRow
                key={name}
                label={field.label}
                {...(at === 0 && error !== null && { error })}
                field={<Input bare verbatim autoFocus={at === 0} label={field.label} type={field.hidden ? "password" : "text"} autoComplete="off" maxLength={4000} value={keys[name] ?? ""} onChange={(value) => (setError(null), setKeys((held) => ({ ...held, [name]: value })))} />}
              />
            );
          })}
        </FormGroup>
        <Foot>
          <Button wide kind="finish" type="submit" busy={busy} disabled={!full}>{replace ? "Replace keys" : "Connect"}</Button>
        </Foot>
      </Stack>
    </Form>
  );
}
