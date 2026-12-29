import { FormGroup, FormRow, Input, Stack, Text } from "@reemoat/ui";
import { GitBranch } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Button, Icon } from "../../ui/bits";
import { Popover } from "../../ui/kit/Popover";
import { CHIP } from "../board/Chips";
import { useApp } from "../context";
import { BranchPick } from "./BranchPick";
import { addressProblem, repoKey, repoName } from "../git/model";

export interface PickedRepo {
  url: string;
  folders?: string[];
  ref?: string;
}

const keyOf = (url: string): string => repoKey(url) ?? url;

/** The repositories of a project being made: ticked from the workspace's list, or typed as an address. */
export function RepoChip({ repos, failed, onChange }: { repos: readonly PickedRepo[]; /** The one the server refused, and why. */ failed: { at: number; words: string } | null; onChange: (next: PickedRepo[]) => void }): ReactNode {
  const { state } = useApp();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const button = useRef<HTMLButtonElement | null>(null);
  const listed = state.workspace?.repos ?? [];
  const held = new Set(repos.map((one) => keyOf(one.url)));
  const own = repos.filter((one) => !listed.some((each) => keyOf(each.url) === keyOf(one.url)));
  const address = typed.trim();
  const bad = address === "" ? null : (addressProblem(address) ?? (held.has(keyOf(address)) ? "That repository is chosen already." : null));
  const why = (url: string): string | null => (failed !== null && repos[failed.at] !== undefined && keyOf(repos[failed.at]!.url) === keyOf(url) ? failed.words : null);
  const add = (): void => {
    if (address === "" || bad !== null) return;
    onChange([...repos, { url: address }]);
    setTyped("");
  };
  const branch = (url: string): ReactNode => {
    const one = repos.find((each) => keyOf(each.url) === keyOf(url));
    if (one === undefined) return undefined;
    const set = (next: string | null): void => onChange(repos.map((each) => (each === one ? { url: each.url, ...(each.folders !== undefined && { folders: each.folders }), ...(next !== null && { ref: next }) } : each)));
    return <BranchPick repo={repoName(url)} value={one.ref ?? null} live onChange={set} />;
  };
  const chip = (one: PickedRepo): string => (one.ref === undefined ? repoName(one.url) : `${repoName(one.url)} @ ${one.ref}`);
  const refused = (url: string): ReactNode => why(url) !== null && <span className="block text-xs text-danger">{why(url)}</span>;
  return (
    <>
      <button ref={button} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)} className={CHIP}>
        <Icon as={GitBranch} size={14} className="shrink-0 text-faint" />
        <span className={`truncate ${failed !== null ? "text-danger" : ""}`}>{repos.length === 0 ? "Repositories" : repos.length === 1 ? chip(repos[0]!) : `${repos.length} repositories`}</span>
      </button>
      {open && (
        <Popover anchor={button} label="Repositories" width="22rem" onClose={() => setOpen(false)} initialFocus={() => null}>
          <Stack gap="xs" align="stretch">
            {(listed.length > 0 || own.length > 0) && (
              <div className="max-h-60 overflow-y-auto">
                <FormGroup>
                  {listed.map((one) => (
                    <FormRow
                      key={one.url}
                      kind="check"
                      marker={false}
                      label={<>{repoName(one.url)}{refused(one.url)}</>}
                      checked={held.has(keyOf(one.url))}
                      {...(held.has(keyOf(one.url)) && { end: branch(one.url) })}
                      onChange={() => onChange(held.has(keyOf(one.url)) ? repos.filter((each) => keyOf(each.url) !== keyOf(one.url)) : [...repos, { url: one.url, ...(one.sparsePaths !== undefined && { folders: one.sparsePaths }) }])}
                    />
                  ))}
                  {own.map((one) => (
                    <FormRow key={one.url} kind="check" marker={false} label={<>{repoName(one.url)}{refused(one.url)}</>} checked end={branch(one.url)} onChange={() => onChange(repos.filter((each) => each !== one))} />
                  ))}
                </FormGroup>
              </div>
            )}
            <div
              className="flex items-center gap-2"
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                event.stopPropagation();
                add();
              }}
            >
              <div className="min-w-0 flex-1">
                <Input verbatim label="Repository address" placeholder="Another address…" value={typed} onChange={setTyped} />
              </div>
              <Button size="sm" disabled={address === "" || bad !== null} onClick={add}>Add</Button>
            </div>
            {bad !== null && <Text role="small" tone="danger" as="p">{bad}</Text>}
          </Stack>
        </Popover>
      )}
    </>
  );
}
