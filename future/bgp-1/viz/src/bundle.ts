// The replay bundle: what the exporter produces and the app reads.
export type Ms = number; // epoch milliseconds; log timestamps are read as UTC

export interface RouterRun {
  name: string;
  running: boolean;
  hasLog: boolean;
  lastLine: Ms | null;
}

export interface RunMeta {
  collectedAt: string;
  routers: RouterRun[];
  warnings: string[];
}

export interface LogLine {
  t: Ms;
  router: string;
  text: string; // the raw line, unchanged
  bookkeeping: boolean;
}

export interface Topology {
  routers: { name: string; asn: number | null; company: string }[];
  networks: { prefix: string; routers: string[] }[]; // every network with a router
  addresses: { ip: string; router: string; prefix: string }[];
}

/** One router's side of a BGP session: one BIRD protocol. */
export interface SessionEnd {
  router: string;
  protocol: string;
  neighbor: string | null; // address
  neighborRouter: string | null;
  neighborId: string | null; // router ID from the neighbor's OPEN
  states: { t: Ms; state: string | null }[]; // null: BIRD isn't running
  received: { t: Ms; kind: "KEEPALIVE" | "UPDATE" }[];
  hold: number | null; // seconds
  keepalive: number | null;
}

export interface Route {
  router: string;
  prefix: string;
  protocol: string;
  from: string | null; // the neighbor router; null if not learned over BGP
  received: Ms;
  removed: Ms | null;
}

export interface Best {
  t: Ms;
  router: string;
  prefix: string;
  route: number | null; // index into Bundle.routes
}

export interface KernelChange {
  t: Ms;
  router: string;
  prefix: string;
  change: "added" | "replaced" | "removed";
}

/** The value of a time-ordered list at a moment: the last entry at or before it. */
export function latest<T extends { t: Ms }>(entries: T[], t: Ms): T | undefined {
  let low = 0;
  let high = entries.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (entries[mid]!.t <= t) low = mid + 1;
    else high = mid;
  }
  return entries[low - 1];
}

export const stateAt = (end: SessionEnd, t: Ms): string | null => latest(end.states, t)?.state ?? null;

export interface Bundle {
  version: 1;
  meta: RunMeta;
  topology: Topology;
  ends: SessionEnd[];
  routes: Route[];
  best: Best[];
  kernel: KernelChange[];
  lines: LogLine[];
}
