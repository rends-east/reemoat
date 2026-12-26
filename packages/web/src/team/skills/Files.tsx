import { Pencil, TextCursorInput, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, FIELD, IconButton, TwoStep } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Field } from "../../ui/kit/Field";
import { Drawn } from "../../ui/Verbatim";
import { useApp } from "../context";
import { Changes } from "./Changes";
import { conflicted, isBinary, pathProblem } from "./model";
import { AREA } from "./TextField";
import type { SkillFile, SkillFull } from "./types";

type Write = (work: () => Promise<SkillFull>) => Promise<boolean>;

/** A file being written: `from` is what it held when the writing began, null for a new one. */
interface Draft {
  path: string;
  content: string;
  from: string | null;
  revision: number;
}

export function Files({ skill, write, reread }: { skill: SkillFull; write: Write; reread: () => Promise<void> }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; path: string } | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const change = skill.may.change;
  const paths = skill.files.map((one) => one.path);
  const held = draft === null ? undefined : skill.files.find((one) => one.path === draft.path);
  // Somebody else's write of this very file since the writing began.
  const theirs = draft !== null && draft.revision !== skill.revision && (held?.content ?? null) !== draft.from ? (held?.content ?? "") : null;
  const bad = draft !== null && draft.from === null ? pathProblem(draft.path, paths) : null;

  const save = async (next: Draft): Promise<void> => {
    let conflict = false;
    const ok = await write(async () => {
      try {
        return await store.client.skills.putFile(w, skill.id, { path: next.path, content: next.content, baseRevision: next.revision });
      } catch (cause) {
        conflict = conflicted(cause);
        throw cause;
      }
    });
    if (ok) setDraft(null);
    else if (conflict) await reread();
  };
  // Somebody changed the rest of the skill: the next save is made from what is there now.
  if (draft !== null && theirs === null && draft.revision !== skill.revision) setDraft({ ...draft, revision: skill.revision });

  const rename = (file: SkillFile, path: string): void =>
    void write(() =>
      store.client.skills.patch(w, skill.id, { files: skill.files.map((one) => ({ path: one.id === file.id ? path : one.path, content: one.content })), baseRevision: skill.revision }),
    ).then((ok) => ok && setRenaming(null));

  return (
    <>
      {skill.files.length === 0 && <p className="text-sm text-muted">No files beside the text.</p>}
      {skill.files.length > 0 && (
        <ul className="divide-y divide-edge rounded-lg border border-edge">
          {skill.files.map((file) => {
            const binary = isBinary(file.path, file.content);
            const moving = renaming?.id === file.id ? renaming.path : null;
            const problem = moving === null || moving === file.path ? null : pathProblem(moving, paths.filter((one) => one !== file.path));
            return (
              <li key={file.id} className="px-3 py-1">
                <div className="flex min-h-9 flex-wrap items-center gap-1">
                  <button type="button" aria-expanded={open === file.id} onClick={() => setOpen(open === file.id ? null : file.id)} className="tap min-h-8 min-w-0 flex-1 text-left font-mono text-xs wrap-anywhere">
                    {file.path}
                  </button>
                  {binary && <span className="text-2xs text-faint">binary</span>}
                  {change && (
                    <>
                      {!binary && <IconButton icon={Pencil} label={`Edit ${file.path}`} size="sm" onClick={() => setDraft({ path: file.path, content: file.content, from: file.content, revision: skill.revision })} />}
                      <IconButton icon={TextCursorInput} label={`Rename ${file.path}`} size="sm" onClick={() => setRenaming({ id: file.id, path: file.path })} />
                      <TwoStep
                        armed={armed === file.id}
                        onArm={(next) => setArmed(next ? file.id : null)}
                        question="Delete this file?"
                        act={{ label: "Delete", danger: true, icon: Trash2 }}
                        onAct={() => void write(() => store.client.skills.deleteFile(w, skill.id, file.id, skill.revision))}
                        rest={<IconButton icon={Trash2} label={`Delete ${file.path}`} size="sm" onClick={() => setArmed(file.id)} />}
                      />
                    </>
                  )}
                </div>
                {moving !== null && (
                  <form
                    className="flex flex-wrap items-center gap-2 pb-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (moving !== file.path && problem === null) rename(file, moving);
                    }}
                  >
                    <input aria-label={`New path of ${file.path}`} autoFocus value={moving} onChange={(event) => setRenaming({ id: file.id, path: event.target.value })} className={`min-w-0 flex-1 ${FIELD}`} />
                    <Button size="sm" type="submit" disabled={moving === file.path || problem !== null}>Rename</Button>
                    <Button size="sm" tone="ghost" onClick={() => setRenaming(null)}>Cancel</Button>
                    {problem !== null && <p className="basis-full text-xs text-danger">{problem}</p>}
                  </form>
                )}
                {open === file.id &&
                  (binary ? (
                    <p className="pb-2 text-xs text-muted">A binary file. It is not shown as text.</p>
                  ) : (
                    <pre className="sel-root mb-2 max-h-80 overflow-auto rounded-md bg-raised px-2 py-1 font-mono text-xs whitespace-pre-wrap wrap-anywhere">
                      <Drawn text={file.content} />
                    </pre>
                  ))}
              </li>
            );
          })}
        </ul>
      )}
      {change && draft === null && (
        <Button size="sm" className="mt-2" onClick={() => setDraft({ path: "", content: "", from: null, revision: skill.revision })}>Add a file</Button>
      )}
      {draft !== null && (
        <form
          aria-label={draft.from === null ? "New file" : `Editing ${draft.path}`}
          className="mt-3 flex flex-col gap-2 rounded-lg border border-edge p-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (bad === null && theirs === null) void save(draft);
          }}
        >
          {draft.from === null ? (
            <Field label="Path" error={draft.path === "" ? null : bad}>
              {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} autoFocus value={draft.path} placeholder="reference/notes.md" onChange={(event) => setDraft({ ...draft, path: event.target.value })} className={`w-full ${FIELD}`} />}
            </Field>
          ) : (
            <p className="font-mono text-xs wrap-anywhere">{draft.path}</p>
          )}
          <textarea {...VERBATIM_FIELD} rows={10} aria-label="File content" value={draft.content} onChange={(event) => setDraft({ ...draft, content: event.target.value })} className={AREA} />
          {theirs !== null && (
            <div role="alert">
              <p className="mb-1 text-sm font-medium">Somebody else saved this file meanwhile. What you typed is kept.</p>
              <p className="mb-2 text-xs text-muted">Removed lines are theirs, added lines are yours.</p>
              <Changes changes={[{ path: draft.path, oldText: theirs, newText: draft.content, what: "changed" }]} />
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => void save({ ...draft, revision: skill.revision })}>Save mine over theirs</Button>
                <Button size="sm" onClick={() => setDraft(held === undefined ? null : { ...draft, content: held.content, from: held.content, revision: skill.revision })}>Use theirs</Button>
              </div>
            </div>
          )}
          <div className="flex gap-2">
            {theirs === null && <Button size="sm" type="submit" disabled={bad !== null}>Save file</Button>}
            <Button size="sm" tone="ghost" onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </form>
      )}
    </>
  );
}
