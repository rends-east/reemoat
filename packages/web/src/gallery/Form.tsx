import { useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { Actions, Button, FootActs, Dot, Foot, FormGroup, FormRow, Input, MoreMenu, SearchInput, Stack, Stepper, Switch, Text, TextArea } from "@reemoat/ui";

export const title = "Form";

/** The view with its cards: the search, the cards and the stepper, and the main act after what one fills in. An act stands with its thing; what destroys is a card of its own, last. */
function Builder(): ReactNode {
  const [count, setCount] = useState(3);
  const [on, setOn] = useState(true);
  const [name, setName] = useState("Morning triage");
  const [notes, setNotes] = useState("A few words\nand a second line");
  return (
    <Stack gap="s">
      <div className="flex min-h-9 items-center justify-between gap-2">
        <Text role="title">Builder</Text>
        <Actions>
          <MoreMenu label="More" items={[{ kind: "act", label: "Rename", onPick: () => {} }]} />
        </Actions>
      </div>
      <FormGroup>
        <FormRow label="Should the notes go out today?" mark={<Dot />} onPress={() => {}} />
        <FormRow label={<span>Nightly build <span className="text-danger">failed</span></span>}><Button kind="secondary" size="sm" flush="end">Try again</Button></FormRow>
      </FormGroup>
      <SearchInput label="Search" value="" onChange={() => {}} />
      <FormGroup>
        <FormRow label="Name" field={<Input bare label="Name" value={name} onChange={setName} />} />
        <FormRow label="Notes" field={<TextArea bare label="Notes" value={notes} onChange={setNotes} />} />
        <FormRow label="Machine" value="studio" onPress={() => {}} />
        <FormRow label="Count"><span className="tabular-nums">{count}</span><Stepper label="Count" canMinus={count > 0} onStep={(by) => setCount(count + by)} /></FormRow>
        <FormRow label="Tell me when it ends"><Switch label="Tell me when it ends" on={on} onChange={setOn} /></FormRow>
      </FormGroup>
      <Foot>
        <Button kind="primary" wide icon={Plus}>New task</Button>
      </Foot>
      <FootActs danger={{ label: "Delete agent", onPress: () => {} }} />
    </Stack>
  );
}

function Triage(): ReactNode {
  const [count, setCount] = useState(3);
  const [name, setName] = useState("Morning triage");
  const [notes, setNotes] = useState("A few words\nand a second line");
  return (
    <Stack gap="s">
      <div className="flex min-h-9 items-center justify-between gap-2">
        <Text role="title">Morning triage</Text>
      </div>
      <FormGroup>
        <FormRow label="Name" field={<Input bare label="Name" value={name} onChange={setName} />} />
        <FormRow label="Notes" field={<TextArea bare label="Notes" value={notes} onChange={setNotes} />} />
      </FormGroup>
      <FormGroup>
        <FormRow label="Assignee" value="Builder" onPress={() => {}} />
        <FormRow label="Project" value="Web app" onPress={() => {}} />
        <FormRow label="Labels" value="reliability" onPress={() => {}} />
        <FormRow label="Count"><span className="tabular-nums">{count}</span><Stepper label="Count" canMinus={count > 0} onStep={(by) => setCount(count + by)} /></FormRow>
      </FormGroup>
      <FormGroup>
        <FormRow label="Should the notes go out today?"><Button kind="secondary" size="sm" flush="end">Answer</Button></FormRow>
        <FormRow label={<span>Nightly build <span className="text-danger">failed</span></span>}><Button kind="secondary" size="sm" flush="end">Try again</Button></FormRow>
      </FormGroup>
      <Foot>
        <Button kind="primary" wide>Save</Button>
      </Foot>
      <FootActs danger={{ label: "Delete", onPress: () => {} }} cancel={{ label: "Cancel", onPress: () => {} }} />
    </Stack>
  );
}

export default function Form(): ReactNode {
  return (
    <div className="grid grid-cols-1 items-start gap-8 min-[900px]:grid-cols-2">
      <div className="max-w-xl rounded-lg bg-page p-4 [--pane-pad:0px]"><Builder /></div>
      <div className="max-w-xl rounded-lg bg-page p-4"><Triage /></div>
    </div>
  );
}
