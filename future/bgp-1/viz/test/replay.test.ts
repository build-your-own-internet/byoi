import { afterAll, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "playwright";
import { exportRun } from "../src/export.ts";
import { at, closeBrowser, tempDir, withApp, Z7, z7Bundle } from "./helpers.ts";

afterAll(closeBrowser);

declare const replay: any;
export const goTo = (page: Page, time: string) => page.evaluate((t) => replay.timeline.set(t), at(time));
const established = (page: Page, router: string, neighbor: string) =>
  page.evaluate((id) => replay.cy.getElementById(id).hasClass("up"), `end:${router}:bgp_${neighbor}`);

async function configsChanged(changes: Record<string, (conf: string) => string>) {
  const dir = await tempDir();
  Bun.spawnSync(["cp", "-r", `${Z7}/.`, dir]);
  for (const [router, change] of Object.entries(changes)) {
    const file = join(dir, `configs/router-${router}.conf`);
    await Bun.write(file, change(await Bun.file(file).text()));
  }
  const bundle = await exportRun(dir);
  await rm(dir, { recursive: true, force: true });
  return bundle;
}
const without = (neighbor: string) => (conf: string) =>
  conf.replace(new RegExp(`protocol bgp bgp_${neighbor} \\{[\\s\\S]*?\\n\\}`), "");

test("Opening the app", async () => {
  await withApp(z7Bundle, async (page) => {
    const map = await page.evaluate(() => ({
      routers: replay.cy.nodes(".router").map((n: any) => n.data("label")),
      companies: replay.cy.nodes(".company").length,
      sessions: replay.cy.nodes(".mid").length,
      ends: replay.cy.edges(".end").length,
      networks: replay.cy.nodes(".network").map((n: any) => n.data("label")),
    }));
    expect(map.routers).toHaveLength(21);
    expect(map.routers).toContain("z8\nAS208");
    expect(map.companies).toBe(9);
    expect(map.sessions).toBe(38);
    expect(map.ends).toBe(76);
    expect(map.networks.sort()).toEqual(["2.3.0.0/16", "2.4.0.0/16", "2.8.0.0/16", "3.4.0.0/16", "3.8.0.0/16", "4.1.0.0/16"]);
    expect(await page.locator("#clock").innerText()).toBe("23:08:50.557");
    expect(await page.locator("#summary").innerText()).toContain("21 routers · 38 sessions");
  });
}, 30000);

test("A student's own config", async () => {
  const bundle = await configsChanged({ c2: without("c3"), c3: without("c2") });
  await withApp(async () => bundle, async (page) => {
    expect(await page.evaluate(() => replay.cy.getElementById("mid:c2-c3").length)).toBe(0);
    expect(await page.evaluate(() => replay.cy.nodes(".router").length)).toBe(21);
  });
}, 30000);

test("Only one side is configured", async () => {
  const bundle = await configsChanged({ c3: without("c2") });
  await withApp(async () => bundle, async (page) => {
    const count = (id: string) => page.evaluate((i) => replay.cy.getElementById(i).length, id);
    expect(await count("end:c2:bgp_c3")).toBe(1);
    expect(await count("end:c3:bgp_c2")).toBe(0);
  });
}, 30000);

test("The map shows each end's state", async () => {
  await withApp(z7Bundle, async (page) => {
    await goTo(page, "22:55:00.000");
    for (const r of ["z8", "t5"]) expect([r, await established(page, r, "z7")]).toEqual([r, false]);
    for (const r of ["z6", "a4", "n2", "z5", "t6"]) expect([r, await established(page, r, "z7")]).toEqual([r, true]);
  });
}, 30000);

test("Naming the networks the map doesn't draw", async () => {
  await withApp(z7Bundle, async (page) => {
    const box = (await page.locator("#map").boundingBox())!;
    const hover = async (id: string) => {
      const p = await page.evaluate((id) => {
        const e = replay.cy.getElementById(id);
        return e.isNode() ? e.renderedPosition() : e.renderedMidpoint();
      }, id);
      await page.mouse.move(box.x + p.x, box.y + p.y);
    };
    await hover("z7");
    expect(await page.locator("#map-tip").innerText()).toContain("2.7.8.0/24 with z8");
    await hover("end:z8:bgp_z7");
    expect(await page.locator("#map-tip").innerText()).toContain("shared network 2.7.8.0/24");
  });
}, 30000);

test("Following the system's light or dark mode", async () => {
  await withApp(z7Bundle, async (page) => {
    const colours = () => page.evaluate(() => ({
      page: getComputedStyle(document.body).backgroundColor,
      router: replay.cy.getElementById("z7").style("background-color"),
    }));
    const mapIs = (colour: string) =>
      page.waitForFunction((c) => replay.cy.getElementById("z7").style("background-color") === c, colour, { timeout: 2000 });
    await page.emulateMedia({ colorScheme: "dark" });
    await mapIs("rgb(26,29,35)");
    const dark = await colours();
    await page.emulateMedia({ colorScheme: "light" });
    await mapIs("rgb(255,255,255)");
    const light = await colours();
    expect(light).toEqual({ page: "rgb(244, 244, 242)", router: "rgb(255,255,255)" });
    expect(dark).toEqual({ page: "rgb(17, 19, 23)", router: "rgb(26,29,35)" });
  });
}, 30000);

test("Maximizing a panel", async () => {
  await withApp(z7Bundle, async (page) => {
    await page.click(".max[data-panel=map]");
    expect(await page.getAttribute(".max[data-panel=map]", "aria-label")).toBe("Restore all panels");
    expect(await page.locator("#map-panel").isVisible()).toBe(true);
    expect(await page.locator("#log-panel").isVisible()).toBe(false);
    expect(await page.locator("#routes-panel").isVisible()).toBe(false);
    await page.keyboard.press("Escape");
    for (const id of ["#log-panel", "#map-panel", "#routes-panel"]) expect(await page.locator(id).isVisible()).toBe(true);
  });
}, 30000);

test("Choosing a line", async () => {
  await withApp(z7Bundle, async (page) => {
    await goTo(page, "22:54:41.838");
    await page.selectOption("#router", "a2");
    await page.locator(".row", { hasText: "Hold timer expired" }).first().click();
    expect(await page.locator("#clock").innerText()).toBe("22:54:41.838");
    expect(await page.locator(".row.current").innerText()).toContain("Hold timer expired");
    expect(await page.inputValue("#router")).toBe("z8");
    expect(await page.locator("#router-as").innerText()).toContain("AS208");
  });
}, 30000);

test("Moving the timeline", async () => {
  await withApp(z7Bundle, async (page) => {
    await goTo(page, "22:54:41.838");
    const current = page.locator(".row.current");
    expect(await current.isVisible()).toBe(true);
    expect(await current.locator(".when").innerText()).toBe("22:54:41.838");
    await page.locator("#log").evaluate((el) => (el.scrollTop = 0));
    await page.waitForFunction(() => document.querySelector(".when")?.textContent?.startsWith("22:49:1"));
  });
}, 30000);

test("Skipping a quiet stretch", async () => {
  await withApp(z7Bundle, async (page) => {
    await goTo(page, "22:50:00.000");
    await page.selectOption("#speed", "1");
    const started = Date.now();
    await page.click("#play");
    await page.waitForFunction((t) => replay.timeline.t >= t, at("22:50:20.000"));
    expect(await page.locator("#clock").innerText()).toMatch(/^22:5[0-3]:/);
    await page.waitForFunction((t) => replay.timeline.t >= t, at("22:51:30.000"), { timeout: 10000 });
    expect(Date.now() - started).toBeLessThan(10_000);
    await page.click("#play");
  });
}, 30000);
