import type { DropdownItem } from "../../ui/bits";
import type { Project } from "../types";
import { ProjectIcon } from "./ProjectIcon";

/** The rows of a picker of projects, each with the project's icon before its name. */
export const projectItems = (projects: readonly Project[]): DropdownItem<string>[] => projects.map((one) => ({ value: one.id, label: one.name, adornment: <ProjectIcon project={one} /> }));
