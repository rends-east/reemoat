import { Button, Dialog, DialogBody, DialogFoot, DialogHead, FormGroup, FormRow, Inline, QuietPick, RowActions, SideSections, Switch, Text } from "@reemoat/ui";
import { X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useApp } from "../context";
import { PersonAvatar } from "../parts";
import { Fold } from "../task/Fold";
import { PropRow } from "../task/PropRow";
import { squadValue } from "../squads/words";
import type { AutopilotBody } from "./api";
import { QuietRows, SubscribersDialog, useProjectPick, useRunner, useSubscriberNames } from "./AutopilotFields";
import { draftOf, patchBody, quietProblem, type Draft, type QuietDraft } from "./form";
import { MODE_NAME } from "./list";
import type { Autopilot } from "./types";
import { quietWords, STATUS_WORD } from "./words";

/** The settings of one autopilot at its side; a press changes one in place. */
export function AutopilotSide({ autopilot, writes, onStatus }: { autopilot: Autopilot; writes: boolean; onStatus: (next: "active" | "paused") => void }): ReactNode {
  const { store, state } = useApp();
  const held = draftOf(autopilot);
  const agent = useRunner(held.agentId);
  const project = useProjectPick(held.projectId);
  const subscribers = useSubscriberNames(held.subscribers);
  const [picking, setPicking] = useState<string[] | null>(null);
  const [hours, setHours] = useState<QuietDraft | null>(null);
  const save = (patch: Partial<Draft>): void => {
    const next = { ...held, ...patch };
    const body: AutopilotBody = patchBody(held, next, autopilot.revision);
    void store.act((w) => store.client.automation.patch(w, autopilot.id, body)).then(() => Promise.all([store.automation.open(autopilot.id), store.automation.load()]));
  };
  const quiet = held.quiet.use === "own" ? `${held.quiet.start} to ${held.quiet.end}` : held.quiet.use === "off" ? "None" : quietWords(state.workspace?.quiet);
  const person = (id: string): string => {
    const one = state.members.find((member) => member.userId === id);
    return one?.name || one?.email || "Somebody";
  };
  const may = autopilot.may.collaborate && autopilot.status !== "archived";
  const outside = state.members.filter((one) => one.role !== "guest" && one.userId !== autopilot.createdBy && !autopilot.collaborators.some((other) => other.userId === one.userId));
  const helpers = (work: (w: string) => Promise<unknown>): void => void store.act(work).then((done) => void (done && store.automation.open(autopilot.id)));
  const agentId = autopilot.assignee.type === "squad" ? squadValue(autopilot.assignee.id) : autopilot.assignee.id;
  const value = (words: ReactNode): ReactNode => <Text>{words}</Text>;

  return (
    <SideSections>
      <Fold id="autopilot" title="Properties">
        <PropRow name="Status">
          {writes ? <Switch label="Active" on={autopilot.status === "active"} onChange={(on) => onStatus(on ? "active" : "paused")} /> : value(STATUS_WORD[autopilot.status])}
        </PropRow>
        <PropRow name="Agent">
          {writes ? <QuietPick label="Agent" value={agentId} items={agent.items} onChange={(next) => save({ agentId: next })} trigger={<span>{agent.name}</span>} look="value" /> : value(agent.name)}
        </PropRow>
        <PropRow name="What it does">
          {writes ? (
            <QuietPick
              label="What it does"
              value={autopilot.mode}
              items={(["create_task", "run_only"] as const).map((one) => ({ value: one, label: MODE_NAME[one] }))}
              onChange={(mode) => save({ mode })}
              trigger={<span>{MODE_NAME[autopilot.mode]}</span>}
              look="value"
            />
          ) : (
            value(MODE_NAME[autopilot.mode])
          )}
        </PropRow>
        <PropRow name="Project">
          {writes ? <QuietPick label="Project" value={held.projectId} items={project.items} onChange={(projectId) => save({ projectId })} trigger={project.shown} look="value" /> : value(project.shown)}
        </PropRow>
        {autopilot.mode === "create_task" && (
          <PropRow name="Subscribers">{writes ? <Button flush="start" size="sm" kind="quiet" onClick={() => setPicking(held.subscribers)}>{subscribers}</Button> : value(subscribers)}</PropRow>
        )}
        <PropRow name="Quiet hours">{writes ? <Button flush="start" size="sm" kind="quiet" onClick={() => setHours(held.quiet)}>{quiet}</Button> : value(quiet)}</PropRow>
        <PropRow name="Created by">{value(person(autopilot.createdBy))}</PropRow>
      </Fold>
      <Fold id="autopilot-helpers" title="Helpers">
        {autopilot.collaborators.length === 0 && !may && <Text tone="muted">Nobody</Text>}
        {autopilot.collaborators.map((one) => (
          <PropRow key={one.userId} name="Helper">
            <Inline gap="xs" wrap={false}>
              <PersonAvatar name={person(one.userId)} size={20} />
              <span className="min-w-0 flex-1 truncate">{person(one.userId)}</span>
              {may && <RowActions label={`Actions for ${person(one.userId)}`} items={[{ kind: "act", label: "Remove as helper", icon: X, danger: true, onPick: () => helpers((w) => store.client.automation.removeHelper(w, autopilot.id, one.userId)) }]} />}
            </Inline>
          </PropRow>
        ))}
        {may && outside.length > 0 && (
          <QuietPick
            label="Add a helper"
            search
            value={null}
            items={outside.map((one) => ({ value: one.userId, label: one.name || (one.email ?? "Somebody") }))}
            onChange={(userId) => helpers((w) => store.client.automation.addHelper(w, autopilot.id, userId))}
            trigger={<span>Add a helper</span>}
            look="value"
          />
        )}
      </Fold>
      {picking !== null && (
        <SubscribersDialog
          chosen={picking}
          onChange={setPicking}
          onClose={() => {
            setPicking(null);
            save({ subscribers: picking });
          }}
        />
      )}
      {hours !== null && (
        <Dialog title="Quiet hours" width="sm" onClose={() => setHours(null)}>
          <DialogHead />
          <DialogBody>
            <FormGroup>
              <QuietRows value={hours} onChange={setHours} inherit={quietWords(state.workspace?.quiet)} writes />
            </FormGroup>
            {hours.use === "workspace" && <FormRow label={<Text tone="muted">{quietWords(state.workspace?.quiet)}</Text>} />}
          </DialogBody>
          <DialogFoot>
            <Button size="sm"
              kind="finish"
              disabled={quietProblem(hours) !== null}
              onClick={() => {
                setHours(null);
                save({ quiet: hours });
              }}
            >
              Save
            </Button>
          </DialogFoot>
        </Dialog>
      )}
    </SideSections>
  );
}
