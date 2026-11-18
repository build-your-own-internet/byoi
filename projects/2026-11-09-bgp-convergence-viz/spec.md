# BGP Convergence Visualizer — Specification

- **Status**: Draft
- **Author**: Peter Banka
- **Created**: 2026-11-09
- **Language**: TypeScript, run by bun (no build step)
- **Issue**: ISS-0019

## Problem Statement

Learners in the bgp-1 chapter can break the 21-router lab (kill a router, cut
it off with iptables, shut a session down) and watch pings recover, but they
can't see what BGP did in between. The evidence exists: every router now logs
everything BIRD does, with millisecond timestamps (ISS-0018). It is spread
across 21 files, about 5 MB within two minutes of startup, and mostly
internal table bookkeeping. Reading it by hand is how this project's own
research worked out why failover took seconds in one experiment and four
minutes in another; a learner shouldn't have to.

The bgp-2 visualizer doesn't fill the gap: it polls `birdc` every 2 s, so it
misses messages, timers and the cause of a session loss, and it assumes
bgp-2's company/AS layout and OSPF.

## Solution

After any experiment on the bgp-1 lab, a learner runs one command that
collects every router's BIRD log (including routers that were killed) and
opens a browser app that replays the run from the moment `byoi-rebuild`
started the network. The replay shows:

- the network map with each BGP session coloured by state, separately for
  each end, because the two ends of a session can disagree for minutes
- BGP messages (OPEN, KEEPALIVE, UPDATE, END-OF-RIB, NOTIFICATION) moving
  along sessions, including messages that were sent and never arrived
- why each session ended: administrative shutdown, the peer's process dying,
  or silence detected by the hold timer
- each session's timers counting down, shown as the window BIRD can actually
  fire in, not a single instant
- any router's routing table at any moment: each prefix, the neighbor it was
  learned from, its AS path, and which route is best
- an event feed in plain language, each event linked to the raw BIRD log line
  behind it
- a timeline with play, pause and speed that plays quiet stretches quickly
  while the clock keeps real time, and links that reopen a given moment

No recorder has to be started beforehand: the logs are the recording.

## User Stories

1. As a learner, I want to replay how the network converged from a cold
   start, so that I can see sessions form and routes spread hop by hop.
1. As a learner, I want to see why a session went down, so that I understand
   the three ways BGP notices a failure and why one of them takes minutes.
1. As a learner, I want to watch the hold and keepalive timers, so that I
   understand what decides how long an outage lasts.
1. As a learner, I want to see each router's routing table and AS paths at
   any moment, so that I can follow how tables rebuild around a failure.
1. As a learner, I want to see the real BGP messages and BIRD log lines
   behind each event, so that I can connect the picture to the protocol and
   to what I'd see on a real router.
1. As a chapter author, I want to replay any experiment after the fact, so
   that I don't have to plan recordings in advance.
1. As a chapter author, I want to link to a specific moment and router, so
   that chapter text can send learners straight to it.

## Acceptance Criteria

Fixtures (captured 2026-11-09 from the bgp-1 lab at commit 32a0c28 and a
three-router test lab built from the same image):

- **z7 fixture**: all 21 router logs from a run where router-z7 was cut off
  with iptables DROP on INPUT, FORWARD and OUTPUT, plus every router's final
  `birdc show protocols all` and `show route all`.
- **triangle fixture**: logs from routers A (AS65001), B (AS65002) and C
  (AS65003) with `hold time 15`, where A shut its session with B down, B was
  cut off with iptables and later restored, and C was killed.

```gherkin
Feature: Collect a lab run

  As a learner
  I want to gather everything the lab's routers logged in one step
  So that I can replay an experiment after it happened

  Scenario: Logs are collected from running and killed routers
    Given the bgp-1 lab was built with byoi-rebuild
    And router-g4 was stopped with docker kill
    When the learner collects the run
    Then the run holds a BIRD log for each of the 21 routers
    And router-g4's log ends before the moment it was killed
    And the run records the lab's routers, networks, addresses and BGP sessions

  Scenario: Collecting doesn't add to the logs
    Given a running bgp-1 lab
    When the learner collects the run
    Then no router's log contains a CLI line written during the collection

  Scenario: A run starts when the network was built
    Given the bgp-1 lab was rebuilt with byoi-rebuild
    When the learner collects the run
    Then each router's log begins at that router's BIRD start in that rebuild
```

```gherkin
Feature: Export a replay bundle

  As a learner
  I want the raw logs turned into a timeline of BGP events
  So that the replay shows what happened without me reading 21 log files

  Background:
    Given the z7 fixture

  Scenario: Every session comes up at startup
    When the run is exported
    Then all 76 session ends (38 sessions) reach Established before 22:51:00
    And each establishment includes OPEN messages with a hold time of 240 s

  Scenario: Neighbors drop a silent router when their hold timers expire
    When the run is exported
    Then these ends of z7's sessions go down with cause "hold timer expired"
      | router | down at      |
      | z8     | 22:54:41.838 |
      | t5     | 22:54:59.560 |
      | z6     | 22:55:07.574 |
      | a4     | 22:55:20.854 |
      | n2     | 22:55:35.012 |
      | z5     | 22:55:39.174 |
      | t6     | 22:55:39.185 |
    And each is followed by a reconnect delay of 60 s

  Scenario: Each end of a session has its own state
    When the run is exported
    Then at 22:54:30.000 z7's end of the z7-t6 session is down
    And t6's end of the z7-t6 session is Established

  Scenario: The moment a router went silent is inferred
    When the run is exported
    Then the bundle reports that z7 went silent between 22:51:57.401 and 22:52:44.982

  Scenario: Hold timer expiry is predicted as a window
    When the run is exported
    Then z8's hold timer for z7 is expected to fire between 22:54:39.388 and 22:55:39.388
    And its actual expiry at 22:54:41.838 falls inside that window

  Scenario: Routes move off a lost session
    When the run is exported
    Then z8 removes the 29 routes it learned from z7 at 22:54:41
    And z8's best route to 2.3.0.0/16 changes from z7 to i2
    And z8's kernel route to 2.3.0.0/16 is replaced at 22:54:41.840

  Scenario: AS paths match BIRD's own routing tables
    When the run is exported
    Then at the time of the final route snapshot, every router's best route to every prefix has the same neighbor and AS path as the snapshot

  Scenario: Expected BIRD errors are explained
    When the run is exported
    Then z8's "Invalid NEXT_HOP attribute - neighbor address 2.8.0.4" lines appear as a refused third-party next hop
    And they are not counted as failures

  Scenario: Every event keeps its source
    When the run is exported
    Then every event links to the raw log line it came from
    And lines the exporter doesn't recognise are kept as raw events and counted
    And the export succeeds
```

```gherkin
Feature: Classify how a session ended

  As a learner
  I want each session loss labelled with its cause
  So that I can tell a shutdown, a crash and a silent failure apart

  Background:
    Given the triangle fixture

  Scenario Outline: The cause of each session loss is identified
    When the run is exported
    Then <end> goes down at <time> with cause "<cause>"

    Examples:
      | end              | time         | cause                                   |
      | A's end of A-B   | 22:50:27.295 | administrative shutdown, Cease sent     |
      | B's end of A-B   | 22:50:27.296 | administrative shutdown, Cease received |
      | A's end of A-B   | 22:50:48.604 | hold timer expired                      |
      | A's end of A-C   | 22:51:45.085 | connection closed, no NOTIFICATION      |

  Scenario: Reconnect delays follow the cause
    When the run is exported
    Then A's end of A-B waits out a 60 s error delay after the hold timer expired
    And A's end of A-C restarts at once, with only the usual 5 s connect delay
```

```gherkin
Feature: Replay a run in the browser

  As a learner
  I want to step through a run on a map of the network
  So that I can see BGP converge instead of reading about it

  Background:
    Given the app is serving the bundle exported from the z7 fixture

  Scenario: The app opens on the network
    When a learner opens the app
    Then the map shows 21 routers and 38 sessions
    And the browser console shows no errors

  Scenario: The map shows each session end's state at the chosen time
    When the learner moves the timeline to 22:55:00.000
    Then z8's and t5's ends of their sessions with z7 show as down
    And z6's, a4's, n2's, z5's and t6's ends of their sessions with z7 show as up

  Scenario: Messages that never arrive are shown
    When the timeline plays through 22:52:44.982
    Then z7's keepalive to a4 is shown leaving z7 and not arriving at a4

  Scenario: A router's routing table at the chosen time
    When the learner opens router z8 at 22:54:42.000
    Then 2.3.0.0/16 is listed as learned from i2 with its AS path and marked best
    And no route is listed as learned from z7

  Scenario: Timers are shown as windows
    When the learner selects z8's end of the z7-z8 session at 22:54:00.000
    Then it shows the time since z7's last message
    And it shows the hold timer's expiry window as 22:54:39.388 to 22:55:39.388

  Scenario: Quiet stretches play quickly
    When the timeline plays from 22:50:00 to 22:51:30 at normal speed
    Then playback takes under 5 seconds
    And the clock shows real lab time throughout

  Scenario: A link reopens the same view
    Given the learner is viewing router z8 at 22:54:41.839
    When the learner opens the page's link in a new tab
    Then the new tab shows router z8 at 22:54:41.839
```

## Testing Seams

- **Export** — raw run directory in, replay bundle out, exercised with
  `bun test` against the z7 and triangle fixtures. Covers collection output
  shape, parsing, cause classification, inferred windows, route and AS-path
  state. Chosen because it is the boundary between the lab and the app, needs
  no Docker, and is deterministic.
- **Browser** — the app served by bun with a fixture bundle, driven by
  Playwright in a headless browser. Covers the replay scenarios and that the
  app loads without console errors.
- The collection scenarios need a live lab; they are checked by hand during
  UAT, not by an automated seam.

## Implementation Decisions

- **Three stages, two contracts.** Collect produces a *run directory*; export
  turns it into a *replay bundle*; the app only reads bundles. Each stage can
  be rerun on its own (export again after a parser fix without a new lab
  run).
- **Run directory contract.** One raw BIRD log per router, copied whether the
  container is running or stopped; the lab topology inputs as they were at
  collection (compose file and router configs); metadata: lab git commit,
  collection time from the containers' clock, container states.
- **Replay bundle contract.** Versioned JSON with: topology (routers with
  ASN, company and addresses; networks with members; sessions as router pairs
  with both ends' protocol names and addresses); a time-ordered event list
  (millisecond timestamp, router, kind, fields, raw-line reference); derived
  facts (per-end session state intervals with cause, best route and AS path
  per router and prefix over time, inferred silent windows, timer expiry
  windows); and parse statistics (recognised and unrecognised line counts).
- **Event vocabulary.** Session state change; message sent or received (OPEN,
  KEEPALIVE, UPDATE, END-OF-RIB, NOTIFICATION with code); route imported from
  a neighbor; best route changed; route exported or withdrawn toward a
  neighbor; kernel route changed; route rejected as an AS-path loop;
  third-party next hop refused; timer delay (connect delay, error backoff);
  CLI command; unrecognised line.
- **Logs are the only runtime source.** No `birdc` polling: with
  `debug commands 2` every poll writes into the logs being recorded, and
  killed routers can't be polled.
- **Best routes come from BIRD, not a reimplementation.** BIRD's own
  best-route announcements name the winning route, which is matched to the
  import that created it. The visualizer never re-runs BGP route selection.
- **AS paths are derived by chaining.** Each bgp-1 router is its own AS and
  passes its best route on unchanged, so a route's AS path is the chain of
  routers it was learned through, each taken at the moment it sent the route
  on. The final `birdc show route all` snapshot is the test oracle. This
  only holds while every router is its own AS with no policy.
- **Session state is per end.** The two ends of a session change state
  independently (in the z7 fixture, z7 dropped t6 at 22:53:57.307 and t6
  kept the session until 22:55:39.185).
- **Timers are windows.** BIRD shortens every BGP timer by a random 0–25%
  each time it starts it, but logs the configured value. The app shows the
  configured value and the window it can actually fire in.
- **Silent periods are inferred.** A router went silent between the last
  message it sent that a peer received and the first one no peer received.
- **One clock.** Every container reads the Docker VM's clock, so the 21 logs
  merge on their own timestamps; the host clock is never used.
- **Runtime.** TypeScript run directly by bun for collection, export and
  serving; bun transpiles the app for the browser on the fly, so there are no
  build artifacts.
- **Expected errors are explained, not hidden.** BIRD's third-party next hop
  `<ERR>` lines stay visible, labelled as expected behaviour on a network
  shared by more than two routers.

## Out of Scope

- Live view while an experiment runs; replay is after the fact.
- Polling `birdc` or any other monitoring during a run.
- Causing failures from the app (killing routers, cutting links, changing
  timers).
- bgp-2 and other chapters, iBGP, OSPF, and ASes spanning several routers.
- IPv6.
- Hosting replays on the course website.

## Capability Spec

- `docs/specs/bgp-convergence-visualizer.md`

## Research

- [research](./research.md)
- [fixtures](./fixtures/) (z7 fixture and triangle fixture)

## Open Questions

- **MRT fallback.** If AS paths derived by chaining don't match the
  snapshot, BIRD's `mrtdump` (every BGP message with full attributes, in
  binary MRT format) is the authoritative alternative. Support in BIRD 3.2
  and the cost of a decoder are unverified.
- **Recording the cause.** The silent window is inferred, but the action
  itself (an iptables rule, `docker kill`) never appears in the logs. Should
  learners be able to stamp a marker ("cut z7") on the timeline?
- **Default or shortened timers.** The 240 s hold time is realistic but makes
  silent-failure demos take minutes; shorter timers make a crisp demo but
  teach different numbers.
- **bun for learners.** Today learners need Docker and Python; this adds bun.
  How is it installed and documented, and does `byoi-visualize` check for it?
- **Entry point.** Does collection hang off `byoi-visualize`, a new `byoi`
  command, or `byoi-rebuild`? What happens to `--record-data` in bgp-1?
- **Relationship to the bgp-2 visualizer.** Reuse its map and styling
  (Cytoscape, layout caching) by copying, sharing, or starting fresh?
- **Log growth.** Logs aren't rotated. How long can a lab run before
  collection or the browser struggles?
- **Acceptance runner.** Cucumber.js would run the Gherkin above directly;
  plain `bun test` cases named after each scenario avoid a dependency.
- **Fixtures in git.** About 1 MB gzipped; commit them, or regenerate from a
  scripted experiment?
