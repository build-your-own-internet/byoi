import { afterAll, afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { collect, NoLabError } from "../src/collect.ts";
import { exportRun } from "../src/export.ts";
import { closeBrowser, CHAPTER, REPO, stubDocker, tempDir, withApp, Z7, type StubContainer } from "./helpers.ts";

const line = (t: string, body: string) => `2026-11-09 ${t} [0001] <TRACE> ${body}\n`;
const c2: StubContainer = {
  id: "c2", service: "router-c2", dir: CHAPTER,
  log: line("22:49:17.000", "bgp_c3: State changed to start"),
};
const host: StubContainer = { id: "h1", service: "client-c1", dir: CHAPTER, log: "not a router" };

let stub: Awaited<ReturnType<typeof stubDocker>> | null = null;
let dirs: string[] = [];
const temp = async () => {
  const d = await tempDir();
  dirs.push(d);
  return d;
};
afterEach(async () => {
  await stub?.restore();
  stub = null;
  for (const d of dirs) await rm(d, { recursive: true, force: true });
  dirs = [];
});
afterAll(closeBrowser);

test("collecting only lists and copies, and skips hosts", async () => {
  stub = await stubDocker([c2, host]);
  const out = join(await temp(), "run");
  const meta = await collect(CHAPTER, out);
  expect(meta.routers.map((r) => r.name)).toEqual(["c2"]);
  const calls = await stub.calls();
  expect(new Set(calls.map((c) => c.split(" ")[0]))).toEqual(new Set(["ps", "cp"]));
  expect(calls.some((c) => c.includes("h1"))).toBe(false);
  expect((await exportRun(out)).lines).toHaveLength(1);
});

test("a chapter reached through a symlink is the same chapter", async () => {
  const dir = await temp();
  await symlink(CHAPTER, join(dir, "link"));
  stub = await stubDocker([{ ...c2, dir: join(dir, "link") }]);
  expect((await collect(CHAPTER, join(dir, "run"))).routers).toHaveLength(1);
});

test("a failed collection leaves the previous run alone", async () => {
  const out = join(await temp(), "run");
  stub = await stubDocker([c2]);
  await collect(CHAPTER, out);
  await stub.set("unreachable");
  await expect(collect(CHAPTER, out)).rejects.toThrow("Cannot connect to the Docker daemon");
  expect(existsSync(join(out, "run.json"))).toBe(true);
});

test("No lab is running", async () => {
  const out = join(await temp(), "run");
  stub = await stubDocker([c2]);
  await collect(CHAPTER, out); // an earlier run is on disk and must be ignored
  await stub.set([]);
  const load = async () => (await collect(CHAPTER, out), exportRun(out));
  await withApp(load, async (page) => {
    expect(await page.locator("#replay").isVisible()).toBe(false);
    const text = await page.locator("#empty").innerText();
    expect(text).toContain("No bgp-1 lab is running");
    expect(text).toContain("byoi-rebuild");
    expect(text).toContain("start a new test");
  });
}, 30000);

test("Another chapter's lab is running", async () => {
  const other = join(await temp(), "bgp-2");
  await mkdir(other);
  stub = await stubDocker([{ ...c2, dir: other }]);
  const out = join(await temp(), "run");
  await expect(collect(CHAPTER, out)).rejects.toBeInstanceOf(NoLabError);
  const load = async () => (await collect(CHAPTER, out), exportRun(out));
  await withApp(load, async (page) => {
    expect(await page.locator("#empty").innerText()).toContain("No bgp-1 lab is running");
  });
}, 30000);

const visualize = (cwd: string, path: string) =>
  Bun.spawnSync(["/bin/bash", join(REPO, "bin/byoi-visualize"), "--port", "1"], { cwd, env: { PATH: path } });

test("bun is not installed", () => {
  const { exitCode, stdout } = visualize(CHAPTER, "/nonexistent");
  expect(exitCode).not.toBe(0);
  expect(stdout.toString()).toContain("curl -fsSL https://bun.sh/install | bash");
});

test("bgp-2 still starts its Python visualizer", async () => {
  const dir = await temp();
  await mkdir(join(dir, "viz/byoi_viz"), { recursive: true });
  await mkdir(join(dir, "viz/data"));
  await Bun.write(join(dir, "viz/data/run-1.json"), "{}");
  await Bun.write(join(dir, "bin/python3"), '#!/bin/bash\necho "python3 $*"\n');
  Bun.spawnSync(["chmod", "+x", join(dir, "bin/python3")]);
  const { stdout } = visualize(dir, `${dir}/bin:/usr/bin:/bin`);
  expect(stdout.toString().trim()).toBe("python3 -m viz.byoi_viz.pipeline --show-last --port 1");
});

test("the fixtures are complete run directories", () => {
  expect(existsSync(join(Z7, "docker-compose.yml"))).toBe(true);
  expect([...new Bun.Glob("configs/*.conf").scanSync(Z7)]).toHaveLength(21);
});

const line2 = line("22:49:18.500", "bgp_c3: BGP session established");

test("Logs come from running and killed routers", async () => {
  const run = await temp();
  Bun.spawnSync(["cp", "-r", `${Z7}/.`, run]);
  const meta = await Bun.file(join(run, "run.json")).json();
  meta.routers.find((r: { name: string }) => r.name === "g4").running = false;
  await Bun.write(join(run, "run.json"), JSON.stringify(meta));
  const bundle = await exportRun(run);
  expect(new Set(bundle.lines.map((l) => l.router)).size).toBe(21);
  const last = bundle.lines.findLast((l) => l.router === "g4")!.text.slice(11, 23);
  await withApp(async () => bundle, async (page) => {
    expect(await page.locator("#warnings").innerText()).toBe(`router-g4 is stopped. Its last log line is at ${last}.`);
  });
}, 30000);

test("A router without a log is reported", async () => {
  stub = await stubDocker([c2, { id: "z8", service: "router-z8", dir: CHAPTER }]);
  const out = join(await temp(), "run");
  await withApp(async () => (await collect(CHAPTER, out), exportRun(out)), async (page) => {
    expect(await page.locator("#warnings").innerText()).toBe("router-z8 has no BIRD log.");
    expect(await page.locator(".row").count()).toBe(1);
  });
}, 30000);

test("Large logs", async () => {
  const filler = line("22:49:17.000", "x".repeat(1000)).repeat(51_500);
  stub = await stubDocker([{ ...c2, log: filler }]);
  const out = join(await temp(), "run");
  await collect(CHAPTER, out);
  const bundle = await exportRun(out);
  expect(bundle.meta.warnings[0]).toMatch(/total 5\d MB/);
  expect(bundle.lines).toHaveLength(51_500);
}, 30000);

test("Pulling the latest logs", async () => {
  stub = await stubDocker([c2]);
  const out = join(await temp(), "run");
  await withApp(async () => (await collect(CHAPTER, out), exportRun(out)), async (page) => {
    expect(await page.locator(".row").count()).toBe(1);
    await stub!.set([{ ...c2, log: c2.log + line2 }]);
    await page.click("#pull");
    await page.waitForFunction(() => document.querySelectorAll(".row").length === 2);
    expect(await page.locator(".row").last().innerText()).toContain("BGP session established");
    expect(await page.locator("#clock").innerText()).toBe("22:49:18.500");
  });
}, 30000);

test("A failed pull keeps the current replay", async () => {
  stub = await stubDocker([c2]);
  const out = join(await temp(), "run");
  await withApp(async () => (await collect(CHAPTER, out), exportRun(out)), async (page) => {
    await stub!.set("unreachable");
    await page.click("#pull");
    await page.waitForSelector("#notice:not([hidden])");
    expect(await page.locator("#notice").innerText()).toContain("Cannot connect to the Docker daemon");
    expect(await page.locator(".row").count()).toBe(1);
    await stub!.set([c2]);
    await page.click("#pull");
    await page.waitForSelector("#notice", { state: "hidden" });
  });
}, 30000);

test("The lab starts after the app", async () => {
  stub = await stubDocker([]);
  const out = join(await temp(), "run");
  await withApp(async () => (await collect(CHAPTER, out), exportRun(out)), async (page) => {
    expect(await page.locator("#empty").isVisible()).toBe(true);
    await stub!.set([c2]);
    await page.click("#pull");
    await page.waitForSelector("#replay:not([hidden])");
    expect(await page.locator("#empty").isVisible()).toBe(false);
  });
}, 30000);

test("overlapping pulls share one collection", async () => {
  let loads = 0;
  const load = async () => (loads++, await Bun.sleep(50), { version: 1 as const, meta: { collectedAt: "", routers: [], warnings: [] }, topology: { routers: [], networks: [], addresses: [] }, ends: [], routes: [], best: [], kernel: [], lines: [] });
  await withApp(load, async (_page, app) => {
    await Promise.all([1, 2, 3].map(() => fetch(`${app.url}api/pull`, { method: "POST" })));
    expect(loads).toBe(2); // startup, then one shared pull
  });
}, 30000);

test("The exercise lab logs from the start", async () => {
  const header = (s: string) => s.slice(0, s.indexOf("# Learn what"));
  const init = await Bun.file(join(CHAPTER, "init/routers/bird.conf")).text();
  const final = await Bun.file(join(CHAPTER, "final/routers/bird.conf")).text();
  expect(header(init)).toContain('log "/var/log/bird.log" all;');
  expect(header(init).trim()).toBe(header(final).trim());
});

test("Recording isn't needed in bgp-1", async () => {
  const script = `import importlib.util as u; s=u.spec_from_file_location("r","${REPO}/bin/byoi-rebuild.py"); m=u.module_from_spec(s); s.loader.exec_module(m); m.record_data("final", 1, 1)`;
  const python = join(REPO, "bin/.venv/bin/python3");
  const { stdout, stderr } = Bun.spawnSync([existsSync(python) ? python : "python3", "-c", script], { cwd: CHAPTER });
  expect(stderr.toString()).toBe("");
  expect(stdout.toString()).toContain("recording isn't needed here");
});

test("a lab whose routers have no logs opens to an explanation", async () => {
  stub = await stubDocker([{ ...c2, log: undefined }]);
  const out = join(await temp(), "run");
  await withApp(async () => (await collect(CHAPTER, out), exportRun(out)), async (page) => {
    expect(await page.locator("#replay").isVisible()).toBe(false);
    expect(await page.locator("#empty").innerText()).toContain("no router has written a BIRD log");
    await stub!.set([c2]);
    await page.click("#pull");
    await page.waitForSelector("#replay:not([hidden])");
  });
}, 30000);
