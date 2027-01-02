import { Pencil, TextCursorInput } from "lucide-react";
import { useState, type ReactNode } from "react";
import { tapPad, Button as KitButton, Form, FormGroup, FormRow, Input, List, PanelRename, Stack, Text, TextArea, BackSign, Inline, Bin } from "@reemoat/ui";
import { IconButton, TwoStep } from "../../ui/bits";
import { Drawn } from "../../ui/Verbatim";
import { useApp } from "../context";
import { Changes } from "./Changes";
import { conflicted, isBinary, pathProblem } from "./model";
import type { SkillFile, SkillFull } from "./types";

type Write = (work: () => Promise<SkillFull>) => Promise<boolean>;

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
  if (draft !== null && theirs === null && draft.revision !== skill.revision) setDraft({ ...draft, revision: skill.revision });

  const rename = (file: SkillFile, path: string): void =>
    void write(() =>
      store.client.skills.patch(w, skill.id, { files: skill.files.map((one) => ({ path: one.id === file.id ? path : one.path, content: one.content })), baseRevision: skill.revision }),
    );

  return (
    <>
      {(skill.files.length > 0 || draft === null) && (
        <ul className="divide-y divide-edge">
          {skill.files.length === 0 && <li className="py-3"><Text tone="muted">No files beside the text.</Text></li>}
          {skill.files.map((file) => {
            const binary = isBinary(file.path, file.content);
            const moving = renaming?.id === file.id ? renaming.path : null;
            const problem = moving === null || moving === file.path ? null : pathProblem(moving, paths.filter((one) => one !== file.path));
            return (
              <li key={file.id} data-rename-home="" className="py-3">
                <div className="flex min-h-9 flex-wrap items-center gap-1">
                  {moving !== null ? (
                    <div className="flex min-h-8 min-w-0 flex-1 items-center font-mono text-xs">
                      <PanelRename
                        value={file.path}
                        label={`New path of ${file.path}`}
                        max={1000}
                        refuse={(next) => next !== file.path && pathProblem(next, paths.filter((one) => one !== file.path)) !== null}
                        onType={(path) => setRenaming({ id: file.id, path })}
                        onDone={(path) => (setRenaming(null), rename(file, path))}
                        onCancel={() => setRenaming(null)}
                      />
                    </div>
                  ) : (
                    <button type="button" aria-expanded={open === file.id} onClick={() => setOpen(open === file.id ? null : file.id)} className={`tap relative min-h-8 min-w-0 flex-1 text-left font-mono text-xs wrap-anywhere ${tapPad(32)}`}>
                      {file.path}
                    </button>
                  )}
                  {moving === null && binary && <span className="text-2xs text-faint">binary</span>}
                  {moving === null && change && (
                    <>
                      {!binary && <IconButton icon={Pencil} label={`Edit ${file.path}`} size="sm" onClick={() => setDraft({ path: file.path, content: file.content, from: file.content, revision: skill.revision })} />}
                      <IconButton icon={TextCursorInput} label={`Rename ${file.path}`} size="sm" onClick={() => setRenaming({ id: file.id, path: file.path })} />
                      <TwoStep
                        armed={armed === file.id}
                        onArm={(next) => setArmed(next ? file.id : null)}
                        question="Delete this file?"
                        act={{ label: "Delete", danger: true, icon: Bin }}
                        onAct={() => void write(() => store.client.skills.deleteFile(w, skill.id, file.id, skill.revision))}
                        rest={<IconButton icon={Bin} label={`Delete ${file.path}`} size="sm" onClick={() => setArmed(file.id)} />}
                      />
                    </>
                  )}
                </div>
                {problem !== null && <p className="pb-2 text-xs text-danger">{problem}</p>}
                {open === file.id &&
                  (binary ? (
                    <p className="pb-2 text-xs text-muted">A binary file. It is not shown as text.</p>
                  ) : (
                    <pre className="sel-root mb-2 max-h-80 overflow-auto rounded-md bg-raised px-bar-2 py-1 font-mono text-xs whitespace-pre-wrap wrap-anywhere">
                      <Drawn text={file.content} />
                    </pre>
                  ))}
              </li>
            );
          })}
          {change && draft === null && (
            <li>
              <FormRow kind="act" label="Add a file" onPress={() => setDraft({ path: "", content: "", from: null, revision: skill.revision })} />
            </li>
          )}
        </ul>
      )}
      {draft !== null && (
        <Form
          onSubmit={() => {
            if (bad === null && theirs === null) void save(draft);
          }}
        >
          <Stack gap="s">
            <Inline gap="xs">
              <BackSign label="Cancel" onPress={() => setDraft(null)} />
              <Text role="heading" as="h3">{draft.from === null ? "New file" : "Edit file"}</Text>
            </Inline>
            <FormGroup>
              {draft.from === null ? (
                <FormRow
                  label="Path"
                  field={<Input bare verbatim autoFocus label="Path" value={draft.path} placeholder="reference/notes.md" onChange={(next) => setDraft({ ...draft, path: next })} />}
                  {...(draft.path !== "" && bad !== null && { error: bad })}
                />
              ) : (
                <FormRow label="File" value={<span className="font-mono wrap-anywhere">{draft.path}</span>} />
              )}
            </FormGroup>
            <FormGroup title="Content">
              <FormRow whole label="Content" field={<TextArea bare verbatim label="File content" placeholder="Optional" value={draft.content} onChange={(content) => setDraft({ ...draft, content })} />} />
            </FormGroup>
            {theirs !== null && (
              <Stack gap="s">
                <div role="alert">
                  <Text weight={500} as="p">Somebody else saved this file meanwhile. What you typed is kept.</Text>
                  <Text role="small" tone="muted" as="p">Removed lines are theirs, added lines are yours.</Text>
                </div>
                <Changes changes={[{ path: draft.path, oldText: theirs, newText: draft.content, what: "changed" }]} />
                <List>
                  <FormRow kind="act" label="Save mine over theirs" onPress={() => void save({ ...draft, revision: skill.revision })} />
                  <FormRow kind="act" label="Use theirs" onPress={() => setDraft(held === undefined ? null : { ...draft, content: held.content, from: held.content, revision: skill.revision })} />
                </List>
              </Stack>
            )}
            {theirs === null && <KitButton wide kind="secondary" type="submit" disabled={bad !== null}>Save file</KitButton>}
          </Stack>
        </Form>
      )}
    </>
  );
}
