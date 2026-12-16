# BGP Convergence Visualizer — Specification

| Field | Value |
| --- | --- |
| Status | Draft |
| Author | Peter Banka |
| Created | 2026-11-09 |
| Language | TypeScript, run by bun (no build step) |
| Issue | ISS-0019 (depends on ISS-0018) |

## Development Brief

Build a browser app for the bgp-1 lab that replays what BGP did, from the
routers' own BIRD logs. It shows the evidence and leaves the diagnosis to the
student and the lesson text. The layout is agreed: mockup B, "Logs first", in
the [mockups](https://claude.ai/artifact/6wQWM38phQUXYrtoCWNYYc) (private
link). AS paths, which the mockup shows, are deferred to ISS-0025 until this app
works.

## Problem Statement

A learner can break the 21-router lab and watch pings recover, but can't see
what BGP did in between. The evidence is spread over 21 log files, about 13 MB
after 20 minutes, most of it BIRD's internal bookkeeping. The bgp-2
visualizer doesn't help: it polls every 2 s, so it misses messages and
millisecond changes, and it assumes bgp-2's layout and OSPF.

## Solution

From `future/bgp-1`, `byoi-visualize` copies every router's log, works out
the state of the network at every moment, and opens a replay in the browser.
The replay puts the merged logs beside a map of BGP sessions and one router's
routes, all tied to the same timeline. A button pulls the latest logs while
the lab keeps running.

## User Stories

1. As a learner, I want all routers' logs merged and filterable, so that I
   can follow one event across the network.
2. As a learner, I want each session's two ends shown separately over time,
   so that I can see them disagree after a silent failure.
3. As a learner, I want each end's timers and received messages on a
   timeline, so that I can work out why a session took minutes to drop.
4. As a learner, I want a router's routes at any moment, with the one BIRD
   chose, so that I can see its table rebuild.
5. As a learner, I want to follow one prefix across the map, so that I can
   watch routers move to new paths.
6. As a learner, I want to pull fresh logs after trying something, so that I
   can keep experimenting on a running lab.
7. As a chapter author, I want to link to a moment, router and prefix, so
   that lesson text can send learners straight to it.

## Acceptance Criteria

Two sets of real logs are the test data, both in [fixtures](../../future/bgp-1/viz/test/fixtures/):

- **z7 run:** all 21 routers from a run where router-z7 was cut off with
  iptables, plus each router's final `birdc` output.
- **Triangle run:** a separate three-router lab (A, B, C) with one
  administrative shutdown, one silent cut and one killed router.

A **session end** is one router's side of a session. BIRD runs each end as
its own protocol: on z8, `bgp_z7` is z8's end of its session with z7. An end
**leaves the up state** at the first `State changed to` line after `up`; on
screen it is established only while up. A **quiet stretch** has no log line
except KEEPALIVEs and bookkeeping.

```gherkin
Feature: Collect the lab's logs

  Rule: Every router is accounted for

    Scenario: Logs come from running and killed routers
      Given the bgp-1 lab was built with "byoi-rebuild --final"
      And router-g4 was stopped with docker kill
      When the learner runs byoi-visualize
      Then the run holds a BIRD log for each of the 21 routers
      And the app shows router-g4 as stopped, with the time of its last log line

    Scenario: A router without a log is reported
      Given router-z8 has no BIRD log
      When the learner runs byoi-visualize
      Then the replay opens with the other 20 routers' logs
      And the app names router-z8 as having no log

  Rule: Collecting leaves the evidence alone

    Scenario: Collecting writes nothing to the logs
      Given a running bgp-1 lab
      When the learner runs byoi-visualize
      Then no router's log gains a line because of the collection

  Rule: A running replay can be refreshed

    Scenario: Pulling the latest logs
      Given byoi-visualize is serving a replay of a running lab
      When the learner presses "Pull latest logs"
      Then the replay includes lines written since the previous pull
      And the timeline moves to the newest moment
      And the chosen router, prefix and filter stay as they were

    Scenario: A failed pull keeps the current replay
      Given byoi-visualize is serving a replay
      And Docker can't be reached
      When the learner presses "Pull latest logs"
      Then the app says the pull failed and why
      And the current replay stays usable

  Rule: The map shows the lab the student built

    Scenario: A student's own config
      Given neither router-c2's nor router-c3's config names the other
      When the learner runs byoi-visualize
      Then the map shows no session between c2 and c3

    Scenario: Only one side is configured
      Given router-c2's config names c3 but router-c3's doesn't name c2
      When the learner runs byoi-visualize
      Then the map shows c2's end of the session and no end for c3

    Scenario: Another chapter's lab is running
      Given the running router containers were built from another chapter
      When the learner runs byoi-visualize in future/bgp-1
      Then the app opens with no replay, as if no lab were running

    Scenario: The exercise lab logs from the start
      Given the bgp-1 lab was built with "byoi-rebuild"
      When router-c2 starts with the config the exercise ships
      Then router-c2 writes every BIRD message to its BIRD log

  Rule: Missing prerequisites and large logs are explained

    Scenario: No lab is running
      Given no bgp-1 router container exists
      When the learner runs byoi-visualize
      Then the app opens with no replay
      And it says how to build the lab and start a new test

    Scenario: The lab starts after the app
      Given the app is open with no replay
      And the bgp-1 lab has since been built
      When the learner presses "Pull latest logs"
      Then the replay opens

    Scenario: bun is not installed
      Given bun is not installed
      When the learner runs byoi-visualize in future/bgp-1
      Then it exits with a failure status
      And it prints the command that installs bun

    Scenario: Large logs
      Given the routers' logs total more than 50 MB
      When the learner runs byoi-visualize
      Then it warns about the size and still opens the replay

    Scenario: Recording isn't needed in bgp-1
      When the learner runs "byoi-rebuild --final --record-data" in future/bgp-1
      Then the lab is built
      And byoi-rebuild says recording isn't needed because the logs are the recording
```

```gherkin
Feature: Rebuild network state from BIRD logs

  Rule: Session state belongs to one end

    Background:
      Given the z7 run

    Scenario: Every session end comes up at startup
      When the run is exported
      Then all 76 session ends are up before 22:49:40.000

    Scenario Outline: Neighbors drop z7 at their own times
      When the run is exported
      Then <router>'s end of its session with z7 leaves the up state at <time>

      Examples:
        | router | time         |
        | z8     | 22:54:41.838 |
        | t5     | 22:54:59.560 |
        | z6     | 22:55:07.574 |
        | a4     | 22:55:20.854 |
        | n2     | 22:55:35.012 |
        | z5     | 22:55:39.174 |
        | t6     | 22:55:39.185 |

    Scenario: The two ends disagree
      When the run is exported
      Then at 22:54:30.000 z7's end of the z7-t6 session is not up
      And at 22:54:30.000 t6's end of the z7-t6 session is up

    Scenario: Timers come from the session's own messages
      When the run is exported
      Then z8's end of the z7-z8 session has a hold time of 240 s and a keepalive interval of 80 s
      And at 22:54:00.000 its last message received is at 22:51:39.388

    Scenario: Configured keepalive
      Given the triangle run, whose configs set hold time 15 and keepalive time 5
      When the run is exported
      Then A's end of A-B has a hold time of 15 s and a keepalive interval of 5 s

    Scenario: Neighbors with learner-chosen protocol names
      Given a run whose config names z8's protocol for z7 "upstream"
      When the run is exported
      Then "upstream" is z8's end of the z7-z8 session

  Rule: Every way a session ends is read

    Scenario Outline: Session ends in the triangle run
      Given the triangle run
      When the run is exported
      Then <end> leaves the up state at <time>
      And the log shows "<line>" at that time

      Examples:
        | end            | time         | line                              |
        | A's end of A-B | 22:50:27.295 | Shutdown requested                |
        | B's end of A-B | 22:50:27.296 | Received: Administrative shutdown |
        | A's end of A-B | 22:50:48.604 | Error: Hold timer expired         |
        | A's end of A-C | 22:51:45.085 | Connection closed                 |

  Rule: Routes and best routes are the ones BIRD logged

    Background:
      Given the z7 run

    Scenario: Routes from a lost session are removed
      When the run is exported
      Then z8 removes 29 routes learned from z7 at 22:54:41.839

    Scenario: z8 moves through several best routes to one prefix
      When the run is exported
      Then z8's best route to 2.3.0.0/16 changes as follows
        | time         | learned from |
        | 22:49:22.241 | z7           |
        | 22:54:41.839 | z6           |
        | 22:55:07.577 | z5           |
        | 22:55:39.176 | z6           |
        | 22:55:39.180 | i2           |

    Scenario: A new route from the same neighbor replaces the old one
      When the run is exported
      Then at 22:55:08.000 z8 has exactly one route to 2.3.0.0/16 learned from z6
      And it was received at 22:55:07.577

    Scenario: The kernel's table changes when BIRD says so
      When the run is exported
      Then z8's kernel route to 2.3.0.0/16 is replaced at 22:54:41.840

    Scenario: A restarted router starts with empty state
      Given a log in which BIRD stops without removing its routes and later starts again
      When the run is exported
      Then no route or session state from before the restart remains after it

  Rule: No log line is lost

    Scenario: Unrecognised lines
      Given a log containing a line the exporter doesn't recognise
      When the run is exported
      Then the export succeeds
      And the line appears in the log view when bookkeeping is shown
```

```gherkin
Feature: Replay a run in the browser

  Background:
    Given the app is serving the z7 run

  Rule: The replay opens on the network as it is now

    Scenario: Opening the app
      When a learner opens the app
      Then the map shows 21 routers grouped by company with their AS numbers
      And the map shows 38 sessions and the 6 networks shared by three or more routers
      And no host and no network with only one router is shown
      And the timeline is at the newest moment
      And the browser console shows no errors

  Rule: Everything on screen shows the chosen moment

    Scenario: The map shows each end's state
      When the learner moves the timeline to 22:55:00.000
      Then z8's and t5's ends of their sessions with z7 show as not established
      And z6's, a4's, n2's, z5's and t6's ends show as established

    Scenario: A router's routes
      When the learner opens router z8 for prefix 2.3.0.0/16 at 22:54:42.000
      Then the routes are
        | from | best | router ID | received     |
        | z6   | yes  | 2.1.0.6   | 22:49:22.644 |
        | z5   |      | 2.5.6.5   | 22:49:22.661 |
        | i2   |      | 2.8.0.2   | 22:54:41.845 |

    Scenario: Following a prefix
      When the learner follows 2.3.0.0/16 at 22:54:42.000
      Then the map shows z8's best route pointing to z6
      And it marks z7, t5 and t6 as directly attached

    Scenario: Following an unknown prefix
      When the learner follows 192.0.2.0/24
      Then the app says no router has a route to it

  Rule: The log view and the timeline move together

    Scenario: Choosing a line
      When the learner clicks z8's "Error: Hold timer expired" line at 22:54:41.838
      Then the timeline moves to 22:54:41.838

    Scenario: Moving the timeline
      When the learner moves the timeline to 22:54:41.838
      Then the log view scrolls to and highlights the first line at or after that time
      And earlier and later lines stay reachable by scrolling

    Scenario: Bookkeeping is hidden at first
      When a learner opens the app
      Then the log view shows messages, session state changes, route changes and errors
      And it shows no "already in kernel" line

    Scenario: Showing bookkeeping
      When the learner turns off "Hide bookkeeping lines"
      Then the log view shows every line of the selected routers' logs unchanged

    Scenario: Finding text
      When the learner searches for "Hold timer expired"
      Then the log view shows only lines containing that text

  Rule: One router filter covers both tabs

    Scenario: No router chosen
      When a learner opens the app
      Then the Log tab shows lines from all 21 routers

    Scenario: Choosing routers on the map
      When the learner clicks z7 and then z8 on the map
      Then the Log tab shows only z7's and z8's lines
      And the Sessions tab shows only session ends on z7 or z8

    Scenario: Removing a router
      Given the filter holds z7 and z8
      When the learner removes z7
      Then the Log tab shows only z8's lines

  Rule: The Sessions tab shows timing without predicting

    Scenario: One row per session end
      Given the filter holds z8
      When the learner opens the Sessions tab at 22:54:00.000
      Then the bgp_z7 row shows hold time 240 s, keepalive 80 s and last message in 22:51:39.388
      And the row has a mark at each KEEPALIVE and UPDATE z8 received from z7
      And no expiry time or countdown is shown

  Rule: Quiet stretches play quickly

    Scenario: Skipping a quiet stretch
      Given "Skip quiet stretches" is on
      When the timeline plays the quiet stretch from 22:50:00 to 22:51:30
      Then playback takes under 10 seconds
      And the clock shows real lab time throughout

  Rule: A link reopens a view

    Scenario: Opening a link
      Given the learner is viewing router z8 and prefix 2.3.0.0/16 at 22:54:41.839
      When the learner opens the page's link in a new tab
      Then the new tab shows the same router, prefix and moment
```

## Testing Seams

| Boundary | What to verify |
| --- | --- |
| Export: run directory in, replay bundle out (`bun test`) | Session, route and best-route state from both fixtures, with no Docker. The final `birdc` output is an independent check on routes. |
| Browser: the app served from a fixture (Playwright) | The replay scenarios, and that the page loads with no console errors. |
| Collection: `byoi-visualize` against Docker | One end-to-end test against a live lab covers collecting, serving and pulling; it is visibly skipped when no lab is running. Missing bun, no lab, failed pulls and log size don't need a lab. |

Tests are named after the scenarios they cover; there is no Cucumber. No
`birdc` output exists from mid-convergence, so state there is checked against
the log lines only.

The triangle and z7 runs need their router configs added: z7's from commit
`32a0c28`, the triangle's from its script. Scenarios about restarts, missing
or unrecognised log content, and renamed protocols use small altered copies of
these logs.

## Implementation Decisions

### The logs are the only source

The app never polls `birdc`: with `debug commands 2` each poll would write
into the logs being studied, and killed routers can't answer. Logs aren't
rotated, because rotation would discard the start of the run.

### The app shows what BIRD logged

It doesn't name the cause of a failure, infer when a router went silent, or
predict when a timer will fire. State and protocol names on screen are
BIRD's own, so they match the logs and `birdc`.

### Best routes come from BIRD

BIRD announces each best-route change with a route ID, which is matched to
the import that created it. BIRD reuses route IDs, so an ID means the latest
import of that prefix with that ID. Routes added while BIRD boots aren't
announced, so BIRD's `[best]` and `[sole]` marks on import lines count too.
The app doesn't rerun BGP's route selection.

### Timers are the configured ones

Hold time is the lower of the two OPEN messages' values. Keepalive is the
config's value, or a third of the hold time
([BIRD's default](https://bird.network.cz/?get_doc&v=30&f=bird-6.html)). The
lab keeps BIRD's defaults.

### Neighbors are matched by address

A protocol is tied to a neighbor by the `neighbor` address in its config,
not by its name, because learners choose names.

### Two contracts: run directory and replay bundle

<details>
<summary>What each holds</summary>

A run directory holds the raw logs, the compose file, the router configs,
container states and the collection time. A replay bundle is versioned JSON:
topology, time-ordered events, session and route state over time, and log
lines tagged as bookkeeping or not. A saved run can be exported again after
a parser fix. Hidden lines stay available to the log view; how they reach
the browser is the plan's choice. This replaces the earlier idea of only
counting them, which couldn't support showing every line.

</details>

### Where the map comes from

Networks come from the compose file. Sessions and AS numbers come from each
router container's own BIRD config, so the map shows what the student built.
"Directly attached" comes from routes BIRD logs from its `direct` protocol.
Companies are named from router letters.

### One clock

All containers read one kernel clock (the Docker VM's, or the host's on
Linux), so logs merge on their own timestamps, keeping file order within a
router. "Received" times are log times; `birdc` can show a slightly different
one (1.1 s apart for z8's route from i2).

### A fresh app in bgp-1

It is separate from the bgp-2 visualizer, which stays unchanged. It copies
bgp-2's bundled Cytoscape 3.30.2. `byoi-visualize` picks the visualizer by
what the chapter ships. Learners install bun on the host.

## Out of Scope

- Live streaming, polling `birdc`, and recording before an experiment.
- AS paths (ISS-0025).
- Reopening earlier runs when no lab is running.
- Finding or marking the cause of a failure, and predicting timers.
- Animating messages along sessions.
- Causing failures from the app.
- bgp-2, iBGP, OSPF, an AS with several routers, and IPv6.
- Hosting replays on the course website.

## Behavioural Delta

Baseline: `docs/specs/bgp-convergence-visualizer.feature` at
[`95f2eab`](https://github.com/build-your-own-internet/byoi/blob/95f2eab5583ebdd3e6be9e13e064f5853700a077/docs/specs/bgp-convergence-visualizer.feature).

UAT feedback (2026-12-02): clicking a log line moved the timeline but left
the routes panel on whichever router was chosen before, and the panel showed
one router even when the filter held several. The learner also asked to click
a route in the routes panel and see where it goes on the map, to maximize
each panel (with the usual icons), to see the networks the map doesn't draw by
hovering, and for the page to follow the system's light or dark mode. The speed menu also changes
from 1×, 10× and 60× to 0.1×, 0.5×, 1× and 10× (no scenario covers it).

### MODIFIED

Baseline:

```gherkin
    Scenario: Choosing a line
      Given the app is serving the z7 run
      When the learner clicks z8's "Error: Hold timer expired" line at 22:54:41.838
      Then the timeline moves to 22:54:41.838
```

Updated:

```gherkin
    Scenario: Choosing a line
      Given the app is serving the z7 run
      When the learner clicks z8's "Error: Hold timer expired" line at 22:54:41.838
      Then the timeline moves to 22:54:41.838
      And the routes panel shows z8's routes
```

### ADDED

```gherkin
    Scenario: Routes of every chosen router
      Given the filter holds a4 and c3
      When the learner looks at the routes panel
      Then it shows a4's routes and then c3's routes, each under its router's name
```

```gherkin
    Scenario: Showing a route on the map
      Given the app is serving the z7 run at 22:54:42.000
      When the learner clicks z8's route to 2.3.0.0/16 learned from z5
      Then the map draws that route from z8 to z5
      And then z5's best route to 2.3.0.0/16, from z5 to z7
      And it marks z7, which is directly attached to 2.3.0.0/16, as the route's end
      When the learner clicks the same route again
      Then the map draws no route
```

```gherkin
    Scenario: Naming the networks the map doesn't draw
      Given the app is serving the z7 run
      When the learner hovers over z7
      Then the map lists z7's networks, including 2.7.8.0/24 with z8
      When the learner hovers over z8's end of its session with z7
      Then the map names their shared network, 2.7.8.0/24

    Scenario: Maximizing a panel
      Given the app is serving the z7 run
      When the learner maximizes the map
      Then the map fills the page and the log and routes panels are hidden
      When the learner presses Escape
      Then the log, map and routes panels are all shown again
```

```gherkin
    Scenario: Following the system's light or dark mode
      Given the learner's system is set to dark mode
      When the learner opens the app
      Then the page and the map use dark colours
      When the system switches to light mode
      Then the page and the map switch to light colours without a reload
```

## Living Specifications

- `docs/specs/bgp-convergence-visualizer.feature` (new; no baseline): all
  three features above. Changed by the Behavioural Delta above.

## Research

- [research](./research.md)

## Open Questions

None. AS paths are deferred work, tracked in ISS-0025.
