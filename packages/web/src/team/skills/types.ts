export type Visibility = "workspace" | "members";
export type Conflict = "fail" | "skip" | "overwrite" | "rename";

export interface SkillFile {
  id: string;
  path: string;
  content: string;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  visibility: Visibility;
  people: string[];
  source: { type: string; url?: string; path?: string };
  createdBy: string;
  revision: number;
  content: number;
  createdAt: number;
  updatedAt: number;
  may: { change: boolean; delete: boolean };
}

export interface SkillFull extends Skill {
  text: string;
  files: SkillFile[];
}

export interface SkillVersion {
  number: number;
  /** The skill's content number then. */
  content: number;
  action: "create" | "import" | "update" | "refresh" | "restore";
  from: number | null;
  by: string;
  at: number;
}

export interface SkillSnapshot {
  name: string;
  description: string;
  text: string;
  files: { path: string; content: string }[];
}

export type LinkState = "pending" | "changed" | "active" | "disabled";

export interface SkillLink {
  agentId: string;
  skillId: string;
  name: string;
  enabled: boolean;
  state: LinkState;
  content?: number;
  accepted?: number | null;
  restricted?: true;
}

export interface SkillBody {
  name?: string;
  description?: string;
  text?: string;
  files?: { path: string; content: string }[];
  visibility?: Visibility;
  people?: string[];
  baseRevision?: number;
}

export interface Imported {
  status: "created" | "updated" | "skipped";
  skill: SkillFull | null;
  skipped: { path: string; why: string }[];
}

/** What a run was given when it started. */
export interface Given {
  instructions: boolean;
  skills: { id: string; revision: number }[];
  servers?: string[];
  not: { name: string; why: string }[];
}
