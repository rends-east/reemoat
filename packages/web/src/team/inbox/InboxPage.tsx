import type { ReactNode } from "react";
import { PageBody } from "../parts";
import { go, useRoute } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { boxHref, InboxList } from "./InboxList";
import { InboxChoices, InboxMore } from "./InboxSwitch";
import { boxOf } from "./words";

export function InboxPage(): ReactNode {
  const route = useRoute();
  const box = boxOf(route.id);
  return (
    <>
      <PageHeader title={<InboxChoices bare box={box} onBox={(next) => go(boxHref(next))} />}>
        <InboxMore box={box} onPage />
      </PageHeader>
      <PageBody pulls>
        <InboxList box={box} />
      </PageBody>
    </>
  );
}
