import { chmod, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { exportRun } from "../src/export.ts";
import { startServer, type App } from "../src/server.ts";
import type { Bundle } from "../src/bundle.ts";

export const FIXTURES = join(import.meta.dir, "fixtures");
export const Z7 = join(FIXTURES, "z7");
export const TRIANGLE = join(FIXTURES, "triangle");
export const CHAPTER = join(import.meta.dir, "../..");
export const REPO = join(CHAPTER, "../..");

/** Milliseconds for a time of day in the fixtures, e.g. "22:54:41.838". */
export const at = (time: string) => Date.parse(`2026-11-09T${time}Z`);

export async function tempDir(): Promise<string> {
  return realpath(await mkdtemp(join(tmpdir(), "bgp-viz-")));
}

export interface StubContainer {
  id: string;
  service: string;
  state?: string;
  dir: string;
  log?: string; // absent: the container has no log file
  conf?: string;
}

/** Puts a fake `docker` first on PATH. `calls()` lists the commands it was given. */
export async function stubDocker(containers: StubContainer[] | "unreachable") {
  const dir = await tempDir();
  const path = process.env.PATH;
  const set = async (next: StubContainer[] | "unreachable") => {
    await rm(join(dir, "files"), { recursive: true, force: true });
    await mkdir(join(dir, "files"), { recursive: true });
    await rm(join(dir, "down"), { force: true });
    if (next === "unreachable") return void (await Bun.write(join(dir, "down"), ""));
    const rows = next.map((c) => `${c.id}\t${c.state ?? "running"}\t${c.service}\t${c.dir}\n`);
    await Bun.write(join(dir, "ps"), rows.join(""));
    for (const c of next) {
      if (c.log !== undefined) await Bun.write(join(dir, "files", `${c.id}:_var_log_bird.log`), c.log);
      await Bun.write(join(dir, "files", `${c.id}:_etc_bird_bird.conf`), c.conf ?? "");
    }
  };
  await set(containers);
  await Bun.write(join(dir, "calls"), "");
  await Bun.write(
    join(dir, "docker"),
    `#!/bin/bash
echo "$*" | head -1 >> "${dir}/calls"
if [ -f "${dir}/down" ]; then echo "Cannot connect to the Docker daemon" >&2; exit 1; fi
case "$1" in
  ps) cat "${dir}/ps" ;;
  cp) f="${dir}/files/\${2//\\//_}"
      if [ ! -f "$f" ]; then echo "Error response from daemon: Could not find the file" >&2; exit 1; fi
      cp "$f" "$3" ;;
  *) echo "unexpected docker command: $*" >&2; exit 1 ;;
esac
`,
  );
  await chmod(join(dir, "docker"), 0o755);
  process.env.PATH = `${dir}:${path}`;
  return {
    set,
    calls: async () => (await Bun.file(join(dir, "calls")).text()).trim().split("\n"),
    restore: async () => {
      process.env.PATH = path;
      await rm(dir, { recursive: true, force: true });
    },
  };
}

let browser: Browser | null = null;
let z7: Promise<Bundle> | null = null;
export const z7Bundle = () => (z7 ??= exportRun(Z7));

/** Opens the app on a bundle, failing on any console error or page exception. */
export async function withApp(
  load: () => Promise<Bundle>,
  use: (page: Page, app: App, errors: string[]) => Promise<void>,
  query = "",
) {
  browser ??= await chromium.launch();
  const app = await startServer(0, load);
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    // A refused API call is the app's own "no replay" signal, not a fault.
    if (m.type() === "error" && !m.location().url.includes("/api/")) errors.push(m.text());
  });
  try {
    await page.goto(app.url + query);
    await page.waitForSelector("body[data-ready=true]");
    await use(page, app, errors);
    if (errors.length) throw new Error(`browser errors: ${errors.join("; ")}`);
  } finally {
    await page.close();
    await app.stop();
  }
}

export const closeBrowser = async () => {
  await browser?.close();
  browser = null;
};
