import { ChevronRight, Link2, Trash2, Unplug } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Dot, Icon, Skeleton, TwoStep } from "../../ui/bits";
import type { MenuItem } from "../../ui/kit/menuModel";
import { RowActions } from "../../ui/kit/RowActions";
import { CHECKBOX } from "../../ui/kit/Field";
import { toast } from "../../ui/Toast";
import { AgentName } from "../agents/AgentLink";
import { Retry } from "../automation/Fields";
import { useApp } from "../context";
import { ago, day } from "../parts";
import { ConfirmAct } from "../settings/kit";
import { rightsOf } from "../roles";
import { LinkDialog } from "./LinkDialog";
import { botAddress, botLink, kindName, refusalWords, stateWords } from "./model";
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
  const name = `${kindName(bot.kind)} bot ${botAddress(bot)}`;

  const menu: MenuItem[] = [
    ...(bot.may.remove && onKeys !== null && agent?.archived !== true ? ([{ kind: "act", label: active ? "Replace keys…" : "Connect again…", onPick: onKeys }] satisfies MenuItem[]) : []),
    ...(bot.may.remove && bot.status !== "revoked" ? ([{ kind: "line" }, { kind: "act", label: "Disconnect…", danger: true, onPick: () => setLeaving(true) }] satisfies MenuItem[]) : []),
  ];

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
    <article aria-label={name} className="group/row relative mb-3 rounded-lg border border-edge bg-surface p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pr-9">
        <h4 className="min-w-0 text-sm font-semibold wrap-anywhere">{botAddress(bot)}</h4>
        {showAgent && (
          <span className="flex min-w-0 items-center gap-1 text-xs text-muted">
            answers as <AgentName agent={agent} className="truncate" />
          </span>
        )}
        <span className="ml-auto flex items-center gap-1.5 text-xs text-muted">
          <Dot tone={words.tone} />
          {words.word}
        </span>
      </div>
      {words.detail !== null && <p role="status" className="mt-1 text-xs text-danger">{words.detail}</p>}

      {active && (bot.may.groups || bot.groups) && (
        <div className="mt-3">
          <label className="flex min-h-9 items-start gap-2 text-sm">
            <input
              type="checkbox"
              className={`mt-0.5 ${CHECKBOX}`}
              checked={bot.groups}
              disabled={!bot.may.groups || (!bot.groups && !ownsMachine)}
              onChange={(event) => {
                const groups = event.target.checked;
                void act((w) => store.client.messengers.setGroups(w, bot.id, groups), groups ? "Groups are on" : "Groups are off");
              }}
            />
            <span>Answer in groups</span>
          </label>
          <p className="text-xs text-muted">
            Everybody in a group reads the answers. A member of this workspace who linked their account and writes to the bot there starts the agent on {ownsMachine ? "your" : "its owner's"} machine.
            {!bot.groups && !ownsMachine && " Only the owner of the agent's machine can turn this on."}
          </p>
        </div>
      )}

      {mine.length > 0 && (
        <ul aria-label="My linked accounts" className="mt-3 flex flex-col gap-1">
          {mine.map((link) => (
            <li key={link.id} className="flex flex-wrap items-center gap-2 text-sm">
              <Icon as={Link2} size={13} className="shrink-0 text-faint" />
              <span className="min-w-0 wrap-anywhere">{link.accountName || "Your account"}</span>
              <span className="text-xs text-faint">linked {day(link.at)}</span>
              <Button size="sm" tone="ghost" ariaLabel={`Unlink ${link.accountName || "your account"}`} onClick={() => void act((w) => store.client.messengers.unlink(w, link.id), "Unlinked")}>
                Unlink
              </Button>
            </li>
          ))}
        </ul>
      )}

      {bot.may.remove && active && <Conversations bot={bot} />}

      <div className="-mx-1 mt-3 flex flex-wrap items-center gap-0.5">
        {active && open !== null && (
          <a href={open} target="_blank" rel="noreferrer" className="tap press inline-flex min-h-9 items-center rounded-md px-2 text-xs font-medium text-muted hover:bg-raised hover:text-fg [@media(pointer:coarse)]:min-h-11">
            Open the bot
          </a>
        )}
        {active && (
          <Button size="sm" tone="ghost" className="px-2!" onClick={() => setLinking(true)}>
            {mine.length === 0 ? "Link my account" : "Link another account"}
          </Button>
        )}
      </div>
      {menu.length > 0 && (
        <div className="absolute top-1 right-2 h-9 w-9 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11">
          <RowActions label={`Actions for ${botAddress(bot)}`} items={menu} />
        </div>
      )}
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
    </article>
  );
}

function Conversations({ bot }: { bot: Bot }): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="tap flex min-h-8 items-center gap-1.5 text-xs text-muted hover:text-fg">
        <Icon as={ChevronRight} size={13} className={`text-faint transition-transform ${open ? "rotate-90" : ""}`} />
        Conversations of groups
      </button>
      {open && <ConversationList bot={bot} />}
    </div>
  );
}

function ConversationList({ bot }: { bot: Bot }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const forgets = rightsOf(state.workspace?.role).settings;
  const [list, setList] = useState<Conversation[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const [armed, setArmed] = useState<string | null>(null);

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

  if (failed !== null) return <Retry onRetry={() => setTurn(turn + 1)}>{failed}</Retry>;
  if (list === null) return <Skeleton rows={2} />;
  if (list.length === 0) return <p className="text-xs text-muted">The bot has not been written to in any group yet.</p>;
  return (
    <ul className="divide-y divide-edge border-y border-edge">
      {list.map((one) => (
        <li key={one.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
          <span className="min-w-0 flex-1 basis-40 truncate text-sm">{one.title || "Untitled group"}</span>
          <span className="text-xs text-faint">
            {one.count} {one.count === 1 ? "message" : "messages"} · {ago(one.lastAt)}
          </span>
          {forgets && (
            <TwoStep
              armed={armed === one.id}
              onArm={(on) => setArmed(on ? one.id : null)}
              question="Forget it here? Its chat stays."
              act={{ label: "Forget", danger: true, icon: Trash2 }}
              onAct={async () => {
                try {
                  await store.client.messengers.forget(w, bot.id, one.id);
                } catch (cause) {
                  toast("error", refusalWords(cause));
                }
                setTurn((now) => now + 1);
              }}
              rest={
                <Button size="sm" tone="ghost" ariaLabel={`Forget ${one.title || "this group"}`} onClick={() => setArmed(one.id)}>
                  Forget
                </Button>
              }
            />
          )}
        </li>
      ))}
    </ul>
  );
}
