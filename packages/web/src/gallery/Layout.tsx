import type { ReactNode } from "react";
import { Divider, Grow, Inline, Stack, Text, type Gap } from "@reemoat/ui";

export const title = "Layout and text";

const GAPS: Gap[] = ["2xs", "xs", "s", "m", "l", "xl", "2xl", "3xl"];
const Box = (): ReactNode => <div className="h-8 w-8 rounded-md bg-raised" />;

export default function Layout(): ReactNode {
  return (
    <Stack gap="s">
      {GAPS.map((gap) => (
        <Inline key={gap} gap={gap}>
          <Text role="caption" tone="faint">{gap}</Text>
          <Box /><Box /><Box />
          <Grow><Divider /></Grow>
        </Inline>
      ))}
      <Stack gap="2xs">
        <Text role="display">Display 22</Text>
        <Text role="title">Title 18</Text>
        <Text role="heading">Heading 14</Text>
        <Text role="body">Body 14</Text>
        <Text role="small" tone="muted">Small 13</Text>
        <Text role="caption" tone="faint">Caption 12</Text>
        <Text tone="danger">Danger</Text>
        <Text tone="brand" weight={500}>Brand 500</Text>
      </Stack>
    </Stack>
  );
}
