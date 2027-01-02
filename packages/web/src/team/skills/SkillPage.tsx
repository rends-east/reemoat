import { Blocks, Empty, Button as KitButton, Confirm, Foot, FootActs, Text, List, ListRow, FormGroup, FormRow, Input, TextArea } from "@reemoat/ui";
import { ChevronLeft, History, RefreshCw, ArrowLeft, RotateCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Icon, IconButton, Skeleton } from "../../ui/bits";
import { Markdown } from "../../ui/Markdown";
import { useNames } from "../comments/names";
import { touchedWords, useTouched } from "../agents/touched";
import { useApp } from "../context";
import { formReset, PageBody } from "../parts";
import { Section } from "../people/TeamPage";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Trail } from "../shell/Trail";
import { Audience, seenBody, type Seen } from "./Audience";
import { Changes } from "./Changes";
import { Files } from "./Files";
import { audienceWords, changes, conflicted, dirty, editingOf, overTheirs, patchOf, rebase, refreshedWords, refusalWords, skippedWords, sourceWords, type Editing } from "./model";
import { TextField } from "./TextField";
import type { SkillFull } from "./types";
import { Versions } from "./Versions";

type Read = SkillFull | "gone" | "denied" | { failed: string } | null;

export function SkillPage({ id }: { id: string }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const w = state.workspace?.id ?? "";
  const [read, setRead] = useState<Read>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const [armed, setArmed] = useState(false);
  const touched = useTouched(armed, (of, agentId) => store.client.skills.links(of, agentId).then((links) => links.some((one) => one.skillId === id)));

  const skill = read !== null && typeof read === "object" && "id" in read ? read : null;
  const took = (next: SkillFull): void => {
    setRead(next);
    setEditing((held) => (held === null ? editingOf(next) : rebase(held, next)));
  };

  const reread = async (): Promise<void> => {
    try {
      took(await store.client.skills.get(w, id));
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else if (ApiError.isApiError(cause) && cause.status === 403) setRead("denied");
      else if (ApiError.isApiError(cause) && cause.status === 404) setRead("gone");
      else setRead((held) => (held !== null && typeof held === "object" && "id" in held ? held : { failed: refusalWords(cause) }));
    }
  };
  useEffect(() => void reread(), [store, w, id, state.skillTick, attempt]);

  const write = async (work: () => Promise<SkillFull>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      took(await work());
      void store.loadSkills();
      return true;
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else {
        setError(refusalWords(cause));
        if (conflicted(cause)) await reread();
      }
      return false;
    } finally {
      setBusy(false);
    }
  };

  const theirs = skill !== null && editing !== null && dirty(editing) && skill.revision !== editing.base.revision ? skill : null;
  const save = (next: Editing): Promise<boolean> =>
    write(async () => {
      const saved = await store.client.skills.patch(w, id, { ...patchOf(next), baseRevision: next.base.revision });
      setEditing(editingOf(saved));
      return saved;
    });
  const type = (patch: Partial<Editing["mine"]>): void => setEditing((held) => (held === null ? held : { ...held, mine: { ...held.mine, ...patch } }));

  return (
    <>
      <PageHeader
        title={
          <Trail parent="Skills" to={href.page("team", "skills")}>
            <span className="truncate">{skill?.name ?? "Skill"}</span>
          </Trail>
        }
        back={<IconButton icon={ChevronLeft} label="All skills" size="nav" onClick={() => go(href.page("team", "skills"))} />}
      >
        {skill !== null && (
          <Button size="sm" tone="ghost" onClick={() => setHistory(true)}>
            <Icon as={History} size={13} />
            History
          </Button>
        )}
      </PageHeader>
      <PageBody blocks>
        {read === "gone" ? (
          <Empty page act={{ icon: ArrowLeft, label: "Go to skills", onPress: () => go(href.page("team", "skills")), fill: true }}>There is no such skill. It may have been deleted</Empty>
        ) : read === "denied" ? (
          <Empty page act={{ icon: ArrowLeft, label: "Go to skills", onPress: () => go(href.page("team", "skills")), fill: true }}>This skill is shared with particular people, and you are not one of them</Empty>
        ) : read !== null && typeof read === "object" && "failed" in read ? (
          <Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => setAttempt(attempt + 1), fill: true }}>{read.failed}</Empty>
        ) : skill === null || editing === null ? (
          <Skeleton rows={5} />
        ) : (
          <>
            <p className="text-xs text-muted">
              {sourceWords(skill.source)}
              {skill.source.url !== undefined && <span className="wrap-anywhere"> ({skill.source.url})</span>} · by {names.person(skill.createdBy)}
            </p>
            {!skill.may.change && <p className="mt-1 text-xs text-muted">Only its creator, the workspace's owner or an admin may change it.</p>}
            {error !== null && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}

            {skill.may.change ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (dirty(editing) && theirs === null) void save(editing);
                }}
              >
                <Blocks>
                  {theirs !== null && (
                    <div role="alert" className="rounded-lg bg-plate p-3">
                      <p className="text-sm font-medium">Somebody else saved this skill meanwhile. What you typed is kept.</p>
                      <p className="mb-2 text-xs text-muted">Removed lines are theirs, added lines are yours.</p>
                      <Changes changes={changes({ ...theirs, files: [] }, { ...theirs, ...patchOf(editing), files: [] })} />
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button size="sm" disabled={busy} onClick={() => void save(overTheirs(editing, theirs))}>Save mine over theirs</Button>
                        <Button size="sm" disabled={busy} onClick={() => (setError(null), setEditing(editingOf(theirs)))}>Use theirs</Button>
                      </div>
                    </div>
                  )}
                  <FormGroup>
                    <FormRow label="Name" field={<Input bare verbatim label="Name" placeholder="Name this skill…" maxLength={200} value={editing.mine.name} onChange={(name) => type({ name })} />} />
                    <FormRow label="Description" field={<TextArea bare verbatim label="Description" placeholder="What it is for" maxLength={4000} value={editing.mine.description} onChange={(description) => type({ description })} />} />
                  </FormGroup>
                  <TextField value={editing.mine.text} onChange={(text) => type({ text })} />
                  {theirs === null && dirty(editing) && (
                    <>
                      <Foot>
                        <KitButton wide kind="finish" type="submit" busy={busy} disabled={editing.mine.name.trim() === ""}>Save</KitButton>
                      </Foot>
                      <FootActs cancel={{ label: "Undo changes", onPress: () => (setError(null), setEditing(editingOf(skill)), formReset(() => setEditing(editing))) }} />
                    </>
                  )}
                </Blocks>
              </form>
            ) : (
              <>
                {skill.description !== "" && <p className="mt-3 text-sm wrap-anywhere">{skill.description}</p>}
                <div className="mt-3 rounded-md bg-plate px-3 py-2 text-sm wrap-anywhere">
                  <Markdown text={skill.text} finished />
                </div>
              </>
            )}

            {skill.may.change && skill.source.type === "github" && skill.source.url !== undefined && <Source key={skill.id} skill={skill} write={write} />}
            <Section title="Files">
              <Files skill={skill} write={write} reread={reread} />
            </Section>
            <Section title="Who sees it">
              {skill.may.change ? <Who skill={skill} write={write} /> : <List><ListRow title={<Text>{audienceWords(skill)}</Text>} /></List>}
            </Section>
            {skill.may.delete && <FootActs danger={{ label: "Delete the skill", onPress: () => setArmed(true) }} />}
            {skill.may.delete && armed && (
              <Confirm
                title={`Delete ${skill.name}?`}
                confirm="Delete"
                danger
                onClose={() => setArmed(false)}
                onConfirm={() => {
                  void (async () => {
                    await store.client.skills.remove(w, id);
                    void store.loadSkills();
                    go(href.page("team", "skills"));
                  })();
                }}
              >
                <Text as="p">Its files and versions go with it, and every agent loses it. This cannot be undone.</Text>
                <Text as="p">{touchedWords(touched)}</Text>
              </Confirm>
            )}
            {history && <Versions skill={skill} restored={took} onClose={() => setHistory(false)} />}
          </>
        )}
      </PageBody>
    </>
  );
}

function Source({ skill, write }: { skill: SkillFull; write: (work: () => Promise<SkillFull>) => Promise<boolean> }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ words: string; skipped: { path: string; why: string }[] } | null>(null);
  const refresh = async (): Promise<void> => {
    setBusy(true);
    setDone(null);
    await write(async () => {
      const next = await store.client.skills.refresh(w, skill.id);
      setDone({ words: refreshedWords(skill, next), skipped: next.skipped });
      return next;
    });
    setBusy(false);
  };
  return (
    <Section title="Source">
      <p className="mb-2 text-xs text-muted">Reading it again replaces the name, description, text and files with what the address holds now. History keeps what was here.</p>
      <Button size="sm" disabled={busy} onClick={() => void refresh()}>
        <Icon as={RefreshCw} size={13} />
        {busy ? "Reading…" : "Refresh from its source"}
      </Button>
      {done !== null && (
        <div role="status" className="mt-2 text-sm">
          <p>{done.words}</p>
          {done.skipped.length > 0 && (
            <ul className="mt-1 text-xs text-muted">
              {done.skipped.map((one) => (
                <li key={one.path} className="wrap-anywhere">
                  Left out: <code>{one.path}</code>, {skippedWords(one.why)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Section>
  );
}

function Who({ skill, write }: { skill: SkillFull; write: (work: () => Promise<SkillFull>) => Promise<boolean> }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [seen, setSeen] = useState<Seen | null>(null);
  const value = seen ?? { visibility: skill.visibility, people: skill.people };
  return (
    <>
      <Audience value={value} creator={skill.createdBy} onChange={setSeen} />
      {seen !== null && (
        <div className="mt-2 flex gap-2">
          <Button
            size="sm"
            onClick={() => void write(() => store.client.skills.patch(w, skill.id, { ...seenBody(seen), baseRevision: skill.revision })).then((ok) => ok && setSeen(null))}
          >
            Save who sees it
          </Button>
          <Button size="sm" tone="ghost" onClick={() => setSeen(null)}>Undo</Button>
        </div>
      )}
    </>
  );
}
