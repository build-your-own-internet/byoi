import { afterAll, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { stateAt, type SessionEnd } from "../src/bundle.ts";
import { exportRun } from "../src/export.ts";
import { readConfig } from "../src/topology.ts";
import { at, FIXTURES, tempDir, TRIANGLE, Z7, z7Bundle } from "./helpers.ts";

const endOf = (ends: SessionEnd[], router: string, neighbor: string) =>
  ends.find((e) => e.router === router && e.neighborRouter === neighbor)!;
const leavesUp = (end: SessionEnd, from = 0) =>
  end.states.find((s, i) => s.t >= from && end.states[i - 1]?.state === "up" && s.state !== "up")!.t;

const made: string[] = [];
afterAll(() => Promise.all(made.map((d) => rm(d, { recursive: true, force: true }))));

/** A copy of a fixture with one file rewritten. */
async function altered(run: string, file: string, change: (text: string) => string) {
  const dir = await tempDir();
  made.push(dir);
  Bun.spawnSync(["cp", "-r", `${run}/.`, dir]);
  const gz = Bun.file(join(dir, `${file}.gz`));
  const text = (await gz.exists())
    ? new TextDecoder().decode(Bun.gunzipSync(await gz.bytes()))
    : await Bun.file(join(dir, file)).text();
  await rm(join(dir, `${file}.gz`), { force: true });
  await Bun.write(join(dir, file), change(text));
  return dir;
}

test("the lab has 21 routers, 38 sessions and 6 networks shared by three or more", async () => {
  const { topology, ends } = await z7Bundle();
  expect(topology.routers).toHaveLength(21);
  expect(topology.routers.find((r) => r.name === "i2")).toEqual({ name: "i2", asn: 10002, company: "ISC" });
  expect(topology.networks.filter((n) => n.routers.length >= 3)).toHaveLength(6);
  const pairs = new Set(ends.map((e) => [e.router, e.neighborRouter].sort().join("-")));
  expect(pairs.size).toBe(38);
  expect(ends.every((e) => e.neighborRouter)).toBe(true);
});

test("Every session end comes up at startup", async () => {
  const { ends } = await z7Bundle();
  expect(ends).toHaveLength(76);
  for (const e of ends) expect(stateAt(e, at("22:49:40.000"))).toBe("up");
});

describe("Neighbors drop z7 at their own times", () => {
  test.each([
    ["z8", "22:54:41.838"], ["t5", "22:54:59.560"], ["z6", "22:55:07.574"], ["a4", "22:55:20.854"],
    ["n2", "22:55:35.012"], ["z5", "22:55:39.174"], ["t6", "22:55:39.185"],
  ])("%s at %s", async (router, time) => {
    expect(leavesUp(endOf((await z7Bundle()).ends, router, "z7"))).toBe(at(time));
  });
});

test("The two ends disagree", async () => {
  const { ends } = await z7Bundle();
  expect(stateAt(endOf(ends, "z7", "t6"), at("22:54:30.000"))).not.toBe("up");
  expect(stateAt(endOf(ends, "t6", "z7"), at("22:54:30.000"))).toBe("up");
});

test("Timers come from the session's own messages", async () => {
  const end = endOf((await z7Bundle()).ends, "z8", "z7");
  expect([end.hold, end.keepalive, end.neighborId]).toEqual([240, 80, "2.3.0.7"]);
  expect(end.received.findLast((r) => r.t <= at("22:54:00.000"))!.t).toBe(at("22:51:39.388"));
});

test("Configured keepalive", async () => {
  const end = endOf((await exportRun(TRIANGLE)).ends, "a", "b");
  expect([end.hold, end.keepalive]).toEqual([15, 5]);
  const custom = await altered(TRIANGLE, "configs/router-a.conf", (c) => c.replaceAll("keepalive time 5", "keepalive time 4"));
  expect(endOf((await exportRun(custom)).ends, "a", "b").keepalive).toBe(4);
});

test("Neighbors with learner-chosen protocol names", async () => {
  const conf = await altered(Z7, "configs/router-z8.conf", (c) => c.replace("bgp bgp_z7", "bgp upstream"));
  const dir = await altered(conf, "logs/router-z8.log", (l) => l.replaceAll("bgp_z7", "upstream"));
  const end = endOf((await exportRun(dir)).ends, "z8", "z7");
  expect(end.protocol).toBe("upstream");
  expect(leavesUp(end)).toBe(at("22:54:41.838"));
});

describe("Session ends in the triangle run", () => {
  test.each([
    ["a", "b", "22:50:27.295", "Shutdown requested"],
    ["b", "a", "22:50:27.296", "Received: Administrative shutdown"],
    ["a", "b", "22:50:48.604", "Error: Hold timer expired"],
    ["a", "c", "22:51:45.085", "Connection closed"],
  ])("%s's end with %s at %s", async (router, neighbor, time, text) => {
    const { ends, lines } = await exportRun(TRIANGLE);
    expect(leavesUp(endOf(ends, router, neighbor), at(time) - 1000)).toBe(at(time));
    const line = lines.find((l) => l.router === router && l.t === at(time) && l.text.includes(`bgp_${neighbor}: ${text}`));
    expect(line?.bookkeeping).toBe(false);
  });
});

test("a stopped router's ends have no state after its log ends", async () => {
  const { ends, meta } = await exportRun(TRIANGLE);
  const end = endOf(ends, "c", "a");
  const last = meta.routers.find((r) => r.name === "c")!.lastLine!;
  expect(stateAt(end, last)).toBe("up");
  expect(stateAt(end, last + 1)).toBeNull();
});

test("a restarted router starts with no earlier session state", async () => {
  // Captured 2026-11-30: router b was killed, then started again.
  const { ends } = await exportRun(join(FIXTURES, "restart"));
  const restart = Date.parse("2026-11-30T23:19:45.710Z");
  for (const neighbor of ["a", "c"]) {
    const end = endOf(ends, "b", neighbor);
    expect(stateAt(end, restart - 100)).toBe("up");
    expect(stateAt(end, restart)).not.toBe("up");
    expect(end.states.filter((s) => s.state === "up")).toHaveLength(2);
  }
});

test("Unrecognised lines", async () => {
  const odd = "2026-11-09 22:54:41.838 [0002] <TRACE> something BIRD has never said";
  const dir = await altered(Z7, "logs/router-z8.log", (l) => `${l}${odd}\nnot even a log line\n`);
  const { lines } = await exportRun(dir);
  expect(lines.find((l) => l.text === odd)?.bookkeeping).toBe(true);
  expect(lines.find((l) => l.text === "not even a log line")?.bookkeeping).toBe(true);
});

test("student configs are read as BIRD would read them", () => {
  const conf = `# protocol bgp commented { neighbor 9.9.9.9 as 9; }
    protocol bgp { local as 5; neighbor 1.2.3.4 as 6; }
    protocol bgp half { /* neighbor 8.8.8.8 as 8; */ ipv4 { import all; }; send hold time 99; startup hold time 98; hold time 30; }
    protocol bgp broken {`;
  expect(readConfig(conf)).toEqual([
    { protocol: "bgp1", asn: 5, neighbor: "1.2.3.4", hold: null, keepalive: null },
    { protocol: "half", asn: null, neighbor: null, hold: 30, keepalive: null },
    { protocol: "broken", asn: null, neighbor: null, hold: null, keepalive: null },
  ]);
  expect(readConfig("")).toEqual([]);
});
