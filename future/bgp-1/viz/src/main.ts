// byoi-visualize for bgp-1: collect the lab's logs and serve the replay.
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { collect } from "./collect.ts";
import { exportRun } from "./export.ts";
import { startServer } from "./server.ts";

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "8089" },
    run: { type: "string" }, // serve a saved run instead of the lab
    "no-open": { type: "boolean", default: false },
  },
});

const chapter = resolve(import.meta.dir, "../..");
const runDir = values.run ? resolve(values.run) : resolve(import.meta.dir, "../data/run");

const app = await startServer(Number(values.port), async () => {
  if (!values.run) await collect(chapter, runDir);
  return exportRun(runDir);
});
console.log(`BGP replay: ${app.url}  (Ctrl-C to stop)`);
if (!values["no-open"]) {
  const opener = Bun.which(process.platform === "darwin" ? "open" : "xdg-open");
  if (opener) Bun.spawn([opener, app.url], { stdout: "ignore", stderr: "ignore" });
}
