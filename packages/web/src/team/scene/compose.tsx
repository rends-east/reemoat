import { ChevronDown, ListFilter, SlidersHorizontal, SquarePen } from "lucide-react";
import type { ReactNode } from "react";
import { Act } from "./parts/pieces";
import "./compose.css";

export function ViewHead({ title }: { title: string }): ReactNode {
  return (
    <>
      <div className="sc-title">
        {title}
        <ChevronDown size={14} />
        <span className="sc-nt-funnel">
          <ListFilter size={16} />
        </span>
      </div>
      <div className="sc-head-acts">
        <Act>
          <SlidersHorizontal size={16} />
        </Act>
        <Act name="pen">
          <SquarePen size={16} />
        </Act>
      </div>
    </>
  );
}
