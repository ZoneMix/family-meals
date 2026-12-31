import type { IncomingMessage } from "node:http";
import { Readable } from "node:stream";
import { vi } from "vitest";
import type * as wire from "@/lib/web/wire";

type Reply = { status?: number; headers?: Record<string, string>; body?: string | Buffer | Buffer[] };

export const PUBLIC = "93.184.215.14";
const names = new Map<string, string[]>();
const pages = new Map<string, Reply>();
/** Every connection made, as the address it went to and the link it asked for. */
export const connections: { address: string; url: string }[] = [];

/** Stands in for the name lookup and the socket. A test puts `vi.mock("@/lib/web/wire", async () => (await import("./fake-web")).fakeWire())` at its top. */
export async function fakeWire(): Promise<typeof wire> {
  const { hostOf } = await vi.importActual<typeof wire>("@/lib/web/wire");
  return {
    hostOf,
    addressesOf: async (host) => {
      const literal = /^[\d.]+$|:/.test(host) ? [host] : names.get(host);
      if (!literal) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
      return literal;
    },
    getFrom: async (address, url) => {
      connections.push({ address, url: url.href });
      const { status = 200, headers = {}, body = "" } = pages.get(url.href) ?? { status: 404 };
      const chunks = Array.isArray(body) ? body : [Buffer.from(body)];
      return Object.assign(Readable.from(chunks), { statusCode: status, headers }) as unknown as IncomingMessage;
    },
  };
}

export function resetWeb(): void {
  names.clear();
  pages.clear();
  connections.length = 0;
}

export function host(name: string, ...addresses: string[]): void {
  names.set(name, addresses.length > 0 ? addresses : [PUBLIC]);
}

export function page(url: string, reply: Reply): void {
  pages.set(url, reply);
}

export const withJsonLd = (...blocks: unknown[]) =>
  `<!doctype html><html><head><title>A page</title>${blocks
    .map((block) => `<script type="application/ld+json">${typeof block === "string" ? block : JSON.stringify(block)}</script>`)
    .join("")}</head><body>Hello</body></html>`;
