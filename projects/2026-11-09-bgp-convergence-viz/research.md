# BGP convergence visualizer for bgp-1: research

- **Date:** 2026-11-09
- **Issue:** `issues/ISS-0019.yml` (depends on `issues/ISS-0018.yml`)
- **Lab:** `future/bgp-1` (`final/` configs), BIRD 3.2.0

## Overview

ISS-0019 asks for an HTML/JS/CSS app that replays how the 21-router bgp-1 lab
converges: which BGP sessions come up and go down (and why), how routing
tables rebuild, what the timers are doing, and what messages pass between
routers. The source of truth is BIRD's own log on every router, from the
moment `byoi-rebuild` starts the network.

This document covers the existing bgp-2 visualizer and what can be reused,
the BIRD 3.2 log format under full debug logging (ISS-0018), how logs can be
collected, and the BGP timer and failure behaviour a learner needs to see.
Everything marked "observed" was captured from the live bgp-1 lab rebuilt at
22:49 UTC on 2026-11-09, or from a throwaway three-router lab built from the
same image.

## Key Concepts

### The bgp-1 lab

- 21 routers, each its own AS. ASN = first octet of the company's address
  block × 100 + router number (Comcast 1xx, Zayo 2xx, Telia 3xx, AWS 4xx,
  Google 8xx, Supercorp 9xx, ISC 10002, Netnod 10102, Verisign 10204)
  (`issues/ISS-0015.yml`).
- One eBGP session per router pair that shares a network: 38 pairs, 76
  sessions, `import all; export all;` (`issues/ISS-0015.yml`,
  `future/bgp-1/final/routers/router-*.conf`). No OSPF and no iBGP (no `ospf`
  in any bgp-1 config).
- Some networks are shared by more than two routers (for example 2.8.0.0/16
  has z8, i2, g3 and v4), so routes can carry a **third-party next hop**: a
  next hop that is not the router that sent the UPDATE
  ([RFC 4271 §5.1.3](https://datatracker.ietf.org/doc/html/rfc4271#section-5.1.3)).
  Observed: z8 learns 102.0.1.0/24 from g3 and i2 with next hop 2.8.0.4
  (router-v4).

### BGP session lifecycle

BGP's finite state machine is Idle → Connect / Active → OpenSent →
OpenConfirm → Established
([RFC 4271 §8](https://datatracker.ietf.org/doc/html/rfc4271#section-8)).
`birdc show protocols` shows BIRD's protocol state (`start`, `up`) plus the
BGP state and last error in the Info column. Observed values: `Established`,
`Idle  BGP Error: Hold timer expired`, `Active  Socket: Connection closed`,
`Connect`.

### Timers

bgp-1 sets no timers, so BIRD's defaults apply
([BIRD 3 BGP options](https://bird.network.cz/?get_doc&v=30&f=bird-6.html)):

| Timer                | Default          | Meaning                                                    |
| -------------------- | ---------------- | ---------------------------------------------------------- |
| `hold time`          | 240 s            | Silence from the peer for this long kills the session      |
| `keepalive time`     | hold / 3 = 80 s  | Interval between KEEPALIVEs                                |
| `startup hold time`  | 240 s            | Hold time before OPENs agree on the real value             |
| `send hold time`     | 2 × hold = 480 s | Session dies if BIRD can't send for this long              |
| `connect delay time` | 5 s              | Wait after protocol start before the first connect         |
| `connect retry time` | 120 s            | Wait before retrying a failed connect                      |
| `error wait time`    | 60, 300 s        | Min/max backoff after an error, growing exponentially      |
| `error forget time`  | 300 s            | Errors further apart than this don't count as a sequence   |
| `graceful restart`   | aware, 120 s     | Announced to peers; BIRD itself doesn't restart gracefully |

Observed on the live z8→z7 session: `Hold timer: 101.930/240`,
`Keepalive timer: 13.654/80`, `Send hold timer: 318.958/480`. The negotiated
hold time also appears in every OPEN log line (`hold=240`).

**Every timer is randomized.** BIRD starts all BGP timers through
`bgp_start_timer`, which subtracts a random 0–25% "as specified in RFC 4271
section 10" (`proto/bgp/bgp.c:930-941` in BIRD master `f7d9bee9a52d`, GitHub
mirror `CZ-NIC/bird`;
[RFC 4271 §10](https://datatracker.ietf.org/doc/html/rfc4271#section-10)).
That covers the hold timer (restarted on every received UPDATE and
KEEPALIVE, `proto/bgp/packets.c:3315`, `:3977-3978`), keepalive, send hold,
connect delay, connect retry and the error backoff (`bgp.c:900-901`,
`:1799-1802`, `:1859`). The log and `birdc` always print the configured
value. Effective ranges with bgp-1's defaults:

| Timer         | Configured | Actually fires after |
| ------------- | ---------- | -------------------- |
| Hold          | 240 s      | 180–240 s            |
| Keepalive     | 80 s       | 60–80 s              |
| Connect delay | 5 s        | 3.75–5 s             |
| Error backoff | 60 s       | 45–60 s              |
| Connect retry | 120 s      | 90–120 s             |

Observed: keepalive 67 s after establishment; connect delay 3.8 s; backoff
48.4 s; hold expiries 182–236 s (see "Live run: z7 cut by iptables"). The
source checked is master, not the 3.2.0 tag; the observations match it.

### Three ways a session ends

| Cause                            | What the neighbor gets                   | Detected                                                                      | Observed                                                             |
| -------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Admin shutdown (`birdc disable`) | BGP NOTIFICATION (Cease)                 | Immediately                                                                   | see "Session-end signatures"                                         |
| Process killed (`docker kill`)   | TCP FIN from the kernel, no NOTIFICATION | Immediately ("Connection closed")                                             | g2 dropped g4 within ms; tcpdump showed `[F.]`, 0 NOTIFICATIONs      |
| Silent loss (iptables DROP)      | Nothing                                  | Hold timer expiry, 180–240 s after the last message (100–240 s after the cut) | Two runs on z7: all 7 neighbors dropped it with `Hold timer expired` |

TCP alone would take far longer to notice silent loss: `tcp_retries2` is 15
on the lab kernel, about 924.6 s
([kernel ip-sysctl](https://docs.kernel.org/networking/ip-sysctl.html)).
After an error, BIRD waits `error wait time` (60 s first) before reconnecting,
so a healed link stays down for at least a minute (observed in the throwaway
lab, see below).

### Convergence

When a session drops, BIRD removes every route learned over it, picks a new
best route per prefix from the remaining candidates (shortest AS path, then
lowest neighbor router ID for these equal-length paths), updates the kernel
table, and sends UPDATEs (new paths or withdrawals) to its other neighbors.
Observed: when z8 dropped z7, all 13 prefixes it had via z7 ended up on i2
(2.8.0.2) and no kernel routes pointed at z7 afterwards.

## Architecture / How It Works

### Existing bgp-2 visualizer

Pipeline, in order:

1. `byoi-rebuild --record-data` runs
   `docker compose up --detach --force-recreate`, then calls `record_data()`
   immediately afterwards (`bin/byoi-rebuild.py:103`,
   `bin/byoi-rebuild.py:115-118`).
1. `record_data()` runs `python -m viz.byoi_viz.pipeline` with
   `--duration D --interval I --routers-dir <config>/routers` from the chapter
   directory,
   and skips if `./viz/byoi_viz` is missing (`bin/byoi-rebuild.py:42-62`).
1. The recorder polls every router in parallel (22 workers) with one
   `docker exec <c> sh -c "birdc show route all; …; birdc show protocols all"`
   per snapshot, every 2 s for 180 s by default, with a 15 s timeout
   (`future/bgp-2/viz/byoi_viz/recorder.py:51-78`, `:82`, `:113-145`).
1. Snapshots go to SQLite `viz/data/run-<ts>.db` (tables `meta`,
   `snapshots`, `routes`, `protocols`) (`recorder.py:28-45`,
   `pipeline.py:84-86`).
1. The exporter collapses snapshots into change events and writes
   `run-<ts>.json`. `pipeline._publish` copies it to `app/run.json`
   (`exporter.py:139-157`, `pipeline.py:31-35`).
1. `http.server` serves `app/` on 127.0.0.1:8089 and opens the browser
   (`pipeline.py:38-57`, `:70`). `byoi-visualize` re-serves the latest run
   (`bin/byoi-visualize`).

`run.json` skeleton (`exporter.py:139-154`):

```json
{
  "topology": {"nodes": [], "segments": [], "links": [], "as_groups": {},
               "org_groups": {}, "orgs": {}, "ip_to_router": {}, "bird": {}},
  "snapshots": [{"seq": 0, "t_ms": 0, "wall": "..."}],
  "seq_count": 90,
  "prefixes": [{"prefix": "1.1.0.0/16", "owner_org": "...", "origins": [],
                "events": {"router-c3": [[0, "eBGP", "router-z6", "2.1.0.6",
                                          "...", "n2-1"]]}}],
  "candidates": {"1.1.0.0/16": {"router-z8": [[0, [["eBGP", "...", "...",
                                                    "...", 0, "...", 1]]]]}},
  "protoStates": {"router-z8": {"bgp_z7": [[0, "up", "Established", 29,
                                             20, 13]]}},
  "legend": []
}
```

The app (`future/bgp-2/viz/app/`) is plain HTML/CSS/JS with vendored
Cytoscape 3.30.2 (`app/index.html:8`). It lays out routers with `cose`
inside org and AS compound nodes and caches positions in localStorage
(`app.js:185-222`). A footer scrubber steps through snapshot indices with
`setInterval` (`app.js:1002-1031`). Per step, the learner picks a prefix and
sees which routers have learned it, with the edge each route arrived over lit
and arrowed (`colorPrefix`, `app.js:345-382`). Inspector panels show a
router's RIB, an edge's routes, an AS summary, a ping path tracer and a
route-selection explainer. Deep links:
`?prefix= ?seq= ?router= ?edge= ?as= ?ping= ?route=` (`app.js:1033-1077`).
There are no tests, only `__main__` smoke runners (`birdc.py:260`,
`configparse.py:170`, `topology.py:268`).

### Topology derivation and bgp-2 coupling

- Wiring comes from `docker network inspect` on `build-your-own-internet-*`
  networks; BGP links from `router-*.conf` regexes (`local … as N`,
  `neighbor IP as N`) (`topology.py:92-163`, `configparse.py:16-22`,
  `:129-145`). This part works on bgp-1 unchanged.
- bgp-2-specific: the org/letter/octet tables with fixed per-org ASNs
  (`topology.py:22-38`), AS inference by flooding OSPF adjacencies
  (`topology.py:165-215`), org → AS → router nesting in the graph
  (`app.js:111-131`, 21 single-router AS boxes on bgp-1), and OSPF/iBGP
  route classes and colours (`birdc.py:68-89`, `app.js:17-44`).
- Known staleness: `bin/byoi-visualize:3-6,18` and `viz/README.md` still
  name `future/border-gateway-protocol` (ISS-0017); the README's note that
  layout is random predates localStorage caching.

### What a log-driven version needs instead

| Need                    | Snapshot viz (bgp-2)              | Log-driven viz (bgp-1)                                                           |
| ----------------------- | --------------------------------- | -------------------------------------------------------------------------------- |
| Source                  | `birdc` every 2 s                 | `/var/log/bird.log` on each router                                               |
| Time axis               | Snapshot index from poll start    | Millisecond wall-clock per line, from BIRD start                                 |
| Session up/down + cause | State at 2 s granularity          | Exact transition plus reason (hold timer, socket closed, Cease)                  |
| Messages                | Not visible                       | OPEN, KEEPALIVE, UPDATE, END-OF-RIB, NOTIFICATION                                |
| Route detail            | AS path, next hop, all candidates | Which neighbor, best or not, sent to which neighbors; **no AS path or next hop** |
| External cause          | Not visible                       | Not visible either: iptables and `docker kill` aren't logged                     |

## BIRD 3.2 log format (observed)

Every line is:

```txt
YYYY-MM-DD HH:MM:SS.mmm [TTTT] <CLASS> source: message
```

`[TTTT]` is a BIRD worker thread number (BIRD 3 is multi-threaded). `<CLASS>`
is `TRACE`, `INFO`, `ERR`, etc. The source is a protocol (`bgp_z7`), a
channel (`bgp_z7.ipv4`), a table or exporter (`master4`,
`master4.export-best`), `device1`, `direct1`, `kernel1` or `CLI`. BGP
protocol names map to neighbors by config (`bgp_z7` = router-z7). The
timestamp format is BIRD 3's default `iso long ms` for logs
([BIRD 3 global options](https://bird.network.cz/?get_doc&v=30&f=bird-3.html)).

What each `debug` flag produces
([BIRD 3 docs](https://bird.network.cz/?get_doc&v=30&f=bird-3.html)):
protocol `states` (up/down/start/stop), `routes` (routes exchanged with the
table), `filters`, `interfaces`, `events` (protocol internals), `packets`
(packets sent and received); channel `states`/`routes`/`filters`; table
`states`/`routes`/`events` (auxiliary processes only).

### Session establishment (observed, z8 ↔ z7)

```txt
22:49:18.368 [0001] <TRACE> bgp_z7: State changed to start
22:49:18.398 [0002] <TRACE> bgp_z7: Connect delayed by 5 seconds
22:49:22.241 [0002] <TRACE> bgp_z7: Incoming connection from 2.7.8.7 (port 52289) accepted
22:49:22.241 [0002] <TRACE> bgp_z7: Sending OPEN(ver=4,as=208,hold=240,id=02050808)
22:49:22.241 [0002] <TRACE> bgp_z7: Got OPEN(as=207,hold=240,id=2.3.0.7)
22:49:22.241 [0002] <TRACE> bgp_z7: Sending KEEPALIVE
22:49:22.241 [0002] <TRACE> bgp_z7: Got KEEPALIVE
22:49:22.241 [0002] <TRACE> bgp_z7: BGP session established
22:49:22.241 [0002] <TRACE> bgp_z7: State changed to up
22:49:22.241 [0002] <TRACE> bgp_z7: Sending END-OF-RIB
22:49:22.241 [0002] <TRACE> bgp_z7: Got END-OF-RIB
22:49:24.422 [0002] <TRACE> bgp_z7: Got UPDATE
22:50:29.910 [0002] <TRACE> bgp_z7: Got KEEPALIVE
```

The local router ID prints in hex in `Sending OPEN` (`02050808` = 2.5.8.8)
and dotted in `Got OPEN`. The outgoing side logs
`Connecting to IP from local address IP` and `Connected` instead of
`Incoming connection`.

### Route lines (observed, z8, prefix 1.1.0.0/16)

```txt
22:49:24.420 [0002] <TRACE> bgp_z6.ipv4 > added [best] 1.1.0.0/16 ptr … (29) src 0L 12G 0S id 91 unicast
22:49:24.420 [0002] <TRACE> master4.export-best: Announcing change 2 at 1.1.0.0/16: … (0) -> … (91)
22:49:24.421 [0002] <TRACE> bgp_g3.ipv4 < added 1.1.0.0/16 ptr … (29) src 0L 12G 0S id 91 unicast
22:49:24.421 [0002] <TRACE> bgp_g3.ipv4 < queued 1.1.0.0/16 12G update
22:49:24.421 [0001] <TRACE> kernel1.ipv4: 1.1.0.0/16 added to kernel
```

- `>` = import into the table from that channel's neighbor; `[best]` marks
  the new best route. `<` = export toward that channel's neighbor;
  `queued … update` / `queued … withdraw` = an UPDATE is scheduled.
- Other verbs seen: `< replaced`, `< removed`, `> freeing`,
  `< rejected by protocol`, `< idempotent withdraw (filtered on export)`,
  `kernel1.ipv4: P added to kernel / replaced in kernel / already in kernel`.
- Loop prevention:
  `bgp_X: update is loop (Our ASN N in AS_PATH), treating as withdraw` (8 times
  on z8 during startup).
- The `(29)` and `id 91` values are internal; no line carries the AS path,
  next hop or the reason one route beat another.

### Benign `<ERR>` lines (observed)

```txt
22:49:22.177 [0002] <ERR> bgp_v4: Invalid NEXT_HOP attribute - neighbor address 2.8.0.4
22:49:22.177 [0002] <ERR> bgp_v4: Invalid route 102.0.1.0/24 withdrawn
```

z8 tried to export 102.0.1.0/24 toward v4 with next hop 2.8.0.4, which is
v4's own address (third-party next hop on 2.8.0.0/16, confirmed with
`birdc show route 102.0.1.0/24 all`), so BIRD sends a withdrawal instead. Nine
such
lines on z8 at startup. Interpretation from the route table; BIRD source not
checked (verify in `proto/bgp/attrs.c`).

### Volume and noise (observed)

- 5.2 MB across 21 routers about 2 minutes after start; z8 had 3,090 lines
  after 45 s and 3,273 after 2 minutes. Steady state is a few lines a minute
  per router (keepalives, `device1: Scanning interfaces` every 10 s).
- Most lines are table and exporter internals (`Export N released`,
  `Updating P, seq N`, `Announcing change`, `Locked at nest/…`). The
  learner-relevant lines are the BGP protocol lines and the `>`/`<` route
  lines above.
- `debug commands 2` logs every `birdc` call (`CLI connect`,
  `CLI: show route …`). A collector that polls `birdc` would pollute the logs it
  reads.

### Session-end signatures (throwaway lab)

A three-router triangle (A AS65001, B AS65002, C AS65003) built from the lab
image with the same logging header, but `hold time 15; keepalive time 5;` so
a run takes two minutes. Script:
`/private/tmp/claude-502/-Users-pbanka-hobby-byoi/7095da99-7094-411b-a1a6-20683f23a8a8/scratchpad/bird-log-lab2.sh`
(scratchpad; may be cleared). Each cause leaves a distinct signature:

**Admin shutdown** (`birdc disable bgp_b` on A, 22:50:27):

```txt
A 22:50:27.295 <TRACE> bgp_b: Shutdown requested
A 22:50:27.295 <TRACE> bgp_b: BGP session closed
A 22:50:27.295 <TRACE> bgp_b: Sending NOTIFICATION(code=6.2)
A 22:50:27.296 <TRACE> bgp_b: Down
B 22:50:27.296 <RMT>   bgp_a: Received: Administrative shutdown
B 22:50:27.297 <TRACE> bgp_a: Started
```

Code 6.2 is Cease / Administrative Shutdown
([RFC 4486](https://datatracker.ietf.org/doc/html/rfc4486)). B restarts
immediately with no error backoff; A re-established 1.8 s after
`birdc enable`.

**Silent loss** (iptables DROP on B, 22:50:38.685):

```txt
A 22:50:48.604 <RMT>   bgp_b: Error: Hold timer expired
A 22:50:48.604 <TRACE> bgp_b: Sending NOTIFICATION(code=4.0)
A 22:50:48.605 <TRACE> bgp_b: State changed to down
A 22:50:48.605 <TRACE> bgp_b: Startup delayed by 60 seconds due to errors
A 22:51:37.029 <TRACE> bgp_b: Started
A 22:51:40.795 <TRACE> bgp_b: BGP session established
```

Code 4.0 is Hold Timer Expired
([RFC 4271 §6.5](https://datatracker.ietf.org/doc/html/rfc4271#section-6.5));
it is sent but can't arrive. B logs the same on its side 1.2 s later (its own
timer). Recovery after `iptables -F` (22:51:01) waited for the backoff:
logged as 60 s, actual 48.4 s; and "Connect delayed by 5 seconds" took
3.8 s (also 3.8 s on the live z8). Both are BIRD's 0–25% timer
randomization (see "Timers"). A dropped B 11.8 s after B's last keepalive,
inside the 11.25–15 s window for `hold time 15`.

**Process killed** (`docker kill` C, 22:51:45.263):

```txt
A 22:51:45.085 <TRACE> bgp_c: Connection closed
A 22:51:45.085 <TRACE> bgp_c: BGP session closed
A 22:51:45.086 <TRACE> bgp_c: State changed to down
A 22:51:45.086 <TRACE> bgp_c: Connect delayed by 5 seconds
```

No NOTIFICATION and no error backoff: A immediately starts retrying. (A's
line is earlier than the marker because the marker was taken by a separate
`docker exec` after the kill command returned.)

**Route changes when a session drops** (A loses B; 10.23.0.0/24 had best via
B and a backup via C):

```txt
A 22:50:48.604 bgp_b.ipv4 > removed 10.12.0.0/24 …
A 22:50:48.604 bgp_b.ipv4 > removed [replaced] 10.23.0.0/24 …
A 22:50:48.605 kernel1.ipv4 < replaced 10.23.0.0/24 …
A 22:50:48.605 bgp_c.ipv4 < queued 10.23.0.0/24 6G withdraw
A 22:50:48.605 kernel1.ipv4: 10.23.0.0/24 replaced in kernel
```

`removed [replaced]` means a backup took over; the kernel route switched to
C in the same millisecond, and A withdrew the prefix from C (it no longer
has a path to offer C that doesn't go through C). `birdc show route` before
and after confirms 10.23.0.0/24 moved from `[bgp_b] * [AS65002i]` to
`[bgp_c] * [AS65003i]`.

### Live run: z7 cut by iptables

The bgp-1 lab rebuilt at 22:49 with full logging; the user applied
`iptables -A INPUT/FORWARD/OUTPUT -j DROP` on router-z7.

**Keepalives into the void.** z7's keepalive to t5 at 22:51:57.401 arrived
(t5 logged `Got KEEPALIVE` the same millisecond); its next one, to a4 at
22:52:44.982, never did. After that z7 kept logging `Sending KEEPALIVE` to
every peer while no neighbor logged a matching `Got KEEPALIVE`. Pairing sent
and received messages across routers pins the cut to that 47 s window, even
though nothing logs the cut itself.

**Hold timer expiries** (`<RMT> bgp_z7: Error: Hold timer expired`, each
followed 2–5 ms later by `Startup delayed by 60 seconds due to errors`):

| Neighbor | Last message from z7 | Dropped z7   | Hold time used |
| -------- | -------------------- | ------------ | -------------- |
| z8       | 22:51:39.388         | 22:54:41.838 | 182.5 s        |
| t5       | 22:51:57.401         | 22:54:59.560 | 182.2 s        |
| z6       | 22:51:29.536         | 22:55:07.574 | 218.0 s        |
| a4       | 22:51:42.225         | 22:55:20.854 | 218.6 s        |
| n2       | 22:51:39.875         | 22:55:35.012 | 235.1 s        |
| z5       | 22:51:46.478         | 22:55:39.174 | 232.7 s        |
| t6       | 22:51:43.191         | 22:55:39.185 | 236.0 s        |

z7 dropped its own seven sessions between 22:53:57.307 (t6) and
22:55:31.121 (z5); its last received message was 22:51:51.802 from n2. A
naive "last message + 240 s" prediction was up to 58 s late for every
neighbor; the randomized range (180–240 s) contains all seven.

**Rerouting.** At its drop, z8 logged 29 `bgp_z7.ipv4 > removed` lines and
replaced 10+ kernel routes in the same millisecond (22:54:41.840), e.g.
`kernel1.ipv4: 2.3.0.0/16 replaced in kernel`. The user saw routing
re-established after the last neighbor dropped z7.

## Log collection

- **When logs start.** BIRD opens `/var/log/bird.log` when it starts, which
  `router-start-up.sh` does as the container boots
  (`future/bgp-1/final/routers/router-start-up.sh`). `byoi-rebuild` always
  recreates containers (`--force-recreate`, `bin/byoi-rebuild.py:103`), so
  each log starts at that rebuild with no older history.
  `docker inspect --format '{{.State.StartedAt}}'` gives each container's
  start in UTC with nanoseconds.
- **Clocks.** All containers share the Docker VM's kernel clock (colima,
  Ubuntu 24.04, kernel 6.8): three routers read back to back gave monotonic
  times about 100 ms apart, matching the `docker exec` round trip. The macOS
  host read about 20 ms behind the VM. Merge router logs on their own
  timestamps; take any "experiment started" marker from inside a container,
  not from the host.
- **Reading.** `docker exec <c> cat /var/log/bird.log` works only on running
  containers. `docker cp <c>:/var/log/bird.log -` also works on stopped
  (killed) containers, as long as they haven't been removed.
- **Restarts.** A stopped container keeps its filesystem, so `docker start`
  after `docker kill` appends to the same log. `router-start-up.sh` deletes
  `/init` after first boot, so a restarted router reuses
  `/etc/bird/bird.conf`.
- **Options for getting logs out:**

| Option                                | Pros                                    | Cons                                                             |
| ------------------------------------- | --------------------------------------- | ---------------------------------------------------------------- |
| Pull after the fact (`docker cp`)     | No lab changes; works on killed routers | Not live; lost if containers are removed                         |
| Stream (`docker exec … tail -F`)      | Live view                               | One process per router; dies with the container                  |
| Bind mount `/var/log` to the host     | Survives container removal; live        | `docker-compose.yml` change for 21 services                      |
| Log to `/proc/1/fd/1` → `docker logs` | `docker logs -f --since` for free       | Unverified that BIRD can write there; mixes with start-up output |

## API Surface / Interface

- `byoi-rebuild [--final | --exercise] [--record-data]` with
  `[--record-duration S] [--record-interval S]` (`bin/byoi-rebuild.py:124-156`).
- `byoi-visualize [--port N]`, default 8089 (`bin/byoi-visualize`,
  `pipeline.py:70`).
- BIRD logging header (`future/bgp-1/final/routers/bird.conf:1-11`):
  `log "/var/log/bird.log" all;`, `debug protocols all;`,
  `debug channels all;`, `debug tables all;`, `debug commands 2;`
- Live state for cross-checks: `birdc show protocols all <name>` (timers,
  last error), `birdc show route <prefix> all` (AS path, next hop, all
  candidates).

## Gotchas & Edge Cases

- BIRD logs only what BIRD sees. The cause of a failure (iptables,
  `docker kill`, a link cut) never appears; a visualizer needs its own marker
  for
  it.
- Route lines lack AS path and next hop. Showing "why this path" needs either
  a `birdc show route all` snapshot (which `debug commands 2` would log) or
  derivation from the topology (next hop = neighbor's address, except for
  third-party next hops on shared networks).
- Silent failures take 180–240 s after the last message to detect with
  default timers (100–240 s after the cut), and reconnection waits 45–60 s
  (`error wait time`, randomized). Either the demo is slow, or the timers are
  shortened and the lesson changes.
- All BIRD timers are randomized down by up to 25%, but logs and `birdc`
  print the configured value. A visualizer that predicts expiry must show a
  window, not a single instant.
- `byoi-cleanup` removes every container whose `docker ps` line contains
  `build-your-own-internet`, image column included (`bin/byoi-cleanup:6`).
  Ad-hoc containers built from the lab image get removed by a rebuild too.
- BIRD needs `/run/bird` for its control socket; `router-start-up.sh`
  creates it. Docker gives `.1` on each network to the bridge gateway.
- Benign `<ERR>` lines (third-party next hop) will alarm learners unless
  explained.
- `bgp-2/viz` assumes bgp-2's org/AS layout and OSPF; reusing it on bgp-1
  without changes gives 21 one-router AS boxes and "Unknown" orgs.

## Trade-offs

- **Fork vs share the viz package.** Copying `bgp-2/viz` into `bgp-1/viz`
  keeps chapters independent (matching how `byoi-rebuild` looks for
  `./viz/`) but duplicates Cytoscape and app code. A shared package would
  need `byoi-rebuild`/`byoi-visualize` to find it outside the chapter.
- **Logs vs snapshots.** Logs give exact timing, causes and messages but no
  AS paths. Snapshots give paths but 2 s resolution, no messages, and (with
  `debug commands 2`) log noise. Combining them gets both, at the cost of two
  data sources.
- **After-the-fact vs live.** Pulling logs after an experiment is the
  simplest and works on killed routers; a live view needs streaming per
  router.
- **Real vs shortened timers.** Defaults (240/80 s) are what learners will
  meet in practice but make silent-failure demos take minutes; short timers
  make crisp demos but differ from real defaults.

## References

- `future/bgp-2/viz/` (README, `byoi_viz/*.py`, `app/`), `bin/byoi-rebuild.py`,
  `bin/byoi-visualize`, `bin/byoi-cleanup`
- `future/bgp-1/final/routers/` (`bird.conf`, `router-*.conf`,
  `router-start-up.sh`), `future/bgp-1/docker-compose.yml`
- `issues/ISS-0015.yml`, `issues/ISS-0017.yml`, `issues/ISS-0018.yml`,
  `issues/ISS-0019.yml`
- BIRD 3 user guide: global options
  <https://bird.network.cz/?get_doc&v=30&f=bird-3.html>, BGP
  <https://bird.network.cz/?get_doc&v=30&f=bird-6.html>
- RFC 4271 (BGP-4): <https://datatracker.ietf.org/doc/html/rfc4271>
- Linux `tcp_retries2`: <https://docs.kernel.org/networking/ip-sysctl.html>
