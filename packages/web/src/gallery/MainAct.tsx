import { useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, DialogBody, DialogFoot, Empty, Foot, FootActs, FormGroup, FormRow, IconButton, Inline, Input, MoreMenu, PageHeader, Stack, Steps, Text } from "@reemoat/ui";

export const title = "One main act";

function Pair({ name, why, right }: { name: string; why: string; right: ReactNode }): ReactNode {
  return (
    <Stack gap="xs">
      <Text role="heading">{name}</Text>
      <Text role="small" tone="muted">{why}</Text>
      <div className="min-w-0 overflow-hidden rounded-sheet bg-surface [--field:var(--color-fill)]">{right}</div>
    </Stack>
  );
}

const MORE = <MoreMenu label="More" items={[{ kind: "act", label: "Rename", onPick: () => {} }, { kind: "line" }, { kind: "act", label: "Delete…", danger: true, onPick: () => {} }]} />;

function Chain(): ReactNode {
  const [step, setStep] = useState(0);
  const [folder, setFolder] = useState("");
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const share = (values: string[]): number => values.filter((one) => one.trim() !== "").length / values.length;
  const steps = [
    { name: "Where it runs", filled: share([folder]) },
    { name: "About it", filled: share([name, about]) },
  ];
  return (
    <Stack gap="xs">
      <Text role="heading">A chain of steps: the strip tells where one is, dark leads on, pink finishes</Text>
      <Text role="small" tone="muted">Type in the fields and press Next, then Create: the strip fills as the fields do, and the last press, the pink one, ends the chain.</Text>
      <div className="w-full max-w-120 rounded-sheet bg-surface p-4">
        <Stack gap="s">
          <Steps steps={steps} at={step} onGo={setStep} />
          <Text role="title">{step === 0 ? "Where should it run?" : step === 1 ? "Who is it?" : "It is ready"}</Text>
          {step === 0 && (
            <FormGroup>
              <FormRow label="Folder" field={<Input bare verbatim label="Folder" placeholder="/path/to/the/project" value={folder} onChange={setFolder} />} />
            </FormGroup>
          )}
          {step === 1 && (
            <FormGroup>
              <FormRow label="Name" field={<Input bare verbatim label="Name" placeholder="Required" value={name} onChange={setName} />} />
              <FormRow label="Description" field={<Input bare verbatim label="Description" value={about} onChange={setAbout} />} />
            </FormGroup>
          )}
          {step < 1 ? <Button kind="primary" wide onClick={() => setStep(step + 1)}>Next</Button> : step === 1 ? <Button kind="finish" wide onClick={() => setStep(2)}>Create agent</Button> : <Button kind="primary" wide onClick={() => (setStep(0), setFolder(""), setName(""), setAbout(""))}>Start again</Button>}
          {step === 1 && <FootActs cancel={{ label: "Back", onPress: () => setStep(0) }} />}
        </Stack>
      </div>
      <Stack gap="xs">
        <Text role="small" tone="muted">The strip's states: nothing filled, half, the first part passed, the last part half, all done.</Text>
        <Stack gap="s">
          <Steps steps={[{ name: "Where it runs", filled: 0 }, { name: "About it", filled: 0 }]} at={0} />
          <Steps steps={[{ name: "Where it runs", filled: 0.5 }, { name: "About it", filled: 0 }]} at={0} />
          <Steps steps={[{ name: "Where it runs", filled: 1 }, { name: "About it", filled: 0 }]} at={1} />
          <Steps steps={[{ name: "Where it runs", filled: 1 }, { name: "About it", filled: 0.5 }]} at={1} />
          <Steps steps={[{ name: "Where it runs", filled: 1 }, { name: "About it", filled: 1 }]} at={2} />
        </Stack>
      </Stack>
      <Inline gap="s" wrap controls="md">
        <Button kind="primary">Next</Button>
        <Text role="small" tone="muted">opens, starts, goes on</Text>
        <Button kind="finish">Create agent</Button>
        <Text role="small" tone="muted">keeps what was filled in and ends the chain</Text>
      </Inline>
    </Stack>
  );
}

function OneShape(): ReactNode {
  const none = (): void => {};
  const card = "min-w-0 rounded-sheet bg-surface [--field:var(--color-fill)]";
  return (
    <Stack gap="xs">
      <Text role="heading">One shape everywhere: across the column, 44 high; only the colour differs</Text>
      <Text role="small" tone="muted">A page's foot, a dialog and a confirmation, in the four colours: dark leads on, pink finishes, red destroys, grey is off. The words that act stand under it at the right.</Text>
      <div className="grid grid-cols-1 gap-4 min-[900px]:grid-cols-3">
        <div className={`${card} p-4`}><Stack gap="s"><Text role="caption" tone="faint">A page's foot</Text><Foot ground="surface"><Button kind="primary">Next</Button></Foot><FootActs cancel={{ label: "Cancel", onPress: none }} /></Stack></div>
        <div className={`${card} pt-4`}><div className="px-4 pb-4"><Text role="caption" tone="faint">A dialog</Text></div><DialogFoot><Button kind="quiet">Cancel</Button><Button kind="finish">Create task</Button></DialogFoot></div>
        <div className={`${card} pt-4`}><div className="px-4 pb-4"><Text role="caption" tone="faint">A confirmation</Text></div><DialogFoot><Button kind="quiet">Cancel</Button><Button kind="danger" solid>Delete folder</Button></DialogFoot></div>
        <div className={`${card} pt-4`}><div className="px-4 pb-4"><Text role="caption" tone="faint">Off</Text></div><DialogFoot><Button kind="quiet">Cancel</Button><Button kind="finish" disabled>Create task</Button></DialogFoot></div>
      </div>
    </Stack>
  );
}

export default function MainAct(): ReactNode {
  return (
    <Stack gap="xl">
      <Chain />
      <OneShape />
      <Stack gap="xs">
        <Text role="heading">The five looks: rest, off, busy (hover and pressed are one step each beyond rest)</Text>
        <Inline gap="xs" wrap controls="md">
          <Button kind="primary" icon={Plus}>New task</Button>
          <Button kind="primary" disabled>Next</Button>
          <Button kind="primary" busy>Next</Button>
          <Button kind="finish">Create task</Button>
          <Button kind="finish" disabled>Create task</Button>
          <Button kind="finish" busy>Create task</Button>
          <Button kind="secondary">Cancel</Button>
          <Button kind="secondary" disabled>Cancel</Button>
          <Button kind="quiet">Skip</Button>
          <Button kind="danger" icon={Trash2}>Delete</Button>
          <Button kind="danger" disabled>Delete</Button>
          <IconButton icon={Plus} label="Add" kind="primary" />
          <IconButton icon={Plus} label="Add" kind="primary" disabled />
        </Inline>
        <Text role="small" tone="muted">A main act that cannot be pressed is grey, with faint words and no brand: the eye is called only when there is something to press.</Text>
      </Stack>
      <Pair
        name="A page header"
        why="The main act stands last at the right; a header shows it and at most two others by name, the rest in …"
        right={<PageHeader title="Tasks" acts={<><Button kind="quiet">Filter</Button>{MORE}<Button kind="primary" icon={Plus}>New task</Button></>} />}
      />
      <Pair
        name="A dialog"
        why="Cancel left of the main act, both at the right; the main act says what happens."
        right={<div><DialogBody><FormGroup><FormRow label="Name" field={<Input bare label="Name" value="Morning triage" onChange={() => {}} />} /></FormGroup></DialogBody><DialogFoot><Button kind="quiet">Cancel</Button><Button kind="finish">Create task</Button></DialogFoot></div>}
      />
      <Pair
        name="What destroys"
        why="Never the main act and never the default: danger, with Cancel beside it and the focus on Cancel."
        right={<DialogFoot><Button kind="quiet">Cancel</Button><Button kind="danger">Delete folder</Button></DialogFoot>}
      />
      <Pair
        name="A question over the composer"
        why="While a question stands over the composer, Answer is the main act and Send steps down."
        right={<Inline gap="xs" controls="md"><Input label="Add something" value="" onChange={() => {}} /><Button kind="primary">Answer</Button><Button kind="secondary">Send</Button></Inline>}
      />
      <Pair
        name="A form in a page with a main act"
        why="Where the header has the main act, the forms inside it save with secondary."
        right={<div><PageHeader title="Project" acts={<Button kind="primary">Publish</Button>} /><div className="p-4"><Stack gap="s"><FormGroup><FormRow label="Name" field={<Input bare label="Name" value="Morning triage" onChange={() => {}} />} /></FormGroup><Foot><Button kind="secondary" wide>Save</Button></Foot></Stack></div></div>}
      />
      <Pair
        name="An empty page"
        why="The main act stands in the empty state; the header's twin is not drawn."
        right={<div><PageHeader title="Tasks" /><div className="p-4"><Empty action={<Button kind="primary" icon={Plus}>New task</Button>}>No tasks yet.</Empty></div></div>}
      />
    </Stack>
  );
}
