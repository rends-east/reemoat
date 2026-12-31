import type { AppsApi } from "./api";
import { keepSignIn } from "./oauth";
import type { AccountScope } from "./types";

const SHARED = new Set(["github.io", "gitlab.io", "vercel.app", "netlify.app", "pages.dev", "workers.dev", "web.app", "firebaseapp.com", "herokuapp.com", "onrender.com", "fly.dev", "azurewebsites.net", "cloudfront.net", "amazonaws.com", "ngrok.io", "ngrok-free.app"]);
const SECOND = new Set(["co", "com", "net", "org", "gov", "edu", "ac"]);

export function siteOf(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".");
  if (parts.length <= 2 || /^\d+$/.test(parts.at(-1)!)) return parts.join(".");
  const two = parts.slice(-2).join(".");
  const three = SHARED.has(two) || (SECOND.has(parts.at(-2)!) && parts.at(-1)!.length === 2);
  return parts.slice(three ? -3 : -2).join(".");
}

export interface Away {
  host: string;
  go(): void;
}

export async function connect(api: AppsApi, workspace: string, serverId: string, scope: AccountScope, requestId?: string): Promise<Away | null> {
  const app = (await api.list(workspace)).find((one) => one.id === serverId);
  const { signinId, url } = await api.begin(workspace, serverId, scope, requestId);
  const there = new URL(url, window.location.href);
  if (!/^https?:$/.test(there.protocol)) throw new Error("the app's sign-in is not a web address");
  const go = (): void => {
    keepSignIn(window.sessionStorage, { signinId, workspace, where: window.location.hash });
    window.location.assign(url);
  };
  if (app?.url != null && siteOf(new URL(app.url).hostname) === siteOf(there.hostname)) {
    go();
    return null;
  }
  return { host: there.host, go };
}
