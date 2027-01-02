import { Button as KitButton, FormGroup, FormRow, Stack, Text, BackSign, Inline } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Dropdown } from "../../ui/bits";
import { Pending, useLoad, useRefusal } from "../account/bits";
import { useApp } from "../context";
import type { ConsentScreen } from "./api";
import { ACCESS_WORDS, consentRefusal, safeReturn, type Access, type Asked } from "./model";

const words = (cause: unknown): string => consentRefusal(ApiError.isApiError(cause) ? cause.code : "", cause instanceof Error ? cause.message : String(cause));

export function ConsentPage({ asked }: { asked: Asked }): ReactNode {
  const { store } = useApp();
  const screen = useLoad(async () => {
    try {
      return await store.client.connections.screen(asked);
    } catch (cause) {
      if (ApiError.isApiError(cause)) throw new ApiError(cause.status, cause.code, words(cause));
      throw cause;
    }
  });
  return (
    <div className="h-dvh overflow-y-auto bg-ink p-bar-4">
      <div className="mx-auto mt-[8vh] w-full max-w-md">
        <Stack gap="m">
          {screen.data === null ? (
            <>
              <Heading />
              <Pending of={screen} />
            </>
          ) : (
            <Ask asked={asked} screen={screen.data} />
          )}
        </Stack>
      </div>
    </div>
  );
}

function Heading({ onBack }: { onBack?: () => void }): ReactNode {
  return (
    <Inline gap="xs">
      {onBack !== undefined && <BackSign label="Cancel" onPress={onBack} />}
      <Text role="display" as="h1">Connect a program</Text>
    </Inline>
  );
}

function Ask({ asked, screen }: { asked: Asked; screen: ConsentScreen }): ReactNode {
  const { store, state } = useApp();
  const refusal = useRefusal();
  const [access, setAccess] = useState<Access>(screen.access);
  const [workspace, setWorkspace] = useState(() => (screen.workspaces.find((one) => one.id === state.workspace?.id) ?? screen.workspaces[0])?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState<"allowed" | "denied" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const leave = (address: string, how: "allowed" | "denied"): void => {
    if (!safeReturn(address)) return setError("That return address cannot be opened.");
    setLeft(how);
    window.location.assign(address);
  };
  const allow = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      leave((await store.client.connections.allow(asked, workspace, access)).redirectTo, "allowed");
    } catch (cause) {
      setError(refusal(cause, words));
    }
    setBusy(false);
  };

  if (left !== null) {
    return (
      <Stack gap="s">
        <Heading />
        <Text as="p">{left === "allowed" ? "Allowed. Return to the program; this tab can be closed." : "Not connected. This tab can be closed."}</Text>
        <KitButton wide kind="secondary" onClick={() => window.location.assign("/")}>Open Reemoat</KitButton>
      </Stack>
    );
  }
  const chosen = screen.workspaces.find((one) => one.id === workspace);
  return (
    <Stack gap="m">
      <Heading onBack={() => leave(screen.denyTo, "denied")} />
      <FormGroup>
        <FormRow label="Program, as it calls itself" field={<span className="wrap-anywhere">{screen.client.name}</span>} />
        <FormRow label="You are sent back to" field={<span className="font-mono wrap-anywhere">{screen.redirectUri}</span>} />
        <FormRow label="Workspace">
          {screen.workspaces.length > 1 ? (
            <Dropdown variant="chip" label="Workspace" items={screen.workspaces.map((one) => ({ value: one.id, label: one.name }))} value={workspace} onChange={setWorkspace} trigger={<span className="text-xs">{chosen?.name ?? "None"}</span>} />
          ) : (
            <span className="wrap-anywhere">{chosen?.name ?? "None"}</span>
          )}
        </FormRow>
      </FormGroup>
      <FormGroup title="It may" note="It acts as you, with no more than your rights here. It cannot manage members, keys or secrets, delete, or accept anything.">
        {(["ro", "rw"] as const).map((one) => (
          <FormRow key={one} kind="choose" chosen={access === one} label={ACCESS_WORDS[one]} onPress={() => setAccess(one)} />
        ))}
      </FormGroup>
      {chosen === undefined && (
        <Text tone="muted" as="p">{screen.pinned === null ? "You are a member of no workspace a program can be connected to." : "It asked for a workspace you cannot connect it to."}</Text>
      )}
      {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
      <Stack gap="s">
        <KitButton wide kind="finish" disabled={chosen === undefined} busy={busy} onClick={() => void allow()}>Allow</KitButton>
      </Stack>
    </Stack>
  );
}
