import { ApiError } from "../../http";
import type { ImportOptions, SkillApi } from "./api";
import type { Imported, Skill, SkillBody, SkillFull, SkillLink, SkillSnapshot, SkillVersion } from "./types";

type Version = SkillVersion & SkillSnapshot;
interface Link {
  skillId: string;
  enabled: boolean;
  accepted: number | null;
  restricted?: true;
}

const DAY = 86_400_000;

/** The stand-in's skills, with the server's rules of consent and revisions as far as the page shows them. */
export function demoSkills({ me, owns, publish }: {
  me: string;
  /** Whether the agent's machine is this person's, whose giving then accepts. */
  owns: (agentId: string) => boolean;
  publish: (event: { kind: "skill.changed" | "skill.deleted"; data: { id: string } } | { kind: "extensions.changed"; data: { agentId: string } }) => void;
}): SkillApi {
  let serial = 0;
  const skills = new Map<string, SkillFull>();
  const versions = new Map<string, Version[]>();
  const links = new Map<string, Link[]>();
  const fileOf = (path: string, content: string): SkillFull["files"][number] => ({ id: `sf_demo${(serial += 1)}`, path, content });
  const snapshot = (skill: SkillFull): SkillSnapshot => ({ name: skill.name, description: skill.description, text: skill.text, files: skill.files.map(({ path, content }) => ({ path, content })) });
  const record = (skill: SkillFull, action: SkillVersion["action"], by: string, from: number | null = null): void => {
    const list = versions.get(skill.id) ?? [];
    versions.set(skill.id, [{ number: list.length + 1, content: skill.content, action, from, by, at: Date.now(), ...snapshot(skill) }, ...list]);
  };
  const add = (id: string, name: string, description: string, text: string, more: Partial<SkillFull> = {}): SkillFull => {
    const skill: SkillFull = {
      id, name, description, text, files: [], visibility: "workspace", people: [], source: { type: "manual" }, createdBy: me,
      revision: 1, content: 1, createdAt: Date.now() - 6 * DAY, updatedAt: Date.now() - DAY, may: { change: true, delete: true }, ...more,
    };
    skills.set(id, skill);
    record(skill, "create", skill.createdBy);
    return skill;
  };

  const release = add("sk_release", "Release notes", "How a release is written up.", "# Release notes\n\nOne line a change, the reader's words first.\n");
  release.files.push(fileOf("reference/example.md", "## 1.4\n\n- Phones keep the composer above the keyboard.\n"), fileOf("assets/logo.png", "\uFFFDPNG"));
  versions.get(release.id)![0]!.files = snapshot(release).files;
  const review = add("sk_review", "Careful review", "Read a diff for what breaks.", "Read the whole diff before saying anything.\n", { createdBy: "u_mira" });
  review.text = "Read the whole diff before saying anything.\nSay what breaks, then what is unclear.\n";
  review.content = 2;
  review.revision = 2;
  record(review, "update", "u_mira");
  add("sk_deploy", "Deploy checklist", "What to look at before and after a deploy.", "1. Run the checks.\n2. Deploy.\n3. Read the logs for ten minutes.\n", { visibility: "members", people: ["u_mira"], source: { type: "archive" } });
  add("sk_voice", "House voice", "How we write to people outside.", "Plain words. Short sentences.\n", { createdBy: "u_mira", may: { change: false, delete: false } });
  add("sk_commits", "Commit messages", "How a commit is described.", "Say why, not what.\n", { source: { type: "github", url: "https://github.com/example/skills/tree/main/commit-messages" } });

  links.set("g_builder", [
    { skillId: "sk_release", enabled: true, accepted: 1 },
    { skillId: "sk_review", enabled: true, accepted: 1 },
    { skillId: "sk_voice", enabled: false, accepted: 1 },
  ]);
  links.set("g_reviewer", [{ skillId: "sk_deploy", enabled: true, accepted: null }]);
  links.set("g_courier", [{ skillId: "sk_voice", enabled: true, accepted: null }]);

  const held = (id: string): SkillFull => {
    const found = skills.get(id);
    if (found === undefined) throw new ApiError(404, "not_found", "No such skill");
    return found;
  };
  const free = (name: string, but: string): void => {
    if ([...skills.values()].some((one) => one.id !== but && one.name === name)) throw new ApiError(409, "skill_name_taken", "another skill here has that name");
  };
  const current = (skill: SkillFull, base: number | undefined): void => {
    if (base !== undefined && base !== skill.revision) throw new ApiError(409, "revision_conflict", "the skill has changed since it was read");
  };
  const moved = (skillId: string): void => {
    for (const [agentId, list] of links) if (list.some((one) => one.skillId === skillId)) publish({ kind: "extensions.changed", data: { agentId } });
  };
  const save = (skill: SkillFull, body: SkillBody, action: SkillVersion["action"], from: number | null = null): SkillFull => {
    current(skill, body.baseRevision);
    if (body.name !== undefined) free(body.name, skill.id);
    const before = JSON.stringify(snapshot(skill));
    const { files, baseRevision: _base, ...fields } = body;
    Object.assign(skill, fields);
    if (files !== undefined) skill.files = files.map((file) => ({ ...fileOf(file.path, file.content), ...skill.files.find((one) => one.path === file.path), content: file.content }));
    skill.revision += 1;
    skill.updatedAt = Date.now();
    if (JSON.stringify(snapshot(skill)) !== before) {
      skill.content += 1;
      record(skill, action, me, from);
      for (const [agentId, list] of links) if (owns(agentId)) for (const link of list) if (link.skillId === skill.id) link.accepted = skill.content;
      moved(skill.id);
    }
    publish({ kind: "skill.changed", data: { id: skill.id } });
    return structuredClone(skill);
  };
  const create = (body: SkillBody, source: string, action: SkillVersion["action"]): SkillFull => {
    const name = (body.name ?? "").trim();
    if (name === "") throw new ApiError(400, "bad_request", "name must be 1 to 200 characters");
    free(name, "");
    const skill = add(`sk_demo${(serial += 1)}`, name, body.description ?? "", body.text ?? "", {
      visibility: body.visibility ?? "workspace", people: body.people ?? [], source: { type: source }, createdAt: Date.now(), updatedAt: Date.now(),
    });
    versions.get(skill.id)![0]!.action = action;
    publish({ kind: "skill.changed", data: { id: skill.id } });
    return structuredClone(skill);
  };

  const linkOf = (agentId: string, link: Link): SkillLink => {
    const skill = held(link.skillId);
    const base = { agentId, skillId: skill.id, name: skill.name, enabled: link.enabled };
    const state = !link.enabled ? "disabled" : link.accepted === null ? "pending" : link.accepted === skill.content ? "active" : "changed";
    return link.restricted === true ? { ...base, state, restricted: true } : { ...base, state, content: skill.content, accepted: link.accepted };
  };
  const found = (agentId: string, skillId: string): Link => {
    const link = links.get(agentId)?.find((one) => one.skillId === skillId);
    if (link === undefined) throw new ApiError(404, "not_found", "The agent is not given that skill");
    return link;
  };
  const said = (agentId: string): void => publish({ kind: "extensions.changed", data: { agentId } });

  const imported = (name: string, source: Skill["source"], { conflict, visibility, people }: ImportOptions): Imported => {
    const holder = [...skills.values()].find((one) => one.name === name);
    const skipped = [{ path: "LICENSE", why: "license" }];
    let taken = name;
    if (holder !== undefined) {
      if (conflict === "fail") throw new ApiError(409, "conflict", "another skill here has that name");
      if (conflict === "skip") return { status: "skipped", skill: structuredClone(holder), skipped };
      if (conflict === "overwrite") {
        if (holder.createdBy !== me) throw new ApiError(403, "forbidden", "only its creator may overwrite a skill by import");
        holder.source = source;
        return { status: "updated", skill: save(holder, { text: "Imported again.\n" }, "import"), skipped };
      }
      taken = `${name}-2`;
    }
    const made = create({ name: taken, text: `# ${taken}\n`, visibility, people }, source.type, "import");
    held(made.id).source = source;
    return { status: "created", skill: structuredClone(held(made.id)), skipped };
  };

  return {
    list: async () => [...skills.values()].sort((a, b) => a.name.localeCompare(b.name)).map(({ text: _text, files: _files, ...skill }) => structuredClone(skill)),
    get: async (_w, id) => structuredClone(held(id)),
    create: async (_w, body) => create(body, "manual", "create"),
    patch: async (_w, id, body) => save(held(id), body, "update"),
    putFile: async (_w, id, file) => {
      const skill = held(id);
      const others = skill.files.filter((one) => one.path !== file.path);
      return save(skill, { files: [...others, file], ...(file.baseRevision !== undefined && { baseRevision: file.baseRevision }) }, "update");
    },
    deleteFile: async (_w, id, fileId, base) => save(held(id), { files: held(id).files.filter((one) => one.id !== fileId), baseRevision: base }, "update"),
    remove: async (_w, id) => {
      moved(id);
      skills.delete(id);
      for (const [agentId, list] of links) links.set(agentId, list.filter((one) => one.skillId !== id));
      publish({ kind: "skill.deleted", data: { id } });
    },
    versions: async (_w, id) => (versions.get(id) ?? []).map(({ number, content, action, from, by, at }) => ({ number, content, action, from, by, at })),
    version: async (_w, id, n) => structuredClone(versions.get(id)!.find((one) => one.number === n)!),
    restore: async (_w, id, n) => {
      const { name, description, text, files } = versions.get(id)!.find((one) => one.number === n)!;
      return save(held(id), { name, description, text, files }, "restore", n);
    },
    // Neither is opened: the archive's own name, or the address's last part, stands for the skill's.
    importZip: async (_w, archive, options) => imported((archive instanceof File ? archive.name : "Imported skill").replace(/\.(zip|skill)$/i, ""), { type: "archive" }, options),
    importUrl: async (_w, url, options) => {
      if (!/^(https?:\/\/)?(www\.)?(github\.com|skills\.sh)\//i.test(url)) throw new ApiError(400, "bad_request", "a skill is imported from github.com or skills.sh");
      return imported(decodeURIComponent(url.replace(/\/(SKILL\.md)?$/i, "").split("/").at(-1)!), { type: "github", url }, options);
    },
    refresh: async (_w, id) => {
      const skill = held(id);
      if (skill.source.type !== "github") throw new ApiError(422, "bad_source", "only a skill imported from an address is refreshed");
      return { ...save(skill, { text: "As the source reads now.\n" }, "refresh"), skipped: [{ path: "LICENSE", why: "license" }] };
    },
    links: async (_w, a) => (links.get(a) ?? []).map((link) => linkOf(a, link)).sort((x, y) => x.name.localeCompare(y.name)),
    give: async (_w, a, ids) => {
      const list = links.get(a) ?? [];
      for (const id of ids) if (!list.some((one) => one.skillId === id)) list.push({ skillId: id, enabled: true, accepted: owns(a) ? held(id).content : null });
      links.set(a, list);
      said(a);
      return list.map((link) => linkOf(a, link));
    },
    take: async (_w, a, s) => {
      links.set(a, (links.get(a) ?? []).filter((one) => one.skillId !== s));
      said(a);
    },
    enable: async (_w, a, s, enabled) => {
      found(a, s).enabled = enabled;
      said(a);
      return linkOf(a, found(a, s));
    },
    accept: async (_w, a, s, content) => {
      if (held(s).content !== content) throw new ApiError(409, "revision_conflict", "the skill has changed since it was read");
      found(a, s).accepted = content;
      said(a);
      return linkOf(a, found(a, s));
    },
  };
}
