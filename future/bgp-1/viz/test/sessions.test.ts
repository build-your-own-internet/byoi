import { afterAll, expect, test } from "bun:test";
import { at, closeBrowser, withApp, z7Bundle } from "./helpers.ts";

afterAll(closeBrowser);
declare const replay: any;

test("One row per session end", async () => {
  const { ends } = await z7Bundle();
  await withApp(z7Bundle, async (page) => {
    await page.click("#tab-sessions");
    expect(await page.locator(".session").count()).toBe(76);
    await page.selectOption("#add-router", "z8");
    await page.evaluate((t) => replay.timeline.set(t), at("22:54:00.000"));
    expect(await page.locator(".session").count()).toBe(6);
    const row = page.locator(".session", { hasText: "bgp_z7" });
    expect(await row.locator("small").innerText()).toBe("hold 240 s · keepalive 80 s · last in 22:51:39.388");
    const end = ends.find((e) => e.router === "z8" && e.protocol === "bgp_z7")!;
    expect(await row.locator(".mark").count()).toBe(end.received.length);
    expect(end.received.length).toBeGreaterThan(5);
    expect(await page.locator("#sessions").innerText()).not.toMatch(/expire|countdown|remaining/i);
    await page.selectOption("#add-router", "z7");
    expect(new Set((await page.locator(".session .name").allInnerTexts()).map((n) => n.slice(0, 2)))).toEqual(new Set(["z7", "z8"]));
  });
}, 30000);

test("Opening a link", async () => {
  let link = "";
  await withApp(z7Bundle, async (page) => {
    await page.evaluate((t) => replay.timeline.set(t), at("22:54:41.839"));
    await page.selectOption("#router", "z8");
    await page.fill("#prefix", "2.3.0.0/16");
    await page.press("#prefix", "Enter");
    await page.waitForURL(/prefix=2\.3/);
    link = new URL(page.url()).search;
  });
  await withApp(z7Bundle, async (page) => {
    expect(await page.locator("#clock").innerText()).toBe("22:54:41.839");
    expect(await page.inputValue("#router")).toBe("z8");
    expect(await page.inputValue("#prefix")).toBe("2.3.0.0/16");
    expect(await page.locator("#routes tr.best").innerText()).toContain("z6");
  }, link);
}, 30000);

test("a bad link opens the default view", async () => {
  await withApp(z7Bundle, async (page) => {
    expect(await page.locator("#clock").innerText()).toBe("23:08:50.557");
    expect(await page.inputValue("#router")).toBe("a2");
    expect(await page.inputValue("#prefix")).toBe("");
  }, "?t=soon&router=nope&prefix=%3Cscript%3E");
}, 30000);

test("a pull keeps the chosen router, prefix and filter", async () => {
  await withApp(z7Bundle, async (page) => {
    await page.evaluate((t) => replay.timeline.set(t), at("22:54:42.000"));
    await page.selectOption("#router", "z8");
    await page.fill("#prefix", "2.3.0.0/16");
    await page.press("#prefix", "Enter");
    await page.selectOption("#add-router", "z7");
    await page.click("#pull");
    await page.waitForFunction(() => document.getElementById("clock")!.textContent === "23:08:50.557");
    expect(await page.inputValue("#router")).toBe("z8");
    expect(await page.inputValue("#prefix")).toBe("2.3.0.0/16");
    expect(await page.locator(".chip").allInnerTexts()).toEqual(["z7 ×"]);
    expect(new Set(await page.locator(".who").allInnerTexts())).toEqual(new Set(["z7"]));
  });
}, 30000);
