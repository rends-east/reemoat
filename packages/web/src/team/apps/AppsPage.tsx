import type { ReactNode } from "react";
import { PageBody } from "../parts";
import { PageHeader } from "../shell/PageHeader";
import { AppsPart } from "./AppsPart";

export function AppsPage(): ReactNode {
  return (
    <>
      <PageHeader title="Apps" />
      <PageBody>
        <AppsPart />
      </PageBody>
    </>
  );
}
