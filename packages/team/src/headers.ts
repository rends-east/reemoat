const HOP = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"];

/** Raw headers without the hop's own, those `connection` names, and `withheld`. */
export function endToEnd(raw: string[], withheld: string[] = []): [string, string][] {
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) pairs.push([raw[i] as string, raw[i + 1] as string]);
  const named = pairs.filter(([name]) => name.toLowerCase() === "connection").flatMap(([, value]) => value.split(",").map((one) => one.trim().toLowerCase()));
  const drop = new Set([...HOP, ...withheld, ...named]);
  return pairs.filter(([name]) => !drop.has(name.toLowerCase()));
}
