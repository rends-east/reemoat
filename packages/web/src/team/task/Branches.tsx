import { Copy, GitBranch } from "lucide-react";
import { IconButton, Inline, Stack, Text } from "@reemoat/ui";
import type { ComponentType, ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { copy } from "../parts";
import type { Run } from "../types";

/** What a run left in branches and folders; `box` is what each part stands in. */
export function Branches({ run, box: Box }: { run: Run; box: ComponentType<{ children: ReactNode }> }): ReactNode {
  const { handover, repositories } = run;
  return (
    <>
      {handover != null && (handover.branch !== null || handover.leftovers !== null || handover.kept !== null) && (
        <Box>
          <Handover handover={handover} />
        </Box>
      )}
      {!!repositories?.length && (
        <Box>
          <Repositories all={repositories} />
        </Box>
      )}
    </>
  );
}

/** Each repository a run left in its folder: its branch, what is on it and what has not gone out. */
function Repositories({ all }: { all: NonNullable<Run["repositories"]> }): ReactNode {
  return (
    <Stack gap="xs">
      {all.map((one) => {
        const name = one.repository.split("/").slice(1).join("/") || one.repository;
        const { branch, commits } = one;
        const quiet = [commits > 0 && !one.pushed ? "not pushed" : "", one.uncommitted ? "uncommitted changes" : ""].filter(Boolean).join(" · ");
        return (
          <div key={one.repository}>
          <Inline gap="xs" wrap align="center">
            <Icon as={GitBranch} size={13} />
            <span className="min-w-0 wrap-anywhere" title={one.repository}>{name}</span>
            <span className="min-w-0 wrap-anywhere">
              {branch !== null && <code>{branch}</code>}
              <Text tone="muted">{`${branch === null ? "" : " · "}${commits} ${commits === 1 ? "commit" : "commits"}`}</Text>
            </span>
            {branch !== null && <IconButton icon={Copy} label={`Copy branch name of ${name}`} onClick={() => copy(branch, "Branch name")} />}
          </Inline>
          {quiet !== "" && <Text tone="faint" role="caption" as="p">{quiet}</Text>}
          </div>
        );
      })}
    </Stack>
  );
}

/** Where the work of a run in a copy went. */
function Handover({ handover }: { handover: NonNullable<Run["handover"]> }): ReactNode {
  const { branch, commits, leftovers, kept } = handover;
  return (
    <>
      {branch !== null && (
        <Inline gap="xs" wrap align="center">
          <Icon as={GitBranch} size={13} />
          <code className="min-w-0 wrap-anywhere">{branch}</code>
          <IconButton icon={Copy} label="Copy branch name" onClick={() => copy(branch, "Branch name")} />
          <Text role="small" tone="muted">
            {commits} {commits === 1 ? "commit" : "commits"}
          </Text>
        </Inline>
      )}
      {leftovers !== null && (
        <Text role="small" tone="muted" as="p" wrap>
          Uncommitted files are saved as <code>{leftovers}</code>
        </Text>
      )}
      {kept !== null && (
        <Text role="small" tone="muted" as="p" wrap>
          The copy could not be handed over and is kept at <code>{kept}</code>
        </Text>
      )}
    </>
  );
}
