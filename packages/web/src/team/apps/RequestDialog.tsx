import { useEffect, useState, type ReactNode } from "react";
import { Button, FIELD, Skeleton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { useApp } from "../context";
import { Modal } from "../parts";
import { href } from "../route";
import { connect } from "./connect";
import { isStaff, useAct, useAppsHeld } from "./hooks";
import { accountsOf, requestAct } from "./words";
import type { RequestDetails } from "./words";

/** An agent's wish for an app, answered from the inbox. */
export function RequestDialog({ asked, agentId, onClose }: { asked: RequestDetails | null; agentId: string; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const staff = isStaff(state.workspace?.role);
  const { held, failed } = useAppsHeld();
  const { busy, error, act } = useAct();
  const [no, setNo] = useState(false);
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (asked === null) onClose();
  }, [asked === null]);
  if (asked === null) return null;

  const agent = state.agents.find((one) => one.id === agentId);
  const others = agent?.owner !== undefined && agent.owner.id !== state.me?.id;
  const mine = accountsOf(held?.accounts ?? [], asked.serverId, state.me?.id).mine;
  const way = held === null ? null : requestAct(asked.scope, mine, agentId, others, staff);
  const done = (work: () => Promise<unknown>): void =>
    void act(work).then((went) => {
      if (!went) return;
      void store.box.load();
      onClose();
    });

  return (
    <Modal title={`${asked.agent} asks for ${asked.server}`} onClose={onClose}>
      {asked.note !== "" && <blockquote className="mb-3 border-l-2 border-edge-strong pl-3 text-sm wrap-anywhere">{asked.note}</blockquote>}
      {(error ?? failed) !== null && <p role="alert" className="mb-2 text-xs text-danger">{error ?? failed}</p>}
      {way === null ? (
        failed === null && <Skeleton rows={2} />
      ) : (
        <>
          <p className="mb-3 text-sm text-muted">
            {way === "allow"
              ? `Your account is connected. ${asked.agent} runs on ${agent?.owner?.name}'s machine, so it needs your leave to use it.`
              : way === "staff_only"
                ? "It wants the team's account, which only the workspace's owner or an admin connects."
                : asked.scope === "team"
                  ? "Connect the team's account and the agent carries on."
                  : `Connect your account and the agent carries on.${others ? ` It runs on ${agent!.owner!.name}'s machine, and connecting lets it use the account there.` : ""}`}
          </p>
          {no ? (
            <>
              <textarea {...VERBATIM_FIELD} aria-label="Reason" placeholder="Why not (optional)" rows={3} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} className={`mb-2 w-full ${FIELD}`} />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" tone="primary" disabled={busy} onClick={() => done(() => store.client.apps.reject(w, asked.requestId, reason.trim()))}>Say no</Button>
                <Button size="sm" tone="ghost" onClick={() => setNo(false)}>Back</Button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {way === "allow" && (
                <Button size="sm" tone="primary" disabled={busy} onClick={() => done(() => store.client.apps.allow(w, mine!.id, agentId, true))}>Let it use my account</Button>
              )}
              {way === "connect" && (
                <Button size="sm" tone="primary" disabled={busy} onClick={() => void act(() => connect(store.client.apps, w, asked.serverId, asked.scope, asked.scope === "personal" ? asked.requestId : undefined))}>
                  {asked.scope === "team" ? "Connect for the team" : "Connect my account"}
                </Button>
              )}
              {way !== "staff_only" && <Button size="sm" disabled={busy} onClick={() => setNo(true)}>Say no</Button>}
              <a href={href.app(asked.serverId)} onClick={onClose} className="tap text-xs text-muted underline underline-offset-2">The app</a>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
