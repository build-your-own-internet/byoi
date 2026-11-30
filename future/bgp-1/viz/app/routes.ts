// Looks up routing tables at a moment.
import { latest, type Best, type Bundle, type KernelChange, type Ms, type Route } from "../src/bundle.ts";

export class RouteTables {
  prefixes: string[];
  private best = new Map<string, Best[]>(); // "router prefix" -> changes
  private kernel = new Map<string, KernelChange[]>();
  private routes = new Map<string, Route[]>(); // router -> routes
  private ids = new Map<string, string | null>();

  constructor(private bundle: Bundle) {
    const group = <T>(into: Map<string, T[]>, key: string, value: T) => {
      const list = into.get(key);
      if (list) list.push(value);
      else into.set(key, [value]);
    };
    for (const b of bundle.best) group(this.best, `${b.router} ${b.prefix}`, b);
    for (const k of bundle.kernel) group(this.kernel, `${k.router} ${k.prefix}`, k);
    for (const r of bundle.routes) group(this.routes, r.router, r);
    for (const e of bundle.ends) this.ids.set(`${e.router} ${e.protocol}`, e.neighborId);
    const numeric = new Intl.Collator("en", { numeric: true });
    this.prefixes = [...new Set(bundle.routes.map((r) => r.prefix))].sort(numeric.compare);
  }

  bestAt(router: string, prefix: string, t: Ms): Route | null {
    const index = latest(this.best.get(`${router} ${prefix}`) ?? [], t)?.route ?? null;
    return index === null ? null : this.bundle.routes[index]!;
  }

  /** Every router's best route to a prefix. */
  bestFor(prefix: string, t: Ms): Route[] {
    return this.bundle.topology.routers.flatMap((r) => this.bestAt(r.name, prefix, t) ?? []);
  }

  routesOf(router: string, prefix: string, t: Ms) {
    return (this.routes.get(router) ?? [])
      .filter((r) => (!prefix || r.prefix === prefix) && r.received <= t && (r.removed === null || t < r.removed))
      .map((route) => ({
        route,
        best: this.bestAt(router, route.prefix, t) === route,
        routerId: this.ids.get(`${router} ${route.protocol}`) ?? null,
      }))
      .sort((a, b) =>
        this.prefixes.indexOf(a.route.prefix) - this.prefixes.indexOf(b.route.prefix) ||
        Number(b.best) - Number(a.best) || a.route.received - b.route.received);
  }

  kernelOf(router: string, prefix: string, t: Ms) {
    return latest(this.kernel.get(`${router} ${prefix}`) ?? [], t);
  }
}
