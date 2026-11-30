// Networks and addresses come from the compose file; sessions and AS numbers
// from each router's own BIRD config.
import type { Topology } from "./bundle.ts";

const COMPANIES: Record<string, string> = {
  c: "Comcast", z: "Zayo", t: "Telia", a: "AWS", n: "Netnod",
  i: "ISC", v: "Verisign", g: "Google", s: "SuperCorp",
};

export interface BgpConfig {
  protocol: string;
  asn: number | null;
  neighbor: string | null;
  hold: number | null;
  keepalive: number | null;
}

/** The text between the brace at `open` and its match. */
function block(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    if (text[i] === "}" && --depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}

const number = (text: string, pattern: RegExp): number | null => {
  const m = pattern.exec(text);
  return m ? Number(m[1]) : null;
};

export function readConfig(conf: string): BgpConfig[] {
  const text = conf.replace(/\/\*[\s\S]*?\*\//g, "").replace(/#.*$/gm, "");
  const found: BgpConfig[] = [];
  let unnamed = 0;
  for (const m of text.matchAll(/\bprotocol\s+bgp(?:\s+([\w'.-]+))?[^{;]*\{/g)) {
    const body = block(text, m.index + m[0].length - 1);
    found.push({
      protocol: m[1]?.replaceAll("'", "") ?? `bgp${++unnamed}`,
      asn: number(body, /\blocal\b[^;]*?\bas\s+(\d+)/),
      neighbor: /\bneighbor\s+([0-9a-fA-F.:]+)/.exec(body)?.[1] ?? null,
      hold: number(body, /(?:^|[;{\s])(?<!startup )(?<!send )hold\s+time\s+(\d+)/),
      keepalive: number(body, /\bkeepalive\s+time\s+(\d+)/),
    });
  }
  return found;
}

interface Compose {
  services?: Record<string, { networks?: Record<string, { ipv4_address?: string } | null> }>;
  networks?: Record<string, { ipam?: { config?: { subnet?: string }[] } }>;
}

export function readTopology(compose: string, configs: Map<string, BgpConfig[]>): Topology {
  const parsed = (compose ? Bun.YAML.parse(compose) : {}) as Compose;
  const addresses: Topology["addresses"] = [];
  const networks = new Map<string, string[]>();
  for (const [service, { networks: attached = {} }] of Object.entries(parsed.services ?? {})) {
    const router = service.slice("router-".length);
    if (!service.startsWith("router-") || !configs.has(router)) continue;
    for (const [name, settings] of Object.entries(attached)) {
      const prefix = parsed.networks?.[name]?.ipam?.config?.[0]?.subnet;
      if (!prefix || !settings?.ipv4_address) continue;
      addresses.push({ ip: settings.ipv4_address, router, prefix });
      networks.set(prefix, [...(networks.get(prefix) ?? []), router]);
    }
  }
  return {
    routers: [...configs].map(([name, bgp]) => ({
      name,
      asn: bgp.find((b) => b.asn !== null)?.asn ?? null,
      company: COMPANIES[name[0] ?? ""] ?? "Other",
    })),
    networks: [...networks].map(([prefix, routers]) => ({ prefix, routers })),
    addresses,
  };
}
