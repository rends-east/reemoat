import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { IconButton } from "../../ui/bits";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { isStaff } from "./hooks";
import { AppsPart } from "./AppsPart";

export function AppsPage(): ReactNode {
  const { state } = useApp();
  return (
    <>
      <PageHeader title="Apps">{isStaff(state.workspace?.role) && <IconButton icon={Plus} label="New app" size="nav" onClick={() => go(href.app("new"))} />}</PageHeader>
      <PageBody wide>
        <AppsPart />
      </PageBody>
    </>
  );
}
