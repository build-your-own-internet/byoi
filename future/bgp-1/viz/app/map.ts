// The map: routers in company boxes, shared networks, and each session drawn as
// two halves, one per router, because the two ends can disagree.
import { stateAt, type Bundle, type Ms, type Route } from "../src/bundle.ts";
import cytoscape, { type Core } from "./vendor/cytoscape.min.js";

// Hand-placed so the map looks the same on every run.
const PLACES: Record<string, [number, number]> = {
  c2: [70, 130], c3: [170, 190], z5: [300, 110], z8: [470, 120], z6: [290, 230], z7: [440, 260],
  v4: [635, 60], i2: [690, 272], g3: [800, 110], g2: [910, 200], g4: [850, 320], n2: [300, 444],
  a4: [120, 380], a2: [70, 520], a3: [180, 520], t5: [430, 400], t6: [570, 400], t7: [430, 530],
  t8: [580, 530], s2: [760, 530], s3: [890, 530],
};
// Moved off the middle of its routers to clear a company label.
const NETWORK_PLACES: Record<string, { x: number; y: number }> = { "2.3.0.0/16": { x: 530, y: 305 } };
// Company colours for light and dark mode.
const COLOURS: Record<string, [string, string]> = {
  Comcast: ["#6a1b9a", "#ce93d8"], Zayo: ["#7a4f00", "#e0b354"], Telia: ["#00695c", "#4db6ac"],
  AWS: ["#8a4500", "#ffab61"], Netnod: ["#5d4037", "#bcaaa4"], ISC: ["#0d47a1", "#90caf9"],
  Verisign: ["#b71c1c", "#ef9a9a"], Google: ["#1b5e20", "#81c784"], SuperCorp: ["#37474f", "#b0bec5"],
  Other: ["#374151", "#9ca3af"],
};
const dark = matchMedia("(prefers-color-scheme: dark)");
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Cytoscape can't read CSS, so the map takes its colours from the page's theme variables.
const styles = () => [
  { selector: ".company", style: { shape: "round-rectangle", "background-color": "data(colour)", "background-opacity": 0.07, "border-color": "data(colour)", "border-opacity": 0.35, "border-width": 1, label: "data(label)", color: "data(colour)", "font-size": 13, "font-weight": "bold", "text-valign": "top", "text-halign": "center", padding: "12px", events: "no" } },
  { selector: ".router", style: { shape: "round-rectangle", width: 66, height: 40, "background-color": css("--panel"), "border-color": css("--router-border"), "border-width": 1.5, label: "data(label)", "text-wrap": "wrap", "text-valign": "center", "font-size": 13, color: css("--ink"), "z-index": 10 } },
  { selector: ".router.chosen", style: { "background-color": css("--ink"), color: css("--on-ink") } },
  { selector: ".network", style: { width: 10, height: 10, "background-color": css("--panel"), "border-color": css("--net-border"), "border-width": 1.5, label: "data(label)", "font-size": 12, color: css("--muted"), "text-valign": "bottom", "text-margin-y": 2, "text-background-color": css("--panel"), "text-background-opacity": 0.8, events: "no" } },
  { selector: ".wire", style: { width: 1, "line-color": css("--wire"), "line-style": "dotted", events: "no" } },
  { selector: ".mid", style: { width: 1, height: 1, opacity: 0, events: "no" } },
  { selector: ".follow", style: { display: "none", width: 9, "line-color": css("--follow-soft"), "target-arrow-color": css("--follow"), "target-arrow-shape": "triangle", "curve-style": "straight", "arrow-scale": 0.9, "z-index": 5, opacity: 0.8, events: "no" } },
  { selector: ".follow.on", style: { display: "element" } },
  { selector: ".follow.picked", style: { display: "element", "line-color": css("--picked"), "target-arrow-color": css("--picked-ink"), "z-index": 6, opacity: 1 } },
  { selector: ".router.attached", style: { "border-color": css("--follow"), "border-width": 4 } },
  { selector: ".router.picked", style: { "border-color": css("--picked-ink"), "border-width": 4 } },
  { selector: ".end", style: { width: 2.5, "line-color": css("--down"), "line-style": "dashed", "curve-style": "straight", "z-index": 8 } },
  { selector: ".end.up", style: { "line-color": css("--up"), "line-style": "solid" } },
];

export class NetworkMap {
  cy: Core;
  private bundle: Bundle;
  private gone = new AbortController();

  destroy() {
    this.gone.abort();
    this.cy.destroy();
  }

  constructor(box: HTMLElement, bundle: Bundle) {
    this.bundle = bundle;
    const { topology, ends } = bundle;
    const place = new Map<string, { x: number; y: number }>();
    topology.routers.forEach((r, i) => {
      const [x, y] = PLACES[r.name] ?? [70 + (i % 8) * 120, 640];
      place.set(r.name, { x, y });
    });
    const middle = (names: string[]) => {
      const spots = names.map((n) => place.get(n)!);
      return {
        x: spots.reduce((sum, p) => sum + p.x, 0) / spots.length,
        y: spots.reduce((sum, p) => sum + p.y, 0) / spots.length,
      };
    };

    const elements: unknown[] = [];
    for (const company of new Set(topology.routers.map((r) => r.company))) {
      elements.push({ data: { id: `company:${company}`, label: company.toUpperCase(), company }, classes: "company" });
    }
    for (const r of topology.routers) {
      elements.push({
        data: { id: r.name, label: `${r.name}\n${r.asn === null ? "no AS" : `AS${r.asn}`}`, parent: `company:${r.company}` },
        position: place.get(r.name),
        classes: "router",
      });
    }
    for (const n of topology.networks.filter((n) => n.routers.length >= 3)) {
      elements.push({ data: { id: `net:${n.prefix}`, label: n.prefix }, position: NETWORK_PLACES[n.prefix] ?? middle(n.routers), classes: "network" });
      for (const r of n.routers) {
        elements.push({ data: { id: `wire:${n.prefix}:${r}`, source: r, target: `net:${n.prefix}` }, classes: "wire" });
      }
    }
    const middles = new Set<string>();
    for (const end of ends) {
      if (!end.neighborRouter || end.neighborRouter === end.router) continue;
      const pair = [end.router, end.neighborRouter].sort();
      const mid = `mid:${pair.join("-")}`;
      if (!middles.has(mid)) {
        middles.add(mid);
        elements.push({ data: { id: mid }, position: middle(pair), classes: "mid" });
      }
      elements.push({ data: { id: `end:${end.router}:${end.protocol}`, source: end.router, target: mid }, classes: "end" });
    }

    const pairs = new Set<string>();
    for (const route of bundle.routes) {
      const id = `follow:${route.router}:${route.from}`;
      if (!route.from || route.from === route.router || pairs.has(id)) continue;
      pairs.add(id);
      elements.push({ data: { id, source: route.router, target: route.from }, classes: "follow" });
    }

    this.cy = cytoscape({
      container: box,
      elements,
      layout: { name: "preset", padding: 8 },
      autoungrabify: true,
      userZoomingEnabled: false,
      userPanningEnabled: false,
      boxSelectionEnabled: false,
      style: styles(),
    });
    const theme = () => {
      this.cy.nodes(".company").forEach((n) => {
        const [light, night] = COLOURS[n.data("company")] ?? COLOURS.Other!;
        n.data("colour", dark.matches ? night : light);
      });
      this.cy.style().fromJson(styles()).update();
    };
    theme();
    dark.addEventListener("change", theme, { signal: this.gone.signal });
    new ResizeObserver(() => {
      this.cy.resize();
      this.cy.fit(undefined, 8);
    }).observe(box);
  }

  /** Names the networks the map doesn't draw: on a session, the one its routers share; on a router, every one attached to it. */
  showTips(tip: HTMLElement) {
    const { topology, ends } = this.bundle;
    const prefixOf = (ip: string | null) => topology.addresses.find((a) => a.ip === ip)?.prefix;
    const text = (id: string) => {
      if (id.startsWith("end:")) {
        const end = ends.find((e) => `end:${e.router}:${e.protocol}` === id);
        if (!end) return "";
        const net = prefixOf(end.neighbor);
        return `${end.router}'s end of its session with ${end.neighborRouter} (${end.protocol})${net ? `\nshared network ${net}` : ""}`;
      }
      const nets = topology.networks.filter((n) => n.routers.includes(id));
      return [`${id}'s networks`, ...nets.map((n) => {
        const others = n.routers.filter((r) => r !== id);
        return `${n.prefix}${others.length ? ` with ${others.join(", ")}` : ""}`;
      })].join("\n");
    };
    this.cy.on("mouseover", ".router, .end", (e) => {
      tip.textContent = text(e.target.id());
      const p = e.renderedPosition;
      tip.style.left = `${p.x + 12}px`;
      tip.style.top = `${p.y + 12}px`;
      tip.hidden = !tip.textContent;
    });
    this.cy.on("mouseout", ".router, .end", () => (tip.hidden = true));
  }

  onRouter(choose: (router: string) => void) {
    this.cy.on("tap", ".router", (e) => choose(e.target.id()));
  }

  showFilter(filter: string[]) {
    this.cy.nodes(".router").forEach((n) => void n.toggleClass("chosen", filter.includes(n.id())));
  }

  /** Points each router at the neighbor its best route came from. */
  showFollowed(best: Route[]) {
    this.cy.batch(() => {
      this.cy.elements(".follow").removeClass("on");
      this.cy.nodes(".router").removeClass("attached");
      for (const route of best) {
        if (route.from) this.cy.getElementById(`follow:${route.router}:${route.from}`).addClass("on");
        else this.cy.getElementById(route.router).addClass("attached");
      }
    });
  }

  /** Draws one route and the best routes after it, hop by hop. */
  showPicked(path: Route[]) {
    this.cy.batch(() => {
      this.cy.elements(".picked").removeClass("picked");
      for (const route of path) {
        if (route.from) this.cy.getElementById(`follow:${route.router}:${route.from}`).addClass("picked");
        else this.cy.getElementById(route.router).addClass("picked");
      }
    });
  }

  show(t: Ms) {
    this.cy.batch(() => {
      for (const end of this.bundle.ends) {
        this.cy.getElementById(`end:${end.router}:${end.protocol}`).toggleClass("up", stateAt(end, t) === "up");
      }
    });
  }
}
