import type { Bundle } from "../src/bundle.ts";
import { LogView } from "./log-view.ts";
import { NetworkMap } from "./map.ts";
import { Timeline } from "./timeline.ts";

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const clock = (t: number) => new Date(t).toISOString().slice(11, 23);

const log = new LogView($("log"), $("log-space"), $("log-rows"));
let map: NetworkMap | null = null;

const timeline = new Timeline(
  {
    bars: $("bars"), scrub: $("scrub"), clock: $("clock"), ticks: $("ticks"),
    play: $("play"), speed: $("speed"), skip: $("skip"),
  },
  (t) => {
    log.goTo(t);
    map?.show(t);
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

function showBundle(bundle: Bundle) {
  $("empty").hidden = true;
  $("replay").hidden = false;
  $("timeline").hidden = false;
  const first = bundle.lines[0];
  const last = bundle.lines.at(-1);
  const sessions = new Set(bundle.ends.map((e) => [e.router, e.neighborRouter ?? e.neighbor].sort().join())).size;
  const span = first && last ? ` · logs ${clock(first.t).slice(0, 8)} – ${clock(last.t).slice(0, 8)}` : "";
  $("summary").textContent = `future/bgp-1 · ${bundle.meta.routers.length} routers · ${sessions} sessions${span}`;
  const { warnings } = bundle.meta;
  $("warnings").hidden = warnings.length === 0;
  $("warnings").replaceChildren(
    ...warnings.map((text) => Object.assign(document.createElement("li"), { textContent: text })),
  );
  log.show(bundle.lines.filter((l) => !l.bookkeeping));
  map?.cy.destroy();
  map = new NetworkMap($("map"), bundle);
  timeline.load(bundle.lines);
}

let hasReplay = false;

async function pull() {
  const button = $<HTMLButtonElement>("pull");
  button.disabled = true;
  let problem = "";
  try {
    const response = await fetch("/api/pull", { method: "POST" });
    if (response.ok) {
      showBundle(await response.json());
      hasReplay = true;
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
  hasReplay = true;
} else showEmpty((await response.json()).error);
document.body.dataset.ready = "true";
