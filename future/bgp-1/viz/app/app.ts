import type { Bundle, Route } from "../src/bundle.ts";
import { RouteTables } from "./routes.ts";
import { LogView } from "./log-view.ts";
import { NetworkMap } from "./map.ts";
import { SessionRows } from "./sessions.ts";
import { Timeline } from "./timeline.ts";

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const clock = (t: number) => new Date(t).toISOString().slice(11, 23);

const log = new LogView($("log"), $("log-space"), $("log-rows"));
let hasReplay = false;
let map: NetworkMap | null = null;
let bundle: Bundle | null = null;
let tables: RouteTables | null = null;
let sessions: SessionRows | null = null;
const view = { router: "", prefix: "", filter: [] as string[], hideBookkeeping: true, find: "", picked: null as Route | null };

function showLog() {
  if (!bundle) return;
  const find = view.find.toLowerCase();
  log.show(
    bundle.lines.filter(
      (l) =>
        !(view.hideBookkeeping && l.bookkeeping) &&
        (view.filter.length === 0 || view.filter.includes(l.router)) &&
        (find === "" || l.text.toLowerCase().includes(find) || l.router === find),
    ),
  );
  log.goTo(timeline.t);
}

function showTab(tab: "log" | "sessions") {
  $("tab-log").setAttribute("aria-pressed", String(tab === "log"));
  $("tab-sessions").setAttribute("aria-pressed", String(tab === "sessions"));
  $("log").hidden = $("log-hint").hidden = tab !== "log";
  $("sessions").hidden = tab !== "sessions";
  for (const tool of document.querySelectorAll<HTMLElement>(".log-tool")) tool.hidden = tab !== "log";
  if (tab === "log") log.goTo(timeline.t);
}
$("tab-log").addEventListener("click", () => showTab("log"));

// Each panel can fill the page; Escape or its button puts it back.
const icon = (points: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${points}</svg>`;
const EXPAND = icon('<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>');
const COLLAPSE = icon('<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/>');
const PANEL_NAMES: Record<string, string> = { log: "the log", map: "the map", routes: "the routes" };
function paintMaxButtons() {
  for (const button of document.querySelectorAll<HTMLButtonElement>(".max")) {
    const on = $("replay").dataset.max === button.dataset.panel;
    const label = on ? "Restore all panels" : `Maximize ${PANEL_NAMES[button.dataset.panel ?? ""]}`;
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", label);
    button.title = label;
    button.innerHTML = on ? COLLAPSE : EXPAND;
  }
}
paintMaxButtons();
function maximize(panel: string) {
  const main = $("replay");
  if (main.dataset.max === panel || !panel) delete main.dataset.max;
  else main.dataset.max = panel;
  paintMaxButtons();
  if (main.dataset.max === "log" || !main.dataset.max) log.goTo(timeline.t);
}
for (const button of document.querySelectorAll<HTMLButtonElement>(".max")) {
  button.addEventListener("click", () => maximize(button.dataset.panel ?? ""));
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("replay").dataset.max) maximize("");
});
$("tab-sessions").addEventListener("click", () => showTab("sessions"));

// The page's link always reopens this router, prefix and moment.
let linkTimer: ReturnType<typeof setTimeout> | undefined;
function saveLink() {
  clearTimeout(linkTimer);
  linkTimer = setTimeout(() => {
    const query = new URLSearchParams({ t: String(timeline.t), router: view.router });
    if (view.prefix) query.set("prefix", view.prefix);
    history.replaceState(null, "", `?${query}`);
  }, 150);
}

function openLink() {
  const query = new URLSearchParams(location.search);
  const prefix = query.get("prefix") ?? "";
  if (/^[0-9a-fA-F.:]+\/\d+$/.test(prefix)) {
    view.prefix = prefix;
    $<HTMLInputElement>("prefix").value = prefix;
  }
  const router = query.get("router") ?? "";
  if (bundle?.topology.routers.some((r) => r.name === router)) setRouter(router);
  const t = Number(query.get("t"));
  if (t) timeline.set(t);
}

// The clicked route, then each next router's best route to the same prefix, until
// a router that is directly attached to it, has no route, or is already on the path.
function pickedPath(t: number): Route[] {
  const start = view.picked;
  if (!start || !tables || start.received > t || (start.removed !== null && t >= start.removed)) return [];
  const path = [start];
  const seen = new Set([start.router]);
  for (let next = start.from; next && !seen.has(next); ) {
    seen.add(next);
    const best = tables.bestAt(next, start.prefix, t);
    if (!best) break;
    path.push(best);
    next = best.from;
  }
  return path;
}

function showRoutes() {
  if (!bundle || !tables) return;
  const t = timeline.t;
  const known = tables.prefixes.includes(view.prefix);
  const best = view.prefix ? tables.bestFor(view.prefix, t) : [];
  map?.showFollowed(best);
  $("follow-note").hidden = !view.prefix || best.length > 0;
  $("follow-note").textContent = `No router has a route to ${view.prefix}${known ? " at this moment" : ""}.`;
  // ISS-0019 UAT: with a filter, the panel shows every chosen router, each under its name.
  const names = view.filter.length ? view.filter : [view.router];
  const grouped = view.filter.length > 0;
  const about = (name: string) => {
    const r = bundle!.topology.routers.find((r) => r.name === name);
    return r ? `${r.asn === null ? "" : `AS${r.asn} · `}${r.company}` : "";
  };
  const kernelText = (name: string) => {
    const kernel = view.prefix ? tables!.kernelOf(name, view.prefix, t) : undefined;
    return kernel ? `Kernel: ${kernel.change} at ${clock(kernel.t)}` : "";
  };
  $("router-label").hidden = grouped;
  $("router-as").textContent = grouped ? "" : about(view.router);
  $("routes-chosen").hidden = !grouped;
  $("routes-for").textContent = view.prefix ? `· ${view.prefix}` : "";
  const cell = (text: string) => Object.assign(document.createElement("td"), { textContent: text });
  $("routes").replaceChildren(
    ...names.flatMap((name) => {
      const rows = tables!.routesOf(name, view.prefix, t).map(({ route, best, routerId }) => {
        const tr = document.createElement("tr");
        tr.className = `${best ? "best" : ""}${route === view.picked ? " picked" : ""}`;
        tr.addEventListener("click", () => {
          view.picked = route === view.picked ? null : route;
          showRoutes();
        });
        const from = cell(route.from ?? "directly attached");
        if (best) from.append(" ", Object.assign(document.createElement("b"), { textContent: "best" }));
        tr.append(cell(route.prefix), from, cell(routerId ?? ""), cell(clock(route.received)));
        return tr;
      });
      if (!grouped) return rows;
      const head = document.createElement("tr");
      head.className = "group";
      const th = Object.assign(document.createElement("th"), { colSpan: 4, textContent: `router-${name} ` });
      th.append(Object.assign(document.createElement("small"), { textContent: [about(name), kernelText(name)].filter(Boolean).join(" · ") }));
      head.append(th);
      return [head, ...rows];
    }),
  );
  $("kernel").textContent = grouped ? "" : kernelText(view.router);
  map?.showPicked(pickedPath(t));
}

function setRouter(name: string) {
  view.router = name;
  $<HTMLSelectElement>("router").value = name;
  showRoutes();
  saveLink();
}
$("router").addEventListener("change", () => setRouter($<HTMLSelectElement>("router").value));
$("prefix").addEventListener("change", () => {
  view.prefix = $<HTMLInputElement>("prefix").value.trim();
  showRoutes();
  saveLink();
});

function setFilter(filter: string[]) {
  view.filter = filter;
  const all = bundle?.topology.routers.map((r) => r.name) ?? [];
  $("chips").replaceChildren(
    ...filter.map((name) => {
      const chip = Object.assign(document.createElement("button"), { type: "button", className: "chip", textContent: `${name} ×` });
      chip.setAttribute("aria-label", `Remove ${name} from the filter`);
      chip.addEventListener("click", () => setFilter(view.filter.filter((f) => f !== name)));
      return chip;
    }),
  );
  $("add-router").replaceChildren(
    new Option(filter.length ? "+ Add router" : `All ${all.length}`, ""),
    ...all.filter((name) => !filter.includes(name)).map((name) => new Option(name)),
  );
  map?.showFilter(filter);
  sessions?.show(filter);
  sessions?.goTo(timeline.t);
  showLog();
  showRoutes();
}

const toggleRouter = (name: string) =>
  setFilter(view.filter.includes(name) ? view.filter.filter((f) => f !== name) : [...view.filter, name]);
$("add-router").addEventListener("change", () => toggleRouter($<HTMLSelectElement>("add-router").value));
$("hide").addEventListener("change", () => {
  view.hideBookkeeping = $<HTMLInputElement>("hide").checked;
  showLog();
});
$("find").addEventListener("input", () => {
  view.find = $<HTMLInputElement>("find").value.trim();
  showLog();
});

const timeline = new Timeline(
  {
    bars: $("bars"), scrub: $("scrub"), clock: $("clock"), ticks: $("ticks"),
    play: $("play"), speed: $("speed"), skip: $("skip"),
  },
  (t) => {
    log.goTo(t);
    map?.show(t);
    showRoutes();
    sessions?.goTo(t);
    saveLink();
    $("map-time").textContent = clock(t);
  },
);
log.onChoose = (line) => {
  setRouter(line.router);
  timeline.set(line.t);
};
Object.assign(window, { replay: { timeline, get cy() { return map?.cy; } } }); // for tests

function showEmpty(message: string) {
  $("empty").hidden = false;
  $("replay").hidden = true;
  $("timeline").hidden = true;
  $("empty-title").textContent = message;
}

function showBundle(next: Bundle) {
  if (next.lines.length === 0) {
    hasReplay = false;
    showEmpty("The lab is running, but no router has written a BIRD log.");
    return;
  }
  hasReplay = true;
  bundle = next;
  view.picked = null;
  $("empty").hidden = true;
  $("replay").hidden = false;
  $("timeline").hidden = false;
  const first = bundle.lines[0];
  const last = bundle.lines.at(-1);
  const pairs = new Set(bundle.ends.map((e) => [e.router, e.neighborRouter ?? e.neighbor].sort().join())).size;
  const span = first && last ? ` · logs ${clock(first.t).slice(0, 8)} – ${clock(last.t).slice(0, 8)}` : "";
  $("summary").textContent = `future/bgp-1 · ${bundle.meta.routers.length} routers · ${pairs} sessions${span}`;
  const { warnings } = bundle.meta;
  $("warnings").hidden = warnings.length === 0;
  $("warnings").replaceChildren(
    ...warnings.map((text) => Object.assign(document.createElement("li"), { textContent: text })),
  );
  map?.destroy();
  map = new NetworkMap($("map"), bundle);
  map.showTips($("map-tip"));
  map.onRouter((name) => {
    toggleRouter(name);
    setRouter(name);
  });
  tables = new RouteTables(bundle);
  sessions = new SessionRows($("session-rows"), bundle, (t) => timeline.set(t));
  const names = bundle.topology.routers.map((r) => r.name);
  $("router").replaceChildren(...names.map((name) => new Option(`router-${name}`, name)));
  setRouter(names.includes(view.router) ? view.router : (names[0] ?? ""));
  $("prefixes").replaceChildren(...tables.prefixes.map((p) => new Option(p)));
  timeline.load(bundle.lines);
  setFilter(view.filter.filter((f) => bundle!.topology.routers.some((r) => r.name === f)));
}

async function pull() {
  const button = $<HTMLButtonElement>("pull");
  button.disabled = true;
  let problem = "";
  try {
    const response = await fetch("/api/pull", { method: "POST" });
    if (response.ok) {
      showBundle(await response.json());
    } else problem = (await response.json()).error;
  } catch {
    problem = "byoi-visualize has stopped. Start it again.";
  }
  button.disabled = false;
  if (problem && !hasReplay) showEmpty(problem);
  $("notice").hidden = !problem || !hasReplay;
  $("notice").textContent = `Couldn't pull the latest logs: ${problem}`;
}
$("pull").addEventListener("click", pull);

const response = await fetch("/api/bundle");
if (response.ok) {
  showBundle(await response.json());
  if (hasReplay) openLink();
} else showEmpty((await response.json()).error);
document.body.dataset.ready = "true";
