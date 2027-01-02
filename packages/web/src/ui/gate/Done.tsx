import type { ReactNode } from "react";
import { Button } from "@reemoat/ui";
import { GateCard, HOME_LABEL, openReemoat } from "./GateCard";

export function Done({ title, lead, children }: { title: string; lead?: string; children?: ReactNode }): ReactNode {
  return (
    <GateCard title={title} lead={lead}>
      {children}
      <Button wide kind="primary" onClick={openReemoat}>
        {HOME_LABEL}
      </Button>
    </GateCard>
  );
}
