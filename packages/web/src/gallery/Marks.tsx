import type { ReactNode } from "react";
import { Bot } from "lucide-react";
import { UnreadCount, Badge, Chip, Dot, Face, Faces, GroupLabel, Inline, Kbd, ProgressBar, ProgressRing, Spinner, Stack, Text } from "@reemoat/ui";

export const title = "Marks";

export default function Marks(): ReactNode {
  return (
    <Stack gap="m">
      <Inline gap="xs" wrap>
        <UnreadCount>3</UnreadCount><UnreadCount>12</UnreadCount><UnreadCount>120</UnreadCount><UnreadCount tone="nav">3</UnreadCount><UnreadCount tone="nav">24</UnreadCount><Badge>3</Badge><Badge tone="strong">Admin</Badge><Badge tone="danger">Failed</Badge>
        <Chip>feature/login</Chip><Chip icon={Bot} mono>~/code/app</Chip>
        <Text>In a line of text <Chip>chip</Chip> and a <Kbd>⌘</Kbd><Kbd>K</Kbd> hint.</Text>
      </Inline>
      <Inline gap="xs" wrap align="end">
        {([16, 20, 24, 32, 48] as const).map((size) => <Face key={size} name="Ada" size={size} />)}
        {([16, 20, 24, 32, 48] as const).map((size) => <Face key={size} name="Reviewer" kind="agent" size={size} />)}
      </Inline>
      <Inline gap="m" wrap>
        {([["Ada", "Rin"], ["Ada", "Rin", "Mira"], ["Ada", "Rin", "Mira", "Kim", "Ola"]] as const).map((names) => <Faces key={names.length} faces={names.map((name) => ({ key: name, name, face: <Face name={name} size={20} /> }))} />)}
        <Faces words faces={["Ada", "Rin"].map((name) => ({ key: name, name, face: <Face name={name} size={20} /> }))} />
      </Inline>
      <Inline gap="m">
        <GroupLabel name="With tasks" count={3} />
        <GroupLabel name="Empty" count={0} dim />
      </Inline>
      <Inline gap="xs">
        <Dot /><Dot tone="live" /><Dot tone="wait" /><Dot tone="faint" /><Dot tone="danger" />
        <Spinner /><Spinner size={16} />
      </Inline>
      <Stack gap="xs">
        <ProgressBar label="Upload" value={0.4} />
        <ProgressBar label="Upload" value={1} />
        <ProgressBar label="Working" value={null} />
        <Inline gap="xs"><ProgressRing label="Upload" value={0.4} /><ProgressRing label="Upload" value={0.75} size={24} /><ProgressRing label="Working" value={null} size={20} /></Inline>
      </Stack>
    </Stack>
  );
}
