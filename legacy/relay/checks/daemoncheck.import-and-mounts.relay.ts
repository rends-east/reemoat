// Moved out of scripts/daemoncheck.import-and-mounts.ts: the tunnel dial and what it announced. Not run.
check("and the tunnel protocol it speaks", health.protocol, RELAY_PROTOCOL_VERSION);

// A relay URL with a scheme that cannot be dialled must be reported as a rejection, never thrown out of start.

process.stdout.write("\na relay URL this daemon cannot dial\n");
{
  const dialFrom = async (relayUrl: string): Promise<{ threw: string | null; events: string[] }> => {
    const events: string[] = [];
    let threw: string | null = null;
    let tunnel: RelayTunnel | null = null;
    try {
      tunnel = RelayTunnel.start({
        relayUrl,
        tunnelKey: "tk_daemoncheck",
        // Never reached on any path this section drives, and deliberately a port
        // nothing here is listening on: a refusal must happen before a socket.
        local: { host: "127.0.0.1", port: 1 },
        onEvent: (kind, detail) => void events.push(`${kind} ${detail}`),
      });
    } catch (error) {
      threw = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    }
    await tunnel?.stop();
    return { threw, events };
  };

  const mistyped = await dialFrom("htps://relay.example");
  check("a mistyped scheme does not throw out of start()", mistyped.threw, null);
  check("it is reported as a refusal instead", mistyped.events.map((line) => line.split(" ")[0]), ["rejected"]);
  check("naming the scheme it would not dial", mistyped.events[0]?.includes("htps"), true);
  check("and nothing was ever dialled", mistyped.events.some((line) => line.startsWith("connecting")), false);

  // The control: a refusal that swallowed everything would pass the lines above.
  const unparseable = await dialFrom("not a url at all");
  check("a URL that does not parse is refused the same way", unparseable.events.map((line) => line.split(" ")[0]), ["rejected"]);

  // ws and wss stay allowed: an older enrollment stored the relay URL that way and it must still dial.
  const wsForm = await dialFrom("ws://127.0.0.1:1");
  check("a URL already stored in ws form is dialled rather than refused", wsForm.threw, null);
  check("and it really reached the dial", wsForm.events[0]?.split(" ")[0], "connecting");
  check("keeping the scheme it arrived with", wsForm.events[0]?.includes("ws://127.0.0.1:1"), true);
}

// A daemon with nothing to announce sends no CLI header, so it is indistinguishable from one older than the header.

process.stdout.write("\nwhat the daemon announces about its CLIs\n");
{
  const runtimeWith = (choices: Record<string, AgentCliChoice | null>): { agentCli: (agent: string) => Promise<AgentCliChoice | null> } => ({
    agentCli: async (agent: string) => choices[agent] ?? null,
  });
  const choice = (version: string | null): AgentCliChoice => ({ path: "/usr/local/bin/x", version, source: "path" });

  check(
    "the inventory is read off agentCli, one entry per harness that has a CLI",
    await announcedAgentClis(runtimeWith({ claude: choice("2.1.259"), codex: choice(null), kimi: null, opencode: choice("1.0.0") })),
    { claude: "2.1.259", codex: null, opencode: "1.0.0" },
  );
  check(
    "a version the grammar would refuse is sent as unknown rather than sent and refused whole",
    await announcedAgentClis(runtimeWith({ claude: choice("2.1.259 (Claude Code)") })),
    { claude: null },
  );
  check("a machine with no CLI for any harness announces nothing", await announcedAgentClis(runtimeWith({})), {});
  check("in the order the harnesses ship, which is the order the header carries", Object.keys(await announcedAgentClis(runtimeWith({ opencode: choice("1"), claude: choice("2") }))), ["claude", "opencode"]);

  // A bare ws server stands in for the relay and reads only the upgrade request's headers.
  const heard = async (options: { agentClis?: () => Promise<Record<string, string | null>> }): Promise<Record<string, string | undefined>> => {
    const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await new Promise<void>((resolve) => server.on("listening", resolve));
    const { port } = server.address() as { port: number };
    const headers = new Promise<Record<string, string | undefined>>((resolve) => {
      server.on("connection", (socket, request) => {
        const seen = {
          version: request.headers[DAEMON_VERSION_HEADER],
          clis: request.headers[AGENT_CLIS_HEADER],
        } as Record<string, string | undefined>;
        socket.terminate();
        resolve(seen);
      });
    });
    const tunnel = RelayTunnel.start({ relayUrl: `ws://127.0.0.1:${port}`, tunnelKey: "tk_daemoncheck", local: { host: "127.0.0.1", port: 1 }, ...options });
    const timeout = new Promise<Record<string, string | undefined>>((resolve) => setTimeout(() => resolve({ timeout: "yes" }), 5_000).unref());
    const seen = await Promise.race([headers, timeout]);
    await tunnel.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    return seen;
  };

  const announced = await heard({ agentClis: async () => ({ claude: "2.1.259", codex: null }) });
  check("the daemon's build rides the handshake", announced["version"], DAEMON_VERSION);
  check("and the inventory rides beside it, in the header's compact form", announced["clis"], formatAgentClis({ claude: "2.1.259", codex: null }));
  check("which is what the far end reads back", announced["clis"], "claude=2.1.259;codex=-");

  const empty = await heard({ agentClis: async () => ({}) });
  check("a daemon with no CLI to name sends no header at all, not an empty one", empty["clis"], undefined);
  check("while still saying what build it is", empty["version"], DAEMON_VERSION);

  const unwired = await heard({});
  check("and a tunnel started with nothing to announce sends none either", unwired["clis"], undefined);
}
