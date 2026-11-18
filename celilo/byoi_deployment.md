# BYOI Celilo Deployment Plan

Deploy the **Build Your Own Internet** web app (`web/`, a static Astro site) to
production via **Celilo**, with Caddy + DNS + firewall/NAT integration, and then
layer an Authentik OIDC login on top. Validated end-to-end before production with
the `@celilo/e2e` library.

This plan is grounded in the current `~/hobby/celilo` checkout and the two working
reference modules: `celilo/modules/celilo-website` (static-site template) and
`~/hobby/lunacycle` (OIDC + E2E template).

---

## 0. Facts that shape the plan (read first)

**Production domain: `www.buildyourowninternet.dev`.** This is the FQDN that goes in
Caddy's `hostnames` (which drives DNS + NAT + ACME). Examples below use it.

**Reactive layer: Preact, via `@astrojs/preact`.** The site stays static-first; the
interactive bits (login button, auth callback) are **Preact islands** hydrated with
`client:load`, not a full SPA. Astro ships a first-party Preact integration, so this
is one `astro add preact` — no second framework, no build-system change. All Phase-2
client-side auth logic lives in `.tsx` island components rather than inline `<script>`
tags.

**The app is 100% static.** `web/package.json` → `astro build` emits static HTML to
`web/dist`. There is **no server process** (Preact islands run in the browser; there
is still no backend). This is the single most important constraint and it differs from
lunacycle (which ships a Bun server that verifies JWTs against Authentik's JWKS).

Consequences:

- **Phase 1** is a near-exact copy of `celilo-website`: publish `dist/` through the
  `public_web` capability. Done.

<!--COMMENT
You say "Done", but this is not done yet.
-->

- **Phase 2** login is **client-side PKCE against a *public* OIDC client** (no
  client secret, like lunacycle's SPA). The static site redirects to Authentik,
  handles the callback in-browser, and stores tokens in `localStorage`. There is
  **no backend to enforce authorization** — group membership can only gate what the
  browser shows. That is fine for a docs site whose content is public anyway; the
  login exists so a future authenticated area (progress tracking, saved labs) has an
  identity to hang off. Flagged as an upgrade path in Phase 2 below.

**Firewall / NAT / public DNS are provided *transitively by Caddy* — the app module
does not touch them.** In the current celilo checkout, `caddy` (`public_web@3.1.0`)
itself `requires` `firewall@1.0.0` and `dns_registrar@4.0.0`. When you deploy caddy,
it provisions the DNAT/FORWARD rules (via `iptables`) and the public A-record + ACME
cert (via `namecheap`/`dns_registrar`) for every hostname in its `hostnames` list.
`celilo-website` proves this: it declares only `public_web` + `dns_registrar` and
calls neither the `firewall` nor NAT APIs directly. **We follow the same model.** The
"provision all firewall access and address translation rules" requirement is met by
correctly configuring Caddy's `hostnames` and deploying it ahead of our module — not
by our module calling `firewall.exposeService` itself.

**Authoring API = `@celilo/capabilities` (not `@celilo/cli`).** Hooks are authored
with `defineHook(...)`; raw `async function(ctx)` exports are rejected. Read target
hosts from `systems[]`, never `config.target_ip`. `celilo/types.d.ts` is **generated**
from the manifest (`celilo module types generate`) — never hand-edit it.

### Pinned versions (current `~/hobby/celilo` checkout — verified)

| Package / capability            | Version  | Notes                                             |
|---------------------------------|----------|---------------------------------------------------|
| `@celilo/capabilities`          | `^0.4.2` | hook/capability authoring (matches celilo-website)|
| `@celilo/e2e`                   | `0.7.14` | E2E harness (`file:` link, see below)             |
| `public_web` (caddy)            | `3.1.0`  | `publishStaticSite`, `register_route`             |
| `dns_registrar` (namecheap)     | `4.0.0`  | per-domain DDNS (`registerHost`)                  |
| `idp` (authentik)               | `1.2.0`  | `create_oidc_client`, `create_user`, `create_token` |
| `celilo_contract`               | `"1.0"`  | manifest schema version                           |

> ⚠️ lunacycle vendors older/newer variants (`capabilities 0.5.0`, `e2e 0.7.16`,
> and an object-form `redirect_uris`). **Trust the checkout, not lunacycle.** In the
> current `packages/capabilities/src/idp.ts`, `redirect_uris` is a plain `string[]`.

---

## 1. Where the module lives

The app repo root already contains `web/`. Add a sibling Celilo module tree at the
repo root (mirrors how lunacycle keeps `celilo/` beside its app, and how
`celilo-website` keeps `site/` beside its `scripts/`):

```
<repo-root>/
  web/                      # existing Astro app (unchanged in Phase 1; Preact added in Phase 2)
  byoi_deployment.md        # this file
  celilo/
    manifest.yml            # module definition (entry point)
    celilo/
      types.d.ts            # GENERATED from manifest — do not edit
    scripts/
      package.json          # { "@celilo/capabilities": "^0.4.2" }
      publish.ts            # on_install  — build already ran; publishStaticSite
      health-check.ts       # health_check — HTTPS reachability
      provision-oidc.ts     # (Phase 2) on_install — idp: client+groups+admin
    e2e/
      package.json          # { "@celilo/e2e": "file:../../../celilo/packages/e2e" }
      byoi-deploy.test.ts       # Phase 1 test
      byoi-oidc.test.ts         # Phase 2 test
```

Module `id: byoi`. `build.command` runs the Astro build so the `dist/` artifact
exists at publish time (celilo-website does exactly this).

> **Note on the two checkouts.** The Gas-Town-managed copy is
> `byoi-gastown/byoi/refinery/rig` (this file's repo). A personal checkout at
> `~/hobby/build-your-own-internet` runs the dev server on :4322. They are the same
> app, different remotes/branches. All deployment work lands in the GT-managed repo.
> The `file:` path in `e2e/package.json` assumes `~/hobby/celilo` is checked out as a
> sibling of the app during local E2E runs — adjust the relative path to match your
> layout, exactly as celilo-website/lunacycle do.

---

## Phase 1 — Static site to production (Caddy + DNS + firewall/NAT)

**Goal:** the site as it exists today, served over HTTPS at a real domain, reachable
from the public internet, with DNS + NAT + firewall all provisioned. **No auth.**

This is a straight port of `celilo/modules/celilo-website`. That module is ~2 files
of real logic; we copy its shape.

### 1.1 `celilo/manifest.yml`

```yaml
# yaml-language-server: $schema=../../celilo/schemas/module-manifest.schema.json
celilo_contract: "1.0"
id: byoi
name: Build Your Own Internet
version: 0.1.0
description: Static Astro documentation site for Build Your Own Internet, served via Caddy.

requires:
  capabilities:
    - name: public_web
      version: 3.1.0
    - name: dns_registrar
      version: 4.0.0

variables:
  owns:
    - name: domain
      type: string
      required: true
      source: user
      description: "Public domain this site serves on (must be a caddy hostname)."
  imports: []

secrets:
  declares: []

build:
  command: "cd web && bun install && bun run build"
  artifacts:
    - web/dist/index.html

hooks:
  on_install:
    script: ./scripts/publish.ts
    timeout: 120000
  health_check:
    script: ./scripts/health-check.ts
    timeout: 60000

e2e:
  tests_dir: e2e
```

After writing the manifest: `celilo module import <dir>` (auto-generates
`celilo/types.d.ts` → exports `type ByoiConfig = { domain: string }`).

### 1.2 `scripts/publish.ts` (on_install)

Copy `celilo-website/scripts/publish.ts` almost verbatim. The Astro `dist/` is at
`../web/dist` relative to `scripts/`:

```typescript
import { defineHook } from '@celilo/capabilities';
import { join } from 'node:path';
import type { HookLogger, PublicWebCapability } from '@celilo/capabilities';
import type { ByoiConfig } from '../celilo/types';

const defaultDistDir = join(import.meta.dir, '..', '..', 'web', 'dist');

export async function byoiPublish(deps: {
  config: ByoiConfig;
  logger: HookLogger;
  capabilities: { public_web?: PublicWebCapability };
  distDir?: string;
}): Promise<void> {
  const { config, logger, capabilities } = deps;
  const distDir = deps.distDir ?? defaultDistDir;
  if (!capabilities.public_web) {
    throw new Error('public_web capability not available — deploy Caddy first');
  }
  logger.info(`Publishing ${config.domain} from ${distDir}`);
  const result = await capabilities.public_web.publishStaticSite({
    path: '/',
    sourceDir: distDir,
    hostname: config.domain,
  });
  if (!result.success) throw new Error(`Failed to publish to ${config.domain}`);
  logger.success(`Published ${result.filesUploaded} files to ${config.domain}`);
}

export default defineHook<ByoiConfig, [], ['public_web', 'dns_registrar'], 'on_install'>({
  hook: 'on_install',
  requires: [],
  optional: ['public_web', 'dns_registrar'],
  handler: async ({ config, logger, capabilities }) =>
    byoiPublish({ config, logger, capabilities }),
});
```

### 1.3 `scripts/health-check.ts`

Copy `celilo-website/scripts/health-check.ts` wholesale, swapping `CeliloWebsiteConfig`
→ `ByoiConfig` and the default domain. It already does internal-HTTPS retry + external
`isitup.org` reachability. No changes of substance.

### 1.4 Phase 1 E2E test — `e2e/byoi-deploy.test.ts`

Copy `celilo-website/e2e/website-deploy-simple.test.ts`. It is the exact scenario we
want. Only three edits:

1. `const DOMAIN = 'iamtheinternet.org';` (the harness's canonical test domain).
2. Module import/deploy lines: `celilo-website` → `byoi`.
3. Content assertion: `expect(page.stdout.toLowerCase()).toContain('build your own internet');`
   (the header text — confirmed present in the rendered HTML today).

The test already exercises the *entire* stack, which is precisely the "validate the
whole built system before production" requirement:

- `network().topology('direct-internet').dmz({ caddy: '10.0.10.10' })` — sim internet.
- `deployFirewall({ zones: ['dmz'] })` → `namecheap` → `caddy` → **`byoi`**.
- **Stage 2** asserts DNS resolves (`net.dig`) and the **ACME TLS cert is issued** —
  i.e. `dns_registrar` (DNS registration) worked.
- **Stage 3** curls `https://<domain>/` **from the `fw-ext` container** (outside the
  firewall) and asserts real content — i.e. **NAT + firewall port-forwarding worked**
  end to end — then `assertFrontedServicePositives(net, { fqdn })` confirms the public
  vantage resolves to a public IP with a valid cert.

Run: `cd celilo && ./celilo e2e run byoi-deploy` (or `cele2e run` per the harness's
CLI; the module's `e2e.tests_dir` points the runner at `e2e/`).

### 1.5 Production deploy sequence (Phase 1)

Providers first, then our consumer (capability availability enforces order — see
`deploy-preflight.ts`):

```bash
# One-time, on the celilo control host, with real infra registered:
celilo module import namecheap && celilo module deploy namecheap
celilo module import caddy
celilo module config set caddy hostnames '["www.buildyourowninternet.dev"]'
celilo module config set caddy acme_email admin@buildyourowninternet.dev
celilo module deploy caddy        # ← provisions firewall/NAT + DNS + TLS for the hostname

celilo module import byoi
celilo module config set byoi domain www.buildyourowninternet.dev
celilo module deploy byoi         # ← builds Astro, publishes dist/ to caddy
celilo module health byoi
```

> `buildyourowninternet.dev` must be a domain managed by the `dns_registrar` provider
> (namecheap `ddns_passwords` keyed by the apex `buildyourowninternet.dev`). The `.dev`
> TLD is on the HSTS preload list, so it is HTTPS-only by definition — fine here since
> Caddy issues a real cert, but there is no HTTP fallback to test against.

**Phase 1 exit criteria:** `byoi-deploy.test.ts` green; site live over HTTPS at the
real domain; `celilo module health byoi` healthy.

---

## Phase 2 — Authentik OIDC login

**Goal:** replace the dead `Log in / Create account` button with a working **Log in**
button (no "create account" — accounts are provisioned in Authentik) that runs an
OIDC login against Authentik. The Celilo module provisions, via API, the OIDC client,
two groups (admins + users), and an admin user with a password. Dev mode runs with an
auto-logged-in mock user so `bun run dev` needs no Authentik.

### 2.1 Manifest changes

Add the `idp` requirement and a declared secret for the admin password:

```yaml
requires:
  capabilities:
    - { name: public_web,    version: 3.1.0 }
    - { name: dns_registrar, version: 4.0.0 }
    - { name: idp,           version: 1.2.0 }   # NEW

secrets:
  declares:
    - name: admin_password
      type: string
      required: true
      generate: { method: random, length: 24, encoding: base64 }
```

Regenerate types (`celilo module types generate`).

### 2.2 OIDC provisioning — extend `on_install`

Authentik is a **provider** module already deployed in the environment; our module
*consumes* its `idp` capability. The current `idp.ts` interface (verified) gives us
everything the request asks for. Fold this into `publish.ts` (or a co-called
`provision-oidc.ts`), guarded by `if (capabilities.idp)` so Phase 1 deploys still work
without Authentik:

```typescript
// groups: one for admins, one for users (the two the request asks for)
const oidc = await capabilities.idp.create_oidc_client({
  client_name: 'byoi',
  redirect_uris: [`https://${config.domain}/auth/callback`],
  client_type: 'public',                       // static SPA → PKCE, no secret
  groups: ['byoi-admins', 'byoi-users'],
  // scopes default to openid/email/profile/groups
});
// admin user WITH a password (idempotent; password from the declared secret)
await capabilities.idp.create_user({
  username: 'byoi_admin',
  email: config.admin_email ?? 'admin@example.org',
  password: secrets.admin_password,
  groups: ['byoi-admins'],
});
```

`create_oidc_client` creates the OAuth2 provider **and** application in Authentik and
creates any missing groups; `create_user` creates the user, sets the password, and
adds them to the group (all idempotent — verified in `idp-functions.test.ts`). This is
"the application automatically sets up an OIDC relationship with Authentik."

**Runtime config injection.** The site is static, so OIDC client config cannot be a
build-time env var. Follow lunacycle's pattern: after `publishStaticSite`, write a
small `config.js` into the served tree that the browser reads at runtime:

```js
window.__BYOI_CONFIG__ = {
  AUTHENTIK_URL: "https://auth.buildyourowninternet.dev/application/o",
  CLIENT_ID: "<oidc.client_id>",
  APPLICATION_SLUG: "<oidc.application_slug>",
  REDIRECT_URI: "https://www.buildyourowninternet.dev/auth/callback",
};
```

> Mechanism: either `public_web.upload_static_assets` a generated `config.js`, or add
> a `<script src="/config.js">` to the Astro layout and write the file post-publish.
> Confirm which upload primitive the installed `public_web@3.1.0` exposes at
> implementation time (`publishStaticSite` vs `upload_static_assets`) and match it.

### 2.3 App-side login (client-side PKCE, no new dependency)

The site has no backend, so use a small hand-rolled Authorization-Code + **PKCE**
client with `crypto.subtle` + `fetch` (lunacycle's `oauth-client.ts` is ~200 lines and
copyable). Do **not** pull in a heavy OIDC SPA library for one button. This is the
**Preact reactive layer** the user picked — add it once with `astro add preact` and
put all interactive auth logic in islands:

- **`astro add preact`** — adds `@astrojs/preact` to `astro.config.mjs` and `preact`
  to deps. This is the project's reactive framework going forward.
- **`AuthButton.tsx`** (Preact island, hydrated `client:load` inside
  `AppHeaderBar.astro`): reads token state from `localStorage`; when logged out renders
  **`Log in`** (no "Create account") → `initiateLogin()` (build authorize URL + PKCE
  challenge, stash `state`+`verifier` in `sessionStorage`, redirect to Authentik); when
  logged in renders the username + `Log out`. The `.astro` shell stays static; only
  this button hydrates.
- **`/auth/callback`**: a new Astro page rendering a single `<AuthCallback client:load />`
  Preact island that reads `code`+`state`, verifies `state`, exchanges the code for
  tokens (PKCE, no secret), stores them in `localStorage`, and redirects home. The page
  shell prerenders; the exchange runs in the island.
- Shared `auth-client.ts` (framework-agnostic TS) holds the PKCE/token logic; the
  Preact islands are thin wrappers over it. Decode the ID token client-side for display
  + group-based UI gating only.

**Authorization limitation (honest).** With no server, group membership gates only
what the browser chooses to show — it is **not enforced**. For a public docs site
that's acceptable. **Upgrade path when a protected feature appears:** add an Astro SSR
adapter (or a small Bun sidecar reverse-proxied by Caddy on `/api`, exactly as
lunacycle does) that verifies the JWT against Authentik's JWKS server-side. At that
point the module gains the `reverse_proxy` route registration and a real backend zone.
Documented here so it is a deliberate deferral, not an oversight.

### 2.4 Dev-mode auth bypass (`bun run dev`)

Requirement: running `bun run dev` shows an **auto-logged-in** user with no Authentik.

Lazy, native approach — a build-time public env var Astro already supports
(`import.meta.env`, prefix `PUBLIC_`), no new machinery:

- Add `PUBLIC_AUTH_MODE=dev` to the `dev` script in `web/package.json`
  (`"dev": "PUBLIC_AUTH_MODE=dev astro dev"`). `astro build` for prod leaves it unset.
- In the shared auth client: if `import.meta.env.PUBLIC_AUTH_MODE === 'dev'`, skip the
  redirect flow entirely and synthesize a mock logged-in user
  (`{ username: 'dev', groups: ['byoi-admins'] }`) so the header renders as
  authenticated immediately. This is stronger than lunacycle's dev path (which shows a
  local login *form*); the request explicitly asks for auto-login, so we auto-login.

The Phase 2 E2E test asserts the **production** `config.js` does **not** contain
`AUTH_MODE:"dev"` (mirrors lunacycle's guard) so the bypass can never leak to prod.

### 2.5 Phase 2 E2E test — `e2e/byoi-oidc.test.ts`

Model on lunacycle's `deploy.test.ts` auth stages, but simpler (no server API to
drive). Add `authentik` to the topology and deploy sequence, then:

1. **Provisioning assertion:** after deploy, hit Authentik's API with the
   `authentik_bootstrap_token`
   (`GET /api/v3/providers/oauth2/`, `GET /api/v3/core/groups/`,
   `GET /api/v3/core/users/?username=byoi_admin`) and assert the `byoi` OIDC client,
   the `byoi-admins`/`byoi-users` groups, and the `byoi_admin` user all exist.
2. **Config assertion:** curl `https://<domain>/config.js` and assert it names the
   real `CLIENT_ID`/`AUTHENTIK_URL` and does **not** contain `AUTH_MODE:"dev"`.
3. **Login flow (optional, higher-effort):** replicate lunacycle's inline PKCE walk
   (`/api/v3/flows/executor/...`: identification → password → redirect) using the
   provisioned `byoi_admin` password to confirm the client authenticates end to end.
   If that proves flaky, keep (1)+(2) as the gate and drop (3).

Topology adds `.app({ authentik: '10.0.20.30' })`; deploy order becomes
`namecheap → iptables → caddy → authentik → byoi`.

**Phase 2 exit criteria:** `byoi-oidc.test.ts` green; `Log in` button drives a real
Authentik login in a browser against the deployed site; `bun run dev` shows an
auto-logged-in user with Authentik never contacted.

---

## Risks / open questions

1. **`config.js` injection primitive.** Confirm whether `public_web@3.1.0` exposes
   `upload_static_assets` alongside `publishStaticSite` for the post-publish config
   write, or whether the config must be baked into `dist/` before publish. (celilo
   checkout has both `publishStaticSite` and `upload_static_assets` on the interface;
   verify the installed provider implements the one we pick.)
2. **Domain registration.** Domain is decided: `www.buildyourowninternet.dev`. Still
   needs the apex `buildyourowninternet.dev` registered with (and DDNS-enabled on) the
   `namecheap`/`dns_registrar` provider, and added to caddy's `hostnames`. Confirm the
   registrar account actually manages this `.dev` domain before prod deploy.
3. **E2E `@celilo/e2e` link path.** The `file:` dependency path in `e2e/package.json`
   depends on the checkout layout; set it to wherever `~/hobby/celilo/packages/e2e`
   sits relative to the app during test runs.
4. **`redirect_uris` shape.** Current checkout wants `string[]`. If you later upgrade
   `@celilo/capabilities`, re-check `idp.ts` — lunacycle's object-form is a different
   version.

---

## Summary

| Phase | Deliverable | Template it copies | Validates |
|-------|-------------|--------------------|-----------|
| **1** | Static site live over HTTPS: Caddy + DNS + NAT/firewall | `celilo/modules/celilo-website` (whole module + `website-deploy-simple.test.ts`) | full stack via E2E stages 2–3 (DNS, TLS, external curl) |
| **2** | Authentik OIDC: client + 2 groups + admin user; `Log in` button; dev auto-login | `lunacycle` (`idp` calls, PKCE client, dev-mode guard) | Authentik API assertions + config.js guard (+ optional PKCE walk) |

Firewall/NAT/DNS are provisioned by **Caddy**, transitively — the `byoi` module
declares only `public_web` + `dns_registrar` (+ `idp` in Phase 2) and never calls the
`firewall` API itself, exactly as the reference modules do.
