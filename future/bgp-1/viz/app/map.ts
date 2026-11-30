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
const COLOURS: Record<string, string> = {
  Comcast: "#6a1b9a", Zayo: "#7a4f00", Telia: "#00695c", AWS: "#8a4500", Netnod: "#5d4037",
  ISC: "#0d47a1", Verisign: "#b71c1c", Google: "#1b5e20", SuperCorp: "#37474f", Other: "#374151",
};
const UP = "#1d4ed8";
const DOWN = "#c2410c";

export class NetworkMap {
  cy: Core;
  private bundle: Bundle;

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
      elements.push({ data: { id: `company:${company}`, label: company.toUpperCase(), colour: COLOURS[company] ?? COLOURS.Other }, classes: "company" });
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
      style: [
        { selector: ".company", style: { shape: "round-rectangle", "background-color": "data(colour)", "background-opacity": 0.07, "border-color": "data(colour)", "border-opacity": 0.35, "border-width": 1, label: "data(label)", color: "data(colour)", "font-size": 13, "font-weight": "bold", "text-valign": "top", "text-halign": "center", padding: "12px", events: "no" } },
        { selector: ".router", style: { shape: "round-rectangle", width: 66, height: 40, "background-color": "#fff", "border-color": "#374151", "border-width": 1.5, label: "data(label)", "text-wrap": "wrap", "text-valign": "center", "font-size": 13, color: "#16181d", "z-index": 10 } },
        { selector: ".router.chosen", style: { "background-color": "#16181d", color: "#fff" } },
        { selector: ".network", style: { width: 10, height: 10, "background-color": "#fff", "border-color": "#6b7280", "border-width": 1.5, label: "data(label)", "font-size": 12, color: "#4b5563", "text-valign": "bottom", "text-margin-y": 2, "text-background-color": "#fff", "text-background-opacity": 0.8, events: "no" } },
        { selector: ".wire", style: { width: 1, "line-color": "#9ca3af", "line-style": "dotted", events: "no" } },
        { selector: ".mid", style: { width: 1, height: 1, opacity: 0, events: "no" } },
        { selector: ".follow", style: { display: "none", width: 9, "line-color": "#c4b5fd", "target-arrow-color": "#7c3aed", "target-arrow-shape": "triangle", "curve-style": "straight", "arrow-scale": 0.9, "z-index": 5, opacity: 0.8, events: "no" } },
        { selector: ".follow.on", style: { display: "element" } },
        { selector: ".router.attached", style: { "border-color": "#7c3aed", "border-width": 4 } },
        { selector: ".end", style: { width: 2.5, "line-color": DOWN, "line-style": "dashed", "curve-style": "straight", "z-index": 8 } },
        { selector: ".end.up", style: { "line-color": UP, "line-style": "solid" } },
      ],
    });
    new ResizeObserver(() => {
      this.cy.resize();
      this.cy.fit(undefined, 8);
    }).observe(box);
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

  show(t: Ms) {
    this.cy.batch(() => {
      for (const end of this.bundle.ends) {
        this.cy.getElementById(`end:${end.router}:${end.protocol}`).toggleClass("up", stateAt(end, t) === "up");
      }
    });
  }
}
