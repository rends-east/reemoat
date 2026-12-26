import { BookOpen, MoreHorizontal, Plus, Search, Upload } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Empty, FIELD, Icon, IconButton, SEARCH_FIELD, Skeleton } from "../../ui/bits";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { Table, type Column } from "../../ui/kit/Table";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Field } from "../../ui/kit/Field";
import { Choice } from "../automation/Fields";
import { useApp } from "../context";
import { Modal, PageBody } from "../parts";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Audience, seenBody, type Seen } from "./Audience";
import { audienceWords, refusalWords, searched, skippedWords, sourceWords } from "./model";
import { TextField } from "./TextField";
import type { Conflict, Imported, Skill } from "./types";

const newSkill = (): void => go(href.page("team", "skills/new"));

const COLUMNS: Column<Skill>[] = [
  {
    id: "skill",
    name: "Skill",
    cell: (skill) => (
      <span className="block min-w-0">
        <span className="block truncate text-sm font-medium">{skill.name}</span>
        {skill.description !== "" && <span className="block truncate text-xs text-muted">{skill.description}</span>}
      </span>
    ),
  },
  { id: "who", name: "Who sees it", width: "16rem", hideBelow: "md", cell: (skill) => audienceWords(skill) },
  { id: "from", name: "From", width: "11rem", hideBelow: "md", cell: (skill) => sourceWords(skill.source) },
];

export function SkillsPage(): ReactNode {
  const { store, state } = useApp();
  const [query, setQuery] = useState("");
  const [importing, setImporting] = useState(false);
  const [menu, setMenu] = useState(false);
  const more = useRef<HTMLButtonElement | null>(null);
  const skills = state.skills;
  const found = searched(skills ?? [], query);
  return (
    <>
      <PageHeader title="Skills">
        <IconButton icon={Plus} label="New skill" size="nav" onClick={newSkill} />
        <IconButton ref={more} icon={MoreHorizontal} label="Skill actions" size="nav" expanded={menu} haspopup="menu" onClick={() => setMenu(!menu)} />
        {menu && <ActionMenu anchor={more} label="Skill actions" items={[{ kind: "act", label: "Import…", icon: Upload, onPick: () => setImporting(true) }]} onClose={() => setMenu(false)} />}
      </PageHeader>
      <PageBody wide>
        {skills === null ? (
          state.skillsFailed ? (
            <Empty failed action={<Button size="sm" onClick={() => void store.loadSkills()}>Retry</Button>}>The skills did not load.</Empty>
          ) : (
            <Skeleton rows={4} />
          )
        ) : skills.length === 0 ? (
          <Empty action={<Button size="sm" onClick={newSkill}>New skill</Button>}>A skill is a text, with files beside it, that an agent reads when its work calls for it.</Empty>
        ) : (
          <>
            <div className="relative mb-3">
              <Icon as={Search} size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
              <input type="search" aria-label="Search skills" placeholder="Search skills…" value={query} onChange={(event) => setQuery(event.target.value)} className={SEARCH_FIELD} />
            </div>
            {found.length === 0 ? (
              <Empty>No skill matches.</Empty>
            ) : (
              <Table label="Skills" columns={COLUMNS} rows={found} rowKey={(skill) => skill.id} lead={() => <Icon as={BookOpen} size={16} className="text-muted" />} href={(skill) => href.skill(skill.id)} rowName={(skill) => skill.name} />
            )}
          </>
        )}
      </PageBody>
      {importing && <Import onClose={() => setImporting(false)} />}
    </>
  );
}

function Import({ onClose }: { onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [from, setFrom] = useState<"archive" | "address">("archive");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [seen, setSeen] = useState<Seen>({ visibility: "workspace", people: [] });
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [taken, setTaken] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Imported | null>(null);
  const picker = useRef<HTMLInputElement | null>(null);

  const choose = (next: File | undefined): void => {
    if (next === undefined) return;
    setFile(next);
    setTaken(false);
    setError(null);
  };

  const send = async (conflict: Conflict): Promise<void> => {
    const address = url.trim();
    if (busy || (from === "archive" ? file === null : address === "")) return;
    setBusy(true);
    setError(null);
    try {
      const options = { conflict, ...seen };
      setDone(await (from === "archive" ? store.client.skills.importZip(w, file!, options) : store.client.skills.importUrl(w, address, options)));
      void store.loadSkills();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else if (ApiError.isApiError(cause) && cause.code === "conflict") setTaken(true);
      else if (conflict === "overwrite" && ApiError.isApiError(cause) && cause.code === "forbidden") setError("Only the person who created that skill may overwrite it by import.");
      else setError(refusalWords(cause));
    } finally {
      setBusy(false);
    }
  };

  const words = { created: "Imported.", updated: "The skill was overwritten.", skipped: "Nothing was changed: a skill with that name is already here." };

  return (
    <Modal title="Import a skill" onClose={onClose}>
      {done !== null ? (
        <div className="flex flex-col gap-3">
          <p role="status" className="text-sm">{words[done.status]}</p>
          {done.skipped.length > 0 && (
            <div>
              <p className="text-xs font-medium">Files left out</p>
              <ul className="mt-1 text-xs text-muted">
                {done.skipped.map((one) => (
                  <li key={one.path} className="wrap-anywhere">
                    <code>{one.path}</code>: {skippedWords(one.why)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button size="sm" onClick={onClose}>Close</Button>
            {done.skill !== null && (
              <Button size="sm" tone="primary" onClick={() => (onClose(), go(href.skill(done.skill!.id)))}>Open the skill</Button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Choice label="Where from" names={{ archive: "ZIP archive", address: "Address" }} value={from} onChange={(next) => (setFrom(next), setTaken(false), setError(null))} />
          {from === "address" ? (
            <Field label="Address of the skill" hint="A repository, folder or SKILL.md on github.com, or a skill's page on skills.sh.">
              {({ id, describedBy }) => (
                <input {...VERBATIM_FIELD} id={id} aria-describedby={describedBy} type="url" value={url} onChange={(event) => (setUrl(event.target.value), setTaken(false), setError(null))} className={`w-full min-w-0 ${FIELD}`} />
              )}
            </Field>
          ) : (
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(event) => {
                event.preventDefault();
                setOver(false);
                choose(event.dataTransfer.files[0]);
              }}
              className={`flex flex-col items-center gap-2 rounded-lg border border-dashed border-edge-strong px-3 py-6 text-center ${over ? "bg-raised" : ""}`}
            >
              <p className="text-sm wrap-anywhere">{file === null ? "Drop a ZIP with a SKILL.md here" : file.name}</p>
              <Button size="sm" onClick={() => picker.current?.click()}>Choose a file</Button>
              <input ref={picker} type="file" accept=".zip,.skill,application/zip" aria-label="ZIP archive" className="sr-only" tabIndex={-1} onChange={(event) => choose(event.target.files?.[0])} />
            </div>
          )}
          <Audience value={seen} creator={state.me?.id} onChange={setSeen} />
          {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
          {taken ? (
            <div role="alert" className="flex flex-col gap-2">
              <p className="text-sm">A skill with that name is already here.</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={busy} onClick={() => void send("skip")}>Skip</Button>
                <Button size="sm" disabled={busy} onClick={() => void send("rename")}>Import under a new name</Button>
                <Button size="sm" disabled={busy} onClick={() => void send("overwrite")}>Overwrite it</Button>
              </div>
              <p className="text-xs text-muted">Only the person who created it may overwrite it.</p>
            </div>
          ) : (
            <div className="flex justify-end">
              <Button size="sm" tone="primary" disabled={busy || (from === "archive" ? file === null : url.trim() === "")} onClick={() => void send("fail")}>{busy && from === "address" ? "Reading…" : "Import"}</Button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

export function NewSkill(): ReactNode {
  const { store, state } = useApp();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [text, setText] = useState("");
  const [seen, setSeen] = useState<Seen>({ visibility: "workspace", people: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined || busy || name.trim() === "") return;
    setBusy(true);
    setError(null);
    try {
      const made = await store.client.skills.create(w, { name: name.trim(), description, text, ...seenBody(seen) });
      void store.loadSkills();
      go(href.skill(made.id));
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(refusalWords(cause));
    }
  };

  return (
    <>
      <PageHeader title="New skill" />
      <PageBody>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <Field label="Name">{({ id }) => <input id={id} value={name} maxLength={200} onChange={(event) => setName(event.target.value)} className={`w-full ${FIELD}`} />}</Field>
          <Field label="Description" hint="An agent reads this to decide whether the skill applies.">
            {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} value={description} maxLength={4000} onChange={(event) => setDescription(event.target.value)} className={`w-full ${FIELD}`} />}
          </Field>
          <TextField value={text} onChange={setText} />
          <Audience value={seen} creator={state.me?.id} onChange={setSeen} />
          {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
          <div className="flex gap-2">
            <Button size="sm" type="submit" tone="primary" disabled={busy || name.trim() === ""}>Create</Button>
            <Button size="sm" onClick={() => go(href.page("team", "skills"))}>Cancel</Button>
          </div>
        </form>
      </PageBody>
    </>
  );
}
