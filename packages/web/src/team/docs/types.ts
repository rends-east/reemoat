import type { Run } from "../types";

export type DocScope = "all" | "workspace" | "private";
export type Visibility = "workspace" | "private";

export interface DocActor {
  type: "person" | "agent";
  id: string;
}

export interface DocRights {
  publish: boolean;
  take: boolean;
  delete: boolean;
}

export interface Doc {
  id: string;
  number: number;
  folderId: string | null;
  title: string;
  position: number | null;
  revision: number;
  versions: number;
  visibility: Visibility;
  ownerId?: string | null;
  createdBy: DocActor;
  createdAt: number;
  updatedBy: DocActor;
  updatedAt: number;
  may: DocRights;
}

export type FullDoc = Doc & { content: string };

export interface DocFolder {
  id: string;
  parentId: string | null;
  name: string;
  position: number | null;
  visibility: Visibility;
  ownerId?: string | null;
  createdBy: DocActor;
  createdAt: number;
  updatedAt: number;
  may: DocRights;
}

export interface DocVersion {
  number: number;
  title: string;
  by: DocActor;
  contributors: DocActor[];
  message: string | null;
  action: "create" | "edit" | "restore";
  from: number | null;
  runId: string | null;
  taskId: string | null;
  threadId: string | null;
  threadQuote: string | null;
  createdAt: number;
  updatedAt: number;
  content?: string;
}

export interface DocComment {
  id: string;
  docId: string;
  parentId: string | null;
  replyTo: string | null;
  by: DocActor;
  text: string;
  quote: string | null;
  prefix: string | null;
  suffix: string | null;
  runId: string | null;
  createdAt: number;
  resolved: { at: number; by: unknown } | null;
}

export interface FoundDoc extends Doc {
  where: "title" | "content";
  excerpt: string | null;
}

export type DocRun = Run & { docId?: string };
