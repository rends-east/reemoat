/** What of a squad goes into its package, and where it goes: this computer, or another workspace. */
import { Button, Dialog, DialogBody, DialogFoot, DialogHead, FormGroup, FormRow, Skeleton, Text } from "@reemoat/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { saveBlob } from "../../ui/download";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import { go, at as address } from "../route";
import { carriedCopy } from "./carried";
import type { ExportPreview, Squad, Taken } from "./types";
import { memberKey, roleOf } from "./words";

export function ExportDialog({ squad, onClose }: { squad: Squad; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [preview, setPreview] = useState<ExportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [copying, setCopying] = useState(false);
  const copyAt = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let live = true;
    store.client.squads.exportPreview(w, squad.id).then(
      (next) => live && setPreview(next),
      (cause) => {
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else if (live) setError(errorText(cause));
      },
    );
    return () => {
      live = false;
    };
  }, [store, w, squad.id]);

  const toggle = (key: string, on: boolean): void => setLeft((was) => new Set(on ? [...was].filter((one) => one !== key) : [...was, key]));
  const chosen = preview === null ? [] : preview.members.filter((one) => !one.closed && (one.leader || !left.has(memberKey(one))));
  const agents = new Set(chosen.filter((one) => one.type === "agent").map((one) => one.id));
  const skills = preview === null ? [] : preview.skills.filter((one) => !one.closed && one.agents.some((id) => agents.has(id)));
  const taken: Taken = { members: chosen.map(({ type, id }) => ({ type, id })), skills: skills.filter((one) => !left.has(`skill:${one.id}`)).map((one) => one.id) };

  const download = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const blob = await store.client.squads.exportZip(w, squad.id, taken);
      const name = `${squad.name.replace(/[^\p{L}\p{N} ._-]/gu, "-") || "squad"}.squad`;
      await saveBlob(blob, name);
      toast("ok", `${name} downloaded`);
      onClose();
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(errorText(cause));
    }
  };

  const elsewhere = state.workspaces.filter((one) => one.id !== w && rightsOf(one.role).write);
  return (
    <Dialog title={`Export ${squad.name}`} width="sm" onClose={onClose}>
      <DialogHead />
      <DialogBody>
        {preview === null ? (
          error === null && <Skeleton rows={3} />
        ) : (
          <>
            <FormGroup title="Members">
              {preview.members.map((one) => (
                <FormRow
                  key={memberKey(one)}
                  kind="check"
                  marker={false}
                  label={one.closed ? "An agent closed to you" : one.name}
                  aside={one.leader ? "Leader" : one.type === "person" ? (roleOf(one) || "A place for a person") : roleOf(one)}
                  checked={one.leader || (!one.closed && !left.has(memberKey(one)))}
                  disabled={one.leader || one.closed}
                  onChange={(on) => toggle(memberKey(one), on)}
                />
              ))}
            </FormGroup>
            {preview.skills.length > 0 && (
              <FormGroup title="Skills">
                {preview.skills.map((one) => (
                  <FormRow
                    key={one.id}
                    kind="check"
                    marker={false}
                    label={one.closed ? "A skill closed to you" : one.name}
                    checked={!one.closed && skills.includes(one) && !left.has(`skill:${one.id}`)}
                    disabled={one.closed || !skills.includes(one)}
                    onChange={(on) => toggle(`skill:${one.id}`, on)}
                  />
                ))}
              </FormGroup>
            )}
          </>
        )}
        {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
      </DialogBody>
      <DialogFoot>
        <Button size="md" kind="primary" busy={busy} disabled={preview === null} onClick={() => void download()}>Download</Button>
        {elsewhere.length > 0 && (
          <div ref={copyAt} data-words="">
            <Button size="md" kind="quiet" disabled={preview === null} onClick={() => setCopying(true)}>Copy to workspace</Button>
          </div>
        )}
      </DialogFoot>
      {copying && (
        <ActionMenu
          anchor={copyAt}
          label="Copy to workspace"
          items={elsewhere.map((one) => ({
            kind: "act",
            label: one.name,
            onPick: () => {
              carriedCopy.set({ squadId: squad.id, workspaceId: w, squadName: squad.name, from: state.workspace?.name ?? "", to: one.id, ...taken });
              onClose();
              go(address("team/squads/import", one.slug));
            },
          }))}
          onClose={() => setCopying(false)}
        />
      )}
    </Dialog>
  );
}
