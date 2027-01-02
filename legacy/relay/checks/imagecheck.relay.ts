// Left scripts/imagecheck.ts with the relay. Verbatim from 0c55b25, not run; docker, runOnce, check, ok and get are imagecheck's.

// deploy.sh recreates the control plane by comparing cp_image_fingerprint, so a cached rebuild must compare equal; the format is read from lib.sh.
{
  const libSource = readFileSync(join(root, "deploy/lib.sh"), "utf8");
  const format = /--format '(\{\{json \.RootFS\}\}[^']*)'/.exec(libSource)?.[1];
  ok("lib.sh still builds the fingerprint out of a --format string", format !== undefined, String(format));

  if (format !== undefined) {
    const fingerprint = (): string => docker(["image", "inspect", "--format", format, IMAGE]).trim();
    const before = fingerprint();
    execFileSync("docker", ["build", "--load", "-f", "deploy/docker/Dockerfile", "-t", IMAGE, "."], {
      cwd: root,
      stdio: ["ignore", "ignore", "pipe"],
    });
    const after = fingerprint();
    ok("a fully-cached rebuild leaves the image compared equal", before === after, `${before.length} vs ${after.length} chars`);
    ok("and the fingerprint is not empty, so the comparison means something", before.length > 0, `${before.length} chars`);
  }
}

const bind = docker(["run", "--rm", "--entrypoint", "sh", IMAGE, "-c", "printf '%s %s' \"$REEMOAT_CP_HOST\" \"$REEMOAT_CP_RELAY_HOST\""]).trim();
check("both listeners bind wide inside the container", bind, "0.0.0.0 0.0.0.0");

const noRelay = runOnce({});
check("exits 2 with no REEMOAT_CP_RELAY_URL", noRelay.code, 2);
ok("and says which variable", noRelay.out.includes("REEMOAT_CP_RELAY_URL is required"), noRelay.out.slice(0, 200));

const samePort = runOnce({
  REEMOAT_CP_RELAY_URL: "http://relay.example",
  REEMOAT_CP_PORT: "7888",
  REEMOAT_CP_RELAY_PORT: "7888",
});
check("exits 2 when the API and relay ports are equal", samePort.code, 2);

// Under external mode equal port numbers are the ordinary case, so this run must get past the port check to a later refusal.
const externalSamePort = runOnce({
  REEMOAT_CP_RELAY_URL: "http://relay.example",
  REEMOAT_CP_RELAY_MODE: "external",
  REEMOAT_CP_PORT: "7888",
  REEMOAT_CP_RELAY_PORT: "7888",
  REEMOAT_CP_BOOTSTRAP_ADMIN_PASSWORD: "short",
});
ok(
  "but equal ports are fine when another container holds the relay",
  !externalSamePort.out.includes("must differ from REEMOAT_CP_PORT"),
  externalSamePort.out.slice(0, 300),
);

const badMode = runOnce({ REEMOAT_CP_RELAY_URL: "http://relay.example", REEMOAT_CP_RELAY_MODE: "off" });
check("exits 2 on a relay mode that is neither", badMode.code, 2);
ok(
  "and names both, because 'off' is the one somebody will try",
  badMode.out.includes("embedded") && badMode.out.includes("external"),
  badMode.out.slice(0, 300),
);

// Two containers from one image: catches a COPY missing only from the relay's import closure.
{
  cleanup();
  docker(["volume", "create", VOLUME]);
  const env = [
    "-e", `REEMOAT_CP_RELAY_URL=http://127.0.0.1:${RELAY_PORT}`,
    "-e", `REEMOAT_CP_PORT=${PORT}`,
    "-e", `REEMOAT_CP_RELAY_PORT=${RELAY_PORT}`,
    // One declared hop, as the deployed stack sets, so x-forwarded-proto is believed.
    "-e", "REEMOAT_CP_TRUSTED_PROXY_HOPS=1",
  ];
  docker([
    "run", "-d", "--name", `${PROJECT}-cp`,
    "-v", `${VOLUME}:/var/lib/reemoat`,
    ...env,
    "-e", "REEMOAT_CP_RELAY_MODE=external",
    "-p", `127.0.0.1:${PORT}:${PORT}`,
    IMAGE,
  ]);
  // No start ordering on purpose: the relay authorizes from live rows and never asks the API.
  docker([
    "run", "-d", "--name", `${PROJECT}-relay`,
    "-v", `${VOLUME}:/var/lib/reemoat`,
    ...env,
    "-p", `127.0.0.1:${RELAY_PORT}:${RELAY_PORT}`,
    "--entrypoint", "node",
    IMAGE,
    "--enable-source-maps", "--import", "tsx", "src/relay/main.ts",
  ]);

  const apiUp = await waitHealthy();
  ok("the API comes up with the relay in another container", apiUp);

  let relayUp = false;
  for (let i = 0; i < 60 && !relayUp; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${RELAY_PORT}/__relay/health`, { signal: AbortSignal.timeout(5000) });
      relayUp = r.status === 200;
    } catch {
      // Not up yet. The loop is the wait.
    }
    if (!relayUp) await new Promise((r) => setTimeout(r, 1000));
  }
  ok("and the relay runs from the same image, on its own entry point", relayUp, dockerLogs(`${PROJECT}-relay`).slice(-1500));

  // Production serves plain HTTP behind a TLS proxy and bootstrap.sh follows no redirect, so the https default must come from x-forwarded-proto.
  const proxied = await get("/install.sh", { "x-forwarded-proto": "https" });
  check(
    "a declared proxy's x-forwarded-proto reaches the installer's default",
    proxied.body.includes("CONTROL_PLANE_DEFAULT='https://"),
    true,
  );

  if (apiUp && relayUp) {
    const relayLogs = dockerLogs(`${PROJECT}-relay`);
    ok("saying it is a relay rather than a control plane", relayLogs.includes("Reemoat relay listening on"), relayLogs.slice(-500));
    // The relay must never mint a signing key: ensureSigningKey is the API's alone.
    ok("and never printing a signing key of its own", !relayLogs.includes("signing key:"), relayLogs.slice(-500));

    const logs = dockerLogs(`${PROJECT}-cp`);
    ok("while the API says its tunnels are somebody else's", logs.includes("(external —"), logs.slice(-500));

    const key = logs.split("\n").filter((l) => l.includes("API key: "))[0]?.trim().split(/\s+/).pop() ?? "";
    const admin = await get("/v1/admin/relay", { authorization: `Bearer ${key}` });
    check("and the relay view still answers, from the table this time", admin.status, 200);
    const view = JSON.parse(admin.body) as { enabled: boolean; tunnels: unknown[] };
    check("with the relay reported as present and carrying nothing yet", [view.enabled, view.tunnels], [true, []]);
  } else {
    process.stdout.write(dockerLogs(`${PROJECT}-cp`));
  }
}
