#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { describeError } from "../../../src/http.js";
import { startTeam } from "./index.js";

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} is required`);
  return value;
}

try {
  const port = Number(process.env["REEMOAT_TEAM_PORT"] || 7890);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error("REEMOAT_TEAM_PORT must be a port number");
  const hops = Number(process.env["REEMOAT_TEAM_TRUSTED_PROXY_HOPS"] || 0);
  if (!Number.isInteger(hops) || hops < 0 || hops > 8) throw new Error("REEMOAT_TEAM_TRUSTED_PROXY_HOPS must be a number from 0 to 8");
  const creation = process.env["REEMOAT_TEAM_WORKSPACE_CREATION"] || "everyone";
  if (creation !== "everyone" && creation !== "admins") throw new Error("REEMOAT_TEAM_WORKSPACE_CREATION must be everyone or admins");
  const perPerson = Number(process.env["REEMOAT_TEAM_WORKSPACES_PER_PERSON"] || 0);
  if (!Number.isInteger(perPerson) || perPerson < 0) throw new Error("REEMOAT_TEAM_WORKSPACES_PER_PERSON must be a whole number, 0 for no limit");
  const app = (name: string): string | null => process.env[`REEMOAT_TEAM_GITHUB_${name}`] || null;
  const keyFile = app("APP_PRIVATE_KEY_FILE");
  const team = await startTeam({
    databaseUrl: required("REEMOAT_TEAM_DATABASE_URL"),
    identityUrl: required("REEMOAT_TEAM_IDENTITY_URL"),
    identityKey: process.env["REEMOAT_TEAM_IDENTITY_KEY"] || null,
    host: process.env["REEMOAT_TEAM_HOST"] || "127.0.0.1",
    port,
    filesDir: process.env["REEMOAT_TEAM_FILES"] || null,
    pageDir: process.env["REEMOAT_TEAM_PAGE"] || null,
    secretKey: process.env["REEMOAT_TEAM_SECRET_KEY"] || null,
    publicUrl: process.env["REEMOAT_TEAM_PUBLIC_URL"] || null,
    trustedProxyHops: hops,
    workspaceCreation: creation,
    workspacesPerPerson: perPerson,
    githubApiUrl: process.env["REEMOAT_TEAM_GITHUB_API_URL"] || null,
    githubWebUrl: process.env["REEMOAT_TEAM_GITHUB_WEB_URL"] || null,
    githubApp: {
      appId: app("APP_ID"),
      slug: app("APP_SLUG"),
      clientId: app("APP_CLIENT_ID"),
      clientSecret: app("APP_CLIENT_SECRET"),
      privateKey: app("APP_PRIVATE_KEY") ?? (keyFile === null ? null : readFileSync(keyFile, "utf8")),
      webhookSecret: app("WEBHOOK_SECRET"),
    },
    gitAllow: process.env["REEMOAT_TEAM_GIT_ALLOW"] || null,
    waitForDatabaseMs: 60_000,
    onWarning: (message) => process.stderr.write(`team: ${message}\n`),
  });
  process.stdout.write(`team: listening on ${team.url}\n`);
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void team.close().then(() => process.exit(0)));
} catch (error) {
  process.stderr.write(`team: ${describeError(error)}\n`);
  process.exit(1);
}
