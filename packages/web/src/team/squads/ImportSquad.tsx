import { Button, DropZone, Foot, FootActs, Form, FormGroup, FormRow, IconButton, Inline, Input, QuietPick, Segments, Stack, Text, TextArea, useFileChooser } from "@reemoat/ui";
import { ArrowLeft, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { refusedWords } from "../ties";
import { AgentAvatar } from "../agents/Avatar";
import { AccessPick } from "../agents/AgentFields";
import { accessOf, startBar, type AccessChoice } from "../agents/model";
import { useApp } from "../context";
import { useMedia } from "../hooks";
import { PageBody } from "../parts";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Trail } from "../shell/Trail";
import { carriedCopy } from "./carried";
import { droppedFiles, type Dropped } from "./dropped";
import { inside, MAX_ARCHIVE, MAX_FILES, packRefusal, packZip } from "./pack";
import { agentChoices } from "./parts";
import type { ImportSource } from "./types";

interface Picked {
  blob: Blob;
  name: string;
  words: string;
}

const sizeWords = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

async function packed(found: readonly Dropped[]): Promise<Picked | string> {
  const paths = inside(found.map((one) => one.path));
  const kept = found.flatMap((one, at) => (paths[at] == null ? [] : [{ path: paths[at]!, file: one.file }]));
  const refusal = packRefusal(kept.map((one) => ({ path: one.path, size: one.file.size })));
  if (refusal !== null) return refusal;
  const folder = found[0]!.path.replace(/^\/+/, "").split("/")[0] || "squad";
  const blob = packZip(await Promise.all(kept.map(async (one) => ({ path: one.path, data: new Uint8Array(await one.file.arrayBuffer()) }))));
  return { blob, name: `${folder}.squad`, words: `${kept.length} ${kept.length === 1 ? "file" : "files"}` };
}

/** A package handed to an agent, which makes the skills, the agents and the squad from it. */
export function ImportSquad(): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [copy] = useState(() => carriedCopy.get(w));
  const [from, setFrom] = useState<"local" | "github">("local");
  const [picked, setPicked] = useState<Picked | null>(null);
  const [url, setUrl] = useState("");
  const [chosen, setChosen] = useState("");
  const [who, setWho] = useState<{ choice: AccessChoice; people: string[] }>({ choice: "me", people: [] });
  const access = accessOf(who.choice, who.people);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const agents = agentChoices(state.agents);
  const first = state.agents.filter((one) => one.archived !== true && one.online && startBar(one) === null)[0]?.id;
  const agent = state.agents.find((one) => one.id === (chosen || (first ?? agents.find((one) => one.disabled !== true)?.value)));

  const take = (file: File): void => {
    setError(null);
    if (!/\.(squad|zip)$/i.test(file.name)) return setError("Choose a .squad or .zip file, or a folder.");
    if (file.size > MAX_ARCHIVE) return setError("A package holds up to 16 MB.");
    setPicked({ blob: file, name: file.name, words: sizeWords(file.size) });
  };
  const takeFolder = (found: readonly Dropped[]): void => {
    setError(null);
    if (found.length > MAX_FILES * 4) return setError(`A package holds up to ${MAX_FILES} files.`);
    void packed(found).then(
      (next) => (typeof next === "string" ? setError(next) : setPicked(next)),
      () => setError("That folder could not be read."),
    );
  };
  // Without a mouse nothing can be dragged here, and a phone hands over no folder.
  const mouse = useMedia("(any-pointer: fine)");
  const folders = mouse && "webkitdirectory" in HTMLInputElement.prototype;
  const file = useFileChooser({ accept: ".squad,.zip,application/zip", label: "Package", onPick: (files) => take(files[0]!) });
  const folder = useFileChooser({ folder: true, label: "Package folder", onPick: (files) => takeFolder(files.map((one) => ({ path: one.webkitRelativePath || one.name, file: one }))) });

  const source: ImportSource | null =
    copy !== null
      ? { squadId: copy.squadId, workspaceId: copy.workspaceId, ...(copy.members !== undefined && { members: copy.members }), ...(copy.skills !== undefined && { skills: copy.skills }) }
      : from === "github"
        ? url.trim() === "" ? null : { url: url.trim() }
        : picked === null ? null : { file: picked.blob, name: picked.name };

  const send = async (): Promise<void> => {
    if (source === null || agent === undefined || access === null || busy) return;
    setBusy(true);
    setError(null);
    try {
      const made = await store.client.squads.importSquad(w, source, agent.id, note.trim(), access);
      carriedCopy.set(null);
      go(href.task(made.taskId));
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(refusedWords(cause));
    }
  };
  const leave = (): void => {
    carriedCopy.set(null);
    go(href.page("team", "squads"));
  };

  return (
    <>
      <PageHeader
        title={
          <Trail parent="Squads" to={href.page("team", "squads")}>
            <span className="truncate">Import squad</span>
          </Trail>
        }
        back={<IconButton icon={ArrowLeft} label="All squads" size="compact" onClick={leave} />}
      />
      <PageBody>
        <Form onSubmit={() => void send()}>
          <Stack gap="s">
            {copy !== null ? (
              <FormGroup>
                <FormRow label="Squad" value={copy.squadName} />
                <FormRow label="From" value={copy.from} />
              </FormGroup>
            ) : (
              <>
                <Segments<"local" | "github"> label="Where it comes from" fill items={[{ value: "local", label: "File or folder" }, { value: "github", label: "GitHub address" }]} value={from} onChange={(next) => (setError(null), setFrom(next))} />
                {from === "local" ? (
                  <DropZone
                    onFiles={(transfer) => {
                      const found = droppedFiles(transfer, MAX_FILES * 4);
                      if (found === null) return;
                      if ("file" in found) take(found.file);
                      else void found.folder.then(takeFolder, () => setError("That folder could not be read."));
                    }}
                  >
                    <FormGroup>
                      {picked === null ? (
                        <>
                          <FormRow kind="act" label="Choose a .squad or .zip file" onPress={file.open} />
                          {folders && <FormRow kind="act" label="Choose a folder" onPress={folder.open} />}
                          {mouse && <FormRow marker={false} label={<Text tone="muted">Or drop one here</Text>} />}
                        </>
                      ) : (
                        <FormRow marker={false} label={<span className="block truncate" title={picked.name}>{picked.name}</span>} value={picked.words}>
                          <IconButton icon={X} label="Remove the package" size="sm" onClick={() => setPicked(null)} />
                        </FormRow>
                      )}
                    </FormGroup>
                    {file.input}
                    {folder.input}
                  </DropZone>
                ) : (
                  <FormGroup>
                    <FormRow label="Address" field={<Input bare verbatim type="url" label="Address" placeholder="https://github.com/owner/repository" value={url} onChange={(next) => (setError(null), setUrl(next))} />} />
                  </FormGroup>
                )}
              </>
            )}
            <FormGroup>
              <FormRow label="Agent">
                <QuietPick
                  label="Agent"
                  search
                  items={agents}
                  value={agent?.id ?? null}
                  onChange={setChosen}
                  align="right"
                  look="words"
                  trigger={agent === undefined ? <Text tone="faint">No agent to do it</Text> : <Inline gap="xs" wrap={false}><AgentAvatar agent={agent} size={20} /><span className="truncate">{agent.name}</span></Inline>}
                />
              </FormRow>
              <FormRow label="Your words" field={<TextArea bare verbatim label="Your words" rows={3} maxLength={4000} placeholder="Optional" value={note} onChange={setNote} />} />
            </FormGroup>
            <AccessPick title="Who can start them" choice={who.choice} people={who.people} onChange={(choice, people) => setWho({ choice, people })} />
            {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
            <Foot>
              <Button wide kind="primary" type="submit" busy={busy} disabled={source === null || agent === undefined || access === null}>Start import</Button>
            </Foot>
            <FootActs cancel={{ label: "Cancel", onPress: leave }} />
          </Stack>
        </Form>
      </PageBody>
    </>
  );
}
