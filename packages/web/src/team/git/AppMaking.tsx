import { Button, Foot, Form, FormGroup, FormRow, Input, Stack } from "@reemoat/ui";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Empty, Skeleton } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { go, href } from "../route";
import { SubPage } from "../settings/SubPage";
import { useGit } from "./hooks";
import { refusalWords } from "./model";
import { openArrival, readArrival, useRestored } from "./setup";
import type { GithubApp } from "./types";

const code = (): string => href.setting("code");

/** Every way out to GitHub is a form, which the policy's `form-action` holds to the code host; the manifest is posted, an address is asked for. */
export function leave(url: string, manifest?: string): void {
  if (!/^https?:/.test(url)) {
    // The stand-in has no GitHub: it comes straight back.
    const [path = "", search = ""] = url.split("?");
    const arrival = readArrival(path, `?${search}`);
    if (arrival !== null) openArrival(arrival);
    return;
  }
  const to = new URL(url);
  const form = document.createElement("form");
  form.method = manifest === undefined ? "get" : "post";
  form.action = manifest === undefined ? `${to.origin}${to.pathname}` : url;
  for (const [name, value] of manifest === undefined ? [...to.searchParams] : [["manifest", manifest] as const]) {
    const field = document.createElement("input");
    field.type = "hidden";
    field.name = name;
    field.value = value;
    form.append(field);
  }
  document.body.append(form);
  form.submit();
  form.remove();
}

function useInstalled(): ReturnType<typeof useGit>["installations"] {
  const { store } = useApp();
  const { installations, epoch } = useGit();
  useEffect(() => void store.git.loadInstallations(), [store, epoch]);
  return installations;
}

/** Making the server's GitHub App: whose it is to be, and one press. */
export function MakeAppPage(): ReactNode {
  const { store } = useApp();
  const [held, setHeld] = useState<{ app: GithubApp | null; canMake: boolean } | "failed" | null>(null);
  const [organisation, setOrganisation] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useRestored(() => setBusy(false));
  useEffect(
    () =>
      void store.client.git.app().then(setHeld, (cause: unknown) => {
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else setHeld("failed");
      }),
    [store],
  );
  const make = async (): Promise<void> => {
    if (busy) return;
    if (organisation && !/^[A-Za-z0-9-]{1,39}$/.test(name.trim())) return setError("That is not the name of an organisation.");
    setBusy(true);
    setError(null);
    try {
      const made = await store.client.git.makeApp(organisation ? name.trim() : null);
      setBusy(false);
      leave(made.url, made.manifest);
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else if (ApiError.isApiError(cause) && cause.code === "bad_organization") setError(refusalWords(cause));
      else toast("error", refusalWords(cause));
    }
  };
  return (
    <SubPage title="Set up GitHub" back={href.setting("server-settings")} name="Server settings">
      {held === null ? (
        <Skeleton rows={3} />
      ) : held === "failed" || held.app !== null || !held.canMake ? (
        <Empty>{held === "failed" ? "This did not load." : held.app !== null ? "GitHub is set up already." : "This server cannot set GitHub up."}</Empty>
      ) : (
        <Form onSubmit={() => void make()}>
          <Stack gap="s">
            <FormGroup title="Where">
              <FormRow kind="choose" label="My account" chosen={!organisation} onPress={() => setOrganisation(false)} />
              <FormRow kind="choose" label="Organisation" chosen={organisation} onPress={() => setOrganisation(true)} />
              {organisation && <FormRow label="Name" {...(error !== null && { error })} field={<Input bare verbatim autoFocus label="Organisation's name" value={name} maxLength={39} onChange={setName} />} />}
            </FormGroup>
            <Foot>
              <Button wide kind="primary" type="submit" busy={busy} disabled={organisation && name.trim() === ""}>Continue on GitHub</Button>
            </Foot>
          </Stack>
        </Form>
      )}
    </SubPage>
  );
}

/** Choosing the account and its repositories, which is GitHub's own page. */
export function GithubConnect(): ReactNode {
  const { store, state } = useApp();
  const held = useInstalled();
  const [busy, setBusy] = useState(false);
  useRestored(() => setBusy(false));
  const connect = async (mode: "install" | "existing"): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined || busy) return;
    setBusy(true);
    const before = new Set(held !== null && held !== "failed" ? held.installations.map((one) => one.id) : []);
    try {
      const said = await store.client.git.startApp(w, mode);
      if (!said.configured) toast("error", "GitHub is not set up on this server.");
      else if (said.url !== null) return leave(said.url);
      else {
        const made = (await store.client.git.installations(w)).installations.find((one) => !before.has(one.id));
        await store.git.loadInstallations();
        if (made !== undefined) toast("ok", `${made.account} is connected`);
        go(made === undefined ? code() : href.setting("code", "repo", made.id));
      }
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", ApiError.isApiError(cause) ? refusalWords(cause) : errorText(cause));
    }
    setBusy(false);
  };
  return (
    <Stack gap="s">
      <Button wide kind="primary" busy={busy} onClick={() => void connect("install")}>Continue on GitHub</Button>
      <Button size="sm" kind="quiet" disabled={busy} onClick={() => void connect("existing")}>Already installed on GitHub</Button>
      <Button size="sm" kind="quiet" disabled={busy} onClick={() => go(href.setting("code", "account", "github-token"))}>Use an access token</Button>
    </Stack>
  );
}
