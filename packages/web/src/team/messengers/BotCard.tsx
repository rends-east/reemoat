import { Button as KitButton, Chevron, Confirm, DangerRow, FormGroup, FormRow, ListRow, Stack, Switch, Text } from "@reemoat/ui";
import { Unplug } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Dot } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { AgentName } from "../agents/AgentLink";
import { useApp } from "../context";
import { ago, day } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { ConfirmAct } from "../settings/kit";
import { LinkDialog } from "./LinkDialog";
import { botAddress, botLink, kindName, refusalWords, stateWords, takesKeys } from "./model";
import type { AccountLink, Bot, Conversation, KindOffer } from "./types";

/** How it is, at a row's end; what is wrong stands in red in its place. */
function State({ bot }: { bot: Bot }): ReactNode {
  const words = stateWords(bot);
  const wrong = bot.status === "expired" || (bot.status === "active" && (bot.problem !== null || bot.link === "failing"));
  if (wrong) return <Text tone="danger">{words.word}</Text>;
  return (
    <>
      <Text tone="muted">{words.word}</Text>
      <Dot tone={words.tone} />
    </>
  );
}

/** One row a bot; the rest is on its own page. */
export function BotRow({ bot, under }: { bot: Bot; under: ReactNode }): ReactNode {
  return (
    <ListRow href={href.setting("messaging", bot.id)} title={<span className="wrap-anywhere">{botAddress(bot)}</span>} note={under}>
      <State bot={bot} />
      <Chevron />
    </ListRow>
  );
}

export function BotCard({ bot, links, kinds, onChanged }: { bot: Bot; links: readonly AccountLink[]; kinds: readonly KindOffer[]; onChanged: () => void }): ReactNode {
  const { store, state } = useApp();
  const [linking, setLinking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const agent = state.agents.find((one) => one.id === bot.agentId);
  const words = stateWords(bot);
  const mine = links.filter((one) => one.botId === bot.id);
  const active = bot.status === "active";
  const open = botLink(bot.kind, bot.handle);
  const ownsMachine = agent?.owner?.id === state.me?.id;
  const keys = bot.may.remove && agent?.archived !== true && takesKeys(bot.kind, bot.status, kinds);
  const locked = !bot.may.groups || (!bot.groups && !ownsMachine);

  const act = async (work: (w: string) => Promise<unknown>, said: string): Promise<void> => {
    try {
      await work(state.workspace!.id);
      toast("ok", said);
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", refusalWords(cause));
    }
    onChanged();
  };

  return (
    <Stack gap="l">
      <FormGroup>
        <FormRow label="Agent"><AgentName agent={agent} className="truncate" /></FormRow>
        <FormRow label="State" {...(words.detail !== null && { error: words.detail })}>
          <State bot={bot} />
        </FormRow>
        {active && open !== null && <FormRow label={<a href={open} target="_blank" rel="noreferrer" className="font-semibold">Open the bot</a>} />}
      </FormGroup>
      {active && (
        <FormGroup title="Linked accounts">
          {mine.map((link) => (
            <FormRow key={link.id} label={link.accountName || "Your account"} value={`linked ${day(link.at)}`}>
              <KitButton kind="secondary" size="sm" flush="end" onClick={() => void act((w) => store.client.messengers.unlink(w, link.id), "Unlinked")}>Unlink</KitButton>
            </FormRow>
          ))}
          <FormRow kind="act" label={mine.length === 0 ? "Link my account" : "Link another account"} onPress={() => setLinking(true)} />
        </FormGroup>
      )}
      {active && (
        <FormGroup title="Groups" {...(locked && { note: "Only the owner of the agent's machine can turn this on." })}>
          <FormRow label="Answer in groups">
            <Switch label="Answer in groups" on={bot.groups} disabled={locked} onChange={(groups) => void act((w) => store.client.messengers.setGroups(w, bot.id, groups), groups ? "Groups are on" : "Groups are off")} />
          </FormRow>
          {bot.may.remove && <ConversationList bot={bot} />}
        </FormGroup>
      )}
      {keys && (
        <FormGroup>
          <FormRow label={active ? "New keys" : "Connect again"} onPress={() => go(href.setting("messaging", `${bot.id}/keys`))} />
        </FormGroup>
      )}
      {!keys && !active && bot.may.remove && agent !== undefined && agent.archived !== true && (
        <FormGroup>
          <FormRow label="Connect again" onPress={() => go(href.setting("messaging", `connect-${bot.kind}/${agent.id}`))} />
        </FormGroup>
      )}
      {bot.may.remove && bot.status !== "revoked" && <DangerRow onPress={() => setLeaving(true)}>Disconnect</DangerRow>}
      {leaving && (
        <ConfirmAct
          title="Disconnect it?"
          words={`The keys are erased and the ${kindName(bot.kind)} bot stops answering. Chats stay.`}
          act="Disconnect" icon={Unplug}
          onAct={() => void act((w) => store.client.messengers.disconnect(w, bot.id), "Disconnected")}
          onClose={() => setLeaving(false)}
        />
      )}
      {linking && <LinkDialog bot={bot} links={links} onClose={() => setLinking(false)} onLinked={onChanged} />}
    </Stack>
  );
}

/** The group chats the bot has been written to in; nothing where there is none. */
function ConversationList({ bot }: { bot: Bot }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const forgets = rightsOf(state.workspace?.role).settings;
  const [list, setList] = useState<Conversation[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const [armed, setArmed] = useState<Conversation | null>(null);

  useEffect(() => {
    let live = true;
    store.client.messengers.conversations(w, bot.id).then(
      (all) => live && (setList(all), setFailed(null)),
      (cause) => {
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else if (live) setFailed(refusalWords(cause));
      },
    );
    return () => {
      live = false;
    };
  }, [store, w, bot.id, turn, state.messengerTick]);

  if (failed !== null) return <FormRow label={<Text tone="danger" wrap>{failed}</Text>}><KitButton kind="secondary" size="sm" flush="end" onClick={() => setTurn(turn + 1)}>Retry</KitButton></FormRow>;
  return (
    <>
      {(list ?? []).map((one) => (
        <FormRow key={one.id} label={one.title || "Untitled group"} value={`${one.count} ${one.count === 1 ? "message" : "messages"} · ${ago(one.lastAt)}`}>
          {forgets && <KitButton kind="secondary" size="sm" flush="end" onClick={() => setArmed(one)}>Forget</KitButton>}
        </FormRow>
      ))}
      {armed !== null && (
        <Confirm
          title={`Forget ${armed.title || "this group"}?`}
          confirm="Forget"
          danger
          onClose={() => setArmed(null)}
          onConfirm={() => {
            const one = armed;
            setArmed(null);
            void (async () => {
              try {
                await store.client.messengers.forget(w, bot.id, one.id);
              } catch (cause) {
                toast("error", refusalWords(cause));
              }
              setTurn((now) => now + 1);
            })();
          }}
        >
          <Text as="p">Its chat stays here.</Text>
        </Confirm>
      )}
    </>
  );
}
