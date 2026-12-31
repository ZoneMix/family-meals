import dns from "node:dns/promises";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { isIP } from "node:net";

/** Every address a host name has now, IPv4 first. */
export async function addressesOf(host: string): Promise<string[]> {
  if (isIP(host)) return [host];
  return (await dns.lookup(host, { all: true, order: "ipv4first" })).map(({ address }) => address);
}

export const hostOf = (url: URL) => url.hostname.replace(/^\[|\]$/g, "");

/**
 * Sends a GET to exactly `address`. The host name goes only into the Host header and the certificate
 * check, so nothing looks it up a second time.
 */
export function getFrom(address: string, url: URL, headers: Record<string, string>, signal: AbortSignal): Promise<IncomingMessage> {
  const secure = url.protocol === "https:";
  const name = hostOf(url);
  const options = {
    host: address,
    port: url.port || (secure ? 443 : 80),
    path: `${url.pathname}${url.search}`,
    method: "GET",
    headers: { ...headers, host: url.host },
    agent: false,
    signal,
    ...(secure && isIP(name) === 0 && { servername: name }),
  };
  return new Promise((resolve, reject) => {
    (secure ? https : http).request(options, resolve).on("error", reject).end();
  });
}
