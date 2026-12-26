import { Plus } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { IconButton } from "../../ui/bits";
import { PageBody } from "../parts";
import { useMachineBoard } from "../people/Machines";
import { go, href, useRoute } from "../route";
import { PageHeader } from "../shell/PageHeader";

export function RuntimesPage(): ReactNode {
  const board = useMachineBoard();
  const asked = useRoute().id === "new";
  const { add } = board;
  useEffect(() => {
    if (!asked) return;
    add();
    go(href.page("team", "runtimes"));
  }, [asked, add]);
  return (
    <>
      <PageHeader title="Machines">
        <IconButton icon={Plus} label="Add a machine" size="bar" onClick={board.add} />
      </PageHeader>
      <PageBody wide>{board.view}</PageBody>
    </>
  );
}
