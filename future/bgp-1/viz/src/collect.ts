// Copies every router's log and config out of this chapter's containers. Only
// lists and copies: running birdc would write into the logs being studied.
import { mkdir, realpath, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { RunMeta } from "./bundle.ts";

export class NoLabError extends Error {
  constructor() {
    super("No bgp-1 lab is running.");
  }
}

class DockerError extends Error {}

async function docker(...args: string[]): Promise<string> {
  const exe = Bun.which("docker", { PATH: process.env.PATH });
  if (!exe) throw new DockerError("Docker is not installed, or not on PATH.");
  const proc = Bun.spawn([exe, ...args], { env: { ...process.env }, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new DockerError(err.trim() || `docker ${args[0]} failed`);
  return out;
}

const MISSING = /could not find the file|no such file/i;

/** Copies a file out of a container; false if the container doesn't have it. */
async function copyOut(container: string, from: string, to: string): Promise<boolean> {
  for (let attempt = 1; ; attempt++) {
    try {
      await docker("cp", `${container}:${from}`, to);
      return true;
    } catch (e) {
      if (e instanceof DockerError && MISSING.test(e.message)) return false;
      if (attempt === 3) throw e; // a log growing mid-copy can fail a copy
    }
  }
}

const resolved = (path: string) => realpath(path).catch(() => path);

export async function collect(chapterDir: string, outDir: string): Promise<RunMeta> {
  const chapter = await resolved(chapterDir);
  const format =
    '{{.ID}}\t{{.State}}\t{{.Label "com.docker.compose.service"}}\t{{.Label "com.docker.compose.project.working_dir"}}';
  const routers: { id: string; running: boolean; service: string }[] = [];
  for (const row of (await docker("ps", "--all", "--format", format)).split("\n")) {
    const [id, state, service, dir] = row.split("\t");
    if (!id || !dir || !service?.startsWith("router-")) continue;
    if ((await resolved(dir)) === chapter) routers.push({ id, running: state === "running", service });
  }
  if (routers.length === 0) throw new NoLabError();

  const tmp = `${outDir}.${process.pid}.tmp`;
  await rm(tmp, { recursive: true, force: true });
  await mkdir(join(tmp, "logs"), { recursive: true });
  await mkdir(join(tmp, "configs"));
  try {
    const meta: RunMeta = {
      warnings: [],
      collectedAt: new Date().toISOString(),
      routers: await Promise.all(
        routers
          .sort((a, b) => a.service.localeCompare(b.service))
          .map(async ({ id, running, service }) => {
            const [hasLog] = await Promise.all([
              copyOut(id, "/var/log/bird.log", join(tmp, "logs", `${service}.log`)),
              copyOut(id, "/etc/bird/bird.conf", join(tmp, "configs", `${service}.conf`)),
            ]);
            return { name: service.slice("router-".length), running, hasLog, lastLine: null };
          }),
      ),
    };
    await Bun.write(join(tmp, "docker-compose.yml"), Bun.file(join(chapter, "docker-compose.yml")));
    await Bun.write(join(tmp, "run.json"), JSON.stringify(meta, null, 1));
    await mkdir(dirname(outDir), { recursive: true });
    await rm(outDir, { recursive: true, force: true });
    await rename(tmp, outDir);
    return meta;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
