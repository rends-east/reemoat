// Moved out of scripts/daemoncheck.peer-messages.ts: a link's own encrypted channel (src/peers/channel.ts, src/e2ee.ts). Not run.
  process.stdout.write("  the channel itself\n");
  const channels = new WebSocketServer({ host: "127.0.0.1", port: 0, path: PEER_CHANNEL_PATH });
  await new Promise<void>((resolve) => channels.once("listening", () => resolve()));
  let onChannel: (ws: import("ws").WebSocket) => void = () => {};
  channels.on("connection", (ws) => onChannel(ws));
  const machineKey = generateStaticKey();
  const deviceKey = generateStaticKey();
  const channelTarget = {
    relayUrl: `http://127.0.0.1:${(channels.address() as { port: number }).port}`,
    machineKey: Buffer.from(machineKey.publicKey).toString("base64url"),
    token: signedClaims({ lnk: "lk_channel", src: "m_other", srcl: "studio", cnf: { jkt: jwkThumbprint(x25519Jwk(deviceKey.publicKey)) } }),
  };
  const ask = () =>
    peerRequest(channelTarget, localStaticKey(deviceKey.secretKey), { method: "POST", path: "/peer/messages", body: { id: "pm_c" } }, 5_000);

  onChannel = (ws) => ws.once("message", () => ws.close());
  const openedAt = Date.now();
  const closed = await ask();
  check(
    "a channel that closes with no answer settles when it closes, not on the timer",
    [closed, Date.now() - openedAt < 2_000],
    [{ ok: false, status: 0, code: "closed" }, true],
  );

  const vacant = createServer();
  await new Promise<void>((resolve) => vacant.listen(0, "127.0.0.1", () => resolve()));
  const vacantPort = (vacant.address() as { port: number }).port;
  await new Promise<void>((resolve) => vacant.close(() => resolve()));
  onChannel = (ws) =>
    serveSecureSession({
      stream: createWebSocketStream(ws),
      staticKey: localStaticKey(machineKey.secretKey),
      verifier,
      local: { host: "127.0.0.1", port: vacantPort },
    });
  const failed = await ask();
  check(
    "a daemon's refusal keeps its own status, so a loopback that did not answer is a 502 and not a refused link",
    failed.ok ? null : [failed.status, failed.code],
    [502, "tunnel_failed"],
  );
  await new Promise<void>((resolve) => channels.close(() => resolve()));

