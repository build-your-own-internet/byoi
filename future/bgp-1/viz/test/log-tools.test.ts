import { afterAll, expect, test } from "bun:test";
import type { Page } from "playwright";
import { closeBrowser, withApp, z7Bundle } from "./helpers.ts";

afterAll(closeBrowser);
declare const replay: any;

const rows = (page: Page) => page.evaluate(() => document.getElementById("log-space")!.offsetHeight / 20);
export const tapRouter = async (page: Page, name: string) => {
  const spot = await page.evaluate((n) => {
    const box = document.getElementById("map")!.getBoundingClientRect();
    const p = replay.cy.getElementById(n).renderedPosition();
    return { x: box.x + p.x, y: box.y + p.y };
  }, name);
  await page.mouse.click(spot.x, spot.y);
};
const lines = async (keep: (l: { router: string; bookkeeping: boolean; text: string }) => boolean) =>
  (await z7Bundle()).lines.filter(keep).length;

test("Showing bookkeeping", async () => {
  await withApp(z7Bundle, async (page) => {
    await page.uncheck("#hide");
    expect(await rows(page)).toBe(await lines(() => true));
    const { lines: all } = await z7Bundle();
    await page.locator("#log").evaluate((el) => (el.scrollTop = 0));
    await page.waitForFunction((t) => document.querySelector(".what")?.textContent === t, all[0]!.text.slice(24));
  });
}, 30000);

test("Finding text", async () => {
  await withApp(z7Bundle, async (page) => {
    await page.fill("#find", "Hold timer expired");
    expect(await rows(page)).toBe(await lines((l) => l.text.includes("Hold timer expired") && !l.bookkeeping));
    for (const text of await page.locator(".what").allInnerTexts()) expect(text).toContain("Hold timer expired");
    await page.fill("#find", "no such text");
    expect(await rows(page)).toBe(0);
  });
}, 30000);

test("Choosing routers on the map", async () => {
  await withApp(z7Bundle, async (page) => {
    await tapRouter(page, "z7");
    await tapRouter(page, "z8");
    expect(await page.locator(".chip").allInnerTexts()).toEqual(["z7 ×", "z8 ×"]);
    expect(await rows(page)).toBe(await lines((l) => ["z7", "z8"].includes(l.router) && !l.bookkeeping));
  });
}, 30000);

test("Removing a router", async () => {
  await withApp(z7Bundle, async (page) => {
    await page.selectOption("#add-router", "z7");
    await page.selectOption("#add-router", "z8");
    await page.click("text=z7 ×");
    expect(new Set(await page.locator(".who").allInnerTexts())).toEqual(new Set(["z8"]));
    expect(await rows(page)).toBe(await lines((l) => l.router === "z8" && !l.bookkeeping));
  });
}, 30000);
