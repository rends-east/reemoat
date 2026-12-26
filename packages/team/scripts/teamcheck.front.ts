import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { connect } from "node:net";
import { gzipSync } from "node:zlib";
import { tmp } from "../../../scripts/tmp.js";
import { startTeam, type TeamServer } from "../src/index.js";
import { testDatabase } from "./teamcheck.db.js";
import { check, portOf, until } from "./teamcheck.world.js";

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
}

/** One request written byte for byte: `fetch` would tidy the paths this part is about. */
function raw(port: number, target: string, method = "GET", headers: string[] = [], body = ""): Promise<{ status: number; head: string; body: string }> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1");
    const got: Buffer[] = [];
    socket.on("data", (chunk) => got.push(chunk));
    socket.on("error", reject);
    socket.on("close", () => {
      const all = Buffer.concat(got).toString("latin1");
      const cut = all.indexOf("\r\n\r\n");
      resolve({ status: Number(all.slice(9, 12)), head: all.slice(0, cut).toLowerCase(), body: all.slice(cut + 4) });
    });
    socket.write(`${[`${method} ${target} HTTP/1.1`, "Host: team.example", "Connection: close", ...(body === "" ? [] : [`Content-Length: ${body.length}`]), ...headers].join("\r\n")}\r\n\r\n${body}`);
  });
}

/** The one door: the page, identity behind it, and nothing of identity's that is not a visitor's. */
export async function front(): Promise<void> {
  const seen: Seen[] = [];
  let hung = 0;
  const identity = createServer((request, response) => {
    if (request.url === "/v1/hang") {
      request.on("close", () => (hung += 1));
      response.on("close", () => (hung += 1));
      return;
    }
    const parts: Buffer[] = [];
    request.on("data", (chunk: Buffer) => parts.push(chunk));
    request.on("end", () => {
      seen.push({ method: request.method ?? "", url: request.url ?? "", headers: request.headers, body: Buffer.concat(parts).toString() });
      if (request.url === "/v1/away") return void response.writeHead(302, { location: "https://elsewhere.example/" }).end();
      if (request.url === "/v1/slow") {
        response.writeHead(200, { "content-type": "text/plain" });
        response.write("first");
        return;
      }
      response.writeHead(request.url === "/v1/none" ? 404 : 200, { "content-type": "application/json", "x-own": "identity", "x-frame-options": "SAMEORIGIN", connection: "x-hop", "x-hop": "1" });
      response.end(JSON.stringify({ from: "identity", url: request.url }));
    });
  });
  await new Promise<void>((resolve) => identity.listen(0, "127.0.0.1", resolve));
  const page = tmp("team-page-");
  mkdirSync(`${page}/assets`);
  writeFileSync(`${page}/team.html`, "<!doctype html><title>page</title>");
  writeFileSync(`${page}/favicon.svg`, "<svg/>");
  writeFileSync(`${page}/.secret`, "HIDDEN");
  writeFileSync(`${page}/assets/a-1234.js`, "let a = 1;");
  writeFileSync(`${page}/assets/a-1234.js.gz`, gzipSync("let a = 1;"));
  writeFileSync(`${page}/assets/a-1234.js.map`, "HIDDEN");
  writeFileSync(`${page}-beside.txt`, "HIDDEN");
  const db = await testDatabase();
  const open = (trustedProxyHops: number, pageDir: string | null = page): Promise<TeamServer> =>
    startTeam({ databaseUrl: db.url, identityUrl: `http://127.0.0.1:${portOf(identity)}`, filesDir: null, port: 0, pageDir, trustedProxyHops });
  let team = await open(0);
  try {
    const at = (): number => Number(new URL(team.url).port);
    const last = (): Seen => seen.at(-1) as Seen;

    // The page.
    const root = await raw(at(), "/");
    check("the address opens the page, asked for afresh each time", [root.status, root.body.includes("<title>page"), /cache-control: [^\r]*no-cache/.test(root.head)], [200, true, true]);
    check("it cannot be framed, nor its files taken for others", [/content-security-policy: [^\r]*frame-ancestors 'none'/.test(root.head) || root.head.includes("x-frame-options: deny"), root.head.includes("x-content-type-options: nosniff")], [true, true]);
    const script = await raw(at(), "/assets/a-1234.js", "GET", ["Accept-Encoding: gzip"]);
    check("a hashed file is kept for good, and packed for who takes it", [script.status, script.head.includes("immutable"), script.head.includes("content-encoding: gzip"), /content-type: (text|application)\/javascript/.test(script.head)], [200, true, true, true]);
    const plain = await raw(at(), "/assets/a-1234.js");
    check("and plain for who does not", [plain.body.includes("let a = 1;"), plain.head.includes("content-encoding")], [true, false]);
    const headOnly = await raw(at(), "/", "HEAD");
    check("asked for its head, it has no body", [headOnly.status, headOnly.body], [200, ""]);
    const outside: string[] = [];
    for (const path of ["/.secret", "/assets/a-1234.js.map", `/../${page.split("/").at(-1)}-beside.txt`, "/..%2f..%2fetc/passwd", "/%2e%2e/%2e%2e/etc/passwd", "/assets/..%5c..%5c.secret", "/assets", "/%00", "/%zz"]) {
      const answer = await raw(at(), path);
      if (answer.body.includes("HIDDEN") || answer.body.includes("root:") || answer.status >= 500) outside.push(`${path} ${answer.status}`);
    }
    check("nothing hidden or outside its folder is handed out", outside, []);

    // Identity behind it.
    const posted = await raw(at(), "/v1/login?x=1%2F2", "POST", ["Content-Type: application/json", "Authorization: Bearer mine", "X-Forwarded-For: 6.6.6.6", "X-Forwarded-Host: evil.example", "X-Forwarded-Proto: gopher", "Forwarded: for=6.6.6.6", "Keep-Alive: 5"], '{"a":1}');
    check("a call goes through as it was, and so does the answer", [posted.status, last().method, last().url, last().body, last().headers.authorization, posted.head.includes("x-own: identity"), posted.head.includes("x-hop")], [200, "POST", "/v1/login?x=1%2F2", '{"a":1}', "Bearer mine", true, false]);
    check("what a visitor says of their address is not believed", [last().headers["x-forwarded-for"], last().headers["x-forwarded-host"], last().headers["x-forwarded-proto"], last().headers["forwarded"], last().headers["host"]], ["127.0.0.1", "team.example", "http", undefined, "team.example"]);
    check("identity's own headers are left alone", posted.head.includes("x-frame-options: sameorigin"), true);
    check("a redirect is the visitor's to follow", (await raw(at(), "/v1/away")).head.includes("location: https://elsewhere.example/"), true);
    check("a refusal is passed on", (await raw(at(), "/v1/none")).status, 404);
    check("the installer and the sign-up pages are identity's", [(await raw(at(), "/install.sh")).body.includes("identity"), (await raw(at(), "/register")).body.includes("identity")], [true, true]);
    check("nothing else may be sent there", [(await raw(at(), "/register", "POST", [], "x")).status, (await raw(at(), "/", "DELETE")).status], [404, 404]);

    // The part that is not a visitor's.
    const before = seen.length;
    const past: string[] = [];
    for (const path of ["/v1/admin", "/v1/admin/root", "/v1/admin?x", "/v1/admin/signing-keys", "/v1/admin/keyset/draft", "/v1/admin/machines", "/v1/admin/usersx", "/v1/ADMIN/root", "/v1/internal", "/v1/internal/accounts", "/v1/%69nternal/accounts", "/v1/x/../internal/accounts", "/V1/Internal/accounts", "/v1/admin/users/../root", "/v1/admin/users/%2e%2e/root", "/v1/admin/users%2f..%2froot", "/v1//admin/root", "//v1/admin/root", "/v1/./admin/root", "/v1/x/../admin/root", "/v1/%61dmin/root", "/v1%2fadmin/root", "/%76%31/admin/root", "/v1/x/%2e%2e/admin/root", "/v1\\admin\\root", "/v1/%5cadmin", "/team/../v1/admin/root", "http://team.example/v1/admin/root"]) {
      for (const method of ["GET", "POST"]) {
        const answer = await raw(at(), path, method);
        if (answer.status !== 404 && answer.status !== 400) past.push(`${method} ${path} ${answer.status}`);
      }
    }
    check("keys and machines of the server cannot be reached by any spelling", [past, seen.slice(before).map((one) => one.url).filter((url) => /admin|internal/i.test(decodeURIComponent(url)))], [[], []]);

    // Bytes go through as they come, and both ends let go.
    const early = await new Promise<string>((resolve, reject) => {
      const socket = connect(at(), "127.0.0.1", () => socket.write("GET /v1/slow HTTP/1.1\r\nHost: x\r\n\r\n"));
      socket.on("error", reject);
      socket.on("data", (chunk) => {
        if (!chunk.toString().includes("first")) return;
        resolve("first");
        socket.destroy();
      });
      setTimeout(() => resolve("nothing"), 3_000).unref();
    });
    check("an answer is not held back until it ends", early, "first");
    const waiting = connect(at(), "127.0.0.1", () => waiting.write("GET /v1/hang HTTP/1.1\r\nHost: x\r\n\r\n"));
    waiting.on("error", () => {});
    setTimeout(() => waiting.destroy(), 300);
    check("a visitor who leaves takes their request along", await until(() => hung > 0, 3_000), true);
    check("its own routes are its own", (await raw(at(), "/team/v1/health")).status, 200);
    const landed = await raw(at(), "/team/git/setup?state=a.b&code=c");
    check("whoever GitHub sends back lands on the page, and only there", [landed.status, landed.body.includes("<title>page"), (await raw(at(), "/team/git/setup", "POST")).status, (await raw(at(), "/team/git/setup/x")).status, (await raw(at(), "/team/git/%73etup")).status], [200, true, 404, 404, 404]);
    const upgrade = await raw(at(), "/v1/socket", "GET", ["Upgrade: websocket", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", "Sec-WebSocket-Version: 13"]).catch(() => ({ status: 0 }));
    check("no socket is opened behind it", upgrade.status === 101, false);

    // Behind one proxy of the owner's.
    await team.close();
    team = await open(1);
    await raw(at(), "/v1/me", "GET", ["X-Forwarded-For: 6.6.6.6, 9.9.9.9", "X-Forwarded-Proto: gopher, https", "X-Forwarded-Host: team.example"]);
    check("behind one proxy, that proxy is believed and no more", [last().headers["x-forwarded-for"], last().headers["x-forwarded-proto"]], ["9.9.9.9", "https"]);

    // With no page, and with identity gone.
    await team.close();
    team = await open(0, null);
    check("with no page of its own the rest works", [(await raw(at(), "/v1/me")).status, (await raw(at(), "/v1/admin/users")).status, (await raw(at(), "/v1/admin/root")).status], [200, 200, 404]);
    identity.closeAllConnections();
    await new Promise((resolve) => identity.close(resolve));
    const gone = await raw(at(), "/v1/me");
    check("identity away is said", [gone.status, gone.body.includes("identity_unavailable")], [503, true]);
  } finally {
    await team.close();
    identity.closeAllConnections();
    identity.close();
    await db.close();
  }
}
