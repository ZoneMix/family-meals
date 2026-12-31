import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect, type Page } from "@playwright/test";

const PORT = 3377;
const BEARER = "sam-bot".padEnd(40, "x");

/** The production build on its own empty data, one per worker. */
export class App {
  url = "";
  /** What Open Food Facts knows during a test, by barcode. */
  readonly foods = new Map<string, object>();
  private readonly facts = createServer((request, response) => {
    const product = this.foods.get(request.url?.match(/^\/api\/v2\/product\/(\d+)\?/)?.[1] ?? "");
    response.writeHead(product ? 200 : 404, { "content-type": "application/json" });
    response.end(JSON.stringify(product ? { status: 1, product } : { status: 0 }));
  });
  private folder = "";
  private server: ChildProcess | null = null;
  private readonly pages = new Map<string, { body: string | Buffer; type: string }>();
  private readonly internet = createServer((request, response) => {
    const page = this.pages.get(request.url ?? "");
    response.writeHead(page ? 200 : 404, { "content-type": page?.type ?? "text/plain" }).end(page?.body);
  });

  /** Puts a page on every site whose name ends in .example. */
  web(path: string, body: string | Buffer, type = "text/html"): void {
    this.pages.set(path, { body, type });
  }

  async start(worker: number): Promise<void> {
    this.url = `http://127.0.0.1:${PORT + worker}`;
    await new Promise<void>((resolve) => this.facts.listen(0, "127.0.0.1", resolve));
    const facts = `http://127.0.0.1:${(this.facts.address() as AddressInfo).port}`;
    this.folder = await mkdtemp(join(tmpdir(), "meals-e2e-"));
    await new Promise<void>((resolve) => this.internet.listen(0, "127.0.0.1", resolve));
    const FAKE_WEB_PORT = String((this.internet.address() as AddressInfo).port);
    const { DATABASE_URL: _, PLAN_WEBHOOK_URL: __, ...env } = process.env;
    this.server = spawn("node", ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(PORT + worker)], {
      env: {
        ...env, NODE_OPTIONS: "--import ./e2e/fake-web.mjs", FAKE_WEB_PORT, OPEN_FOOD_FACTS_URL: facts, MEALS_TOKEN_SAM_BOT: BEARER,
        MEALS_PEOPLE: "Alex, Sam", MEALS_KIDS: "Robin", MEALS_TIMEZONE: "America/Chicago",
        MEALS_DATA_DIR: join(this.folder, "db"), PHOTOS_DIR: join(this.folder, "photos"),
      },
      stdio: ["ignore", "ignore", "inherit"],
    });
    for (let tries = 0; tries < 100; tries++) {
      if (await fetch(`${this.url}/healthz`).then((response) => response.ok, () => false)) return;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error("The app did not start. Run npm run build first.");
  }

  async stop(): Promise<void> {
    const { server } = this;
    if (server) {
      const gone = new Promise((resolve) => server.once("exit", resolve));
      server.kill("SIGTERM");
      await gone;
    }
    for (const fake of [this.facts, this.internet]) {
      fake.close();
      fake.closeAllConnections();
    }
    await rm(this.folder, { recursive: true, force: true });
  }

  async bot<T = Record<string, unknown>>(method: string, path: string, body?: object): Promise<T> {
    const response = await fetch(`${this.url}/api/bot/${path}`, {
      method,
      headers: { authorization: `Bearer ${BEARER}`, "content-type": "application/json" },
      ...(body && { body: JSON.stringify(body) }),
    });
    const data: unknown = await response.json();
    if (!response.ok) throw new Error(`${method} ${path}: ${JSON.stringify(data)}`);
    return data as T;
  }

  /** What is on the shelf, by name. Each test uses its own food names, because they share one server. */
  async shelf(name: string): Promise<{ id: string; quantity: number; updated_by: string } | undefined> {
    const { items } = await this.bot<{ items: { id: string; name: string; quantity: number; updated_by: string }[] }>("GET", "pantry");
    return items.find((item) => item.name === name);
  }
}

export const test = base.extend<object, { app: App }>({
  app: [
    async ({}, use, info) => {
      const app = new App();
      await app.start(info.parallelIndex);
      await use(app);
      await app.stop();
    },
    { scope: "worker" },
  ],
});
export { expect };

export async function open(page: Page, app: App, address = "/"): Promise<void> {
  await page.goto(app.url + address);
  await expect(page.locator("main [data-state=data], main [data-state=empty], main .link-form").first()).toBeVisible();
}
export const screen = (page: Page, name: string) => page.getByRole("navigation", { name: "Screens" }).getByRole("link", { name }).click();
