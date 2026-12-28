import { Chevron, Empty, FormRow, List, ListRow, Notice, Skeleton, Stack, Text, Button } from "@reemoat/ui";
import { useEffect, type ReactNode } from "react";
import { useApp } from "../context";
import { go, href } from "../route";
import { SettingsGroup } from "../settings/kit";
import { useConnections } from "./Connections";
import { useAgents, useGit } from "./hooks";
import { HostMark } from "./Marks";
import { accountHost, lacking, NOT_CONFIGURED, permissionWords, problemWords, WAITS_APPROVAL } from "./model";

/** Through whom the code is seen: every account, and for staff the act that connects one. */
export function Accounts({ staff }: { staff: boolean }): ReactNode {
  const { store } = useApp();
  const { installations: held, epoch } = useGit();
  const connections = useConnections();
  const agents = useAgents();
  useEffect(() => void store.git.loadInstallations(), [store, epoch]);

  const group = (children: ReactNode): ReactNode => <SettingsGroup title="Accounts">{children}</SettingsGroup>;
  // A member may have nothing here at all, so nothing stands for them until it is known.
  if (held === null || connections === null) return staff ? group(<Skeleton rows={2} />) : null;
  if (held === "failed" || connections === "failed") {
    const again = (): void => void (held === "failed" ? store.git.loadInstallations() : store.git.loadConnections());
    return group(<Empty action={<Button size="sm" kind="secondary" flush="start" onClick={again}>Retry</Button>}>The accounts did not load.</Empty>);
  }

  const accounts = held.configured ? held.installations : [];
  const none = accounts.length === 0 && connections.connections.length === 0;
  if (none && !staff) return null;
  const row = (key: string, page: string, account: string, provider: string, instanceUrl: string, problem: string | null): ReactNode => (
    <ListRow
      key={key}
      marker={false}
      {...(staff && { href: href.setting("code", page) })}
      lead={<HostMark provider={provider} />}
      title={<span className="wrap-anywhere">{account}</span>}
      note={problem === null ? accountHost(provider, instanceUrl) : <Text role="small" tone="danger">{problem}</Text>}
    >
      {staff && <Chevron />}
    </ListRow>
  );
  return group(
    <Stack gap="s">
      {!connections.configured && staff && <Notice>{NOT_CONFIGURED}</Notice>}
      <List label="Accounts">
        {accounts.map((one) => {
          const { waits, reading } = lacking(one.missingPermissions ?? [], agents);
          const problem = waits ? WAITS_APPROVAL : reading.length > 0 ? `Missing permissions: ${permissionWords(reading)}` : one.problem ? problemWords(one.problem) : null;
          return row(one.id, `a-${one.id}`, one.account, "github", "", problem);
        })}
        {connections.connections.map((one) => row(one.id, `c-${one.id}`, one.account, one.provider, one.instanceUrl, one.problem === null ? null : problemWords(one.problem, one.provider)))}
        {staff && <FormRow kind="act" label="Connect an account" onPress={() => go(href.setting("code", "account"))} />}
      </List>
    </Stack>,
  );
}
