// Each router's routes, best routes and kernel changes, from its own log. Best
// routes are the ones BIRD announces; nothing here reruns BGP's selection.
import type { Best, KernelChange, LogLine, Ms, Route, RouterRun, SessionEnd } from "./bundle.ts";
import { isStart, parseLine } from "./log.ts";

const IMPORT = /^(\S+)\.ipv4 > (added|updated|replaced|removed)((?: \[[^\]]*\])*) (\S+) ptr .* id (\d+) /;
const BEST = /^master4\.export-best: Announcing change \d+ at (\S+): \S+ \(\d+\) -> \S+ \((\d+)\)$/;
const KERNEL = /^kernel\d+\.ipv4: (\S+) (added to|replaced in|removed from) kernel$/;

export class RouteReader {
  routes: Route[] = [];
  best: Best[] = [];
  kernel: KernelChange[] = [];

  read(router: RouterRun, log: LogLine[], ends: SessionEnd[]) {
    const name = router.name;
    const from = new Map(ends.map((e) => [e.protocol, e.neighborRouter]));
    const live = new Map<string, number>(); // "protocol prefix" -> route
    const byId = new Map<string, number>(); // "prefix id" -> latest route; BIRD reuses ids
    const chosen = new Map<string, number>(); // prefix -> best route

    const end = (key: string, t: Ms) => {
      const index = live.get(key);
      if (index !== undefined) this.routes[index]!.removed = t;
      live.delete(key);
    };
    const endAll = (t: Ms) => {
      for (const key of [...live.keys()]) end(key, t);
      for (const prefix of chosen.keys()) this.best.push({ t, router: name, prefix, route: null });
      chosen.clear();
      byId.clear();
    };

    // BIRD marks best routes twice: on the import itself ("added [best]",
    // "removed [sole]") and, once anything exports from the table, with an
    // announcement. Routes added at boot only get the first.
    const setBest = (t: Ms, prefix: string, route: number | null) => {
      if ((chosen.get(prefix) ?? null) === route) return;
      this.best.push({ t, router: name, prefix, route });
      if (route === null) chosen.delete(prefix);
      else chosen.set(prefix, route);
    };

    for (const { t, text } of log) {
      const body = parseLine(text)?.body;
      if (!body) continue;
      let m: RegExpExecArray | null;
      if (isStart(body)) endAll(t);
      else if ((m = IMPORT.exec(body))) {
        const [, protocol, verb, marks, prefix, id] = m;
        const key = `${protocol} ${prefix}`;
        end(key, t); // a protocol has one route to a prefix: a new one replaces it
        if (verb === "removed") {
          if (marks!.includes("[sole]")) setBest(t, prefix!, null);
          continue;
        }
        live.set(key, this.routes.length);
        byId.set(`${prefix} ${id}`, this.routes.length);
        this.routes.push({
          router: name, prefix: prefix!, protocol: protocol!, from: from.get(protocol!) ?? null,
          received: t, removed: null,
        });
        if (marks!.includes("[best]")) setBest(t, prefix!, this.routes.length - 1);
      } else if ((m = BEST.exec(body))) {
        const [, prefix, id] = m;
        const route = id === "0" ? null : (byId.get(`${prefix} ${id}`) ?? null);
        setBest(t, prefix!, route);
      } else if ((m = KERNEL.exec(body))) {
        const change = m[2]!.split(" ")[0] as KernelChange["change"];
        this.kernel.push({ t, router: name, prefix: m[1]!, change });
      }
    }
    if (!router.running && router.lastLine !== null) endAll(router.lastLine + 1);
  }
}
