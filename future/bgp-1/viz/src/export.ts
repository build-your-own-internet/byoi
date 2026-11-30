// Turns a run directory into a replay bundle.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Bundle, LogLine, RunMeta } from "./bundle.ts";
import { mergeLogs, readLog } from "./log.ts";

async function readText(path: string): Promise<string | null> {
  if (existsSync(path)) return Bun.file(path).text();
  if (existsSync(`${path}.gz`)) {
    return new TextDecoder().decode(Bun.gunzipSync(await Bun.file(`${path}.gz`).bytes()));
  }
  return null;
}

export async function exportRun(runDir: string): Promise<Bundle> {
  const meta: RunMeta = await Bun.file(join(runDir, "run.json")).json();
  const logs: LogLine[][] = [];
  for (const router of meta.routers) {
    const content = await readText(join(runDir, "logs", `router-${router.name}.log`));
    const log = content === null ? [] : readLog(router.name, content);
    router.hasLog = content !== null;
    router.lastLine = log.at(-1)?.t ?? null;
    logs.push(log);
  }
  return { version: 1, meta, lines: mergeLogs(logs) };
}
