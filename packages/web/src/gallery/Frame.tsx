import type { ReactNode } from "react";
import { Inline, Page, PageHeader, Section, Split, Stack, Text } from "@reemoat/ui";

export const title = "Page frame";

const Box = ({ label }: { label: string }): ReactNode => (
  <div className="rounded-tile bg-fill p-3">
    <Text role="small" tone="muted">{label}</Text>
  </div>
);

function Frame({ children }: { children: ReactNode }): ReactNode {
  return <div className="flex h-96 flex-col overflow-hidden rounded-tile bg-ink">{children}</div>;
}

export default function FrameFamily(): ReactNode {
  return (
    <Stack gap="m">
      {(["text", "wide", "full"] as const).map((width) => (
        <Stack key={width} gap="xs">
          <Text role="caption" tone="faint">{`Page width="${width}"`}</Text>
          <Frame>
            <PageHeader title="Header, 48 high" acts={<Text role="small" tone="muted">acts</Text>} />
            <Page width={width} scroll title="Title" note="A word on the page, in muted text." acts={<Text role="small" tone="muted">acts</Text>}>
              <Section title="First section" count={3} note="With a note." action={<Text role="small" tone="muted">action</Text>}>
                <Box label="8 below the heading" />
              </Section>
              <Section title="Second section: 32 below, 48 from 1024px">
                <Box label="Content" />
              </Section>
            </Page>
          </Frame>
        </Stack>
      ))}
      <Stack gap="xs">
        <Text role="caption" tone="faint">Page with a hidden title, a scope and long text</Text>
        <Frame>
          <PageHeader lead={<Text role="small">lead</Text>} title="A header title that is far too long to fit beside its acts on a phone and truncates" acts={<Text role="small">acts</Text>} plain />
          <Page scroll title="Long title " titleHidden>
            <Section title="Only the header says the title"><Box label="Sections stand 24 from the top" /></Section>
          </Page>
        </Frame>
      </Stack>
      <Stack gap="xs">
        <Text role="caption" tone="faint">Split, docked and not</Text>
        {[true, false].map((docked) => (
          <Frame key={String(docked)}>
            <Split docked={docked} side={<Box label="Properties" />}>
              <Page><Section title={docked ? "Docked at the right" : "Under the page"}><Box label="Page" /></Section></Page>
            </Split>
          </Frame>
        ))}
      </Stack>
      <Inline gap="xs"><Text role="caption" tone="faint">The numbers: header 48, top 24, foot 32 (48 from 640), sides 16, 32 and 40, blocks 16 apart, a section 32 from what is above it (48 from 1024), title to content 8.</Text></Inline>
    </Stack>
  );
}
