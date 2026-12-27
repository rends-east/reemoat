import { Button as KitButton, Confirm, Dialog, DialogBody, DialogFoot, DialogHead, Form as KitForm, FormGroup, FormRow, Input, Stack, Switch, Text } from "@reemoat/ui";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { peekPluginArchive, readManifestText, type ArchivePeek, type ManifestPreview } from "../../pluginArchive";
import { consentBroken, pluginFailure, pluginStateText, readView } from "../../plugins";
import { PLUGIN_ARCHIVE_ACCEPT, PluginArchiveNote, PluginConsent, PluginUnreadable } from "../../ui/PluginConsent";
import { PluginBlockView } from "../../ui/PluginView";
import { toast } from "../../ui/Toast";
import type { PluginSummary, PluginView } from "../../wire";
import { Pending, useLoad } from "../account/bits";
import type { MachineDaemon } from "./daemon";
import { Failed, fromMachine } from "./Part";
import { manifestUrl, NOTHING, parseSource, type Source } from "./settings";

type Wanted = { kind: "file"; file: File } | { kind: "source"; source: Source };

/** `onChanged`: a plugin may add a runtime or a provider. */
export function Plugins({ daemon, onChanged }: { daemon: MachineDaemon; onChanged: () => void }): ReactNode {
  const list = useLoad(() => fromMachine(async () => (await daemon.client.plugins()).plugins));
  const [wanted, setWanted] = useState<Wanted | null>(null);
  const [address, setAddress] = useState("");
  const [bad, setBad] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const changed = useCallback(() => {
    list.reload();
    onChanged();
  }, [list, onChanged]);

  if (list.data === null) return <Pending of={list} />;
  const open = list.data.find((one) => one.id === openId);
  return (
    <Stack gap="s">
      {list.error !== null && <Failed error={list.error} retry={list.reload} />}
      <FormGroup>
        {list.data.length === 0 && <FormRow label={<Text tone="muted">Nothing installed.</Text>} />}
        {list.data.map((plugin) => (
          <FormRow
            key={plugin.id}
            onPress={() => setOpenId(plugin.id)}
            label={
              <span className="flex min-w-0 flex-col">
                <span className="wrap-anywhere">{plugin.name} <span className="text-muted">{plugin.version}</span></span>
                <span className="text-xs wrap-anywhere text-muted">{pluginStateText(plugin)}</span>
              </span>
            }
          />
        ))}
        <FormRow kind="act" label="Install from a file" onPress={() => input.current?.click()} />
      </FormGroup>
      <KitForm
        onSubmit={() => {
          const source = parseSource(address);
          if (typeof source === "string") return setBad(source);
          setBad(null);
          setWanted({ kind: "source", source });
        }}
      >
        <Stack gap="s">
          <FormGroup note={bad ?? "A repository at one commit."} >
            <FormRow label="Or from" {...(bad !== null && { error: bad })} field={<Input bare verbatim mono label="Repository at one commit" placeholder="owner/name@commit" autoComplete="off" value={address} onChange={setAddress} />} />
            <FormRow kind="act" label="Look" onPress={() => address.trim() !== "" && (() => {
              const source = parseSource(address);
              if (typeof source === "string") return setBad(source);
              setBad(null);
              setWanted({ kind: "source", source });
            })()} />
          </FormGroup>
        </Stack>
      </KitForm>
      {open !== undefined && <PluginDialog daemon={daemon} plugin={open} onChanged={changed} onClose={() => setOpenId(null)} />}
      <input
        ref={input}
        type="file"
        accept={PLUGIN_ARCHIVE_ACCEPT}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file !== undefined) setWanted({ kind: "file", file });
        }}
      />
      {wanted !== null && (
        <Install
          daemon={daemon}
          wanted={wanted}
          onClose={() => setWanted(null)}
          onDone={() => {
            setWanted(null);
            setAddress("");
            changed();
          }}
        />
      )}
    </Stack>
  );
}

function PluginDialog({ daemon, plugin, onChanged, onClose }: { daemon: MachineDaemon; plugin: PluginSummary; onChanged: () => void; onClose: () => void }): ReactNode {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const run = async (work: () => Promise<unknown>, done: string): Promise<void> => {
    setBusy(true);
    try {
      await work();
      toast("ok", done);
      setAsking(false);
      onChanged();
    } catch (cause) {
      toast("error", pluginFailure(cause));
    }
    setBusy(false);
  };
  return (
    <Dialog title={`${plugin.name} ${plugin.version}`} width="md" onClose={onClose}>
      <DialogHead />
      <DialogBody>
        <Stack gap="s">
          <FormGroup note={pluginStateText(plugin)}>
            <FormRow label="On">
              <Switch label={`${plugin.name} on`} on={plugin.enabled} disabled={busy} onChange={(on) => void run(() => daemon.client.setPluginEnabled(plugin.id, on), on ? "Switched on" : "Switched off")} />
            </FormRow>
            <FormRow kind="act" label="Remove" onPress={() => setAsking(true)} />
          </FormGroup>
          {plugin.failure !== null && <pre className="font-mono text-2xs whitespace-pre-wrap wrap-anywhere text-muted">{plugin.failure}</pre>}
          {plugin.contributes.settings && plugin.enabled && <Pane daemon={daemon} pluginId={plugin.id} />}
        </Stack>
      </DialogBody>
      {asking && (
        <Confirm title={`Remove ${plugin.name}?`} confirm="Remove" danger busy={busy} onClose={() => setAsking(false)} onConfirm={() => void run(() => daemon.client.removePlugin(plugin.id), "Removed")}>
          <Text as="p">The plugin and what it stored leave that machine.</Text>
        </Confirm>
      )}
    </Dialog>
  );
}

/** The plugin's own settings, as the blocks it answers. */
function Pane({ daemon, pluginId }: { daemon: MachineDaemon; pluginId: string }): ReactNode {
  const [view, setView] = useState<PluginView | null>(null);
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(async (): Promise<void> => {
    try {
      const answer = await daemon.client.pluginView(pluginId, "settings");
      if (answer.result.kind === "view") setView(readView(answer.result.view, "settings"));
      else toast(answer.result.tone === "danger" ? "error" : "ok", answer.result.text);
      setRound((held) => held + 1);
    } catch (cause) {
      setError(pluginFailure(cause));
    }
  }, [daemon, pluginId]);
  useEffect(() => void read(), [read]);
  const act = (actionId: string, context: { row?: string; form?: Record<string, string> }): void => {
    setBusy(true);
    setError(null);
    void daemon.client
      .pluginAction(pluginId, actionId, context)
      .then(async (answer) => {
        if (answer.result.kind === "toast") toast(answer.result.tone === "danger" ? "error" : "ok", answer.result.text);
        await read();
      })
      .catch((cause: unknown) => setError(pluginFailure(cause)))
      .finally(() => setBusy(false));
  };
  return (
    <Stack gap="s">
      {error !== null && <Failed error={error} />}
      {view === null ? (
        error === null && <p aria-busy="true" className="text-sm text-muted">Asking that machine…</p>
      ) : view.blocks.length === 0 ? (
        <p className="text-sm text-muted">It has nothing to set.</p>
      ) : (
        view.blocks.map((block, index) => <PluginBlockView key={`${round}:${index}`} block={block} busy={busy} onAction={act} onOpen={() => {}} />)
      )}
    </Stack>
  );
}

/** What it asks for is shown before anything is sent to the machine. */
function Install({ daemon, wanted, onClose, onDone }: { daemon: MachineDaemon; wanted: Wanted; onClose: () => void; onDone: () => void }): ReactNode {
  const [peek, setPeek] = useState<ArchivePeek | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => {
    let gone = false;
    const read =
      wanted.kind === "file"
        ? peekPluginArchive(wanted.file)
        : fetch(manifestUrl(wanted.source))
            .then(async (answer): Promise<ArchivePeek> => (answer.ok ? readManifestText(await answer.text()) : { kind: "unreadable", reason: "There is no plugin.json at that commit" }))
            .catch((): ArchivePeek => ({ kind: "unreadable", reason: "This page may not reach that repository" }));
    void read.then((answer) => !gone && setPeek(answer));
    return () => {
      gone = true;
      stop.current?.abort();
    };
  }, [wanted]);

  const install = async (shown: ManifestPreview | null): Promise<void> => {
    setBusy(true);
    setError(null);
    const controller = new AbortController();
    stop.current = controller;
    try {
      const answer =
        wanted.kind === "file"
          ? await daemon.client.installPlugin(wanted.file, () => {}, controller.signal)
          : await daemon.client.installPluginFromSource(wanted.source, shown ?? NOTHING, controller.signal);
      const broken = shown === null ? null : consentBroken(shown, answer.plugin);
      if (broken === null) toast("ok", answer.replaced === null ? `Installed ${answer.plugin.name} ${answer.plugin.version}` : `Updated ${answer.plugin.name} to ${answer.plugin.version}`);
      else toast("error", broken);
      onDone();
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(pluginFailure(cause));
      setBusy(false);
    }
  };

  const unread = peek?.kind === "unreadable";
  return (
    <Dialog title="Install a plugin" width="md" onClose={onClose}>
      <DialogHead />
      <DialogBody>
        <Stack gap="s">
          {wanted.kind === "file" ? <PluginArchiveNote /> : <Text role="small" mono wrap as="p">{wanted.source.repo} at {wanted.source.commit}</Text>}
          {peek === null ? (
            <Text role="small" tone="muted" as="p">Reading…</Text>
          ) : peek.kind === "ok" ? (
            <PluginConsent manifest={peek.manifest} />
          ) : (
            <PluginUnreadable reason={peek.reason} checker="This machine">
              {wanted.kind === "source" && <p className="mt-1 text-xs text-muted">The machine will refuse it if it asks for anything, and say what. Download it and choose the file to see that and agree to it.</p>}
            </PluginUnreadable>
          )}
          {error !== null && <Text role="small" tone="danger" as="p" wrap>{error}</Text>}
        </Stack>
      </DialogBody>
      <DialogFoot>
        <KitButton kind="quiet" onClick={onClose}>Cancel</KitButton>
        <KitButton kind={unread ? "secondary" : "finish"} busy={busy} disabled={peek === null} onClick={() => void install(peek?.kind === "ok" ? peek.manifest : null)}>
          {!unread ? "Install it" : wanted.kind === "file" ? "Install without reading it" : "Install only if it asks for nothing"}
        </KitButton>
      </DialogFoot>
    </Dialog>
  );
}
