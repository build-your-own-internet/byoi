import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import { RouteTables } from "../app/routes.ts";
import { exportRun } from "../src/export.ts";
import { at, closeBrowser, FIXTURES, withApp, Z7, z7Bundle } from "./helpers.ts";

afterAll(closeBrowser);
declare const replay: any;
const P = "2.3.0.0/16";

test("Routes from a lost session are removed", async () => {
  const { routes } = await z7Bundle();
  const gone = routes.filter((r) => r.router === "z8" && r.from === "z7" && r.removed === at("22:54:41.839"));
  expect(gone).toHaveLength(29);
  expect(new RouteTables(await z7Bundle()).routesOf("z8", "", at("22:54:42.000")).some((r) => r.route.from === "z7")).toBe(false);
});

test("z8 moves through several best routes to one prefix", async () => {
  const { routes, best } = await z7Bundle();
  expect(
    best.filter((b) => b.router === "z8" && b.prefix === P).map((b) => [b.t, b.route === null ? null : routes[b.route]!.from]),
  ).toEqual([
    [at("22:49:22.241"), "z7"], [at("22:54:41.839"), "z6"], [at("22:55:07.577"), "z5"],
    [at("22:55:39.176"), "z6"], [at("22:55:39.180"), "i2"],
  ]);
});

test("A new route from the same neighbor replaces the old one", async () => {
  const tables = new RouteTables(await z7Bundle());
  const fromZ6 = tables.routesOf("z8", P, at("22:55:08.000")).filter((r) => r.route.from === "z6");
  expect(fromZ6.map((r) => r.route.received)).toEqual([at("22:55:07.577")]);
});

test("The kernel's table changes when BIRD says so", async () => {
  const { kernel } = await z7Bundle();
  expect(kernel).toContainEqual({ t: at("22:54:41.840"), router: "z8", prefix: P, change: "replaced" });
});

test("A restarted router starts with empty state", async () => {
  // Captured 2026-11-30: router b was killed without removing its routes, then started again.
  const bundle = await exportRun(join(FIXTURES, "restart"));
  const restart = Date.parse("2026-11-30T23:19:45.710Z");
  const before = bundle.routes.filter((r) => r.router === "b" && r.received < restart);
  expect(before.length).toBeGreaterThan(0);
  for (const r of before) expect(r.removed).not.toBeNull();
  for (const r of before) expect(r.removed!).toBeLessThanOrEqual(restart);
  const tables = new RouteTables(bundle);
  expect(tables.routesOf("b", "", restart).every((r) => r.route.received >= restart)).toBe(true);
  expect(tables.routesOf("b", "", Infinity).filter((r) => r.best)).toHaveLength(3);
});

test("final routes and best routes match birdc on every router", async () => {
  const bundle = await z7Bundle();
  const tables = new RouteTables(bundle);
  let compared = 0;
  for (const { name } of bundle.topology.routers) {
    const gz = await Bun.file(join(Z7, `final-state/router-${name}.txt.gz`)).bytes();
    const birdc: string[] = [];
    let prefix = "";
    for (const line of new TextDecoder().decode(Bun.gunzipSync(gz)).split("\n")) {
      const m = /^(\S+\/\d+)?\s+unicast \[(\S+) [^\]]*\]( \*)?/.exec(line);
      if (!m) continue;
      prefix = m[1] ?? prefix;
      birdc.push(`${prefix} ${m[2]}${m[3] ?? ""}`);
    }
    const ours = tables.routesOf(name, "", Infinity).map((r) => `${r.route.prefix} ${r.route.protocol}${r.best ? " *" : ""}`);
    expect([name, ours.sort()]).toEqual([name, birdc.sort()]);
    compared += birdc.length;
  }
  expect(compared).toBeGreaterThan(1445);
});

const follow = async (page: any, prefix: string) => {
  await page.fill("#prefix", prefix);
  await page.press("#prefix", "Enter");
};

test("A router's routes", async () => {
  await withApp(z7Bundle, async (page) => {
    await page.evaluate((t) => replay.timeline.set(t), at("22:54:42.000"));
    await follow(page, P);
    await page.selectOption("#router", "z8");
    expect(await page.locator("#routes tr").evaluateAll((trs) => trs.map((tr) => [...tr.children].map((td) => td.textContent)))).toEqual([
      [P, "z6 best", "2.1.0.6", "22:49:22.644"],
      [P, "z5", "2.5.6.5", "22:49:22.661"],
      [P, "i2", "2.8.0.2", "22:54:41.845"],
    ]);
    expect(await page.locator("#kernel").innerText()).toBe("Kernel: replaced at 22:54:41.840");
  });
}, 30000);

test("Routes of every chosen router", async () => {
  await withApp(z7Bundle, async (page) => {
    await page.selectOption("#add-router", "a4");
    await page.selectOption("#add-router", "c3");
    const groups = await page.locator("#routes tr.group th").allInnerTexts();
    expect(groups.map((g) => g.split(" ")[0])).toEqual(["router-a4", "router-c3"]);
    expect(groups[0]).toContain("AS404");
    const firsts = await page.locator("#routes tr").evaluateAll((trs) =>
      trs.map((tr) => tr.className === "group" ? "group" : "route"));
    expect(firsts[0]).toBe("group");
    expect(firsts.filter((f) => f === "route").length).toBeGreaterThan(2);
    expect(await page.locator("#router-label").isHidden()).toBe(true);
  });
}, 30000);

test("Showing a route on the map", async () => {
  await withApp(z7Bundle, async (page) => {
    await page.evaluate((t) => replay.timeline.set(t), at("22:54:42.000"));
    await follow(page, P);
    await page.selectOption("#router", "z8");
    await page.locator("#routes tr", { hasText: "z5" }).click();
    const picked = () => page.evaluate(() => ({
      edges: replay.cy.edges(".picked").map((e: any) => `${e.data("source")}>${e.data("target")}`).sort(),
      routers: replay.cy.nodes(".picked").map((n: any) => n.id()),
    }));
    expect(await picked()).toEqual({ edges: ["z5>z7", "z8>z5"], routers: ["z7"] });
    await page.locator("#routes tr", { hasText: "z5" }).click();
    expect(await picked()).toEqual({ edges: [], routers: [] });
  });
}, 30000);

test("Following a prefix", async () => {
  await withApp(z7Bundle, async (page) => {
    await page.evaluate((t) => replay.timeline.set(t), at("22:54:42.000"));
    await follow(page, P);
    const map = await page.evaluate(() => ({
      arrows: replay.cy.edges(".follow.on").map((e: any) => `${e.data("source")}>${e.data("target")}`),
      attached: replay.cy.nodes(".attached").map((n: any) => n.id()),
    }));
    expect(map.arrows.filter((a: string) => a.startsWith("z8>"))).toEqual(["z8>z6"]);
    expect(map.attached.sort()).toEqual(["t5", "t6", "z7"]);
    expect(map.arrows).toHaveLength(18);
  });
}, 30000);

test("Following an unknown prefix", async () => {
  await withApp(z7Bundle, async (page) => {
    await follow(page, "192.0.2.0/24");
    expect(await page.locator("#follow-note").innerText()).toBe("No router has a route to 192.0.2.0/24.");
  });
}, 30000);
