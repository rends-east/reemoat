import type { AppsApi } from "./api";
import { keepSignIn } from "./oauth";
import type { AccountScope } from "./types";

/** Leaves the page for the app's sign-in, having kept how to come back. */
export async function connect(api: AppsApi, workspace: string, serverId: string, scope: AccountScope, requestId?: string): Promise<void> {
  const { signinId, url } = await api.begin(workspace, serverId, scope, requestId);
  // The address is the app's own, so nothing but a web page is followed.
  if (!/^https?:$/.test(new URL(url, window.location.href).protocol)) throw new Error("the app's sign-in is not a web address");
  keepSignIn(window.sessionStorage, { signinId, workspace, where: window.location.hash });
  window.location.assign(url);
}
