import { Plus, X } from "lucide-react";
import type { ReactNode } from "react";
import { Card, Empty, Grow, Inline, Link, List, ListRow, More, Notice, Prop, Properties, Skeleton, Stack, Stat, Table, Text, type Column } from "@reemoat/ui";

export const title = "Things";

interface Row {
  id: string;
  name: string;
  mail: string;
  role: string;
}

const ROWS: Row[] = [
  { id: "1", name: "Rin", mail: "rin@example.com", role: "Owner" },
  { id: "2", name: "Mira with a name far too long to fit in its cell on a narrow screen", mail: "mira.with.a.very.long.address@example.com", role: "Admin" },
  { id: "3", name: "Tom", mail: "tom@example.com", role: "Member" },
];

const COLUMNS: Column<Row>[] = [
  { id: "name", name: "Name", cell: (row, dropped) => <Stack gap="none"><Text weight={500} truncate>{row.name}</Text>{dropped.includes("mail") && <Text role="small" tone="muted" truncate>{row.mail}</Text>}</Stack> },
  { id: "mail", name: "Mail", width: "14rem", hideBelow: "md", cell: (row) => row.mail },
  { id: "role", name: "Role", width: "7rem", cell: (row) => row.role },
];

const Mark = ({ children }: { children: string }): ReactNode => <Text role="small" tone="muted">{children}</Text>;

export default function Things(): ReactNode {
  return (
    <Stack gap="m">
      <Stack gap="xs">
        <Mark>List: 44 rows, a hairline, the title, its note, the control at the right; long text; a row with no control</Mark>
        <List>
          <ListRow title="Name" note="A note under the title.">{<Mark>Control</Mark>}</ListRow>
          <ListRow title="A title that is far too long to fit on one line of a narrow screen and so is cut" note="A note that is as long as the title above it and is cut in the same way, with the control still in sight">{<Mark>Control</Mark>}</ListRow>
          <ListRow title="Only a title" />
          <ListRow title="Stacked field" stacked>{<Mark>Field under the words on a phone</Mark>}</ListRow>
        </List>
      </Stack>
      <Stack gap="xs">
        <Mark>List look="plain" with an aside: on the title's line, under it when the list is under 480px wide</Mark>
        <List look="plain">
          <ListRow title={<Link href="#x">A run that is named by what it did</Link>} aside="Finished · 14m 0s · 2h ago" />
          <ListRow title={<Link href="#x">A title long enough to be cut before its aside is, on a narrow list</Link>} aside="Working · 4m ago" />
          <ListRow title="No aside" />
        </List>
        <Inline justify="end"><More href="#x">All runs</More></Inline>
      </Stack>
      <Stack gap="xs">
        <Mark>Card: 16 inside, 24 when large</Mark>
        <Card><Text>First line</Text><Text tone="muted">Second line, 16 below</Text></Card>
      </Stack>
      <Stack gap="xs">
        <Mark>Properties: name 96 wide, 36 a row</Mark>
        <Properties>
          <Prop name="Status">Online</Prop>
          <Prop name="Machine"><Link href="#x">studio</Link></Prop>
          <Prop name="A long value">{<Text truncate>A value that is far too long to fit beside its name and is cut at the edge</Text>}</Prop>
        </Properties>
      </Stack>
      <Stack gap="xs">
        <Mark>Table: 44 a row, 8 in a cell's sides; columns drop with the width of the table</Mark>
        <Table label="People" columns={COLUMNS} rows={ROWS} rowKey={(row) => row.id} href={() => null} />
        <Mark>A table with nothing in it</Mark>
        <Table label="None" columns={COLUMNS} rows={[]} rowKey={(row) => row.id} empty={<Empty action={<Mark>The one act</Mark>}>Nobody here yet.</Empty>} />
      </Stack>
      <Stack gap="xs">
        <Mark>Empty</Mark>
        <Empty>One sentence.</Empty>
        <div data-room="" className="flex h-80 flex-col"><Empty page inset act={{ icon: Plus, label: "Create a thing", onPress: () => {} }} more={{ label: "Add existing things…", onPress: () => {} }}>There are no things yet</Empty></div>
        <div data-room="" className="flex h-48 flex-col"><Empty page inset act={{ icon: X, label: "Reset filters", fill: true, onPress: () => {} }}>Nothing matches</Empty></div>
        <div data-room="" className="flex h-48 flex-col"><Empty page inset>No archived things</Empty></div>
      </Stack>
      <Stack gap="xs">
        <Mark>Notice, info and warning</Mark>
        <Notice>Something that stands, said once.</Notice>
        <Notice tone="warn">A warning that is read out, long enough to wrap on a phone and show that the glyph keeps its place beside the first line.</Notice>
      </Stack>
      <Stack gap="xs">
        <Mark>Skeleton</Mark>
        <Skeleton rows={3} />
      </Stack>
      <Stack gap="xs">
        <Mark>Stat</Mark>
        <Inline gap="m" wrap><Stat label="Runs (7d)" value={3} /><Stat label="Tokens (7d)" value="101.7k" note="exact" /><Grow />
        </Inline>
      </Stack>
    </Stack>
  );
}
