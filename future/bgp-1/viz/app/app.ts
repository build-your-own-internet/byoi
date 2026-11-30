import type { Bundle } from "../src/bundle.ts";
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
const view = { router: "", prefix: "", filter: [] as string[], hideBookkeeping: true, find: "" };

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

function showRoutes() {
  if (!bundle || !tables) return;
  const t = timeline.t;
  const router = bundle.topology.routers.find((r) => r.name === view.router);
  const known = tables.prefixes.includes(view.prefix);
  const best = view.prefix ? tables.bestFor(view.prefix, t) : [];
  map?.showFollowed(best);
  $("follow-note").hidden = !view.prefix || best.length > 0;
  $("follow-note").textContent = `No router has a route to ${view.prefix}${known ? " at this moment" : ""}.`;
  $("router-as").textContent = router ? `${router.asn === null ? "" : `AS${router.asn} · `}${router.company}` : "";
  $("routes-for").textContent = view.prefix ? `· ${view.prefix}` : "";
  $("routes").replaceChildren(
    ...tables.routesOf(view.router, view.prefix, t).map(({ route, best, routerId }) => {
      const tr = document.createElement("tr");
      tr.className = best ? "best" : "";
      const from = document.createElement("td");
      from.textContent = route.from ?? "directly attached";
      if (best) from.append(" ", Object.assign(document.createElement("b"), { textContent: "best" }));
      const cell = (text: string) => Object.assign(document.createElement("td"), { textContent: text });
      tr.append(cell(route.prefix), from, cell(routerId ?? ""), cell(clock(route.received)));
      return tr;
    }),
  );
  const kernel = view.prefix ? tables.kernelOf(view.router, view.prefix, t) : undefined;
  $("kernel").textContent = kernel ? `Kernel: ${kernel.change} at ${clock(kernel.t)}` : "";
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
log.onChoose = (line) => timeline.set(line.t);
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
  map?.cy.destroy();
  map = new NetworkMap($("map"), bundle);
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
