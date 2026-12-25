import type pg from "pg";

export const SLUG_MAX = 48;

/** Names a workspace's address may not take: the product's own pages, the services', and the ones that look like them. */
const RESERVED = new Set(
  [
    "login logout signin signout signup auth oauth callback invite invitations verify reset password onboarding",
    "api admin reemoat www new home homepage dashboard help about pricing changelog docs support status legal licensing privacy terms",
    "security contact contact-sales blog careers press download usecases product solutions customers",
    "zh ko ja",
    "aa ab ae af ak am an ar as av ay az ba be bg bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu",
    "fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu jv ka kg ki kj kk kl km kn kr",
    "ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi",
    "pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty",
    "ug uk ur uz ve vi vo wa wo xh yi yo za zu zh-hans zh-hant zh-cn zh-tw zh-hk pt-br pt-pt es-419 es-mx en-us en-gb fr-ca",
    "profile account billing notifications search members",
    "issues projects autopilots agents squads inbox my-issues views usage runtimes skills apps settings workspaces teams",
    "v1 v2 graphql webhooks sdk tokens cli dingtalk lark slack telegram wecom",
    "health readyz healthz ws collab metrics ping postmaster abuse noreply webmaster hostmaster",
    "mail ftp static cdn assets public files uploads",
    "_next favicon.ico robots.txt sitemap.xml manifest.json .well-known",
    "team join link links",
  ]
    .join(" ")
    .split(" "),
);

export const usableSlug = (slug: string): boolean => slug.length <= SLUG_MAX && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && !RESERVED.has(slug);

export const usablePrefix = (prefix: string): boolean => /^[A-Z0-9]{1,10}$/.test(prefix);

export function defaultPrefix(slug: string): string {
  const letters = slug.replace(/[^a-z0-9]/g, "").slice(0, 4);
  return letters === "" ? "WS" : letters.toUpperCase();
}

/** The address a name suggests, then the same with `-2`, `-3`: the caller takes the first that is free. */
export function* slugsFor(name: string): Generator<string> {
  const plain = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const base = plain === "" ? "workspace" : plain;
  for (let n = 1; ; n += 1) {
    const tail = n === 1 ? "" : `-${n}`;
    const slug = `${base.slice(0, SLUG_MAX - tail.length).replace(/-$/, "")}${tail}`;
    if (usableSlug(slug)) yield slug;
  }
}

/** Gives the workspaces of the first step their address and prefix, oldest first. */
export async function addressWorkspaces(db: pg.PoolClient): Promise<void> {
  const { rows } = await db.query("SELECT id, name FROM workspaces ORDER BY created_at, id");
  const taken = new Set<string>();
  for (const row of rows) {
    for (const slug of slugsFor(row.name)) {
      if (taken.has(slug)) continue;
      taken.add(slug);
      await db.query("UPDATE workspaces SET slug = $2, prefix = $3 WHERE id = $1", [row.id, slug, defaultPrefix(slug)]);
      break;
    }
  }
  await db.query("ALTER TABLE workspaces ALTER COLUMN slug SET NOT NULL, ALTER COLUMN prefix SET NOT NULL");
}
