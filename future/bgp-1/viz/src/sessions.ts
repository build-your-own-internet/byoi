// Each session end's state, messages received and timers, from its own log.
import type { LogLine, RouterRun, SessionEnd, Topology } from "./bundle.ts";
import { isStart, parseLine } from "./log.ts";
import type { BgpConfig } from "./topology.ts";

export function readSessions(
  router: RouterRun,
  log: LogLine[],
  config: BgpConfig[],
  topology: Topology,
): SessionEnd[] {
  const ends = new Map<string, SessionEnd>();
  const opens = new Map<string, { sent?: number; got?: number }>();
  for (const { protocol, neighbor } of config) {
    ends.set(protocol, {
      router: router.name,
      protocol,
      neighbor,
      neighborRouter: topology.addresses.find((a) => a.ip === neighbor)?.router ?? null,
      neighborId: null,
      states: [],
      received: [],
      hold: null,
      keepalive: null,
    });
    opens.set(protocol, {});
  }

  for (const { t, text } of log) {
    const parsed = parseLine(text);
    if (!parsed) continue;
    if (isStart(parsed.body)) {
      for (const end of ends.values()) if (end.states.length) end.states.push({ t, state: null });
      continue;
    }
    const m = /^([^\s.:]+): (.*)$/.exec(parsed.body);
    const end = m && ends.get(m[1]!);
    if (!end) continue;
    const message = m[2]!;
    const state = /^State changed to (\w+)/.exec(message);
    if (state) end.states.push({ t, state: state[1]! });
    const got = /^Got (KEEPALIVE|UPDATE)\b/.exec(message);
    if (got) end.received.push({ t, kind: got[1] as "KEEPALIVE" | "UPDATE" });
    const open = /^(Sending|Got) OPEN\(.*\bhold=(\d+),id=([\w.]+)/.exec(message);
    if (open) {
      opens.get(end.protocol)![open[1] === "Got" ? "got" : "sent"] = Number(open[2]);
      if (open[1] === "Got") end.neighborId = open[3]!;
    }
  }

  for (const end of ends.values()) {
    const { sent, got } = opens.get(end.protocol)!;
    if (sent !== undefined && got !== undefined) {
      end.hold = Math.min(sent, got);
      const configured = config.find((c) => c.protocol === end.protocol)!.keepalive;
      end.keepalive = configured ?? Math.floor(end.hold / 3); // BIRD's default
    }
    // A stopped router logs nothing more, so its last state no longer holds.
    if (!router.running && router.lastLine !== null && end.states.length) {
      end.states.push({ t: router.lastLine + 1, state: null });
    }
  }
  return [...ends.values()];
}
