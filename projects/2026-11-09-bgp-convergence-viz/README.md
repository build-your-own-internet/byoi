# BGP convergence visualizer

| Field | Value |
| --- | --- |
| Status | In progress |
| Owner | Peter Banka |
| Created | 2026-11-09 |
| Updated | 2026-11-30 |

## Summary

A browser app for the bgp-1 lab that replays what BGP did, from the routers'
own logs (ISS-0019). AS paths are deferred to ISS-0025.

## Artifacts

| Artifact | Purpose | Status |
| --- | --- | --- |
| [research.md](./research.md) | BIRD logs, timers, bgp-2 visualizer | Complete |
| [spec.md](./spec.md) | Behaviour and acceptance criteria | Draft |
| [plan.md](./plan.md) | Slices and checks | In progress |
| [fixtures](../../future/bgp-1/viz/test/fixtures/) | Real logs used as test data | Committed |

## Next action

Build the slices in order; `plan.md` milestones record progress.
