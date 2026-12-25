import type { ReactNode } from "react";
import { PageBody } from "../parts";
import { PageHeader } from "../shell/PageHeader";
import { InboxList } from "./InboxList";

export function InboxPage(): ReactNode {
  return (
    <>
      <PageHeader title="Inbox" />
      <PageBody>
        <InboxList />
      </PageBody>
    </>
  );
}
