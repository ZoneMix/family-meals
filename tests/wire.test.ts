import { expect, test, vi } from "vitest";
import { addressesOf } from "@/lib/web/wire";

const lookup = vi.hoisted(() => vi.fn());
vi.mock("node:dns/promises", () => ({ default: { lookup } }));

test("every address a name has is returned, so a private one cannot hide behind a public one", async () => {
  // The real lookup gives 1 address unless it is asked for all of them.
  const answers = [{ address: "93.184.215.14", family: 4 }, { address: "10.0.0.5", family: 4 }, { address: "fd00::5", family: 6 }];
  lookup.mockImplementation(async (_: string, options?: { all?: boolean }) => (options?.all ? answers : answers[0]));
  expect(await addressesOf("mixed.example")).toEqual(["93.184.215.14", "10.0.0.5", "fd00::5"]);
});
