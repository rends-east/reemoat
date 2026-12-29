import type { ReactNode } from "react";
import { Inline } from "@reemoat/ui";
import type { Project } from "../types";
import { ProjectIcon } from "./ProjectIcon";

/** A project's icon and its name on one line, the name giving way. */
export function ProjectName({ project, size = 16, children }: { project: Pick<Project, "icon" | "name">; size?: number; children?: ReactNode }): ReactNode {
  return (
    <Inline gap="xs">
      <ProjectIcon project={project} size={size} />
      <span className="min-w-0 truncate">{project.name}</span>
      {children}
    </Inline>
  );
}
