import { useState, type ReactNode } from "react";
import { Button, HeadState, HeadTabs, HeadTitle, Inline, MarkButton, SidePane, Stack, Text, TitleMark } from "@reemoat/ui";

export const title = "Page heads with tabs";

const TABS = [{ value: "overview", label: "Overview" }, { value: "tasks", label: "Tasks", count: 5 }, { value: "activity", label: "Activity" }];

export default function Heads(): ReactNode {
  const [tab, setTab] = useState("overview");
  const [over, setOver] = useState(false);
  const tabs = <HeadTabs label="Sections" items={TABS} value={tab} onChange={setTab} />;
  return (
    <Stack gap="s" align="stretch">
      <div className="flex h-12 items-center border-b border-edge">
        <HeadTitle name="Web app" mark="🌐" locked tabs={tabs} />
      </div>
      <HeadTitle name="A project with a name far too long for the line it stands in, cut at the end" mark="🚀" />
      <HeadTabs label="Sections below" items={TABS} value={tab} onChange={setTab} under />
      <HeadState act={<Button size="sm" onClick={() => {}}>Restore</Button>}>Archived</HeadState>
      <Stack gap="none" align="start">
        <MarkButton label="Change the icon" open={false} size={24} onClick={() => {}}>
          <Text role="display">🌐</Text>
        </MarkButton>
        <Text>The mark stands on this line's edge.</Text>
      </Stack>
      <Inline gap="xs" align="start">
        <TitleMark bordered={false}>🚀</TitleMark>
        <Text role="display">A mark on a title's first line</Text>
      </Inline>
      <div className="flex h-40">
        <div className="min-w-0 flex-1">
          <Button size="sm" onClick={() => setOver(true)}>Open over the page</Button>
        </div>
        <SidePane label="Docked" docked over={false} onClose={() => {}}>
          <Text tone="muted">Docked at the right</Text>
        </SidePane>
      </div>
      <SidePane label="Properties" docked={false} over={over} onClose={() => setOver(false)}>
        <Text tone="muted">Laid over the page</Text>
      </SidePane>
    </Stack>
  );
}
