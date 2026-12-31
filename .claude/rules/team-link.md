---
paths:
  - src/team/link.ts
  - src/peers/server.ts
  - packages/team/src/hub.ts
  - packages/team/src/live.ts
  - packages/team/src/peers.ts
  - packages/protocol/src/team.ts
  - scripts/daemoncheck.team-link.ts
  - scripts/daemoncheck.team-endings.ts
  - src/team/tools.ts
  - src/team/folders/snapshot.ts
  - src/team/places/*.ts
---

## The daemon's link and its peers

**The machine dials, the server never does.** One WebSocket per machine at `TEAM_LINK_PATH`, authenticated by the machine
key. When the server needs the daemon's own HTTP API it sends `stream`, and the daemon dials back a second socket that is
piped to its loopback port.

**`4409` (superseded) is final.** A daemon closed with it does not dial again: two daemons with one key would take the
link from each other for ever and lose the runs of one each time.

**The first message is `hello`**, with `holding` (runs the daemon has), its harnesses and capability flags. The server
settles the runs before it sends `welcome`, and sends nothing but `welcome` until then. A new capability is a flag that is
absent on old daemons, and the claim filters or refuses by it (`machine_outdated`). `recovered` in it is work saved of runs
this machine lost, said until one hello is welcomed; the hello waits a few seconds for it.

**Messages of one machine are handled in one queue, across sockets**, so a replaced link's claim cannot land behind the
new link's hello. A handler that throws closes the socket with 1011 and the daemon sends again.

**An unknown message type is ignored; a malformed one closes with 4400.** This is what lets either side be updated first.

**The server forwards a person's requests without their credential.** `live.ts` strips authorization, cookie, origin and
both peer headers, and puts the machine token the person sent in their place. Keep those on the withheld list.

**A peer request is taken only with the secret of this link.** The daemon makes a new one for each hello and drops it when
the link goes (`ServerPeers.renew`/`down`), and compares in constant time. The server only carries `agents`, `messages`
and `notices` between machines of one owner, with no body kept.

**Kept to this computer closes everything**: no link, no stream, no peer list. Where that setting cannot be read it counts
as closed.

**A machine that changes owner loses its agents' env, args and acceptances** at the next hello.

## Easy to undo by accident

- `snapshot.ts` must set the copied git index's mtime no newer than the original's: git would otherwise miss a changed file and leave it out of the saved work.
- In `team/link.ts` wake on disk room only when it was full before: a claim looks at the disk itself, so waking on every look loops for ever.
- In `src/team/places` ask git about one folder with `--git-dir` or check `--show-toplevel`: a broken `.git` is else answered for by a parent repository.
- In `team/tools.ts` never pass on a parse error of the GitHub answer: the parser's words quote the text, which holds the keys.
- Keep the `readyState` check after the awaits in `welcome` (`hub.ts`): a socket closed meanwhile would be stored as the machine's link and nothing would take it out.
