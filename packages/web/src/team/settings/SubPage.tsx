import { IconButton } from "../../ui/bits";
import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { PageBody } from "../parts";
import { go } from "../route";
import { PageHeader } from "../shell/PageHeader";

/** A page under a section of the settings: its name, the way back named by where it leads, and its own acts. */
export function SubPage({ title, back, name, acts, children }: { title: string; back: string; name: string; acts?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <>
      <PageHeader title={<span className="truncate">{title}</span>} back={<IconButton icon={ChevronLeft} label={name} size="nav" onClick={() => go(back)} />}>{acts}</PageHeader>
      <PageBody>{children}</PageBody>
    </>
  );
}
