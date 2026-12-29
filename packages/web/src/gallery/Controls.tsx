import { useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Grip, useReorder, Badge, Chip, Face, Button, Checkbox, Swatches, MarkPick, Field, IconButton, Inline, Input, NumberInput, Pill, Radio, SearchInput, Segments, Stack, Switch, Tabs, Text, TextArea, CopyButton, QuietPick, DayField, DayTime, Calendar, FormGroup, FormRow, Notice, Stepper, Figure } from "@reemoat/ui";

export const title = "Controls";

function Row({ name, children }: { name: string; children: ReactNode }): ReactNode {
  return (
    <Stack gap="xs">
      <Text role="caption" tone="faint">{name}</Text>
      {children}
    </Stack>
  );
}

export default function Controls(): ReactNode {
  const carry = useReorder({ ids: ["grip"], enabled: true, grip: true, onMove: () => {} });
  const [text, setText] = useState("");
  const [area, setArea] = useState("A few words\nand a second line");
  const [count, setCount] = useState<number | null>(3);
  const [search, setSearch] = useState("");
  const [box, setBox] = useState(true);
  const [pick, setPick] = useState("b");
  const [swatch, setSwatch] = useState<"gray" | "red" | "orange" | "yellow" | "green" | "teal" | "blue" | "purple" | "pink">("blue");
  const [shape, setShape] = useState("auto");
  const [on, setOn] = useState(true);
  const [seg, setSeg] = useState("list");
  const [tab, setTab] = useState("one");
  const [chosen, setChosen] = useState(true);
  const [choice, setChoice] = useState<string | null>("b");
  const [quiet, setQuiet] = useState<string | null>("a");
  const [day, setDay] = useState<string | null>("2026-12-28");
  const [moment, setMoment] = useState("2026-12-28T09:30");
  const options = [{ value: "a", label: "Reviewer" }, { value: "b", label: "Builder", description: "Writes the code", adornment: <Face name="Builder" kind="agent" size={16} /> }, { value: "c", label: "Courier", disabled: true, description: "Offline" }];
  const grouped = [{ value: "a", label: "Reviewer", group: "Agents" }, { value: "b", label: "Builder", group: "Agents" }, { value: "m", label: "studio", group: "Machines" }, { value: "n", label: "attic-box", group: "Machines" }];
  const [who, setWho] = useState<string | null>("a");
  const items = [{ value: "list", label: "List" }, { value: "board", label: "Board" }, { value: "off", label: "Off", disabled: true }];
  return (
    <Stack gap="m">
      {(["md", "sm"] as const).map((size) => (
        <Row key={size} name={`Button, ${size} (${size === "md" ? 36 : 32}px, 44 under a finger): rest, icon, busy, off`}>
          <Inline gap="xs" wrap controls={size}>
            <Button kind="primary">Create</Button>
            <Button kind="secondary">Secondary</Button>
            <Button kind="quiet">Quiet</Button>
            <Button kind="danger" icon={Trash2}>Delete</Button>
            <Button kind="primary" icon={Plus}>New task</Button>
            <Button kind="primary" busy>Saving</Button>
            <Button kind="secondary" busy>Working</Button>
            <Button kind="primary" disabled>Off</Button>
            <Button kind="secondary" disabled>Off</Button>
            <Button kind="quiet" disabled>Off</Button>
            <Button kind="danger" disabled>Off</Button>
            <Button kind="secondary" href="#controls">A link as a button</Button>
            <Button kind="secondary">A button with a long name that keeps to its one line</Button>
          </Inline>
        </Row>
      ))}
      <Row name="Under a finger a shape is the same 36 or 32; the finger hits 44 by a pad (the grey is the pad: tap on a phone, or read the box)">
        <Inline gap="s" wrap>
          <div className="flex h-11 items-center rounded-tile bg-fill"><Button kind="secondary">36 seen</Button></div>
          <div className="flex h-11 items-center rounded-tile bg-fill"><Button kind="secondary" size="sm">32 seen</Button></div>
          <div className="flex h-11 items-center rounded-tile bg-fill"><IconButton icon={Plus} label="Add" kind="secondary" /></div>
        </Inline>
      </Row>
      <Row name="IconButton, 36 and 32 (inside a line of its own size), toggled, busy, off, round">
        <Inline gap="xs" wrap controls="md">
          <IconButton icon={Plus} label="Add" />
          <IconButton icon={Plus} label="Add" kind="secondary" />
          <IconButton icon={Plus} label="Add" kind="primary" />
          <IconButton icon={Trash2} label="Delete" kind="danger" />
          <IconButton icon={Plus} label="Chosen" active />
          <IconButton icon={Plus} label="Busy" busy />
          <IconButton icon={Plus} label="Off" disabled />
          <IconButton icon={Plus} label="Round" round kind="secondary" />
          <CopyButton value="hello" label="greeting" />
        </Inline>
        <Inline gap="xs" wrap controls="sm">
          <IconButton icon={Plus} label="Add" />
          <IconButton icon={Plus} label="Add" kind="secondary" />
          <Button kind="secondary">Same line</Button>
          <Input label="Same line" value="" onChange={() => {}} placeholder="One height" />
        </Inline>
      </Row>
      <Row name="IconButton xs: 24px inside a line of text, 44 target under a finger without moving neighbours. The composer's Send slot is the one named exception and is not here.">
        <Inline gap="2xs"><Text role="small">A line of text with a mark</Text><IconButton icon={Plus} label="Add" size="xs" /><IconButton icon={Trash2} label="Delete" size="xs" kind="danger" /><Text role="small">and more text after it.</Text></Inline>
      </Row>
      <Row name="Pick, QuietPick (value and chip), DayField, DayTime and Calendar, as the rows of a form">
        <Stack gap="s">
          <FormGroup>
            <FormRow label="Assignee"><QuietPick look="words" label="Assignee" items={options} value={choice} onChange={setChoice} trigger={<span>{options.find((one) => one.value === choice)?.label}</span>} /></FormRow>
            <FormRow label="Who"><QuietPick look="words" label="Who" items={grouped} value={who} onChange={setWho} trigger={<span>{grouped.find((one) => one.value === who)?.label}</span>} /></FormRow>
            <FormRow label="Reviewer"><QuietPick look="words" label="Reviewer" items={options} value={quiet} onChange={setQuiet} trigger={<span>{options.find((one) => one.value === quiet)?.label}</span>} /></FormRow>
            <FormRow label="Project" value="Web app" onPress={() => {}} />
            <FormRow label="Due"><DayField look="capsule" label="Due" value={day} onChange={setDay} /></FormRow>
            <FormRow label="Starts"><DayTime label="Starts" value={moment} onChange={setMoment} /></FormRow>
          </FormGroup>
          <Calendar value={day} today="2026-12-27" onPick={setDay} />
        </Stack>
      </Row>
      <Row name="Long names stay inside their holder, cut with an ellipsis and whole in title: Button, Pill, Badge, Chip, QuietPick chip (hold the window to 390px)">
        <Stack gap="xs">
          <Button kind="primary">A button with a long name that keeps to its one line and is cut where its holder ends</Button>
          <Inline gap="xs"><Badge>A badge with a very long name that has to be cut at the edge of the holder</Badge></Inline>
          <Inline gap="xs"><Chip>A chip with a very long name that has to be cut at the edge of the holder</Chip></Inline>
          <QuietPick look="chip" label="Assignee" items={options} value="a" onChange={() => {}} trigger={<span>A picked value with a very long name that has to be cut at the edge</span>} />
        </Stack>
      </Row>
      <Row name="Belonging: a group's heading is nearer its rows than the group above; a note stands with its own thing">
        <Stack gap="s">
          <div data-belongs="checks" className="flex flex-col items-start">
            <Checkbox label="Notify me" note="A mail when something waits for you." checked onChange={() => {}} />
            <Checkbox label="Weekly digest" note="Every Monday, one mail." checked={false} onChange={() => {}} />
            <Radio label="Only mine" note="Tasks you made or hold." name="scope" checked onChange={() => {}} />
          </div>
          <div data-belongs="segments"><Field label="View"><Segments label="View" items={items} value="list" onChange={() => {}} /></Field></div>
          <div data-belongs="calendar"><Calendar value="2026-12-25" today="2026-12-27" onPick={() => {}} /></div>
        </Stack>
      </Row>
      <Row name="Input, TextArea and NumberInput as rows: rest, filled, invalid, off, mono; search stands alone">
        <Stack gap="s">
          <FormGroup>
            <FormRow label="Name" field={<Input bare label="Name" value={text} onChange={setText} placeholder="Placeholder" />} />
            <FormRow label="Email" error="That is not an address." field={<Input bare label="Email" value="nobody@" onChange={() => {}} type="email" invalid />} />
            <FormRow label="Off" field={<Input bare label="Off" value="Off" onChange={() => {}} disabled />} />
            <FormRow label="Path" field={<Input bare label="Path" value="~/code/app" onChange={() => {}} mono />} />
            <FormRow label="Notes" field={<TextArea bare label="Notes" value={area} onChange={setArea} />} />
            <FormRow label="Count"><NumberInput value={count} onChange={setCount} min={1} max={9} /></FormRow>
            <FormRow label="A short number"><Figure><Input bare label="A short number" value="5" onChange={() => {}} /></Figure></FormRow>
          </FormGroup>
          <SearchInput label="Search tasks" value={search} onChange={setSearch} />
        </Stack>
      </Row>
      <Row name="FormGroup with a heading and a note; a row as an act and as a disclosure; a long text that grows, with its count">
        <FormGroup title="Task" note="What the agent is told each time.">
          <FormRow label="Prompt" field={<TextArea bare label="Prompt" rows={3} maxLength={200} value={area} onChange={setArea} />} />
          <FormRow label="Add a schedule" kind="act" onPress={() => {}} />
          <FormRow label="Advanced" kind="disclosure" open={false} onPress={() => {}} />
          <FormRow label="Advanced, open" kind="disclosure" open onPress={() => {}} />
        </FormGroup>
      </Row>
      <Row name="Long words in every kind of row keep 12 above and below the words, at every width (hold the window to 390px)">
        <Stack gap="s">
          <FormGroup>
            <FormRow label="Should the notes that the agent wrote go out to everybody today?" onPress={() => {}} />
            <FormRow label="A long label for a row with a switch at its end, that wraps"><Switch label="On" on onChange={() => {}} /></FormRow>
            <FormRow label="A long label for a row with a stepper at its end, that wraps"><Stepper label="Count" canMinus onStep={() => {}} /></FormRow>
            <FormRow label="A long label that wraps, with a value" value="studio" onPress={() => {}} />
            <FormRow label="Add a schedule for a run that is repeated every weekday morning" kind="act" onPress={() => {}} />
          </FormGroup>
          <Notice tone="info">A long notice that has to wrap onto a second line on a phone, with its words standing 12 from the edge above and below.</Notice>
        </Stack>
      </Row>
      <Row name="Checkbox, Radio, Switch">
        <Inline gap="m" wrap>
          <Checkbox label="Check" checked={box} onChange={setBox} />
          <Checkbox label="Some" checked={false} mixed onChange={setBox} />
          <Checkbox label="Off" checked disabled onChange={setBox} />
          <Radio label="A" name="r" checked={pick === "a"} onChange={() => setPick("a")} />
          <Radio label="B" name="r" checked={pick === "b"} onChange={() => setPick("b")} />
          <Switch label="Notify" on={on} onChange={setOn} />
          <Switch label="Busy" on={false} busy onChange={setOn} />
          <Switch label="Off" on disabled onChange={setOn} />
        </Inline>
      </Row>
      <Row name="Grip: a row that is carried, by pointer or arrows; a fixed row keeps its room">
        <Inline gap="s">
          <Grip label="Move; arrows move it" press={carry.press("grip")} />
          <Text>Carried</Text>
          <Grip />
          <Text>Fixed</Text>
        </Inline>
      </Row>
      <Row name="Swatches">
        <Swatches label="Colour" items={(["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"] as const).map((one) => ({ value: one, name: one.charAt(0).toUpperCase() + one.slice(1), color: `var(--color-label-${one})` }))} value={swatch} onChange={setSwatch} />
      </Row>
      <Row name="MarkPick">
        <MarkPick label="Shape" items={[{ value: "auto", name: "Automatic", mark: "Automatic" }, { value: "one", name: "Plus", mark: <Plus size={20} aria-hidden="true" /> }, { value: "two", name: "Bin", mark: <Trash2 size={20} aria-hidden="true" /> }]} value={shape} onChange={setShape} />
      </Row>
      <Row name="Segments, Tabs, Pill">
        <Stack gap="s">
          <Inline gap="xs" controls="md"><Segments label="View" items={items} value={seg} onChange={setSeg} /></Inline>
          <Segments label="People" items={[{ value: "all", label: "All", count: 4 }, { value: "members", label: "Members", count: 3 }, { value: "guests", label: "Guests", count: 1 }, { value: "pending", label: "Pending invitations", count: 1 }, { value: "links", label: "Share links" }]} value="pending" onChange={() => {}} />
          <Tabs label="Pages" items={[{ value: "one", label: "Overview" }, { value: "two", label: "Activity", count: 12 }, { value: "three", label: "Files" }]} value={tab} onChange={setTab} />
          <Inline gap="xs" wrap>
            <Pill selected={chosen} onClick={() => setChosen(!chosen)}>Chosen</Pill>
            <Pill selected={false}>Not chosen</Pill>
            <Pill icon={Plus}>Add filter</Pill>
            <Pill disabled>Off</Pill>
            <Pill>A pill with a very long name that has to be cut at the edge of its holder</Pill>
          </Inline>
        </Stack>
      </Row>
    </Stack>
  );
}
