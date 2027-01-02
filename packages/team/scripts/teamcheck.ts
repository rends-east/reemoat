#!/usr/bin/env node
import { partsOf } from "../../../scripts/parts.js";
import { sweepTmp } from "../../../scripts/tmp.js";
import { about } from "./teamcheck.about.js";
import { access } from "./teamcheck.access.js";
import { agents } from "./teamcheck.agents.js";
import { asks } from "./teamcheck.asks.js";
import { apps } from "./teamcheck.apps.js";
import { awaits } from "./teamcheck.awaits.js";
import { auto } from "./teamcheck.auto.js";
import { chatmore } from "./teamcheck.chatmore.js";
import { chats } from "./teamcheck.chats.js";
import { builder } from "./teamcheck.builder.js";
import { checkins } from "./teamcheck.checkins.js";
import { comments } from "./teamcheck.comments.js";
import { dingtalk } from "./teamcheck.dingtalk.js";
import { docs } from "./teamcheck.docs.js";
import { doors } from "./teamcheck.doors.js";
import { edges } from "./teamcheck.edges.js";
import { feed } from "./teamcheck.feed.js";
import { files } from "./teamcheck.files.js";
import { folders } from "./teamcheck.folders.js";
import { front } from "./teamcheck.front.js";
import { launches } from "./teamcheck.launches.js";
import { leaving } from "./teamcheck.leaving.js";
import { gitagent } from "./teamcheck.gitagent.js";
import { projectway } from "./teamcheck.projectway.js";
import { ownsteps } from "./teamcheck.ownsteps.js";
import { places } from "./teamcheck.places.js";
import { gitclock } from "./teamcheck.gitclock.js";
import { gitservers } from "./teamcheck.gitservers.js";
import { git } from "./teamcheck.git.js";
import { inbox } from "./teamcheck.inbox.js";
import { keys } from "./teamcheck.keys.js";
import { lark } from "./teamcheck.lark.js";
import { live } from "./teamcheck.live.js";
import { messengers } from "./teamcheck.messengers.js";
import { narrow } from "./teamcheck.narrow.js";
import { opened } from "./teamcheck.opened.js";
import { outside } from "./teamcheck.outside.js";
import { peers } from "./teamcheck.peers.js";
import { plans } from "./teamcheck.plans.js";
import { people } from "./teamcheck.people.js";
import { prices } from "./teamcheck.prices.js";
import { processes } from "./teamcheck.processes.js";
import { projects } from "./teamcheck.projects.js";
import { questions } from "./teamcheck.questions.js";
import { queue } from "./teamcheck.queue.js";
import { retries } from "./teamcheck.retries.js";
import { servers } from "./teamcheck.servers.js";
import { slack } from "./teamcheck.slack.js";
import { usage } from "./teamcheck.usage.js";
import { several } from "./teamcheck.several.js";
import { shelves } from "./teamcheck.shelves.js";
import { settings } from "./teamcheck.settings.js";
import { skills } from "./teamcheck.skills.js";
import { squadmove } from "./teamcheck.squadmove.js";
import { squads } from "./teamcheck.squads.js";
import { statuses } from "./teamcheck.statuses.js";
import { ties } from "./teamcheck.ties.js";
import { views } from "./teamcheck.views.js";
import { wakes } from "./teamcheck.wakes.js";
import { wecom } from "./teamcheck.wecom.js";
import { steady } from "./teamcheck.steady.js";
import { words } from "./teamcheck.words.js";
import { work } from "./teamcheck.work.js";
import { failed, world, type World } from "./teamcheck.world.js";

const PARTS: Record<string, (w: World) => Promise<void>> = { access, shelves, keys, queue, edges, feed, work, live, people, folders, comments, questions, retries, files, ties, several, awaits, inbox, projects, projectway, ownsteps, places, builder, chats, front, docs, views, auto, wakes, agents, squads, squadmove, skills, git, servers, usage, gitservers, gitclock, gitagent, messengers, slack, lark, statuses, dingtalk, wecom, processes, checkins, apps, peers, outside, opened, narrow, prices, leaving, launches, asks, chatmore, plans, about, settings, words, doors, steady };

const SLOW = { wecom: 50, opened: 35, narrow: 12, messengers: 49, lark: 23, slack: 33, dingtalk: 30, steady: 21, work: 18, checkins: 17, auto: 14, folders: 12, wakes: 11, retries: 8, queue: 7, ties: 7, agents: 7, live: 6, words: 6, apps: 6, gitagent: 5, settings: 5 };

const wanted = partsOf(Object.keys(PARTS), process.argv.slice(2), SLOW);

const w = await world();
let broke = false;
try {
  for (const [name, part] of Object.entries(PARTS)) {
    if (!wanted.includes(name)) continue;
    process.stdout.write(`\n${name}\n`);
    try {
      await part(w);
    } catch (error) {
      broke = true;
      process.stdout.write(`  FAIL  ${name} threw: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
    }
  }
} finally {
  await w.close();
  sweepTmp();
}
process.stdout.write(failed() === 0 && !broke ? "\nteamcheck: all passed\n" : `\nteamcheck: ${failed()} failed${broke ? ", and a part threw" : ""}\n`);
process.exit(failed() === 0 && !broke ? 0 : 1);
