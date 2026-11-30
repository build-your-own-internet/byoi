# BGP Convergence Visualizer — Plan

- **Status:** In progress
- **Author:** Peter Banka
- **Created:** 2026-11-30
- **Language:** TypeScript (bun), with small Bash and Python edits
- **Spec:** [spec](./spec.md)

## Summary

Students in bgp-1 can break the lab but can't see how BGP reacts. This builds
the replay app in seven small steps, each usable on its own: first the merged
logs, then the map and timeline, then routes and session timing. AS paths
wait for ISS-0025.

## Prerequisites

- bun on the host (1.4.5 here) and Docker with Compose.
- Playwright and its Chromium, for browser tests only. Running Playwright's
  library works from `bun test` (proved in slice 1).
- Verified on Linux: `docker cp` reads a container's `bird.conf`, and
  `Bun.serve` serves a TypeScript page beside an API route with no build step.

## Local Running and Integration Tests

| Need | Command or input (from `future/bgp-1/viz`) |
| --- | --- |
| Run the app | `byoi-visualize` from `future/bgp-1` |
| Serve a saved run without Docker | `bun src/main.ts --run <dir> --port 0` |
| All tests | `bun test` |
| Live test | `bun test test/live.test.ts` with a lab running; otherwise reported as skipped |

- Browser tests start the real server on a free port with a fixture run and
  stop it afterwards, even on failure. Nothing uses `data/`.
- The live test only reads from the lab. It checks that no router's log gained
  a `CLI` line. Scenarios that kill a router use the fixture, with g4's
  container state altered, plus one manual check per release of the chapter.
- Docker failures are tested with a stub `docker` on `PATH` that records its
  arguments. Those tests prove handling of failures, not Docker itself.
- Fixtures move beside the tests, gaining the configs each run used.

## Pull Request Delivery

- **Mode:** one commit per slice on `bgp-chapter-1`,
  since the chapter itself is unmerged work on that branch.

## Implementation

Shared rules: bun's standard library plus the copied Cytoscape, and no other
runtime dependency; `Mn.m` is milestone m of slice n. The living feature is
`docs/specs/bgp-convergence-visualizer.feature`. Each slice adds its own
scenarios there and a test with the same title; one test fails if a scenario
has no test of that name.

### Slice 1: See every router's log merged in the browser

#### Problem

The logs are in 21 containers, and the app doesn't exist.

#### Solution

`byoi-visualize` copies logs and configs from this chapter's router
containers, starts a server on 127.0.0.1:8089, and shows one merged,
scrollable log. With no lab it opens to an empty state.

#### Slice 1 Milestones

- [x] **M1.1**: a browser smoke test loads the page from `bun test`.
- [x] **M1.2**: `byoi-visualize` in bgp-1 opens the merged logs of the running
  lab, adding nothing to them; in bgp-2 it behaves as before.
- [x] **M1.3**: with no bgp-1 lab (or another chapter's), the app says how to
  build one and start a new test, even if an earlier run is on disk.
- [x] **M1.4**: without bun, it exits non-zero and prints the install command.

<details>
<summary>⚙️ <b>Technical details</b></summary>

A container belongs to this lab when its label
`com.docker.compose.project.working_dir` is the chapter directory (symlinks
resolved) and its `com.docker.compose.service` starts with `router-`. The run is
copied to a temporary directory, then renamed over `viz/data/run`, so a failed
copy can't damage the current run. Only visible log rows are drawn and
bookkeeping is hidden from the start, so the 141,000-line z7 run stays usable;
its bookkeeping rules are settled here. Slice 1 also creates the living
feature, the test-per-scenario check, and the fixture configs.

`byoi-visualize` passes its arguments on to whichever visualizer it picks.

- **Consumes:** None
- **Produces:**

```ts
type Ms = number; // epoch milliseconds
interface RouterRun { name: string; running: boolean; hasLog: boolean; lastLine: Ms | null }
interface RunMeta { collectedAt: string; routers: RouterRun[] }
interface LogLine { t: Ms; router: string; text: string; bookkeeping: boolean }
interface Bundle { version: 1; meta: RunMeta; lines: LogLine[] }
function collect(chapterDir: string, outDir: string): Promise<RunMeta>;
class NoLabError extends Error {}
function exportRun(runDir: string): Promise<Bundle>;
// GET /api/bundle -> 200 Bundle | 404 {error}
```

Run directory: `run.json` (RunMeta), `docker-compose.yml`,
`logs/<router>.log[.gz]`, `configs/<router>.conf`.

#### Acceptance Verification

| Criterion | Scenarios | Boundary | Command |
| --- | --- | --- | --- |
| M1.1 | Smoke test (assertion) | Browser | `bun test` |
| M1.2 | Collecting writes nothing to the logs (live; also a stub-docker check that only list, inspect and copy commands run, with host containers present); No router chosen; Bookkeeping is hidden at first; bgp-2 still starts its Python visualizer (assertion) | Live, stub docker, browser | `bun test` |
| M1.3 | No lab is running; Another chapter's lab is running | Stub docker, browser | `bun test` |
| M1.4 | bun is not installed | Shell with bun off `PATH` | `bun test` |

</details>

<details>
<summary>📋 <b>Project metadata</b></summary>

- **Blocked by:** None

</details>

### Slice 2: Keep the replay current on a lab students break

#### Problem

Students kill routers, misconfigure them, and keep experimenting, and the
exercise lab doesn't log to a file at all.

#### Solution

Add "Pull latest logs", clear messages for incomplete or large runs, and the
logging header in the exercise config.

#### Slice 2 Milestones

- [x] **M2.1**: pulling adds new lines; a failed pull leaves the current
  replay usable.
- [x] **M2.2**: stopped routers, routers without logs, and logs over 50 MB are
  reported, and the replay still opens.
- [x] **M2.3**: the exercise lab logs from the start, and `--record-data` in
  bgp-1 says recording isn't needed.

<details>
<summary>⚙️ <b>Technical details</b></summary>

- **Consumes:** `collect`, `exportRun`, `Bundle`
- **Produces:** `POST /api/pull` → `200 Bundle`, `404 {error}` (no lab) or
  `502 {error}` (Docker failure). Simultaneous pulls share one collection.
  `RunMeta` gains `warnings: string[]`.

`record_data` in `bin/byoi-rebuild.py` prints the message when the chapter has
`viz/package.json`. The lesson text telling students to keep the header is a one-line addition to
the bgp-1 README.

#### Acceptance Verification

| Criterion | Scenarios | Boundary | Command |
| --- | --- | --- | --- |
| M2.1 | Pulling the latest logs (new lines only; the timeline step lands in slice 4, the view steps in slice 7); A failed pull keeps the current replay; The lab starts after the app | Stub docker, live, browser | `bun test` |
| M2.2 | Logs come from running and killed routers; A router without a log is reported; Large logs | Fixture, stub docker | `bun test` |
| M2.3 | Recording isn't needed in bgp-1 | `record_data` called from a test | `bun test` |
| M2.3 | The exercise lab logs from the start | Shipped config checked by test; behaviour by manual rebuild | `bun test`; `byoi-rebuild` |

</details>

<details>
<summary>📋 <b>Project metadata</b></summary>

- **Blocked by:** Slice 1 (collection and server)

</details>

### Slice 3: Rebuild each session end's state

#### Problem

A session's two ends can disagree for minutes, which no single log shows.

#### Solution

Read the topology from the compose file and the collected configs, then turn
log lines into per-end state, received messages and timers.

#### Slice 3 Milestones

- [x] **M3.1**: all 76 ends, their state changes and the two ends'
  disagreement match the fixtures.
- [x] **M3.2**: hold and keepalive values come from OPENs and configs, and
  neighbors are matched by address.
- [x] **M3.3**: unrecognised lines never stop an export.
- [x] **M3.4**: a restarted router starts with no earlier session state.

<details>
<summary>⚙️ <b>Technical details</b></summary>

- **Consumes:** run directory
- **Produces:**

```ts
interface Topology {
  routers: { name: string; asn: number | null; company: string }[];
  networks: { prefix: string; routers: string[] }[]; // all; the map draws 3+
  addresses: { ip: string; router: string; prefix: string }[];
}
interface SessionEnd {
  router: string; protocol: string; neighbor: string | null;
  neighborRouter: string | null; // neighbor address looked up in addresses
  neighborId: string | null; // from its OPEN; the route table's router ID
  states: { t: Ms; state: string }[]; received: { t: Ms; kind: "KEEPALIVE" | "UPDATE" }[];
  hold: number | null; keepalive: number | null;
}
// Bundle gains: topology: Topology; ends: SessionEnd[]
function stateAt(end: SessionEnd, t: Ms): string | null;
```

The map pairs the two ends of a session by neighbor address. State is cleared
when a router's BIRD starts again. The slice's first task is to find BIRD's
start line in a real restarted log and save that log as a fixture.

#### Acceptance Verification

| Criterion | Scenarios | Boundary | Command |
| --- | --- | --- | --- |
| M3.1 | Every session end comes up at startup; Neighbors drop z7 at their own times; The two ends disagree; Session ends in the triangle run | Export | `bun test` |
| M3.2 | Timers come from the session's own messages; Configured keepalive; Neighbors with learner-chosen protocol names | Export | `bun test` |
| M3.3 | Unrecognised lines | Export | `bun test` |
| M3.4 | Restarted session state (assertion; the scenario completes in slice 6) | Export | `bun test` |

</details>

<details>
<summary>📋 <b>Project metadata</b></summary>

- **Blocked by:** Slice 1 (run directory)

</details>

### Slice 4: Move through time on the map

#### Problem

Session state exists as data, but students can't see it.

#### Solution

Add the timeline, with its activity histogram and play controls, and the map:
company boxes, AS numbers, shared networks, and each session drawn as two
halves.

#### Slice 4 Milestones

- [x] **M4.1**: the app opens on the newest moment with the right map and no
  console errors, and shows what each student config says.
- [x] **M4.2**: the map follows the timeline, and log lines and timeline move
  each other.
- [x] **M4.3**: quiet stretches play quickly while the clock stays real.

<details>
<summary>⚙️ <b>Technical details</b></summary>

- **Consumes:** `Topology`, `SessionEnd`, `stateAt`, `LogLine`
- **Produces:** page state, the only source for what's drawn:

```ts
interface View { t: Ms; router: string | null; prefix: string | null; filter: string[]; tab: "log" | "sessions"; hideBookkeeping: boolean; find: string }
```

#### Acceptance Verification

| Criterion | Scenarios | Boundary | Command |
| --- | --- | --- | --- |
| M4.1 | Opening the app; A student's own config; Only one side is configured | Browser, export | `bun test` |
| M4.2 | The map shows each end's state; Choosing a line; Moving the timeline | Browser | `bun test` |
| M4.3 | Skipping a quiet stretch | Browser | `bun test` |

</details>

<details>
<summary>📋 <b>Project metadata</b></summary>

- **Blocked by:** Slices 2 and 3 (pull behaviour and session state)

</details>

### Slice 5: Find the lines that matter

#### Problem

About 141,000 lines in 20 minutes are too many to read.

#### Solution

Add a toggle for bookkeeping lines, text search, and the shared router filter,
which the map also controls.

#### Slice 5 Milestones

- [x] **M5.1**: showing bookkeeping gives every line unchanged.
- [x] **M5.2**: search and the router filter narrow the log.

<details>
<summary>⚙️ <b>Technical details</b></summary>

- **Consumes:** `LogLine.bookkeeping`, `View`
- **Produces:** None

#### Acceptance Verification

| Criterion | Scenarios | Boundary | Command |
| --- | --- | --- | --- |
| M5.1 | Showing bookkeeping | Browser | `bun test` |
| M5.2 | Finding text; Choosing routers on the map; Removing a router (Log tab steps) | Browser | `bun test` |

</details>

<details>
<summary>📋 <b>Project metadata</b></summary>

- **Blocked by:** Slice 4 (map and view)

</details>

### Slice 6: Watch routing tables rebuild

#### Problem

Students can't see which routes a router has or when its choice changes.

#### Solution

Rebuild routes, best routes and kernel changes from the logs. Add the router's
route table and the follow-a-prefix arrows.

#### Slice 6 Milestones

- [x] **M6.1**: routes, best routes and kernel changes match the fixture, and
  final routes match `birdc`.
- [x] **M6.2**: the route table and follow-prefix arrows show the chosen
  moment; an unknown prefix says so.

<details>
<summary>⚙️ <b>Technical details</b></summary>

- **Consumes:** collected logs, `View`, `Topology`
- **Produces:**

```ts
interface Route { router: string; prefix: string; from: string | null; protocol: string; received: Ms; removed: Ms | null }
interface Best { t: Ms; router: string; prefix: string; route: number | null } // index into routes
interface KernelChange { t: Ms; router: string; prefix: string; change: "added" | "replaced" | "removed" }
// Bundle gains: routes: Route[]; best: Best[]; kernel: KernelChange[]
```

A protocol's new route to a prefix replaces its previous one. Route IDs are
reused, so an ID means the latest import of that prefix with that ID.

#### Acceptance Verification

| Criterion | Scenarios | Boundary | Command |
| --- | --- | --- | --- |
| M6.1 | Routes from a lost session are removed; z8 moves through several best routes to one prefix; A new route from the same neighbor replaces the old one; The kernel's table changes when BIRD says so; A restarted router starts with empty state; final `birdc` comparison (assertion) | Export | `bun test` |
| M6.2 | A router's routes; Following a prefix; Following an unknown prefix | Browser | `bun test` |

</details>

<details>
<summary>📋 <b>Project metadata</b></summary>

- **Blocked by:** Slice 4 (map, view and restart handling from slice 3)

</details>

### Slice 7: See session timing and share a moment

#### Problem

Students need to see the gap before a session drops, and lessons need to link
to it.

#### Solution

Add the Sessions tab and links that reopen a view.

#### Slice 7 Milestones

- [x] **M7.1**: each session end has a row with its states, received messages
  and timers, and no prediction.
- [x] **M7.2**: a page link reopens the router, prefix and moment, and those
  and the filter survive a pull.

<details>
<summary>⚙️ <b>Technical details</b></summary>

- **Consumes:** `SessionEnd`, `View`
- **Produces:** link query `?t=<ms>&router=<name>&prefix=<prefix>`; a missing
  or invalid value falls back to the default view.

#### Acceptance Verification

| Criterion | Scenarios | Boundary | Command |
| --- | --- | --- | --- |
| M7.1 | One row per session end; Choosing routers on the map (Sessions tab step) | Browser | `bun test` |
| M7.2 | Opening a link; Pulling the latest logs (view steps) | Browser | `bun test` |

</details>

<details>
<summary>📋 <b>Project metadata</b></summary>

- **Blocked by:** Slices 5 and 6 (filter, router and prefix choice)

</details>

### Documentation

- [x] `docs/specs/bgp-convergence-visualizer.feature`, grown slice by slice
- [x] `future/bgp-1/README.md`: running the app, keeping the logging header,
  and installing bun

## File Changes

| File | Change |
| --- | --- |
| `future/bgp-1/viz/` (`package.json`, `src/`, `app/`, `test/`, `app/vendor/cytoscape.min.js`) | New app, tests, and copied Cytoscape |
| `future/bgp-1/viz/test/fixtures/` | Moved from this project, plus configs |
| `bin/byoi-visualize` | Runs bun when the chapter has `viz/package.json`; bgp-2 unchanged |
| `bin/byoi-rebuild.py` | `--record-data` message for log-based chapters |
| `future/bgp-1/init/routers/bird.conf` | Logging header |
| `.gitignore` | `future/bgp-1/viz/data/`, `node_modules` |
| `future/bgp-1/README.md`, `DEVELOPMENT.md` | Usage and bun install |
| `docs/specs/bgp-convergence-visualizer.feature` | New living spec |

## Notes

- **After slice 7:** run the MRT test, then choose how to add AS paths
  (ISS-0025).
- **Live lab:** the running lab held hand-written configs, so it was not
  rebuilt. Collection from killed, restarted and growing-log containers was
  checked on throwaway containers instead; a full rebuilt lab is UAT.
- **ADRs:** none. The choices are easy to reverse or explained in the spec.
- **Intent review:** 2026-11-30, by a separate reviewer against the original
  request and later decisions. No omissions except a guided walkthrough, which
  the lesson text owns. UPDATE contents show only as route changes.
