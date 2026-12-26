import { Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { peekPluginArchive, readManifestText, type ArchivePeek, type ManifestPreview } from "../../pluginArchive";
import { consentBroken, pluginFailure, pluginStateText, readView } from "../../plugins";
import { Button, DangerButton, FIELD, Spinner } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { PLUGIN_ARCHIVE_ACCEPT, PluginArchiveNote, PluginConsent, PluginUnreadable } from "../../ui/PluginConsent";
import { PluginBlockView } from "../../ui/PluginView";
import { toast } from "../../ui/Toast";
import type { PluginSummary, PluginView } from "../../wire";
import { Pending, useLoad } from "../account/bits";
import { Modal } from "../parts";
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
  const input = useRef<HTMLInputElement | null>(null);
  const changed = useCallback(() => {
    list.reload();
    onChanged();
  }, [list, onChanged]);

  if (list.data === null) return <Pending of={list} />;
  return (
    <>
      {list.error !== null && <Failed error={list.error} retry={list.reload} />}
      {list.data.length === 0 ? (
        <p className="text-sm text-muted">Nothing installed.</p>
      ) : (
        <ul className="divide-y divide-edge rounded-lg border border-edge">
          {list.data.map((plugin) => (
            <Row key={plugin.id} daemon={daemon} plugin={plugin} onChanged={changed} />
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-col gap-2">
        <Button size="sm" className="self-start" onClick={() => input.current?.click()}>Install from a file</Button>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const source = parseSource(address);
            if (typeof source === "string") return setBad(source);
            setBad(null);
            setWanted({ kind: "source", source });
          }}
        >
          <label htmlFor="plugin-source" className="block text-xs text-muted">Or from a repository at one commit</label>
          <div className="mt-1 flex gap-2">
            <input {...VERBATIM_FIELD} id="plugin-source" value={address} onChange={(event) => setAddress(event.target.value)} placeholder="owner/name@commit" autoComplete="off" autoCapitalize="off" className={`min-w-0 flex-1 font-mono ${FIELD}`} />
            <Button type="submit" size="sm" disabled={address.trim() === ""}>Look</Button>
          </div>
          {bad !== null && <p role="alert" className="mt-1 text-xs text-danger">{bad}</p>}
        </form>
      </div>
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
    </>
  );
}

function Row({ daemon, plugin, onChanged }: { daemon: MachineDaemon; plugin: PluginSummary; onChanged: () => void }): ReactNode {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [settings, setSettings] = useState(false);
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
    <li className="px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 basis-40">
          <span className="block text-sm font-medium wrap-anywhere">
            {plugin.name} <span className="font-normal text-muted">{plugin.version}</span>
          </span>
          <span className="block text-xs wrap-anywhere text-muted">{pluginStateText(plugin)}</span>
        </span>
        {plugin.contributes.settings && plugin.enabled && (
          <Button size="sm" ariaLabel={`Settings of ${plugin.name}`} onClick={() => setSettings(!settings)}>{settings ? "Hide settings" : "Settings"}</Button>
        )}
        <Button size="sm" disabled={busy} onClick={() => void run(() => daemon.client.setPluginEnabled(plugin.id, !plugin.enabled), plugin.enabled ? "Switched off" : "Switched on")}>
          {plugin.enabled ? "Switch off" : "Switch on"}
        </Button>
        <Button size="sm" ariaLabel={`Remove ${plugin.name}`} disabled={busy} onClick={() => setAsking(true)}>Remove</Button>
      </div>
      {plugin.failure !== null && <pre className="mt-1 font-mono text-2xs whitespace-pre-wrap wrap-anywhere text-muted">{plugin.failure}</pre>}
      {settings && plugin.enabled && <Pane daemon={daemon} pluginId={plugin.id} />}
      {asking && (
        <Modal
          title={`Remove ${plugin.name}?`}
          onClose={() => setAsking(false)}
          footer={
            <>
              <Button size="sm" onClick={() => setAsking(false)}>Cancel</Button>
              <DangerButton size="sm" icon={Trash2} disabled={busy} onClick={() => void run(() => daemon.client.removePlugin(plugin.id), "Removed")}>Remove</DangerButton>
            </>
          }
        >
          <p className="text-sm">The plugin and what it stored leave that machine.</p>
        </Modal>
      )}
    </li>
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
    <div className="mt-2 flex flex-col gap-3 border-t border-edge pt-2">
      {error !== null && <Failed error={error} />}
      {view === null ? (
        error === null && <p aria-busy="true" className="text-sm text-muted">Asking that machine…</p>
      ) : view.blocks.length === 0 ? (
        <p className="text-sm text-muted">It has nothing to set.</p>
      ) : (
        view.blocks.map((block, index) => <PluginBlockView key={`${round}:${index}`} block={block} busy={busy} onAction={act} onOpen={() => {}} />)
      )}
    </div>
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
    <Modal
      title="Install a plugin"
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" tone={unread ? "plain" : "primary"} disabled={peek === null || busy} onClick={() => void install(peek?.kind === "ok" ? peek.manifest : null)}>
            {busy ? <Spinner /> : !unread ? "Install it" : wanted.kind === "file" ? "Install without reading it" : "Install only if it asks for nothing"}
          </Button>
        </>
      }
    >
      {wanted.kind === "file" ? <PluginArchiveNote /> : <p className="font-mono text-xs wrap-anywhere">{wanted.source.repo} at {wanted.source.commit}</p>}
      {peek === null ? (
        <p aria-busy="true" className="mt-2 text-sm text-muted">Reading…</p>
      ) : peek.kind === "ok" ? (
        <PluginConsent manifest={peek.manifest} />
      ) : (
        <PluginUnreadable reason={peek.reason} checker="This machine">
          {wanted.kind === "source" && <p className="mt-1 text-xs text-muted">The machine will refuse it if it asks for anything, and say what. Download it and choose the file to see that and agree to it.</p>}
        </PluginUnreadable>
      )}
      {error !== null && <p role="alert" className="mt-2 text-xs whitespace-pre-wrap wrap-anywhere text-danger">{error}</p>}
    </Modal>
  );
}
