// Every scenario in the living spec must have a test of the same name.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { REPO } from "./helpers.ts";

test("every scenario in the living spec has a test", async () => {
  const feature = await Bun.file(join(REPO, "docs/specs/bgp-convergence-visualizer.feature")).text();
  const titles = [...feature.matchAll(/^\s*Scenario(?: Outline)?: (.+)$/gm)].map((m) => m[1]!.trim());
  expect(titles.length).toBeGreaterThan(0);
  let tests = "";
  for (const f of new Bun.Glob("*.test.ts").scanSync(import.meta.dir)) {
    tests += await Bun.file(join(import.meta.dir, f)).text();
  }
  expect(titles.filter((t) => !tests.includes(`("${t}"`))).toEqual([]);
});
