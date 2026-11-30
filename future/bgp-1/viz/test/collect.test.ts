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
