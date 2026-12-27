import type { ReactNode } from "react";
import { FormGroup, FormRow, Inline, Stack, Text } from "@reemoat/ui";

export function StepDone({ face, words, offline, onTask, onChat, onSkills }: { face: ReactNode; words: string; offline: boolean; onTask: (() => void) | null; onChat: (() => void) | null; onSkills: () => void }): ReactNode {
  return (
    <Stack gap="s">
      <Inline gap="s">
        {face}
        <Text as="p" wrap>{words}{offline ? ". It starts when the machine is back." : ""}</Text>
      </Inline>
      <FormGroup>
        {onTask !== null && <FormRow label={<span className="flex min-w-0 flex-col"><span>Give it a task</span><span className="text-xs text-muted">Write what it should do and it starts.</span></span>} onPress={onTask} />}
        {onChat !== null && <FormRow label={<span className="flex min-w-0 flex-col"><span>Chat with it</span><span className="text-xs text-muted">Ask it something and watch it work.</span></span>} onPress={onChat} />}
        <FormRow label={<span className="flex min-w-0 flex-col"><span>Add skills</span><span className="text-xs text-muted">Teach it how your team does things.</span></span>} onPress={onSkills} />
      </FormGroup>
    </Stack>
  );
}
