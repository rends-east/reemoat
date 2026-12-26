import type { ReactNode } from "react";
import { Button } from "../bits";
import { GateCard, HOME_LABEL, openReemoat } from "./GateCard";

/** Where a gate flow ends. */
export function Done({ title, lead, children }: { title: string; lead?: string; children?: ReactNode }): ReactNode {
  return (
    <GateCard title={title} lead={lead}>
      {children}
      <Button tone="primary" className="mt-4 w-full" onClick={openReemoat}>
        {HOME_LABEL}
      </Button>
    </GateCard>
  );
}
