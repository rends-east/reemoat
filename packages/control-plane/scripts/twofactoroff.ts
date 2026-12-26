#!/usr/bin/env node
import { existsSync } from "node:fs";
import { emailOf, INVITE_TTL_MS, verifiedOwnerOf } from "../src/emails.js";
import { removeSecondFactor, secondFactorOn } from "../src/factors.js";
import { foldEmail } from "../src/mail/address.js";
import { enqueueMail } from "../src/mail/outbox.js";
import { securityNotice } from "../src/mail/templates.js";
import { mailConfigured } from "../src/settings.js";
import { controlDbPath, openControlStore } from "../src/store.js";

// Run on the server's own host: who reaches the database already holds everything, so nothing is asked.
function main(): number {
  const [wanted, ...more] = process.argv.slice(2);
  if (wanted === undefined || wanted === "" || more.length > 0) {
    console.error("usage: two-factor-off <name or address>");
    return 2;
  }
  const path = controlDbPath(process.env["REEMOAT_CP_DB"]);
  // Opening a path with nothing at it would make an empty database and report the account unknown.
  if (path === null || !existsSync(path)) {
    console.error(`no identity database at ${path ?? "a relative REEMOAT_CP_DB"}; set REEMOAT_CP_DB to the server's own`);
    return 2;
  }
  const store = openControlStore({ path });
  try {
    const { db } = store;
    const userId = db.prepare("SELECT id FROM users WHERE lower(name) = ?").get(wanted.toLowerCase())?.["id"] ?? verifiedOwnerOf(db, foldEmail(wanted));
    if (typeof userId !== "string") {
      console.error(`no account is named ${wanted}, or has confirmed that address`);
      return 1;
    }
    if (!secondFactorOn(db, userId)) {
      process.stdout.write(`${wanted}: two-step sign-in was already off\n`);
      return 0;
    }
    removeSecondFactor(db, userId);
    console.error(`admin host turned off the second factor of ${userId}`);
    const address = emailOf(db, userId);
    if (address !== null && address.verifiedAt !== null && mailConfigured(db).configured) {
      const at = Date.now();
      const letter = securityNotice({ what: "Two-step sign-in was turned off on the server itself", at: new Date(at).toISOString().slice(0, 16).replace("T", " ") });
      enqueueMail(db, { to: address.email, kind: "security_notice", ...letter, notAfter: at + INVITE_TTL_MS }, at);
    }
    process.stdout.write(`${wanted}: two-step sign-in is off\n`);
    return 0;
  } finally {
    store.close();
  }
}

process.exit(main());
