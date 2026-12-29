import { Box } from "lucide-react";
import type { ReactNode } from "react";
import type { Project } from "../types";

/** A project's emoji, else a quiet box; the name beside it says which project, so it is hidden from a reader. */
export function ProjectIcon({ project, size = 16 }: { project: Pick<Project, "icon">; size?: number }): ReactNode {
  return (
    <span aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.875 }} className="inline-flex shrink-0 items-center justify-center leading-none select-none">
      {project.icon === null || project.icon === "" ? <Box size={size} className="text-muted" /> : project.icon}
    </span>
  );
}
