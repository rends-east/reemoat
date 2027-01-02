# Kept, not run

Everything here is under [AGPL-3.0-only](LICENSE), unlike the rest of the repository.

## The old client and the apps

The last version where everything here worked is the tag `v0.16.0`.

- `client/`: the web app that reached machines through the relay: `src/` as it sat in `packages/web/src`, its `index.html` and `vite.config.ts`,
  and its checks in `scripts/`. A script there under a name `packages/web/scripts` still has is the whole part as it was; the working one keeps less.
  `src/cpRelay.ts` is what was taken out of `cp.ts`.
- `native/`: the desktop and Android shell, `NATIVE.md` (its document), its `checks/nativecheck.ts` and `checks/pins.ts`, the part of `pincheck` about it.
- `rules/`: the notes for whoever changes any of this, the board's two and the agent strip's among them.

Nothing here is installed, typechecked, built or shipped, and `docscheck` fails an import from `legacy/`. The one thing that reads it is
`docscheck`'s symbol search, so that the decision record's citations still resolve.

### Bringing it back

Start from the tag (`git checkout v0.16.0`), where it builds as it is: the files here import modules that have moved on since. To wire it into
today's tree instead:

- `git mv` `client/src/*` into `packages/web/src`, `client/scripts/*` into `packages/web/scripts`, its `index.html` and `vite.config.ts`
  into `packages/web`; the page that is there now is `team.html` with `vite.team.config.ts`.
- `packages/web/package.json`: `dev`, `build` and `preview` name `vite.team.config.ts`.
- Take back from the tag the parts that were split: `socket.ts` (from `e2ee.ts` and `machine.ts`), `reachState.ts` (from `machine.ts`),
  `history.ts` (the gate's share of `router.ts`), `ui/touch.ts` (from `ui/rowDrag.ts`), `MachineTransport` in `daemon.ts`, `Gap` in `ui/tail.ts`.
- `ui/Bubble.tsx` and `ui/Markdown.tsx` draw `@name` as text: the links were `ui/MentionLink.tsx` and `mentionLinks.ts`.
- `cp.ts`: the `dropTrust` and `startTrust` calls, and `cpRelay.ts`.
- `native/` back to `packages/native`, `!packages/native` in `pnpm-workspace.yaml`, the `native*` scripts and the `nativecheck` step in the root
  `package.json` and `.github/workflows/check.yml`, `if: false` off the three app jobs there, `RELEASE_APP_TARGETS: ""` out of
  `.github/workflows/release.yml`, the pins back into `scripts/pincheck.ts`, and the `gen/` skips back into `scripts/docscheck.ts`.

## The relay

Also last working at `v0.16.0`. The team server took its place: daemons dial it (`src/team/link.ts`) and the page reaches a machine through that link.

- `relay/control-plane/`: the relay's process, tunnels, presence and authorizer, and `approvals.ts`. `as-at-0c55b25/` holds the whole
  files parts were cut from (routes, settings, `cpctl` commands, the relay's queries, `.env.example`).
- `relay/daemon/`: the tunnel, the encrypted channel (`e2ee.ts`), the device gate, the channel to another machine, and `as-at-0c55b25/`.
- `relay/protocol/`: Noise, frames, vouches, fingerprints, the initiator, the test vectors.
- `relay/deploy/`: the compose file and its note, `compose.sh`, `run-cp.sh`, `backup.sh`, `RELAYS.md`, and the installer, deploy script and notes as they were.
- `relay/checks/`: the asserts about all of it, and `relay/API.md.as-at-0c55b25`.

### Bringing it back

Start from the tag. To wire it into today's tree instead, these are the places:

- `packages/control-plane/src/main.ts`: the `REEMOAT_CP_RELAY_*` settings, the listener and the tunnel registry.
- `packages/control-plane/src/app.ts`: `relayUrl`, `relayUrls` and `relay` options and every field drawn from them; the CSP's `connect-src`;
  `/v1/admin/relay`, `/v1/admin/fleet`, `/v1/me/approvals`, `PUT /v1/me/keys/current/binding`; `cnf`, `dev` and `vouches` on `/v1/tokens`;
  `relay`, `deviceLock` and `deviceApproval` on `/v1/enroll`; `machinesBehind` counted over machines dialled in; the approval gate on visibility.
- `machines.ts` (`recordDaemonBuild` and the dial headers), `machinekeys.ts` (`pinMachineKey`), `store.ts` (`grantFor`, `machineById`, `linkById`, `activeUser`).
- `scripts/daemon.ts`: the tunnel, the device gate and its default at first start and at enrollment, the key rotation on a 409, the key-set taker
  (`createKeysetTaker` is still in `src/keyset.ts`), `createPeerNetwork`.
- `src/server.ts`: the `/devices` routes, `devicesPending` on `GET /sessions`, `protocol` on `/health`.
- `src/enroll.ts`: `relay`, `deviceLock`, `deviceApproval`. `src/store/sqlite.ts`: the known-device store and `vouches` on peer links.
- `packages/protocol/src/index.ts`: the exports of the moved modules; `@noble/ciphers` and `@noble/curves` stay listed in `package.json`.
- `scripts/client.ts`: the `devices` command. `deploy/`: the modes of `install.sh`, `deploy.sh` and `lib.sh`.

No table or column was dropped and nothing was migrated, so a database from before opens as it is; the settings that lost their meaning are ignored.

## The board on every machine

A daemon kept tasks and a board of its own, and moved a task along it. Last working at `v0.16.0`; the team server keeps the tasks now.

- `board/package/`: `@reemoat/board`, the rules a task moved by.
- `board/daemon/`: `src/board` and `src/tasks`, the stores, routes, tools and the board's agent.
- `board/page/`: the import of a machine's tasks into a workspace.
- `board/checks/`: the asserts about all of it.

Start from the tag to bring it back: the routes in `src/server.ts`, the tools in `src/peers/mcp.ts`, the stores in `src/store/sqlite.ts` and the
wiring in `scripts/daemon.ts` were cut out and are not kept apart. The tables `tasks`, `task_*`, `board_configs` and `agent_strip` are still in a
machine's database, neither read nor dropped.
