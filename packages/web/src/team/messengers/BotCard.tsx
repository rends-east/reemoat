import { Unplug } from "lucide-react";
import { Button as KitButton, Confirm, FormGroup, FormRow, Stack, Switch, Text } from "@reemoat/ui";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Dot } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { AgentName } from "../agents/AgentLink";
import { useApp } from "../context";
import { ago, day } from "../parts";
import { ConfirmAct } from "../settings/kit";
import { rightsOf } from "../roles";
import { LinkDialog } from "./LinkDialog";
import { botAddress, botLink, refusalWords, stateWords } from "./model";
import type { AccountLink, Bot, Conversation } from "./types";

export function BotCard({ bot, links, showAgent, onKeys, onChanged }: { bot: Bot; links: readonly AccountLink[]; showAgent: boolean; onKeys: (() => void) | null; onChanged: () => void }): ReactNode {
  const { store, state } = useApp();
  const [linking, setLinking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const agent = state.agents.find((one) => one.id === bot.agentId);
  const words = stateWords(bot);
  const mine = links.filter((one) => one.botId === bot.id);
  const active = bot.status === "active";
  const open = botLink(bot.kind, bot.handle);
  const ownsMachine = agent?.owner?.id === state.me?.id;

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

  const groupsNote = `Everybody in a group reads the answers. A member of this workspace who linked their account and writes to the bot there starts the agent on ${ownsMachine ? "your" : "its owner's"} machine.${!bot.groups && !ownsMachine ? " Only the owner of the agent's machine can turn this on." : ""}`;
  return (
    <Stack gap="s">
      <FormGroup>
        <FormRow label="Bot"><span className="min-w-0 truncate font-semibold">{botAddress(bot)}</span></FormRow>
        {showAgent && <FormRow label="Answers as"><AgentName agent={agent} className="truncate" /></FormRow>}
        <FormRow label="State" {...(words.detail !== null && { error: words.detail })}>
          <span className="text-muted">{words.word}</span>
          <Dot tone={words.tone} />
        </FormRow>
        {active && open !== null && <FormRow label={<a href={open} target="_blank" rel="noreferrer" className="font-semibold">Open the bot</a>} />}
        {active && <FormRow kind="act" label={mine.length === 0 ? "Link my account" : "Link another account"} onPress={() => setLinking(true)} />}
        {bot.may.remove && onKeys !== null && agent?.archived !== true && <FormRow kind="act" label={active ? "Replace keys" : "Connect again"} onPress={onKeys} />}
        {bot.may.remove && bot.status !== "revoked" && <FormRow kind="act" label="Disconnect" onPress={() => setLeaving(true)} />}
      </FormGroup>
      {active && (bot.may.groups || bot.groups) && (
        <FormGroup note={groupsNote}>
          <FormRow label="Answer in groups">
            <Switch
              label="Answer in groups"
              on={bot.groups}
              disabled={!bot.may.groups || (!bot.groups && !ownsMachine)}
              onChange={(groups) => void act((w) => store.client.messengers.setGroups(w, bot.id, groups), groups ? "Groups are on" : "Groups are off")}
            />
          </FormRow>
        </FormGroup>
      )}
      {mine.length > 0 && (
        <FormGroup title="My linked accounts">
          {mine.map((link) => (
            <FormRow key={link.id} label={link.accountName || "Your account"} value={`linked ${day(link.at)}`}>
              <KitButton kind="secondary" size="sm" flush="end" onClick={() => void act((w) => store.client.messengers.unlink(w, link.id), "Unlinked")}>Unlink</KitButton>
            </FormRow>
          ))}
        </FormGroup>
      )}
      {bot.may.remove && active && <Conversations bot={bot} />}
      {leaving && (
        <ConfirmAct
          title="Disconnect it?"
          words="The keys are erased and the bot stops answering. Chats stay."
          act="Disconnect" icon={Unplug}
          onAct={() => void act((w) => store.client.messengers.disconnect(w, bot.id), "Disconnected")}
          onClose={() => setLeaving(false)}
        />
      )}
      {linking && <LinkDialog bot={bot} links={links} onClose={() => setLinking(false)} onLinked={onChanged} />}
    </Stack>
  );
}

function Conversations({ bot }: { bot: Bot }): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <FormGroup>
      <FormRow kind="disclosure" open={open} label="Conversations of groups" onPress={() => setOpen(!open)} />
      {open && <ConversationList bot={bot} />}
    </FormGroup>
  );
}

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
  if (list === null) return <FormRow label={<Text tone="muted">Looking…</Text>} />;
  if (list.length === 0) return <FormRow label={<Text tone="muted" wrap>The bot has not been written to in any group yet.</Text>} />;
  return (
    <>
      {list.map((one) => (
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
