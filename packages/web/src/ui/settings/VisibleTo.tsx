import { useState, type ReactNode } from "react";
import { accessMode, codeOf, letIn, type AccessChange, type AccessMode, type AccessPerson } from "../../deviceAccess";
import type { MachineState } from "../../machine";
import { platformName } from "../../platform";
import type { DevicesAnswer, MachineVisibility } from "../../wire";
import { Button, Dropdown, SwitchRow, TwoStep, shortDuration, type DropdownItem } from "../bits";
import { Group, TWO_STEP_ROW } from "../kit/List";
import { approveOnly } from "./approveOnly";

const MODE_LABEL: Record<AccessMode, string> = {
  here: "Only this computer",
  listed: "Selected devices",
  all: "All my devices",
};

/** What each choice means for the other devices, in the menu and, for the one in force, under the row (Q3.777). */
function modeMeans(mode: AccessMode, asks: boolean): string {
  switch (mode) {
    case "here":
      return "No other device can see or open it.";
    case "listed":
      return "Only the ones switched on below.";
    case "all":
      return asks ? "Every device you let in." : "Every device you sign in on.";
    default: {
      const unreached: never = mode;
      return unreached;
    }
  }
}

export const WHO_CAN_OPEN = "Who can open it";

/** Who a machine of yours is shown to and lets in, on its own screen and as this computer's Privacy (Q3.776). */
export function VisibleTo({
  machine,
  local,
  answer,
  visibility,
  people,
  busy,
  failed,
  onChange,
}: {
  machine: MachineState;
  /** The machine runs on this computer, the only one that can be kept to the device drawing this. */
  local: boolean;
  answer: DevicesAnswer;
  visibility: MachineVisibility;
  people: readonly AccessPerson[];
  busy: boolean;
  /** The last press, where it did not go through: the choice drawn is then what landed, and choosing it again is not offered. */
  failed: { change: AccessChange; text: string } | null;
  onChange: (change: AccessChange) => Promise<void>;
}): ReactNode {
  const [widening, setWidening] = useState(false);
  /** "Selected devices" with none selected yet: a choice about this screen until one is, and nothing to write. */
  const [selecting, setSelecting] = useState(false);
  const [joining, setJoining] = useState<{ ref: string; publicKey: string } | null>(null);
  const [opening, setOpening] = useState(false);

  const mode = accessMode(answer, visibility, people, local);
  const shown = mode === "here" && selecting ? "listed" : mode;
  const modes: AccessMode[] = local ? ["here", "listed", "all"] : ["listed", "all"];
  const items = modes.map((value): DropdownItem<AccessMode> => ({ value, label: MODE_LABEL[value], description: modeMeans(value, answer.lock) }));

  const choose = (next: AccessMode): void => {
    setJoining(null);
    if (next === shown) return;
    setSelecting(next === "listed");
    if (next === "all") setWidening(true);
    else if (next !== mode) void onChange({ what: "mode", mode: next });
  };

  // The switches on the machine's own screen outrank this one: with either against it there is nobody to let in.
  const agentsLocked = machine.agentMessaging === false || machine.agentMessagingIsolated === true;

  return (
    <>
      <Group
        error={
          failed === null ? null : (
            <div className="flex items-center gap-3">
              <span className="min-w-0 flex-1">{failed.text}</span>
              <Button size="sm" disabled={busy} onClick={() => void onChange(failed.change)}>
                Try again
              </Button>
            </div>
          )
        }
      >
        {/* Only the widening is confirmed: every other choice shows the machine to fewer. */}
        {widening ? (
          <TwoStep
            armed
            onArm={setWidening}
            align="end"
            className={TWO_STEP_ROW}
            question={`Show ${machine.name} to all your devices?`}
            consequence="Any of them can open it."
            act={{ label: "Show" }}
            onAct={() => onChange({ what: "mode", mode: "all" })}
          />
        ) : (
          <Dropdown
            variant="row"
            title="Visible to"
            subline={shown === null ? "Hidden from others, but they can open it." : modeMeans(shown, answer.lock)}
            items={items}
            value={shown}
            disabled={busy}
            busy={busy}
            onChange={choose}
            trigger={<span className="truncate">{shown === null ? "Not locked" : MODE_LABEL[shown]}</span>}
          />
        )}
        {/* Under a list nobody new gets in at all, so the question is this choice's alone. Only the widening is confirmed. */}
        {shown === "all" && !widening && (
          <TwoStep
            armed={opening}
            onArm={setOpening}
            align="end"
            className={opening ? TWO_STEP_ROW : ""}
            rest={
              <SwitchRow
                title="Ask about new devices"
                subline={answer.lock ? "A new one waits until you let it in." : "Any device you sign in on gets in."}
                on={answer.lock}
                disabled={busy}
                onToggle={() => {
                  if (answer.lock) setOpening(true);
                  else void onChange({ what: "ask", on: true });
                }}
              />
            }
            question={`Let any device you sign in on open ${machine.name}?`}
            consequence="Your password alone is then enough."
            act={{ label: "Stop asking" }}
            onAct={() => onChange({ what: "ask", on: false })}
          />
        )}
        {machine.agentMessaging !== undefined && (
          <SwitchRow
            title="Agents on other machines"
            subline="They can message its agents."
            on={visibility.agents && !agentsLocked}
            disabled={agentsLocked || busy}
            onToggle={() => void onChange({ what: "agents", on: !visibility.agents })}
          />
        )}
      </Group>

      <Group title={WHO_CAN_OPEN}>
        {people.map((person) => {
          const on = letIn(answer, visibility, person);
          return joining?.ref === person.ref ? (
            <TwoStep
              key={person.ref}
              armed
              onArm={() => setJoining(null)}
              align="end"
              className={TWO_STEP_ROW}
              question={
                <>
                  Let <bdi>{person.name}</bdi> in?
                </>
              }
              consequence={approveOnly(codeOf(joining.publicKey))}
              act={{ label: "Let in", ariaLabel: `Let ${person.name} in` }}
              onAct={() => onChange({ what: "person", ref: person.ref, on: true, publicKey: joining.publicKey })}
            />
          ) : (
            <SwitchRow
              key={person.ref}
              title={person.name}
              subline={personText(person, on)}
              on={on}
              // In with everybody, or the device asking, or there is no key to let in.
              disabled={busy || (shown === "all" && on) || person.self || person.publicKey === null}
              onToggle={() => {
                if (on) void onChange({ what: "person", ref: person.ref, on: false });
                else if (person.publicKey !== null) setJoining({ ref: person.ref, publicKey: person.publicKey });
              }}
            />
          );
        })}
      </Group>
    </>
  );
}

function personText(person: AccessPerson, on: boolean): string {
  if (person.self) return "This device";
  if (person.publicKey === null) return "No key";
  if (!person.approved && !on) return "Waiting to be let in";
  const used = person.lastSeenAt === null ? null : `last used ${shortDuration(Math.max(0, Date.now() - person.lastSeenAt))} ago`;
  const what = person.kind === "key" ? "API key" : platformName(person.platform ?? "");
  return [what, used].filter((part) => part !== null && part.length > 0).join(" · ");
}
