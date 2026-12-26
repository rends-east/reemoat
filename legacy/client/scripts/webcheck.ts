#!/usr/bin/env node
import { finish } from "./webcheck.env.js";
import { closeWss } from "./webcheck.ws.js";

/**
 * The web client's regression driver; this list is the running order: closeWss lands between two sections, and one rewrites window.location before router.ts first evaluates.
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
await import("./webcheck.connection-pill.js");
await import("./webcheck.reach.js");
await import("./webcheck.elicitation-and-links.js");
await import("./webcheck.accounts-and-credentials.js");
await import("./webcheck.devices.js");
await import("./webcheck.native-bridge.js");
await import("./webcheck.agent-card.js");
await import("./webcheck.agent-install.js");
await import("./webcheck.settings-routing.js");
await import("./webcheck.shell-and-enrollment.js");
await import("./webcheck.gate-and-server-settings.js");
await import("./webcheck.accounts-on-this-computer.js");
await import("./webcheck.legal-and-consent.js");
await import("./webcheck.machine-limit-and-probe.js");
await import("./webcheck.navigation.js");
await import("./webcheck.board.js");
await import("./webcheck.board-editor.js");
await import("./webcheck.board-agent.js");
await import("./webcheck.task-feed.js");
await import("./webcheck.team.js");
await import("./webcheck.team-commands.js");
await import("./webcheck.team-account.js");
await import("./webcheck.team-apps.js");
await import("./webcheck.team-machine.js");
await import("./webcheck.team-connections.js");
closeWss();
await import("./webcheck.plugin-protocol.js");
await import("./webcheck.plugin-consent.js");
await import("./webcheck.plugin-install-and-market.js");
await import("./webcheck.plugin-reach-and-mirror.js");
await import("./webcheck.panes-and-builder-exit.js");
await import("./webcheck.sheets.js");
await import("./webcheck.strip-chosen-tile.js");
await import("./webcheck.strip-order-and-hidden.js");
await import("./webcheck.refusing-controls.js");
await import("./webcheck.harness-and-systems.js");
await import("./webcheck.model-list.js");
await import("./webcheck.local-route.js");
await import("./webcheck.e2ee.js");
await import("./webcheck.device-trust.js");
await import("./webcheck.visibility.js");
await import("./webcheck.approvals.js");
await import("./webcheck.typography.js");
await import("./webcheck.kit.js");
await import("./webcheck.theme.js");
await import("./webcheck.remembered.js");
// Last: it drives the one store through hundreds of listings, and sections above read what a store that never listed says.
await import("./webcheck.bad-network.js");

finish();
