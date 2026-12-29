import type { ReactNode } from "react";
import { FormGroup, FormRow, Inline, QuietPick, Stack, Text, toast } from "@reemoat/ui";
import { errorText } from "../../../http";
import { useApp } from "../../context";
import { rightsOf } from "../../roles";
import { go, href } from "../../route";
import { EMPTY_DRAFT, insertMention, readDraft } from "../../talk";
import type { Agent } from "../../types";

/** The words waiting in a task's new comment, with the agent called in them. */
function writeMention(taskId: string, agent: Agent): void {
  const slot = `reemoat.team.comment.${taskId}.`;
  try {
    const held = readDraft(window.localStorage.getItem(slot));
    const base = held.text.trim() === "" ? EMPTY_DRAFT : { ...held, text: `${held.text.trimEnd()} ` };
    const { draft } = insertMention(base, { start: base.text.length, query: "" }, { type: "agent", id: agent.id, name: agent.name });
    window.localStorage.setItem(slot, JSON.stringify(draft));
  } catch {
    // Without storage the task opens with an empty comment.
  }
}

export function StepDone({ agent, face, words }: { agent: Agent; face: ReactNode; words: string }): ReactNode {
  const { store, state, ui } = useApp();
  const w = state.workspace?.id ?? "";
  const rights = rightsOf(state.workspace?.role);
  const tasks = state.tasks
    .filter((one) => one.status !== "done" && one.status !== "cancelled")
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const squads = state.squads.filter((one) => one.may.change && !one.members.some((each) => each.type === "agent" && each.id === agent.id));
  const join = async (squadId: string): Promise<void> => {
    try {
      await store.client.squads.addMember(w, squadId, { type: "agent", id: agent.id, role: "" });
      await store.loadSquads();
      go(href.squad(squadId));
    } catch (cause) {
      toast("error", errorText(cause));
    }
  };
  return (
    <Stack gap="s">
      <Inline gap="s">
        {face}
        <Text as="p" wrap>{words}</Text>
      </Inline>
      <FormGroup>
        {rights.write && <FormRow label="Give it a task" onPress={() => ui.newTask({ agentId: agent.id })} />}
        {rights.chat && <FormRow label="Chat with it" onPress={() => go(href.newChat(agent.id))} />}
        {rights.write && tasks.length > 0 && (
          <FormRow label="Mention it in a task">
            <QuietPick
              label="Task to mention it in"
              search
              value={null}
              items={tasks.map((one) => ({ value: one.id, label: `${one.key} ${one.title}` }))}
              onChange={(taskId) => {
                writeMention(taskId, agent);
                go(href.task(taskId));
              }}
              look="words"
              align="right"
              trigger={<span>Choose</span>}
            />
          </FormRow>
        )}
        {squads.length > 0 && (
          <FormRow label="Add it to a squad">
            <QuietPick label="Squad to add it to" value={null} items={squads.map((one) => ({ value: one.id, label: one.name }))} onChange={(id) => void join(id)} look="words" align="right" trigger={<span>Choose</span>} />
          </FormRow>
        )}
      </FormGroup>
    </Stack>
  );
}
