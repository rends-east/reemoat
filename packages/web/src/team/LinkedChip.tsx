import { FileText } from "lucide-react";
import { isValidElement, type ReactNode } from "react";
import { Icon, TRANSCRIPT_LINK } from "../ui/bits";
import type { AppLinks } from "../ui/runContext";
import { useApp } from "./context";
import { useDocs } from "./docs/hooks";
import { titled } from "./docs/model";
import { asChip, linkedOf, type Linked } from "./linked";
import { StatusMark, taskKey } from "./parts";
import { href, parseRoute } from "./route";
import { ProjectIcon } from "./projects/ProjectIcon";

const CHIP = "rounded-full bg-raised px-1.5 font-medium";
const OPEN = `${CHIP} underline-offset-2 hover:underline`;

/** A link to a task, a document or a project, with what it is now; unseen, it is its own words and leads nowhere. */
export function LinkedChip({ type, id, children }: Linked & { children: ReactNode }): ReactNode {
  const { state } = useApp();
  const docs = useDocs();
  if (type === "task") {
    const task = state.tasks.find((one) => one.id === id);
    if (task === undefined) return <span className={CHIP}>{children}</span>;
    const key = taskKey(task);
    return (
      <a href={href.task(id)} className={OPEN}>
        <span className="mr-1 inline-flex align-[-2px]">
          <StatusMark status={task.status} size={13} />
        </span>
        <span className="tabular-nums">{key}</span> {String(children) === key ? task.title : children}
      </a>
    );
  }
  const doc = type === "doc" ? docs.docs.find((one) => one.id === id) : undefined;
  const project = type === "project" ? state.projects.find((one) => one.id === id) : undefined;
  if (doc === undefined && project === undefined) return <span className={CHIP}>{children}</span>;
  return (
    <a href={doc !== undefined ? href.doc(id) : href.project(id)} className={OPEN}>
      <span className="mr-1 inline-flex align-[-2px]">
        {project !== undefined && doc === undefined ? <ProjectIcon project={project} size={13} /> : <Icon as={FileText} size={13} />}
      </span>
      {doc !== undefined ? titled(doc.title) : project!.name}
    </a>
  );
}

export const linked = (url: string): Linked | null => linkedOf(url, `${window.location.origin}${window.location.pathname}${window.location.search}`, parseRoute(window.location.hash).slug);

/** Where in the app an address of its own leads; null for any other address. */
export function placeOf(url: string): string | null {
  const found = linked(url);
  return found === null ? (url.startsWith("#/") ? url : null) : href[found.type](found.id);
}

const textOf = (node: ReactNode): string =>
  typeof node === "string" || typeof node === "number" ? String(node) : Array.isArray(node) ? node.map(textOf).join("") : isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : "";

/** What the shared markdown asks about each link. */
export const APP_LINKS: AppLinks = {
  takes: (url) => linked(url) !== null,
  draw: (url, children) =>
    asChip(url, textOf(children)) ? <LinkedChip {...linked(url)!}>{children}</LinkedChip> : <a href={placeOf(url)!} className={TRANSCRIPT_LINK}>{children}</a>,
};
