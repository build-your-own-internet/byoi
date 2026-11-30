// Reads BIRD 3 log lines: "2026-11-09 22:54:41.838 [0002] <RMT> bgp_z7: message".
import type { LogLine, Ms } from "./bundle.ts";

const LINE = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d\.\d{3}) \[\w+\] <(\w+)> (.*)$/;

export interface Parsed {
  t: Ms;
  cls: string;
  body: string;
}

export function parseLine(text: string): Parsed | null {
  const m = LINE.exec(text);
  if (!m) return null;
  const t = Date.parse(`${m[1]}T${m[2]}Z`);
  return Number.isNaN(t) ? null : { t, cls: m[3]!, body: m[4]! };
}

// What a learner sees by default: messages, session changes, route changes and
// errors. Everything else is BIRD's internal bookkeeping.
/** The first thing BIRD logs each time it starts. */
export const isStart = (body: string) => /^master\d+\.export-best: Exporter init$/.test(body);

const BUILT_IN = /^(device|kernel|static|master|CLI)/;
const PROTOCOL_NOISE =
  /^(Scheduling packet|Starting|Started|Initializing|initialized rte_src|new rte_src|rte_src owner|Requesting listen|Listening socket|Enqueueing|Processing interface)/;

export function isBookkeeping({ cls, body }: Parsed): boolean {
  if (cls !== "TRACE") return body.startsWith("CLI");
  if (/^master\d+\.export-best: Announcing change/.test(body)) return false;
  if (/^kernel\d+\.ipv[46]: \S+ (added to|replaced in|removed from) kernel/.test(body)) return false;
  const route = /^(\S+)\.ipv[46] ([<>]) (\S+)/.exec(body);
  if (route) {
    const [, protocol, direction, verb] = route;
    if (BUILT_IN.test(protocol!)) return true;
    return direction === ">" ? verb === "freeing" : verb !== "queued";
  }
  const own = /^([^\s.:]+): (.*)$/.exec(body);
  if (!own || BUILT_IN.test(own[1]!) || own[1]!.startsWith("direct")) return true;
  return PROTOCOL_NOISE.test(own[2]!);
}

/** One router's log, in file order. Lines without a timestamp keep the previous line's. */
export function readLog(router: string, content: string): LogLine[] {
  const lines: LogLine[] = [];
  let t: Ms | null = null;
  for (const text of content.split("\n")) {
    if (text === "") continue;
    const parsed = parseLine(text);
    if (parsed) t = parsed.t;
    lines.push({ t: t ?? 0, router, text, bookkeeping: parsed ? isBookkeeping(parsed) : true });
  }
  const first = lines.find((l) => l.t > 0)?.t ?? 0;
  for (const line of lines) if (line.t === 0) line.t = first;
  return lines;
}

/** Merges logs by time. A router's own lines never change order. */
export function mergeLogs(logs: LogLine[][]): LogLine[] {
  const keyed: { key: Ms; line: LogLine }[] = [];
  for (const log of logs) {
    let key = 0;
    for (const line of log) {
      key = Math.max(key, line.t);
      keyed.push({ key, line });
    }
  }
  return keyed.sort((a, b) => a.key - b.key).map((k) => k.line);
}
