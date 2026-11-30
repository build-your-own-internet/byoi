import index from "../app/index.html";
import type { Bundle } from "./bundle.ts";
import { NoLabError } from "./collect.ts";

export interface App {
  url: string;
  stop(): Promise<void>;
}

/** Serves the replay on this machine only. `load` collects and exports a run. */
export async function startServer(port: number, load: () => Promise<Bundle>): Promise<App> {
  let bundle: Bundle | null = null;
  let failure: unknown = null;
  let pulling: Promise<Bundle> | null = null;

  // Pulls that overlap share one collection.
  const pull = () => (pulling ??= load().finally(() => (pulling = null)));
  const refresh = async () => {
    bundle = await pull();
    return bundle;
  };

  await refresh().catch((e) => (failure = e));

  const failed = (e: unknown) =>
    Response.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: e instanceof NoLabError ? 404 : 502 },
    );

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    development: false,
    routes: {
      "/": index,
      "/api/pull": {
        POST: async () => {
          try {
            return Response.json(await refresh());
          } catch (e) {
            return failed(e);
          }
        },
      },
      "/api/bundle": () => (bundle ? Response.json(bundle) : failed(failure)),
    },
    fetch: () => new Response("Not found", { status: 404 }),
  });
  return { url: server.url.href, stop: () => server.stop(true) };
}
