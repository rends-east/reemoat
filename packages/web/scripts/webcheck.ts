#!/usr/bin/env node
import { finish } from "./webcheck.env.js";

/**
 * The web client's regression driver; this list is the running order.
 * Sections are siblings, not a directory, because their ../src paths resolve relative to this folder. Run with pnpm webcheck.
 */

await import("./webcheck.stream-and-http.js");
await import("./webcheck.permission-card.js");
await import("./webcheck.composer-and-config-bar.js");
await import("./webcheck.decision-surfaces.js");
await import("./webcheck.command-menu-and-browser.js");
await import("./webcheck.chips-and-tail.js");
await import("./webcheck.tail-subagents-and-runs.js");
await import("./webcheck.command-runs.js");
await import("./webcheck.as-written.js");
await import("./webcheck.peer-messages.js");
await import("./webcheck.nicknames-and-mentions.js");
await import("./webcheck.agent-links.js");
await import("./webcheck.permissions.js");
await import("./webcheck.transcript-refusals-and-composer.js");
await import("./webcheck.interrupted-and-spawn-routes.js");
await import("./webcheck.history-and-cursor.js");
await import("./webcheck.follow-and-wrap.js");
await import("./webcheck.elicitation-and-links.js");
await import("./webcheck.accounts-and-credentials.js");
await import("./webcheck.devices.js");
await import("./webcheck.browser.js");
await import("./webcheck.agent-card.js");
await import("./webcheck.agent-install.js");
await import("./webcheck.settings-routing.js");
await import("./webcheck.shell-and-enrollment.js");
await import("./webcheck.gate-and-server-settings.js");
await import("./webcheck.legal-and-consent.js");
await import("./webcheck.machine-limit-and-probe.js");
await import("./webcheck.navigation.js");
await import("./webcheck.board.js");
await import("./webcheck.kit-more.js");
await import("./webcheck.team.js");
await import("./webcheck.team-commands.js");
await import("./webcheck.team-account.js");
await import("./webcheck.team-settings.js");
await import("./webcheck.team-apps.js");
await import("./webcheck.team-machine.js");
await import("./webcheck.team-machines.js");
await import("./webcheck.team-people.js");
await import("./webcheck.team-connections.js");
await import("./webcheck.team-fixes.js");
await import("./webcheck.team-lists2.js");
await import("./webcheck.team-lists.js");
await import("./webcheck.team-launches.js");
await import("./webcheck.team-more.js");
await import("./webcheck.team-folders.js");
await import("./webcheck.team-plans.js");
await import("./webcheck.team-shell.js");
await import("./webcheck.team-look.js");
await import("./webcheck.team-display.js");
await import("./webcheck.team-cardmenu.js");
await import("./webcheck.team-board.js");
await import("./webcheck.team-agentpage.js");
await import("./webcheck.team-newtask.js");
await import("./webcheck.team-task.js");
await import("./webcheck.team-pages.js");
await import("./webcheck.team-rest.js");
await import("./webcheck.plugin-protocol.js");
await import("./webcheck.plugin-consent.js");
await import("./webcheck.plugin-reach-and-mirror.js");
await import("./webcheck.sheets.js");
await import("./webcheck.strip-chosen-tile.js");
await import("./webcheck.strip-order-and-hidden.js");
await import("./webcheck.refusing-controls.js");
await import("./webcheck.harness-and-systems.js");
await import("./webcheck.typography.js");
await import("./webcheck.kit.js");
await import("./webcheck.theme.js");
await import("./webcheck.ui.js");
await import("./webcheck.ui-space.js");
await import("./webcheck.ui-controls.js");
await import("./webcheck.ui-colours.js");
await import("./webcheck.finish.js");

finish();
