// Turns a run directory into a replay bundle.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Bundle, LogLine, RunMeta, SessionEnd } from "./bundle.ts";
import { mergeLogs, readLog } from "./log.ts";
import { readConfig, readTopology } from "./topology.ts";
import { RouteReader } from "./routes.ts";
import { readSessions } from "./sessions.ts";

async function readText(path: string): Promise<string | null> {
  if (existsSync(path)) return Bun.file(path).text();
  if (existsSync(`${path}.gz`)) {
    return new TextDecoder().decode(Bun.gunzipSync(await Bun.file(`${path}.gz`).bytes()));
  }
  return null;
}

const LARGE = 50 * 1024 * 1024;

const clock = (t: number) => new Date(t).toISOString().slice(11, 23);

export async function exportRun(runDir: string): Promise<Bundle> {
  const meta: RunMeta = await Bun.file(join(runDir, "run.json")).json();
  const configs = new Map(
    await Promise.all(
      meta.routers.map(async ({ name }) => {
        const text = await readText(join(runDir, "configs", `router-${name}.conf`));
        return [name, readConfig(text ?? "")] as const;
      }),
    ),
  );
  const compose = (await readText(join(runDir, "docker-compose.yml"))) ?? "";
  const topology = readTopology(compose, configs);
  const ends: SessionEnd[] = [];
  const tables = new RouteReader();
  meta.warnings = [];
  const logs: LogLine[][] = [];
  let bytes = 0;
  for (const router of meta.routers) {
    const content = await readText(join(runDir, "logs", `router-${router.name}.log`));
    bytes += content?.length ?? 0;
    const log = content === null ? [] : readLog(router.name, content);
    router.hasLog = content !== null;
    router.lastLine = log.at(-1)?.t ?? null;
    logs.push(log);
    const own = readSessions(router, log, configs.get(router.name)!, topology);
    ends.push(...own);
    tables.read(router, log, own);
    const name = `router-${router.name}`;
    if (!router.hasLog) meta.warnings.push(`${name} has no BIRD log.`);
    if (!router.running) {
      const last = router.lastLine === null ? "" : ` Its last log line is at ${clock(router.lastLine)}.`;
      meta.warnings.push(`${name} is stopped.${last}`);
    }
  }
  if (bytes > LARGE) {
    const mb = Math.round(bytes / 1024 / 1024);
    meta.warnings.push(`The logs total ${mb} MB, so the replay may be slow. Rebuild the lab to start fresh logs.`);
  }
  return { version: 1, meta, topology, ends, routes: tables.routes, best: tables.best, kernel: tables.kernel, lines: mergeLogs(logs) };
}
