import type { ReactNode } from "react";
import { Drawn } from "../../ui/Verbatim";
import { RUNS_HERE } from "./model";
import type { Server } from "./types";

function Part({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <section aria-label={label} className="overflow-hidden rounded-md border border-edge">
      <h3 className="border-b border-edge bg-raised px-2 py-1 text-xs">{label}</h3>
      <div className="px-2 py-1">{children}</div>
    </section>
  );
}

const Exact = ({ text }: { text: string }): ReactNode => (
  <code className="sel-root block font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere">
    {text === "" ? <span className="text-muted">(empty)</span> : <Drawn text={text} />}
  </code>
);

const Names = ({ names }: { names: readonly string[] }): ReactNode =>
  names.length === 0 ? (
    <p className="text-xs text-muted">None.</p>
  ) : (
    <ul>
      {names.map((name) => (
        <li key={name}>
          <Exact text={name} />
        </li>
      ))}
    </ul>
  );

/** Everything of a server that is shown to anybody: what runs or is reached, and the names of what is held. */
export function ServerShown({ server }: { server: Server }): ReactNode {
  return (
    <div className="flex flex-col gap-3">
      {server.kind === "command" ? (
        <>
          <p className="text-xs text-muted">{RUNS_HERE}</p>
          <Part label="Command">
            <Exact text={server.command ?? ""} />
          </Part>
          <Part label="Arguments, one by one">
            {(server.args ?? []).length === 0 ? (
              <p className="text-xs text-muted">None.</p>
            ) : (
              <ol className="list-decimal pl-6 marker:text-2xs marker:text-faint">
                {(server.args ?? []).map((arg, at) => (
                  <li key={at}>
                    <Exact text={arg} />
                  </li>
                ))}
              </ol>
            )}
          </Part>
          <Part label="Environment variables, by name">
            <Names names={server.envKeys ?? []} />
          </Part>
        </>
      ) : (
        <>
          <p className="text-xs text-muted">The team server reaches this address for the agent. The machine is not told the address or the headers.</p>
          <Part label="Address">
            {server.url == null ? <p className="text-xs text-danger">The stored address cannot be read. It has to be entered again.</p> : <Exact text={server.url} />}
          </Part>
          <p className="text-xs text-muted">Anything after a ? in the address is not shown.</p>
          <Part label="Headers, by name">
            <Names names={server.headerKeys ?? []} />
          </Part>
        </>
      )}
      <p className="text-xs text-muted">The values of the {server.kind === "command" ? "variables" : "headers"} are kept sealed and are not shown to you or anybody.</p>
    </div>
  );
}
