function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export const AGENT_HOST_OS = "macOS or Linux";

export function installCommand(controlPlaneUrl: string, code?: string): string {
  const origin = controlPlaneUrl.endsWith("/") ? controlPlaneUrl.slice(0, -1) : controlPlaneUrl;
  const fetched = `curl -fsSL ${shellQuote(`${origin}/install.sh`)} | sh`;
  return code === undefined ? fetched : `${fetched} -s -- --enroll-code ${shellQuote(code)}`;
}

export function enrollmentExpiryText(expiresAt: number, now: number): string {
  const remaining = expiresAt - now;
  if (remaining <= 0) return "expired";
  const minutes = Math.floor(remaining / 60_000);
  if (minutes < 1) return "expires in under a minute";
  if (minutes < 60) return `expires in ${minutes}m`;
  return `expires in ${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
