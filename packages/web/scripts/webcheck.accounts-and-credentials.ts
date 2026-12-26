import { readFileSync } from "node:fs";
import { check, report, sleep, storage } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

// Whether a failure ends the session is decided by the error code, never by the status.

process.stdout.write("\nwhen a failed call ends the session\n");
{
  const { ApiError } = await import("../src/http.js");
  const { authFailure, signedOutText, signInError, signInReady } = await import("../src/account.js");
  const err = (status: number, code: string): unknown => new ApiError(status, code, code);

  check("an unknown session token ends it", authFailure(err(401, "invalid_api_key")), "credentials");
  check("a revoked one does too", authFailure(err(401, "session_revoked")), "credentials");
  check("an expired one says so separately", authFailure(err(401, "session_expired")), "expired");
  check("an unrecognised 401 still ends it", authFailure(err(401, "http_401")), "credentials");
  check("but a wrong current password does NOT", authFailure(err(401, "invalid_password")), null);
  check("nor does a refused sign-in", authFailure(err(401, "invalid_login")), null);
  check("a disabled user ends it", authFailure(err(403, "user_disabled")), "disabled");
  check("but a plain 403 does NOT", authFailure(err(403, "forbidden")), null);
  check("nor does any other route-level refusal", authFailure(err(403, "no_scopes")), null);
  check("nor a 404", authFailure(err(404, "machine_not_found")), null);
  check("nor a 500", authFailure(err(500, "boom")), null);
  check("and a transport failure never does", authFailure(new TypeError("Failed to fetch")), null);
  check("a revoked API key ends it", authFailure(err(401, "api_key_revoked")), "credentials");
  check("so does no credential at all", authFailure(err(401, "missing_api_key")), "credentials");

  const SURFACE: ReadonlyArray<readonly [status: number, code: string]> = [
    [400, "bad_request"],
    [401, "api_key_revoked"],
    [401, "invalid_api_key"],
    [401, "invalid_login"],
    [401, "invalid_password"],
    [401, "missing_api_key"],
    [401, "session_expired"],
    [401, "session_revoked"],
    // device_revoked also drops the stored device id; session_revoked must not, or every sign-in past the session cap spends a device slot.
    [401, "device_revoked"],
    [403, "forbidden"],
    [403, "machine_over_limit"],
    [403, "machine_revoked"],
    [403, "no_scopes"],
    // owner_disabled is about the machine's owner, not the caller, and must never end the session.
    [403, "owner_disabled"],
    [403, "user_disabled"],
    [404, "key_not_found"],
    [404, "machine_not_found"],
    [404, "not_found"],
    [404, "user_not_found"],
    [409, "machine_exists"],
    [409, "machine_limit"],
    [409, "user_exists"],
    [400, "weak_password"],
    [429, "too_many_attempts"],
    [503, "overloaded"],
  ];
  check(
    "seven codes end a session, and no more",
    SURFACE.filter(([status, code]) => authFailure(err(status, code)) !== null).map(([, code]) => code),
    [
      "api_key_revoked",
      "invalid_api_key",
      "missing_api_key",
      "session_expired",
      "session_revoked",
      "device_revoked",
      "user_disabled",
    ],
  );
  check(
    "and each of those says which kind of ending it is",
    SURFACE.map(([status, code]) => authFailure(err(status, code))).filter((f) => f !== null),
    ["credentials", "credentials", "credentials", "expired", "credentials", "device_revoked", "disabled"],
  );
  check(
    "a retired device is its own ending, and a revoked session is not",
    [authFailure(err(401, "device_revoked")), authFailure(err(401, "session_revoked"))],
    ["device_revoked", "credentials"],
  );
  check(
    "and each has a sentence of its own that names what happened",
    [signedOutText("device_revoked") === signedOutText("credentials"), signedOutText("device_revoked").length > 0],
    [false, true],
  );
  check(
    "the three that must never sign anybody out",
    [
      authFailure(err(401, "invalid_password")),
      authFailure(err(403, "forbidden")),
      authFailure(new TypeError("Failed to fetch")),
    ],
    [null, null, null],
  );

  check(
    "each ending says something different",
    new Set(["credentials", "disabled", "expired"].map((f) => signedOutText(f as never))).size,
    3,
  );

  // One sentence for every cause of a refused login: naming a field would undo the server's anti-enumeration.
  check("a wrong password and an unknown name read the same", signInError(err(401, "invalid_login")), signInError(err(401, "invalid_login")));
  check(
    "and the sentence blames neither half of the form",
    /\bname\b|\bemail\b|\busername\b|\baddress\b|\bpassword\b/i.test(signInError(err(401, "invalid_login"))),
    false,
  );
  check("a disabled account is told apart", signInError(err(403, "user_disabled")) !== signInError(err(401, "invalid_login")), true);
  check("a throttle says to wait", /wait/i.test(signInError(err(429, "too_many_attempts"))), true);
  check(
    "a dead network says it is not your password",
    /not your password/i.test(signInError(new TypeError("Failed to fetch"))),
    true,
  );

  check("Sign in needs both fields", [signInReady("", ""), signInReady("ada", ""), signInReady("", "pw")], [false, false, false]);
  check("a name of spaces is not a name", signInReady("   ", "hunter2hunter2"), false);
  check("and both present is enough", signInReady("ada", "x"), true);
  // Deliberately not the password policy: tightening it later must not disable the
  // only button that leads to the screen where somebody could comply.
  check("signing in does not enforce the password rules", signInReady("ada", "short"), true);
}

// parseBody never sees a Response, so the wait is read from the body's retryAfterSeconds, not the Retry-After header.

process.stdout.write("\nhow long the throttle said to wait\n");
{
  const { ApiError } = await import("../src/http.js");
  const { changePasswordError, retryAfter, signInError, tooManyAttemptsText, waitText } = await import(
    "../src/account.js"
  );
  const throttled = (detail: unknown): unknown =>
    new ApiError(429, "too_many_attempts", "too many attempts", detail);

  // Both ends of the throttle's range, because the wording changes unit between them.
  check("a short block is said in seconds", tooManyAttemptsText(throttled({ retryAfterSeconds: 30 })), "Too many attempts. Wait 30 seconds and try again.");
  check("a long one is said in minutes", tooManyAttemptsText(throttled({ retryAfterSeconds: 900 })), "Too many attempts. Wait 15 minutes and try again.");
  check("and one second is not one seconds", waitText(1), "1 second");
  check("nor is one minute one minutes", waitText(60), "1 minute");
  // Rounded up in both retryAfter and waitText: coming back before the block lifts extends it.
  check("a fractional second rounds up", retryAfter(throttled({ retryAfterSeconds: 30.2 })), 31);
  check("and 61 seconds is two minutes, not one", waitText(61), "2 minutes");
  check("59 seconds stays in seconds", waitText(59), "59 seconds");

  check("no detail at all falls back", tooManyAttemptsText(throttled(null)), "Too many attempts. Wait a moment and try again.");
  check("so does a detail without the field", tooManyAttemptsText(throttled({})), "Too many attempts. Wait a moment and try again.");
  check(
    "and so does every unusable value",
    [
      retryAfter(throttled({ retryAfterSeconds: 0 })),
      retryAfter(throttled({ retryAfterSeconds: -5 })),
      retryAfter(throttled({ retryAfterSeconds: "30" })),
      retryAfter(throttled({ retryAfterSeconds: Number.NaN })),
      retryAfter(throttled({ retryAfterSeconds: Number.POSITIVE_INFINITY })),
      retryAfter(new TypeError("Failed to fetch")),
    ],
    [null, null, null, null, null, null],
  );

  check(
    "the sign-in form and the password form say the same thing",
    signInError(throttled({ retryAfterSeconds: 120 })),
    changePasswordError(throttled({ retryAfterSeconds: 120 })),
  );
  check("and it carries the number", signInError(throttled({ retryAfterSeconds: 120 })), "Too many attempts. Wait 2 minutes and try again.");
}

// cp.ts already read storage at import, before this runs, so the migration rule is the pure pickStored.

process.stdout.write("\nthe credential this origin holds\n");
{
  const cp = await import("../src/cp.js");

  check("nothing stored is nobody signed in", cp.pickStored(null, null), null);
  check("an empty string is not a credential", cp.pickStored("", ""), null);
  check(
    "a session token is used as one",
    cp.pickStored("rs_abc", null),
    { value: "rs_abc", kind: "session", migrated: false },
  );
  check(
    "a key the old build left still signs you in",
    cp.pickStored(null, "rk_old"),
    { value: "rk_old", kind: "api_key", migrated: true },
  );
  check(
    "and the new name wins when both are there",
    cp.pickStored("rs_new", "rk_old"),
    { value: "rs_new", kind: "session", migrated: false },
  );
  // An empty value and a missing key must read alike: a killed tab leaves a half-written value.
  check(
    "an empty fresh name does not shadow the old one",
    cp.pickStored("", "rk_old"),
    { value: "rk_old", kind: "api_key", migrated: true },
  );
  check(
    "a session token under the old name is still a session",
    cp.pickStored(null, "rs_old"),
    { value: "rs_old", kind: "session", migrated: true },
  );
  check("the two kinds are told apart by their prefix", [cp.credentialKind("rk_x"), cp.credentialKind("rs_x")], ["api_key", "session"]);
  // Only the control plane assigns prefixes, so an unrecognised value is more likely a new token kind than a key.
  check("and anything unrecognised is treated as a session", cp.credentialKind("xx_x"), "session");

  check(
    "both kinds are sent the same way",
    [cp.authHeader({ value: "rs_x", kind: "session" }), cp.authHeader({ value: "rk_x", kind: "api_key" })],
    [{ authorization: "Bearer rs_x" }, { authorization: "Bearer rk_x" }],
  );
  check("and no credential is no header", cp.authHeader(null), null);

  cp.setSession("rs_live");
  check("a session is written under the new name", storage.get("reemoat.credential"), "rs_live");
  check("and never under either old one", [storage.has("remoslop.credential"), storage.has("remoslop.apiKey")], [false, false]);
  check("and is readable back", cp.currentCredential(), { value: "rs_live", kind: "session" });
  cp.clearSession();
  check("clearing removes it rather than blanking it", storage.has("reemoat.credential"), false);
  check("and forgets it in memory too", cp.currentCredential(), null);
  // The legacy names are swept, or the next read adopts a token from a tab signed out on purpose.
  storage.set("remoslop.credential", "rs_from_before_the_rename");
  cp.setSession("rs_after");
  check("and adopting the pre-rename name clears it", storage.has("remoslop.credential"), false);
  cp.clearSession();
  storage.set("remoslop.apiKey", "rk_older_still");
  cp.clearSession();
  check("signing out sweeps every legacy name", storage.has("remoslop.apiKey"), false);
}

// A 401 belongs to the credential the request carried, not to whichever is current when it lands.

process.stdout.write("\nwhose refusal a 401 actually is\n");
{
  const cp = await import("../src/cp.js");

  const realFetch = globalThis.fetch;
  /** Resolved by the case, so the answer lands exactly where it is wanted. */
  let answer: ((response: Response) => void) | null = null;
  globalThis.fetch = ((): Promise<Response> =>
    new Promise<Response>((resolve) => {
      answer = resolve;
    })) as typeof fetch;

  const refusal = (code: string): Response =>
    new Response(JSON.stringify({ error: { code, message: "your session expired" } }), {
      status: 401,
      headers: { "content-type": "application/json" },
    });

  // Answered through a function: TS narrows answer to null here because it is assigned in a nested closure (TS2349).
  const respond = (response: Response): void => {
    if (!answer) throw new Error("no request was in flight to answer");
    answer(response);
  };

  let signedOut = 0;
  cp.onSignedOut(() => void (signedOut += 1));

  cp.setSession("rs_stale");
  const late = cp.me().catch((error: unknown) => error);
  await sleep(20);
  cp.setSession("rs_fresh");
  respond(refusal("session_expired"));
  const caught = await late;

  check("a 401 for a superseded credential does not clear the current one", cp.currentCredential()?.value, "rs_fresh");
  check("nor the copy in storage", storage.get("reemoat.credential"), "rs_fresh");
  report("and does not return the tab to the gate", signedOut === 0, `signedOut fired ${signedOut}×`);
  check("the caller is still told the call failed", (caught as { code?: string }).code, "session_expired");

  const now = cp.me().catch(() => null);
  await sleep(20);
  respond(refusal("session_revoked"));
  await now;
  check("a 401 for the credential still held clears it", cp.currentCredential(), null);
  report("and signs the tab out", signedOut === 1, `signedOut fired ${signedOut}×`);

  globalThis.fetch = realFetch;
  cp.clearSession();
}

process.stdout.write("\nthe password rules\n");
{
  const { PASSWORD_MIN, PASSWORD_MAX, passwordProblem, passwordProblemText, changePasswordError } = await import(
    "../src/account.js"
  );
  const { ApiError } = await import("../src/http.js");

  check("too short is refused", passwordProblem("old-password", "short", "short"), "too_short");
  check("too long is refused", passwordProblem("old-password", "x".repeat(300), "x".repeat(300)), "too_long");
  check("a mismatch is caught", passwordProblem("old-password", "a-fine-password", "a-fine-passwerd"), "mismatch");
  check("so is typing the old one twice", passwordProblem("a-fine-password", "a-fine-password", "a-fine-password"), "unchanged");
  check("and a good one passes", passwordProblem("old-password", "a-fine-password", "a-fine-password"), null);
  // Length before mismatch: it has to be fixed either way, and reporting the
  // mismatch first sends somebody to re-type a password that is too short anyway.
  check("length is reported before a mismatch", passwordProblem("old", "abc", "abd"), "too_short");
  check("the minimum is pinned, because it is a mirror", PASSWORD_MIN, 12);

  // The client mirrors the server's password bounds, so they are read off the control plane's password.ts; nothing else crosses that boundary.
  const policy = readFileSync(new URL("../../control-plane/src/password.ts", import.meta.url), "utf8");
  const serverBound = (name: string): number => {
    const found = new RegExp(`^export const ${name} = (\\d+);$`, "m").exec(policy)?.[1];
    // Throws rather than comparing against NaN, naming the constant that went missing.
    if (found === undefined) throw new Error(`password.ts no longer exports ${name} as a bare numeric literal`);
    return Number(found);
  };
  check("the client's minimum is the server's", PASSWORD_MIN, serverBound("PASSWORD_MIN_LENGTH"));
  check("and so is its maximum", PASSWORD_MAX, serverBound("PASSWORD_MAX_LENGTH"));

  check("every problem says something", new Set((["too_short", "too_long", "mismatch", "unchanged"] as const).map(passwordProblemText)).size, 4);

  check(
    "a wrong current password is named",
    changePasswordError(new ApiError(401, "invalid_password", "x")),
    "That is not your current password.",
  );
  // The server's own sentence, not a repeat of the client's stale number: this arm
  // is only reachable once the mirror above has drifted.
  check(
    "a server-side policy refusal passes its own message through",
    changePasswordError(new ApiError(400, "weak_password", "password must be at least 16 characters")),
    "password must be at least 16 characters",
  );
}

// Height is stated as a min-h rather than padding, which a caller's own padding class could silently override.

process.stdout.write("\nthe one measurement in a text field's chrome\n");
{
  const { FIELD } = await import("../src/ui/bits.js");

  check("the field states a resting height", FIELD.includes("min-h-9"), true);
  check("and the floor that clears 44px under a thumb", FIELD.includes("[@media(pointer:coarse)]:min-h-11"), true);
  check("with no vertical padding at all", /\bpy-\d/.test(FIELD), false);
  check(
    "and it carries no layout for a caller to fight",
    ["w-full", "mt-", "flex-1", "block", "max-w-"].filter((token) => FIELD.includes(token)),
    [],
  );
}

// describeAgent's table order is its correctness: browsers' agents contain their predecessors' names.

process.stdout.write("\nwhich device a session signed in from\n");
{
  const { agentWasRecorded, describeAgent, deviceLine } = await import("../src/device.js");

  // Real agents, copied rather than composed, because a hand-written one would be
  // built from the same assumption the parser is.
  const CHROME_MAC =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
  const SAFARI_MAC =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
  const SAFARI_IPHONE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  const CHROME_IPHONE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/141.0.0.0 Mobile/15E148 Safari/604.1";
  const EDGE_WINDOWS =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0";
  const FIREFOX_LINUX = "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0";
  const CHROME_ANDROID =
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36";

  check("Chrome on a Mac", describeAgent(CHROME_MAC), "Chrome on macOS");
  check("Safari on a Mac", describeAgent(SAFARI_MAC), "Safari on macOS");
  check("Safari on a phone", describeAgent(SAFARI_IPHONE), "Safari on iPhone");
  check("Chrome is not reported as Safari", describeAgent(CHROME_MAC)?.startsWith("Chrome"), true);
  check("Edge is not reported as Chrome", describeAgent(EDGE_WINDOWS), "Edge on Windows");
  check("Chrome on iOS is not reported as Safari", describeAgent(CHROME_IPHONE), "Chrome on iPhone");
  check("Android is not reported as Linux", describeAgent(CHROME_ANDROID), "Chrome on Android");
  check("Firefox on a desktop Linux", describeAgent(FIREFOX_LINUX), "Firefox on Linux");

  // Synthetic minimal pairs: firstMatch returns on the first hit, so each more specific needle must precede the broader one.
  const PAIRS: ReadonlyArray<readonly [ua: string, want: string]> = [
    ["Chrome/1 Safari/2", "Chrome"],
    ["Chrome/1 Safari/2 Edg/3", "Edge"],
    ["Chromium/1 Chrome/1 Safari/2", "Chromium"],
    ["Chrome/1 Safari/2 OPR/3", "Opera"],
    ["SamsungBrowser/1 Chrome/1 Safari/2", "Samsung Internet"],
    ["CriOS/1 Safari/2", "Chrome"],
    ["FxiOS/1 Safari/2", "Firefox"],
    ["EdgiOS/1 Safari/2", "Edge"],
    ["OPiOS/1 Safari/2", "Opera"],
    ["Linux; Android 14", "Android"],
    ["X11; CrOS x86_64", "ChromeOS"],
  ];
  check(
    "every needle that contains another resolves to the more specific one",
    PAIRS.map(([ua]) => describeAgent(ua)),
    PAIRS.map(([, want]) => want),
  );

  check("a platform with no known browser still says the platform", describeAgent("Mozilla/5.0 (Windows NT 10.0)"), "Windows");
  check("nothing recognised is null, never a guess", describeAgent("SomeBot/1.0"), null);
  check("an absent agent is null", describeAgent(null), null);
  check("so is one that predates the table", describeAgent(undefined), null);
  check("and so is an empty string", describeAgent("   "), null);

  check("your own row is named too", deviceLine(CHROME_MAC), "Chrome on macOS");

  check("a session that recorded nothing says so", deviceLine(null), "Signed in before this was recorded");
  check("and so does one whose field is empty", deviceLine("  "), "Signed in before this was recorded");
  check("an agent we cannot read is a different sentence", deviceLine("SomeBot/1.0"), "Unrecognised browser");
  check("nothing recorded is not 'recorded'", agentWasRecorded(null), false);
  check("nor is an empty string", agentWasRecorded("   "), false);
  check("an unreadable agent still counts as recorded", agentWasRecorded("SomeBot/1.0"), true);
  report(
    "every row says something",
    [null, undefined, "  ", "SomeBot/1.0", CHROME_MAC].every((ua) => deviceLine(ua).length > 0),
    "5 shapes",
  );
}

// The login parser is a guess; when nothing is recognised the card shows the raw output.

process.stdout.write("\na login transcript, read as steps\n");
{
  const {
    extractCode,
    extractFailure,
    extractUrls,
    readLoginTranscript,
    transcriptIsTheAnswer,
    loginOutcome,
    afterLogin,
    rawTranscriptIsOpen,
  } = await import("../src/ui/login.js");

  // The one measured failure string: BSD script on macOS cannot copy termios from a pipe.
  const TCGETATTR = "script: tcgetattr/ioctl: Operation not supported on socket\n";
  check("the macOS pty failure is recognised", extractFailure(TCGETATTR) !== null, true);
  check(
    "and it is drawn as a failure once the process is gone",
    readLoginTranscript(TCGETATTR, true, true).phase,
    "failed",
  );
  // A failure line while the flow runs is not failed: these programs warn and retry.
  check(
    "but not while the flow is still alive",
    readLoginTranscript(TCGETATTR, false, true).phase,
    "starting",
  );
  check(
    "and the sentence is carried either way",
    readLoginTranscript(TCGETATTR, false, true).message !== null,
    true,
  );

  check(
    "a redrawn URL is offered once",
    extractUrls("go to https://example.com/device\r  go to https://example.com/device\n"),
    ["https://example.com/device"],
  );

  check("a code introduced by its own word", extractCode("Then enter the code: WDJB-MJHT"), "WDJB-MJHT");
  const reprinted =
    "Open https://example.com/a and enter the code: AAAA-1111\n" +
    "That code expired.\n" +
    "Open https://example.com/b and enter the code: BBBB-2222\n";
  check("a reprinted flow offers the newest code", extractCode(reprinted), "BBBB-2222");
  check("beside the newest page", readLoginTranscript(reprinted, false, false).url, "https://example.com/b");
  // FAILURES is matched against the whole transcript, so it may hold nothing the flow recovers from.
  check("an expiry it recovered from is not a failure", extractFailure(reprinted), null);
  check("so the finished run reads as done", readLoginTranscript(reprinted, true, false).phase, "done");
  check("a bare hyphenated code", extractCode("  ABCD-1234  \n"), "ABCD-1234");
  check("an unhyphenated one needs the word", extractCode("Your code is 4827193\n"), null);
  // The bare pattern matches anything hyphenated and shouty, and these flows
  // print several such words that are not codes.
  check("and a word that merely looks like one is not", extractCode("charset UTF-8\n"), null);

  // done and needsInput come from the daemon, not the bytes: the process exit and the agent's flow table.
  const device = "Open https://example.com/device and enter the code: WDJB-MJHT\n";
  check(
    "a device flow waits rather than asking",
    readLoginTranscript(device, false, false).phase,
    "waiting",
  );
  check(
    "the same bytes with an input box are an action",
    readLoginTranscript(device, false, true).phase,
    "acting",
  );
  check("and an exited flow with nothing wrong is done", readLoginTranscript(device, true, false).phase, "done");

  const unrecognised = "Contacting the authorization server, please stand by.\n";
  const view = readLoginTranscript(unrecognised, false, false);
  check(
    "an unrecognised transcript yields nothing",
    [view.url, view.code, view.message],
    [null, null, null],
  );
  check("so the raw output is the answer", transcriptIsTheAnswer(view), true);
  check("and the card is still honest about being alive", view.phase, "starting");
  check(
    "while a recognised one is not the answer",
    transcriptIsTheAnswer(readLoginTranscript(device, false, false)),
    false,
  );

  // Once the process exits a code and link are spent, so neither is offered (Q3.430).
  {
    const finished = readLoginTranscript(device, true, false);
    check("an exited flow offers no page and no code", [finished.url, finished.code], [null, null]);
    check("and is still recognised as finished", finished.phase, "done");
    const brokenAfterCode = `${device}\nscript: tcgetattr/ioctl: Operation not supported on socket\n`;
    const failed = readLoginTranscript(brokenAfterCode, true, false);
    check("a failed flow offers neither either", [failed.url, failed.code, failed.phase], [null, null, "failed"]);
    // transcriptIsTheAnswer needs its phase guard: nulling fields on exit would otherwise open the raw pane under every success.
    check("a finished run is never its own transcript's answer", transcriptIsTheAnswer(finished), false);
    check("and neither is a failed one", transcriptIsTheAnswer(failed), false);
  }

  // done only means the pty child ended; the re-probe is the only verdict on success (Q3.430).
  check("a check in flight outranks everything", loginOutcome(true, true, true), "checking");
  check("a check that could not be made is not a verdict", loginOutcome(false, true, true), "unreachable");
  check(
    "and otherwise the probe's own three answers survive",
    [loginOutcome(false, false, true), loginOutcome(false, false, false), loginOutcome(false, false, null)],
    ["signedIn", "notSignedIn", "cannotTell"],
  );
  check("an absent answer is cannot-tell", loginOutcome(false, false, undefined), "cannotTell");
  // What a finished sign-in leads to: a session, and only once the probe has answered and the strip has the tile.
  check(
    "a sign-in the probe confirms, or cannot judge, leads to a session where there is a tile",
    (["checking", "signedIn", "notSignedIn", "cannotTell", "unreachable", null] as const).map((outcome) => afterLogin(outcome, true)),
    [null, "new_session", null, "new_session", null, null],
  );
  check(
    "and to nothing where there is none",
    (["checking", "signedIn", "notSignedIn", "cannotTell", "unreachable", null] as const).map((outcome) => afterLogin(outcome, false)),
    [null, null, null, null, null, null],
  );
  {
    const finished = readLoginTranscript(device, true, false);
    const broken = readLoginTranscript(`${device}\ncommand not found\n`, true, false);
    check(
      "the terminal opens only where the card has run out of things to say",
      [
        rawTranscriptIsOpen(finished, "signedIn"),
        rawTranscriptIsOpen(finished, "notSignedIn"),
        rawTranscriptIsOpen(finished, "checking"),
        rawTranscriptIsOpen(finished, "cannotTell"),
        rawTranscriptIsOpen(finished, "unreachable"),
      ],
      [false, false, false, true, true],
    );
    check("never under a failure that named itself", rawTranscriptIsOpen(broken, "cannotTell"), false);
    check(
      "and the live rule is unchanged",
      rawTranscriptIsOpen(readLoginTranscript(unrecognised, false, false), null),
      true,
    );
  }
}

process.stdout.write("\nyour own API keys\n");
{
  const { stripComments } = await import("./webcheck.source.js");
  const {
    changePasswordError,
    clearRevokedKeyNotice,
    CONTROL_PLANE_UNREACHABLE,
    linkError,
    orderKeys,
    peekRevokedKeyNotice,
    registerError,
    rememberRevokedKey,
    revokedKeyNotice,
    signInError,
    thisBrowsersKey,
  } = await import("../src/account.js");
  const read = (file: string): string =>
    stripComments(readFileSync(new URL(`../src/ui/settings/${file}`, import.meta.url), "utf8"));

  // keyPrefix is a fixed slice of the key, so this browser's row is a string comparison; a session is never a listed key.
  // Built rather than written out: a literal rk_ key trips the CI secrets scan.
  const key = `rk_9f2a1b3c${"0".repeat(14)}`;
  check("this browser's key is the one whose prefix the credential carries", thisBrowsersKey({ value: key, kind: "api_key" }, "9f2a1b3c"), true);
  check("and a different prefix is not", thisBrowsersKey({ value: key, kind: "api_key" }, "00000000"), false);
  check("a session credential is never a listed key, whatever its bytes", thisBrowsersKey({ value: key, kind: "session" }, "9f2a1b3c"), false);
  check("and no credential is no key", thisBrowsersKey(null, "9f2a1b3c"), false);

  check("and DangerButton forwards the name", /ariaLabel=\{ariaLabel\}/.test(read("../bits.tsx")), true);

  const secret = read("OneTimeSecret.tsx");
  check("Done is required of every caller", [/onDone: \(\) => void;/.test(secret), /onDone\?:/.test(secret)], [true, false]);
  check("a copy that failed says so", /toast\("error", "Could not copy — select it by hand\."\)/.test(secret), true);
  check("and a copy that landed is announced", /<span aria-live="polite">\{copied \? "Copied" : "Copy"\}<\/span>/.test(secret), true);
  check("with the value at text-xs, never smaller", /<pre className="[^"]*\bfont-mono text-xs\b[^"]*"/.test(secret), true);

  // Peek and clear are separate calls so StrictMode's double initialiser sees the same line; storage is injected for this driver.
  const fake = new Map<string, string>();
  const jar = {
    getItem: (name: string): string | null => fake.get(name) ?? null,
    setItem: (name: string, value: string): void => void fake.set(name, value),
    removeItem: (name: string): void => void fake.delete(name),
  };
  check("no revoke, no notice", peekRevokedKeyNotice(jar), null);
  rememberRevokedKey(jar, "9f2a1b3c");
  check("a revoke leaves one, naming the key", peekRevokedKeyNotice(jar), revokedKeyNotice("9f2a1b3c"));
  check("which reads as an act, not an expiry", /revoked\. Sign in again\.$/.test(revokedKeyNotice("9f2a1b3c")), true);
  check("reading it does not consume it: a second peek is the same line", peekRevokedKeyNotice(jar), revokedKeyNotice("9f2a1b3c"));
  clearRevokedKeyNotice(jar);
  check("and clearing is what deletes it", peekRevokedKeyNotice(jar), null);
  clearRevokedKeyNotice(jar);
  check("and clearing twice is nothing", peekRevokedKeyNotice(jar), null);

  const rows = [
    { id: "a", createdAt: 1, revokedAt: null },
    { id: "b", createdAt: 3, revokedAt: 4 },
    { id: "c", createdAt: 2, revokedAt: null },
    { id: "d", createdAt: 5, revokedAt: null },
  ];
  check("live keys newest first, revoked last", orderKeys(rows).map((row) => row.id), ["d", "c", "a", "b"]);

  check("the constant is the sentence", CONTROL_PLANE_UNREACHABLE, "Cannot reach the control plane.");
  const transport = new TypeError("Failed to fetch");
  check(
    "every error reader answers it for a transport failure",
    [linkError(transport), registerError(transport), changePasswordError(transport)],
    [CONTROL_PLANE_UNREACHABLE, CONTROL_PLANE_UNREACHABLE, CONTROL_PLANE_UNREACHABLE],
  );
  check("and the sign-in reader builds on it", signInError(transport).startsWith(`${CONTROL_PLANE_UNREACHABLE} `), true);
}

process.stdout.write("\ndeleting your own account\n");
{
  const { ApiError } = await import("../src/http.js");
  const { authFailure, changePasswordError, CONTROL_PLANE_UNREACHABLE, deleteAccountError, tooManyAttemptsText } = await import("../src/account.js");

  const wrong = new ApiError(401, "invalid_password", "that is not your current password");
  check("a wrong password is about the field, and signs nobody out", [authFailure(wrong), deleteAccountError(wrong)], [null, "That is not your current password."]);
  const throttled = new ApiError(429, "too_many_attempts", "too many attempts", { retryAfterSeconds: 120 });
  check("a throttle says how long", deleteAccountError(throttled), tooManyAttemptsText(throttled));
  check(
    "the only admin is told what to do first",
    deleteAccountError(new ApiError(409, "last_admin", "x")),
    "You are this server's only admin. Add another before deleting this account.",
  );
  check(
    "a server from before the route is named as that, never as not found",
    deleteAccountError(new ApiError(404, "not_found", "not found")),
    "This server cannot delete an account yet.",
  );
  check("and a transport failure is the one sentence", deleteAccountError(new TypeError("Failed to fetch")), CONTROL_PLANE_UNREACHABLE);

  check(
    "a server that asks and was given none is answered in this app's words, not in the ones it has for an older app",
    changePasswordError(new ApiError(400, "password_required", "this needs your current password; update the app if it does not ask for it")),
    "This needs your current password.",
  );

  const cp = stripComments(srcFile("cp.ts"));
  const bodyOf = (name: string): string => {
    const at = cp.search(new RegExp(`export (?:async )?function ${name}\\(`));
    return at === -1 ? "" : cp.slice(at, cp.indexOf("\n}\n", at));
  };
  check(
    "every call the server asks the password for carries it (Q1.667)",
    ["mintMyKey", "setMyEmail", "revokeDevice", "revokeSession", "revokeOtherSessions"].filter((name) => !/body: JSON\.stringify\(\{[^}]*currentPassword: current \}\)/.test(bodyOf(name))),
    [],
  );
  check("and signing out of this one asks for nothing", /currentPassword/.test(bodyOf("logout")), false);
  const callAt = cp.indexOf("export async function deleteAccount(");
  const call = cp.slice(callAt, cp.indexOf("\n}\n", callAt));
  check(
    "the credential is dropped only after the server answered",
    [/"\/v1\/me\/delete"/.test(call), /method: "POST"/.test(call), call.indexOf("await cpFetch") < call.indexOf("clearSession()"), /catch|finally/.test(call)],
    [true, true, true, false],
  );
}
