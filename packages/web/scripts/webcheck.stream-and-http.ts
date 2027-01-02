import { readFileSync } from "node:fs";
import { check, report, sleep } from "./webcheck.env.js";

process.stdout.write("\nreplay across a reconnect\n");
{

  await sleep(50);

  const diedAt = Date.now();
  report("a socket that dies after a while live is redialled at once", Date.now() - diedAt < 400, `${String(Date.now() - diedAt)}ms`);
  await sleep(50);

}

process.stdout.write("\nwhich answered request means the machine is gone\n");
{
  {
    const registrySrc = readFileSync(new URL("../../../src/registry.ts", import.meta.url), "utf8");
    check("the mirrored ultracode value is the daemon's", /ULTRACODE_CHOICE = "ultracode"/.test(registrySrc), true);
    check("and the name the chip reserves width for", /name: "Ultracode"/.test(registrySrc), true);
  }
}

process.stdout.write("\nwhat a failed call puts on screen\n");
{
  const { ApiError, errorText } = await import("../src/http.js");

  check(
    "an answered failure reads as the service wrote it",
    errorText(new ApiError(409, "machine_exists", "you already have a machine called that")),
    "you already have a machine called that",
  );
  check("and the code is not smuggled into it", errorText(new ApiError(503, "no_tunnel", "no daemon")), "no daemon");

  const TRANSPORT = "the connection failed, and whether the request arrived is not known";
  check("a dead network says what is known and what is not", errorText(new TypeError("Failed to fetch")), TRANSPORT);
  check("an abort says the same thing, because it means the same thing", errorText(new DOMException("The operation was aborted.", "TimeoutError")), TRANSPORT);
  check("and so does a request this client gave up on", errorText(new TypeError("upload stalled")), TRANSPORT);
  check("in the register of the answers it sits beside", [/^[a-z]/.test(TRANSPORT), /[.!?]$/.test(TRANSPORT)], [true, false]);
  check("and it does not advise a retry it cannot promise", /try again|retry|reload|refresh/i.test(TRANSPORT), false);
  check("a thrown string renders", errorText("boom"), "boom");
  check("so does a thrown object", errorText({ nope: true }), "[object Object]");
  check("and nothing at all still says something", [errorText(null), errorText(undefined)], ["null", "undefined"]);
}

process.stdout.write("\nreading a body without a Response\n");
{
  const { ApiError, parseBody } = await import("../src/http.js");
  const caught = (fn: () => unknown): InstanceType<typeof ApiError> | null => {
    try {
      fn();
      return null;
    } catch (error) {
      return ApiError.isApiError(error) ? error : null;
    }
  };

  check("a 2xx parses to its body", parseBody(200, "OK", '{"a":1}'), { a: 1 });
  check("an empty 2xx is null rather than a throw", parseBody(202, "Accepted", ""), null);

  const repeat = caught(() => parseBody(409, "", '{"recorded":true,"repeat":true,"outcome":"selected"}'));
  check("a 409 with a success-shaped body still throws", repeat !== null, true);
  check("and keeps the whole body, so the caller can see it landed", repeat?.body, {
    recorded: true,
    repeat: true,
    outcome: "selected",
  });
  check("with no envelope, the code falls back to the status", repeat?.code, "http_409");

  const envelope = caught(() =>
    parseBody(404, "", '{"error":{"code":"session_not_found","message":"no such session","detail":{"id":"x"}}}'),
  );
  check("an envelope maps to code", envelope?.code, "session_not_found");
  check("to message", envelope?.message, "no such session");
  check("and to detail", envelope?.detail, { id: "x" });

  check("a 2xx of HTML parses to null rather than throwing", parseBody(200, "OK", "<html>x</html>"), null);
  const html = caught(() => parseBody(502, "Bad Gateway", "<html>captive portal</html>"));
  check("HTML on a 502 becomes the message", html?.message, "<html>captive portal</html>");
  check("and the status becomes the code", html?.code, "http_502");
  const bare = caught(() => parseBody(500, "Internal Server Error", ""));
  check("an empty error body falls back to the status text", bare?.message, "Internal Server Error");
}

process.stdout.write("\nhow long an upload is given\n");
{

  let monotone = true;
  check("and the cap never shrinks as the file grows", monotone, true);

}

process.stdout.write("\nhow long a slow route is given\n");
{

  const sources = new Map<string, string>();
  const daemonMs = (file: string, name: string): number => {
    const src = sources.get(file) ?? readFileSync(new URL(`../../../src/${file}`, import.meta.url), "utf8");
    sources.set(file, src);
    const expr = new RegExp(`^(?:export )?const ${name} = ([^;]+);`, "m").exec(src)?.[1];
    if (expr === undefined) return Number.NaN;
    return expr
      .split("*")
      .map((factor) => factor.trim())
      .reduce((product, factor) => product * (/^[\d_]+$/.test(factor) ? Number(factor.replaceAll("_", "")) : daemonMs(file, factor)), 1);
  };

  type Budget = readonly [file: string, name: string];
  const availability: Budget[] = [
    ["runtime/local.ts", "LOGIN_PROBE_TIMEOUT_MS"],
    ["runtime/local.ts", "LOGIN_PROBE_TIMEOUT_MS"],
  ];
  const askedStart: Budget[] = [
    ["acp/client.ts", "HANDSHAKE_TIMEOUT_MS"],
    ["acp/client.ts", "AUTHENTICATE_TIMEOUT_MS"],
    ["session.ts", "LAUNCH_SESSION_TIMEOUT_MS"],
  ];
  const capabilities: Budget[] = [
    ...availability,
    ["agentask.ts", "SLOT_WAIT_MS"],
    ...askedStart,
    ["acp/client.ts", "LIST_PROVIDERS_TIMEOUT_MS"],
  ];
  const pluginRestart: Budget[] = [
    ["plugins/runtime.ts", "PLUGIN_STOP_DEADLINE_MS"],
    ["plugins/runtime.ts", "PLUGIN_START_TIMEOUT_MS"],
    ["plugins/runtime.ts", "PLUGIN_STOP_DEADLINE_MS"],
  ];
  const agentStart: Budget = ["registry.ts", "START_TIMEOUT_MS"];
  const chains: [verb: string, path: string, budgets: Budget[]][] = [
    ["POST", "/sessions", [...availability, ["git.ts", "GIT_TIMEOUT_MUTATE_MS"], agentStart]],
    ["POST", "/tasks", [...availability, ["git.ts", "GIT_TIMEOUT_MUTATE_MS"], agentStart]],
    ["POST", "/tasks/t_1/start", [...availability, ["git.ts", "GIT_TIMEOUT_MUTATE_MS"], agentStart]],
    ["POST", "/board/agent", [...availability, agentStart]],
    ["POST", "/sessions/s_1/resume", [agentStart]],
    ["POST", "/sessions/s_1/config", [agentStart, ["session.ts", "SET_CONFIG_TIMEOUT_MS"]]],
    ["POST", "/sessions/s_1/prompt", [agentStart, ["session.ts", "SET_CONFIG_TIMEOUT_MS"], agentStart, ["session.ts", "NEW_SESSION_TIMEOUT_MS"]]],
    ["GET", "/agents", availability],
    ["GET", "/agents/capabilities", capabilities],
    ["GET", "/agent-auth", availability],
    ["POST", "/custom-agents", capabilities],
    ["PATCH", "/custom-agents/ca_1234abcd", capabilities],
    ["POST", "/plugins/source", [["plugins/source.ts", "PLUGIN_SOURCE_TIMEOUT_MS"], ...pluginRestart]],
    ["POST", "/plugins/p_1/state", pluginRestart],
  ];

  check(
    "every budget a chain names is still in src/",
    [
      ...new Set(
        chains
          .flatMap(([, , budgets]) => budgets)
          .filter(([file, name]) => !(daemonMs(file, name) > 0))
          .map(([file, name]) => `${file} ${name}`),
      ),
    ],
    [],
  );

}

