import type { ReactNode } from "react";
import { mayLetIn } from "../../deviceAccess";
import type { AppState } from "../../store";
import { EmptyRow, Group } from "../kit/List";
import { registryUnread } from "../Unreachable";
import { MachineDevicesSection } from "./MachineDevicesSection";

/** This computer, and who else sees it: the machine's own device access, one tap from the top (Q3.776). */
export function PrivacySection({ state }: { state: AppState }): ReactNode {
  const machine = state.machines.find((one) => one.id === state.localMachineId) ?? null;
  if (machine !== null && mayLetIn(machine)) return <MachineDevicesSection state={state} machineId={machine.id} />;
  return (
    registryUnread(state) ?? (
      <Group still>
        <EmptyRow>{machine === null ? "This computer is not set up." : "This machine is not yours."}</EmptyRow>
      </Group>
    )
  );
}
