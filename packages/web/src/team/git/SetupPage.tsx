import { Button, Card, Icon, Inline, List, ListRow, Page, Spinner, Stack, Text, toast } from "@reemoat/ui";
import { Building2, User } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { SignIn } from "../../ui/SignIn";
import { useApp } from "../context";
import { at, go } from "../route";
import { leave } from "./AppMaking";
import { appWords, ARRIVAL_WORDS, closeSetup, persist, setupWords, startsAgain, unanswered, useRestored, workspaceOf, type SetupReturn } from "./setup";
import type { InstallationChoice, SetupAnswer } from "./types";

export function SetupPage({ returned }: { returned: SetupReturn }): ReactNode {
  if (returned.arrival.kind === "app") return <AppArrival key={returned.key} returned={returned} />;
  return <Installed key={returned.key} returned={returned} />;
}

/** Closes the page onto a page of the settings, in the workspace GitHub's state names where it names one. */
function useSettings(sealed: string | null): (page: string) => void {
  const { state } = useApp();
  const from = sealed === null ? null : workspaceOf(sealed);
  const slug = (state.workspaces.find((one) => one.id === from) ?? state.workspace)?.slug;
  return (page) => {
    closeSetup();
    go(slug === undefined && !page.startsWith("server-settings") ? "#/work" : at(`settings/${page}`, slug ?? null));
  };
}

type Press = { label: string; press: () => void };

/** One main act where there is one; "Open settings" beside it as words, or alone as the act. */
function Acts({ main, settings }: { main?: Press | undefined; settings: () => void }): ReactNode {
  return (
    <Inline gap="xs" wrap>
      {main !== undefined && <Button size="md" kind="primary" onClick={main.press}>{main.label}</Button>}
      <Button size="md" kind={main === undefined ? "primary" : "quiet"} onClick={settings}>Open settings</Button>
    </Inline>
  );
}

function Frame({ words, alert = false, children, below }: { words?: string; alert?: boolean; children?: ReactNode; below?: ReactNode }): ReactNode {
  return (
    <div className="absolute inset-0 overflow-y-auto">
      <main>
        <Page>
          <Stack align="center">
            <div className="w-full max-w-sm">
              <Card large>
                <Stack gap="xs">
                  <Text role="title" as="h1">Connect GitHub</Text>
                  {words !== undefined && (
                    <div role={alert ? "alert" : "status"}>
                      <Text as="p" wrap>{words}</Text>
                    </div>
                  )}
                </Stack>
                {children}
              </Card>
            </div>
          </Stack>
        </Page>
      </main>
      {below}
    </div>
  );
}

function Waiting({ children }: { children: string }): ReactNode {
  return (
    <div role="status">
      <Inline gap="xs">
        <Spinner />
        <Text tone="muted">{children}</Text>
      </Inline>
    </div>
  );
}

function Refused({ cause, words, retry, again, settings }: { cause: unknown; words: string; retry: () => void; again: () => void; settings: () => void }): ReactNode {
  const main = unanswered(cause) ? { label: "Try again", press: retry } : startsAgain(cause) ? { label: "Start again", press: again } : undefined;
  return (
    <Frame words={words} alert>
      <Acts main={main} settings={settings} />
    </Frame>
  );
}

const SignInBelow = (): ReactNode => (
  <div>
    <SignIn notice={null} config={null} />
  </div>
);

/** The App GitHub made is stored, which is the server's affair alone: back to Server settings. */
function AppArrival({ returned }: { returned: SetupReturn }): ReactNode {
  const { store, state } = useApp();
  const signedOut = state.phase === "signedout";
  const [refused, setRefused] = useState<{ cause: unknown } | null>(null);
  const [turn, setTurn] = useState(0);
  const settings = useSettings(null);
  useRestored(() => settings("server-settings"));

  useEffect(() => {
    if (signedOut) return;
    let live = true;
    // The code is good once; `finish` sends it once however often this is drawn.
    returned.finish(store.client.git.finishApp)?.then(
      () => {
        if (!live) return;
        toast("ok", "GitHub is set up");
        settings("server-settings");
      },
      (cause: unknown) => {
        if (!live) return;
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else setRefused({ cause });
      },
    );
    return () => {
      live = false;
    };
  }, [returned, turn, signedOut]);

  if (signedOut) return <Frame words="Sign in to finish. Keep this page open." below={<SignInBelow />} />;
  if (refused !== null) {
    return (
      <Refused
        cause={refused.cause}
        words={appWords(refused.cause)}
        retry={() => (setRefused(null), setTurn(turn + 1))}
        again={() => settings("server-settings/github")}
        settings={() => settings("server-settings")}
      />
    );
  }
  return (
    <Frame>
      <Waiting>Setting GitHub up…</Waiting>
    </Frame>
  );
}

function Installed({ returned }: { returned: SetupReturn }): ReactNode {
  const { store, state } = useApp();
  const signedOut = state.phase === "signedout";
  const [answer, setAnswer] = useState<SetupAnswer | null>(null);
  const [refused, setRefused] = useState<{ cause: unknown; retry: () => void } | null>(null);
  const [binding, setBinding] = useState(false);
  const [turn, setTurn] = useState(0);
  const { arrival } = returned;
  const settings = useSettings(arrival.kind === "send" ? arrival.body.state : null);
  const toCode = (): void => settings("code");
  useRestored(toCode);
  // Installed from GitHub's own page: nothing to say to somebody who has a workspace to see it in.
  const passing = arrival.kind === "bare" && !signedOut && state.workspace !== undefined;

  const fail = (cause: unknown, retry: () => void): void => {
    if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
    else setRefused({ cause, retry });
  };

  useEffect(() => {
    if (passing) toCode();
  }, [passing]);

  useEffect(() => {
    if (signedOut) return;
    let live = true;
    returned.send(store.client.git.setupApp)?.then(
      (said) => live && setAnswer(said),
      (cause: unknown) => live && fail(cause, () => (setRefused(null), setTurn(turn + 1))),
    );
    return () => {
      live = false;
    };
  }, [returned, turn, signedOut]);

  useEffect(() => {
    if (answer === null) return;
    if ("connected" in answer) {
      toast("ok", `${answer.connected.account} is connected`);
      settings(`code/repo/${answer.connected.id}`);
    } else if ("authorizeUrl" in answer) leave(answer.authorizeUrl);
  }, [answer]);

  const bind = async (proof: string, one: InstallationChoice): Promise<void> => {
    setRefused(null);
    setBinding(true);
    try {
      setAnswer(await persist(() => store.client.git.bindApp(proof, one.installationId)));
    } catch (cause) {
      fail(cause, () => void bind(proof, one));
    }
    setBinding(false);
  };

  if (passing) return null;
  if (arrival.kind !== "send") {
    return (
      <Frame words={ARRIVAL_WORDS[arrival.kind === "app" ? "bare" : arrival.kind]} below={signedOut && <SignInBelow />}>
        {!signedOut && <Acts settings={toCode} />}
      </Frame>
    );
  }
  if (signedOut) return <Frame words="Sign in to finish connecting. Keep this page open: reloading it loses what GitHub sent." below={<SignInBelow />} />;
  if (refused !== null) return <Refused cause={refused.cause} words={setupWords(refused.cause)} retry={refused.retry} again={() => settings("code/account/github")} settings={toCode} />;
  if (!binding && answer !== null && "installUrl" in answer) {
    return (
      <Frame words="It is not installed on any GitHub account you manage.">
        <Acts main={{ label: "Install it on GitHub", press: () => leave(answer.installUrl) }} settings={toCode} />
      </Frame>
    );
  }
  if (!binding && answer !== null && "choices" in answer) {
    return (
      <Frame words="You manage several GitHub accounts. Which one belongs to this workspace?">
        <List look="plain">
          {answer.choices.map((one) => (
            <ListRow
              key={one.installationId}
              marker={false}
              lead={<Icon as={one.accountType === "Organization" ? Building2 : User} size={16} />}
              title={one.account}
              note={one.accountType === "Organization" ? "Organisation" : "Personal"}
            >
              <Button size="sm" onClick={() => void bind(answer.proof, one)} label={`Connect ${one.account}`}>Connect</Button>
            </ListRow>
          ))}
        </List>
        <Stack align="start">
          <Button size="md" kind="quiet" flush="start" onClick={toCode}>Cancel</Button>
        </Stack>
      </Frame>
    );
  }
  return (
    <Frame>
      <Waiting>Checking with GitHub…</Waiting>
    </Frame>
  );
}
