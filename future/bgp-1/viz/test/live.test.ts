// Runs against a real bgp-1 lab. Skipped, visibly, when none is running.
import { expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { collect } from "../src/collect.ts";
import { exportRun } from "../src/export.ts";
import { CHAPTER, closeBrowser, tempDir, withApp } from "./helpers.ts";

const dir = await tempDir();
const out = join(dir, "run");
const lab = await collect(CHAPTER, out).catch(() => null);
if (!lab) console.warn("live test skipped: no bgp-1 lab is running");

const cliLines = async () => (await exportRun(out)).lines.filter((l) => l.text.includes(" CLI")).length;

test.skipIf(!lab)("Collecting writes nothing to the logs", async () => {
  const before = await cliLines();
  expect((await collect(CHAPTER, out)).routers).toHaveLength(21);
  expect(await cliLines()).toBe(before);
  await withApp(() => exportRun(out), async (page) => {
    expect(await page.locator("#summary").innerText()).toContain("21 routers");
  });
  await closeBrowser();
  await rm(dir, { recursive: true, force: true });
}, 60000);
