import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { beforeEach, expect, test, vi } from "vitest";
import { isPublicAddress } from "@/lib/web/addresses";
import { fetchPublic } from "@/lib/web/fetch-public";
import type * as wire from "@/lib/web/wire";
import { connections, host, page, PUBLIC, resetWeb } from "./fake-web";

vi.mock("@/lib/web/wire", async () => (await import("./fake-web")).fakeWire());
beforeEach(resetWeb);

const get = (url: string, maxBytes = 1000, signal = AbortSignal.timeout(5000)) => fetchPublic(new URL(url), { accept: "text/html", maxBytes, signal });

test.each([
  "0.0.0.0", "0.1.2.3", "10.0.0.1", "10.255.255.255", "100.64.0.1", "100.127.255.254", "127.0.0.1", "127.9.9.9", "169.254.169.254",
  "172.16.0.1", "172.31.255.255", "192.168.1.1", "192.0.0.1", "192.0.2.1", "198.18.0.1", "198.19.255.255", "198.51.100.1", "203.0.113.1",
  "224.0.0.1", "239.255.255.250", "255.255.255.255",
  "::", "::1", "fc00::1", "fd7a:115c:a1e0::1", "fe80::1", "febf::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:a00:1",
  "::ffff:169.254.169.254", "::127.0.0.1", "64:ff9b::a00:1", "2002:a00:1::", "2001:db8::1", "2001::1", "not an address", "",
])("%j is not a public address", (address) => expect(isPublicAddress(address)).toBe(false));

test.each(["1.1.1.1", PUBLIC, "100.63.255.255", "100.128.0.1", "172.15.0.1", "172.32.0.1", "192.167.0.1", "2606:4700:4700::1111", "2a00:1450:4001::1"])(
  "%s is a public address",
  (address) => expect(isPublicAddress(address)).toBe(true),
);

test.each([
  "http://127.0.0.1/", "http://[::1]/", "http://[::ffff:10.0.0.1]/", "http://192.168.1.1:8080/admin", "http://100.100.100.100/",
  "http://2130706433/", "http://0x7f.1/", "http://169.254.169.254/latest/meta-data/",
])("%s is refused before anything connects", async (url) => {
  await expect(get(url)).rejects.toMatchObject({ status: 422, code: "blocked_url" });
  expect(connections).toEqual([]);
});

test("a name is refused when any of its addresses is private", async () => {
  host("home.example", "192.168.1.10");
  host("mixed.example", PUBLIC, "10.0.0.5");
  await expect(get("https://home.example/")).rejects.toMatchObject({ code: "blocked_url" });
  await expect(get("https://mixed.example/")).rejects.toMatchObject({ code: "blocked_url" });
  expect(connections).toEqual([]);
});

test("the connection goes to the address that was checked", async () => {
  host("food.example", "1.1.1.1");
  page("https://food.example/pie", { body: "pie", headers: { "content-type": "text/html" } });
  const { body, contentType } = await get("https://food.example/pie");
  expect([body.toString(), contentType]).toEqual(["pie", "text/html"]);
  expect(connections).toEqual([{ address: "1.1.1.1", url: "https://food.example/pie" }]);
});

test.each([
  ["a private address", "http://192.168.1.1/"],
  ["a name that is private", "https://home.example/"],
  ["a file", "file:///etc/passwd"],
  ["another scheme", "gopher://food.example/"],
  ["an address with a password", "https://user:pass@food.example/"],
])("a redirect to %s is not followed", async (_, location) => {
  host("food.example");
  host("home.example", "10.1.1.1");
  page("https://food.example/", { status: 302, headers: { location } });
  await expect(get("https://food.example/")).rejects.toMatchObject({ code: "blocked_url" });
  expect(connections).toHaveLength(1);
});

test("3 redirects are followed, each looked up again, and a 4th is not", async () => {
  host("food.example");
  host("www.food.example", "1.1.1.1");
  page("https://food.example/1", { status: 301, headers: { location: "/2" } });
  page("https://food.example/2", { status: 307, headers: { location: "https://www.food.example/3" } });
  page("https://www.food.example/3", { status: 302, headers: { location: "/4" } });
  page("https://www.food.example/4", { body: "found" });
  expect((await get("https://food.example/1")).url.href).toBe("https://www.food.example/4");
  expect(connections.map(({ address }) => address)).toEqual([PUBLIC, PUBLIC, "1.1.1.1", "1.1.1.1"]);

  page("https://food.example/0", { status: 302, headers: { location: "/1" } });
  await expect(get("https://food.example/0")).rejects.toMatchObject({ reason: "unreachable" });
});

test("a body over the limit is refused, counted after it is unpacked", async () => {
  host("food.example");
  page("https://food.example/fits", { body: "x".repeat(1000) });
  page("https://food.example/large", { body: [Buffer.alloc(600), Buffer.alloc(600)] });
  page("https://food.example/bomb", { body: gzipSync(Buffer.alloc(1_000_000)), headers: { "content-encoding": "gzip" } });
  expect((await get("https://food.example/fits")).body).toHaveLength(1000);
  await expect(get("https://food.example/large")).rejects.toMatchObject({ reason: "too_big" });
  await expect(get("https://food.example/bomb", 100_000)).rejects.toMatchObject({ reason: "too_big" });
});

test("a site that takes too long, refuses or does not exist is told apart from a blocked one", async () => {
  host("food.example");
  page("https://food.example/", { status: 403 });
  await expect(get("https://food.example/")).rejects.toMatchObject({ reason: "unreachable" });
  await expect(get("https://food.example/", 1000, AbortSignal.abort(new Error("too slow")))).rejects.toMatchObject({ reason: "unreachable" });
  await expect(get("https://typo.example/")).rejects.toMatchObject({ status: 422, code: "no_such_site" });
});

test("a lookup that fails after the time is up is not left unhandled", async () => {
  const unhandled = vi.fn();
  process.on("unhandledRejection", unhandled);
  await expect(get("https://nowhere.example/", 1000, AbortSignal.abort(new Error("late")))).rejects.toMatchObject({ reason: "unreachable" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  process.off("unhandledRejection", unhandled);
  expect(unhandled).not.toHaveBeenCalled();
});

test("the real socket goes to the given address and only names the host in its header", async () => {
  const { getFrom } = await vi.importActual<typeof wire>("@/lib/web/wire");
  const server = createServer((request, response) => response.end(`${request.headers.host} ${request.url}`));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    // `.invalid` never resolves, so an answer proves the name was not looked up.
    const response = await getFrom("127.0.0.1", new URL(`http://recipes.invalid:${port}/pie?x=1`), {}, AbortSignal.timeout(5000));
    expect(Buffer.concat(await response.toArray()).toString()).toBe(`recipes.invalid:${port} /pie?x=1`);
  } finally {
    server.close();
  }
});
