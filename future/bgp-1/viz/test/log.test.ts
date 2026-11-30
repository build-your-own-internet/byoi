import { afterAll, expect, test } from "bun:test";
import { mergeLogs, parseLine, readLog } from "../src/log.ts";
import { closeBrowser, withApp, z7Bundle } from "./helpers.ts";

afterAll(closeBrowser);

test("merging orders by time and never reorders one router's lines", () => {
  const log = (r: string, ...ts: string[]) => readLog(r, ts.map((t) => `2026-11-09 ${t} [0001] <TRACE> ${r}${t}`).join("\n"));
  const merged = mergeLogs([log("a", "10:00:00.005", "10:00:00.004"), log("b", "10:00:00.004")]);
  expect(merged.map((l) => l.router)).toEqual(["b", "a", "a"]);
  expect(merged[1]!.text).toContain("00.005");
});

test("lines without a timestamp keep their place", () => {
  const lines = readLog("a", "garbage\n2026-11-09 10:00:00.005 [0001] <TRACE> x\nmore garbage\n");
  expect(new Set(lines.map((l) => l.t)).size).toBe(1);
  expect(lines.map((l) => l.text)).toEqual(["garbage", "2026-11-09 10:00:00.005 [0001] <TRACE> x", "more garbage"]);
  expect(parseLine("garbage")).toBeNull();
});

test("No router chosen", async () => {
  const shown = (await z7Bundle()).lines.filter((l) => !l.bookkeeping);
  expect(new Set(shown.map((l) => l.router)).size).toBe(21);
  await withApp(z7Bundle, async (page) => {
    expect(await page.evaluate(() => document.getElementById("log-space")!.offsetHeight)).toBe(shown.length * 20);
    expect(await page.locator(".row").count()).toBeLessThan(200);
  });
}, 30000);

test("Bookkeeping is hidden at first", async () => {
  const { lines } = await z7Bundle();
  const shown = lines.filter((l) => !l.bookkeeping);
  expect(shown.some((l) => l.text.includes("already in kernel"))).toBe(false);
  for (const text of [
    "bgp_z7: Got KEEPALIVE", "bgp_z7: Sending UPDATE", "bgp_z7: State changed to stop",
    "bgp_z7: Error: Hold timer expired", "bgp_z7.ipv4 > removed [replaced] 2.3.0.0/16",
    "master4.export-best: Announcing change", "2.3.0.0/16 replaced in kernel",
    "Invalid NEXT_HOP attribute", "bgp_z7: Startup delayed by 60 seconds",
  ]) expect([text, shown.some((l) => l.text.includes(text))]).toEqual([text, true]);
  for (const l of shown) expect(l.text).not.toMatch(/CLI|Scheduling packet|Export \d+ released|Scanning/);
  await withApp(z7Bundle, async (page) => {
    for (const text of await page.locator(".row").allInnerTexts()) expect(text).not.toContain("already in kernel");
  });
}, 30000);
