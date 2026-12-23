---
sidebar_position: 1
---

# Playwright Testing

The Playwright QA suite validates the deployed or local UI through a browser. It covers end-to-end behavior, accessibility, SEO, and visual output. Core Web Vitals and load tests run in k6 and live in their own package, see [k6 Testing](../k6/web-vitals.md).

| Area          | Tooling                | Location                  |
| ------------- | ---------------------- | ------------------------- |
| E2E — smoke   | Playwright             | `qa/playwright/e2e/smoke` |
| E2E — mock    | Playwright             | `qa/playwright/e2e/mock`  |
| Accessibility | Playwright + axe-core  | `qa/playwright/axe`       |
| SEO           | Playwright             | `qa/playwright/seo`       |
| Visual        | Playwright screenshots | `qa/playwright/visual`    |

## Workspace

QA lives in three pnpm packages under `qa/`:

```text
qa/
├── .env.example            # BASE_URL, QA_GROUPS: one .env for Playwright and k6
├── playwright/             # @repo/tests-playwright
│   ├── e2e/
│   │   ├── smoke/          # critical-path flows against the real app/backend
│   │   └── mock/           # same flows, with the network layer stubbed (see below)
│   ├── axe/                # accessibility checks
│   ├── seo/                # SEO checks
│   ├── crawl/              # full sitemap crawl (on demand)
│   ├── cms/                # Strapi admin (own `cms` project, local Strapi only)
│   ├── visual/             # visual regression checks
│   ├── helpers/            # page objects, fixtures, URL helpers
│   ├── playwright.config.ts
│   └── tsconfig.json
├── k6/                     # @repo/tests-k6: runs in k6, not Node (see k6 Testing)
│   ├── perfo/              # Core Web Vitals
│   ├── load/               # load tests
│   └── helpers/            # .env and page selection for k6
└── shared/                 # @repo/tests-shared: used by both
    ├── test-groups.ts      # feature groups and environments
    └── urls.json           # pages per suite and group
```

`shared/` is imported by relative path (`../../shared/test-groups`), not as a package, because k6 can't resolve npm packages.

### Test groups

Every test carries a feature tag such as `@homepage` or `@auth`. `shared/test-groups.ts` lists the groups and which of them are live on each environment:

```typescript
export const TEST_GROUPS = [
  "homepage",
  "auth",
  "errors",
  "crawling",
  "consent",
  "redirects",
  "cms",
] as const

export const ENV_GROUPS: Record<TestEnv, readonly TestGroup[] | "all"> = {
  dev: "all",
  stg: "all",
  prod: "all",
}
```

By default every environment runs every group. When a feature reaches production later than dev and staging, narrow that environment to a list, for example `prod: ["homepage"]`, and add the group once it is deployed there.

`playwright.config.ts` turns the selection into its `grep`, so only tests tagged with a selected group run:

| Situation                              | Groups that run                         |
| -------------------------------------- | --------------------------------------- |
| `QA_GROUPS` set (`QA_GROUPS=homepage`) | exactly those, on any environment       |
| `QA_GROUPS` unset or `auto`            | `ENV_GROUPS` for the environment tested |
| local host (`localhost`, docker)       | every group                             |

```bash
QA_GROUPS=homepage pnpm tests:playwright:axe
```

An unknown name in `QA_GROUPS` fails the run and lists the valid ones. A describe with several tags runs when any of them is selected.

The environment comes from the `BASE_URL` hostname. A `dev` segment means dev and a `stg` or `staging` segment means staging, where a segment is a part of a subdomain between `-` or `.` characters. The domain never counts (the last two labels, or three after a short label before a country code such as `co.uk`), so `client.dev`, `dev.to` and `example-dev.co.uk` are production, and so is an IPv6 address other than `[::1]`. `localhost`, `127.0.0.1`, `[::1]` and `host.docker.internal` are local. Every other host counts as production, including preview domains such as `*.vercel.app`, so an unrecognised domain never runs `@no-prod` tests.

| Group       | E2E specs                                                             | `urls.json` suites            |
| ----------- | --------------------------------------------------------------------- | ----------------------------- |
| `homepage`  | `smoke/homepage`                                                      | seo, axe, visual, perfo, load |
| `auth`      | `mock/sign-in`                                                        |                               |
| `errors`    | `smoke/error-pages`                                                   |                               |
| `crawling`  | `seo/sitemap-robots` (robots.txt, sitemap.xml), `crawl/sitemap-crawl` |                               |
| `consent`   | `smoke/consent`                                                       |                               |
| `redirects` | `seo/redirects` (redirect rules)                                      |                               |
| `cms`       | `cms/*` (own project)                                                 |                               |

The package scripts pass `--pass-with-no-tests`, so a suite with nothing in the selection (AXE with only `auth`, say) still passes. The k6 scripts (Core Web Vitals and load tests) are not Playwright; they pick their `urls.perfo` and `urls.load` pages by the same selection themselves (`k6/helpers/target.ts`).

#### Tagging a spec

- Tag every top-level `test.describe` with `tags("homepage")` from `shared/test-groups.ts`. For more than one tag, list them: `tags("auth", "no-prod")`. The first name must be a group.
- A nested test that only has to stay off production takes `NO_PROD` from the same file, because its describe already carries the group. Never put `NO_PROD` on a top-level describe: its tests would have no group.
- Don't write `{ tag: … }` by hand. `tags()` throws on an unknown name while the spec file loads, so a typo fails every run. A hand-written tag has no such check, and a typo there silently drops the test from staging, production and `QA_GROUPS` runs.

#### Checking for untagged tests

While a group selection is active, an untagged test never runs. To find one, run this from the monorepo root; it must print `Total: 0 tests`:

```bash
BASE_URL=http://localhost:3000 QA_GROUPS= pnpm -F @repo/tests-playwright exec playwright test --list --pass-with-no-tests --grep-invert "(?<!\S)@(homepage|auth|errors|crawling|consent|redirects|cms)(?![\w-])"
```

The localhost `BASE_URL` and the empty `QA_GROUPS`, which also overrides a value in `.env`, turn off the group filter in `playwright.config.ts`. That matters because a `--grep` on the command line does not replace the config filter, which would hide an untagged test from the check. The alternation lists `TEST_GROUPS`, and a tag must start a word, so only a feature-group tag counts, not any other `@` word or an email address such as `user@homepage.com` in a test title.

#### Adding a group

Add the new group to:

1. `TEST_GROUPS`
2. `ENV_GROUPS`, for each environment where it is live
3. the alternation in the audit command above, here and in the `write-tests` skill

The `groups` input of the Azure pipeline and of the GitHub Actions workflow is free text and needs no change.

### Against production

A spec that cannot pass on production, or must not change data there, gets `"no-prod"` in its `tags(…)`, with a one-line comment saying why. Whenever the environment resolves to `prod`, `playwright.config.ts` sets `grepInvert: /@no-prod/`. Because the filter lives in the config, it also applies to local runs and the VS Code extension, not only to the pipeline. The k6 scripts (Core Web Vitals, load test) never see Playwright tags, so `@no-prod` does not affect them.

A feature that is not deployed on production yet needs no tag; leave its group out of `ENV_GROUPS.prod` instead.

### Page lists

`shared/urls.json` holds the pages that the `seo`, `axe`, `visual`, `perfo` and `load` suites check, keyed by group. A group has one list for every environment, or one list per environment when the content differs:

```json
{
  "axe": {
    "homepage": ["/"],
    "blog": {
      "dev": ["/blog", "/blog/draft-article"],
      "stg": ["/blog", "/blog/draft-article"],
      "prod": ["/blog", "/blog/published-article"]
    }
  }
}
```

`urlsByGroup` from `helpers/flatten-urls.ts` returns each path with its group, so every generated test is tagged:

```typescript
import { tags } from "@repo/tests-shared/test-groups"
import urls from "@repo/tests-shared/urls.json"

import { urlsByGroup } from "../helpers/flatten-urls"

const PATHS = urlsByGroup(urls.seo)

for (const { group, path } of PATHS) {
  test.describe(`SEO checks on ${path}`, tags(group), () => {
```

For a group split per environment, a run uses the list for the environment under test. A local run merges every list and removes duplicates. If a group has no key for an environment, it has no pages there.

`urlsByGroup` throws when the suite loads if a group key is not in `TEST_GROUPS` or an environment key is not `dev`, `stg` or `prod`. TypeScript can't catch these typos, because an object imported from JSON skips excess property checks. Without the check, a mistyped key would leave that group or environment with no pages, and the job would pass with zero tests.

`BASE_URL` is required and must be an `http://` or `https://` URL. When it is missing or invalid, the suites throw an error asking you to set it in `.env`.

To cover a new page, add it under its group in the right suite. The suites pick it up automatically; no spec file changes are needed.

### End-to-end: smoke vs mock

`e2e/` specs are split into two kinds, sharing the same page objects from `helpers/pages/`:

- **`e2e/smoke/`** — drives a real browser against the real running app and its real backend. Kept small and critical-path: does the page load, does the core flow complete.
- **`e2e/mock/`** — drives the browser the same way, but stubs network responses with [Playwright's route mocking](https://playwright.dev/docs/mock) instead of hitting a real backend. Used for backend states that are hard or slow to reproduce for real (a specific error response, a dropped connection), via the shared fixture in `helpers/fixtures.ts` (built on [Playwright's test-fixtures pattern](https://playwright.dev/docs/test-fixtures)).

Run them separately with `pnpm tests:playwright:e2e:smoke` / `pnpm tests:playwright:e2e:mock`, or together with `pnpm tests:playwright:e2e:test`.

### CMS tests and the Strapi DB

Strapi admin specs live in `cms/` and run in their own `cms` project, like `seo` and `axe`: desktop Chromium only, because the admin behaves the same in every browser and one browser keeps a run within Strapi's sign-in rate limit, and one worker, because a DB reset wipes the DB under any test running in parallel. The browser and mobile projects ignore that folder. Tag the specs `@cms`.

`helpers/strapi-db.ts` prepares the local Strapi for `@cms` specs:

- **`ensureStrapiAdmin`** creates the admin from `STRAPI_ADMIN_EMAIL` and `STRAPI_ADMIN_PASSWORD`, or resets its password when it exists. Seed exports never contain admin users, so a fresh DB in a fork or in CI has none. Use it as `test.beforeAll(ensureStrapiAdmin)` in specs that sign in but don't reset the DB, such as `login.spec.ts`.
- **`resetStrapiDb`** restores the DB to the latest seed export from `apps/strapi/seed/exports`, with the test admin in it. Use it only in specs that change content; a test that only reads, such as the admin login, doesn't need it.
  - The first reset imports the seed (the same as `pnpm seed:import`) and runs `ensureStrapiAdmin`, which takes about 10 seconds. It then copies every table into an `e2e_snapshot` schema in the same database.
  - Every later reset, in this run or the next, copies the snapshot back in one transaction while Strapi keeps running, in well under a second.
  - The snapshot lives in the database itself, not in a file. A new seed export, another admin email or password, or a content type added or removed (a changed set of tables) makes it stale, and the next reset takes a new one. To force that, run `DROP SCHEMA e2e_snapshot CASCADE`.
  - The restore leaves `strapi_sessions` alone, so the saved admin session stays valid. Files aren't part of the snapshot: after the restore, files in `apps/strapi/public/uploads` that no row of the `files` table points to any more (such as those a test uploaded) are deleted, and noted in an `uploads-removed` annotation. Only with the local upload provider; with Azure or S3 file URLs the folder is left alone.
  - It needs a Postgres superuser, as in the local Docker database. With SQLite every reset imports the seed again.

- Specs that change content don't call it themselves: they import **`strapiCmsTest`** from `helpers/strapi-fixtures.ts`, which runs it before every test (see below).

- Every test starts from the restored DB, so tests don't depend on each other. Don't add `mode: "serial"`: the `cms` project's single worker already keeps resets from overlapping, and serial mode would skip the rest of a file after one failure.

- Run them with `pnpm tests:playwright:cms` (`--project=cms`), or pick the `cms` project in UI mode.
- Both helpers only touch a local Strapi: a local `STRAPI_URL` and a local database in `apps/strapi/.env`. Against dev, staging or production they do nothing and add an annotation saying why; the admin account must already exist there.
- When they import or create the admin, their logs are attached to the test as `seed-import.log` and `strapi-admin.log`.
- **`strapiCmsTest`** from `helpers/strapi-fixtures.ts` is the `test` for specs that change content. Before every test, an automatic fixture skips the test unless `STRAPI_URL`, `STRAPI_ADMIN_EMAIL` and `STRAPI_ADMIN_PASSWORD` are set and Strapi and its database are local, then runs `resetStrapiDb`. The pages open the admin signed in (`strapiAdminTest`, below). It also provides the page objects as fixtures (`pagesPage`, `redirectsPage`, `navbarPage`, `footerPage`, `hierarchyPage`, `mediaLibrary`, `adminUsersPage`) and `strapiUrl`, for page objects a test builds itself, such as for a second browser context. A spec needs no skip, reset or `STRAPI_URL` of its own:

```typescript
import { strapiCmsTest as test } from "../helpers/strapi-fixtures"

test.describe("Strapi …", tags("cms"), () => {
  test("…", async ({ pagesPage }) => {
    await pagesPage.openListedEntry()
```

- **`strapiAdminTest`** from `helpers/strapi-auth.ts` is a `test` whose pages open the admin already signed in; `strapiCmsTest` builds on it. It signs in through the API, not the form, once per worker, and keeps the session in `qa/playwright/.auth/strapi-admin.json` (git-ignored). Later runs reuse it: the saved refresh cookie buys a new access token from `POST /admin/access-token`, which has no rate limit. Only without a usable session, such as on the first run or after it expires, does it call `POST /admin/login`, which Strapi limits to 5 sign-ins per email in 5 minutes, successful ones included. Delete the file to force a fresh sign-in. `cms/pages.spec.ts` is the reference spec.
- Every Strapi page object extends **`StrapiAdminPage`** (`helpers/pages/Strapi/StrapiAdminPage.ts`), which holds the page, the Strapi origin, `open(path)` and `toast(text)`.
- Content Manager page objects build on **`StrapiEditorPage`** (`helpers/pages/Strapi/StrapiEditorPage.ts`): save, toasts, validation errors and repeatable components (`componentField`, `addComponentEntry`, `deleteComponentEntry`, `moveComponentEntryDown`).
  - Collection types extend `StrapiCollectionPage`, which adds the entry list, publish, unpublish, discard and delete; see `StrapiPagesPage` and `StrapiRedirectsPage`. `entryRow(text)` matches a list cell exactly. To open an entry again later, keep `entryUrl()` and pass it to `openEntryUrl()`: titles and slugs need not be unique.
  - Single types extend `StrapiSingleTypePage`; see `StrapiNavbarPage` and `StrapiFooterPage`.
  - The Media Library has its own page object, `StrapiMediaLibraryPage`: upload (files built in the test with `setInputFiles`-style buffers), details, folders, move and delete. `StrapiEditorPage.pickLibraryAsset()` picks a library asset for a media field.
  - A subclass passes the content type's `uid` and adds its own fields.
- A fork resets to its own content: replace the exports with `pnpm seed:export` from `apps/strapi`.

## Environment

Create the local QA env file before running browser tests. Playwright and the k6 scripts share it:

```bash
cp qa/.env.example qa/.env
```

Set `BASE_URL` to the app under test. This is the starting point for all Playwright suites and can point to local development, staging, or production-like deployments.

```env
BASE_URL=http://localhost:3000
```

Mobile browser projects are disabled by default. Enable them when the run should include mobile viewport coverage:

```env
MOBILE_VIEWPORTS_TESTING_ENABLED=true
```

## Browser Install

Install Playwright browsers once:

```bash
pnpm -F @repo/tests-playwright exec playwright install --with-deps
```

## Commands

Run all commands from the monorepo root:

```bash
pnpm tests:playwright:e2e:test              # Playwright E2E, headless (smoke + mock)
pnpm tests:playwright:e2e:smoke             # Playwright E2E, smoke only
pnpm tests:playwright:e2e:mock              # Playwright E2E, mock only
pnpm tests:playwright:cms                   # Strapi admin tests (cms project: Chromium, one worker)
pnpm tests:playwright:e2e:test:interactive  # Playwright E2E, UI mode
pnpm tests:playwright:axe                   # Accessibility checks
pnpm tests:playwright:seo                   # SEO checks
pnpm tests:playwright:sitemap-crawl         # Every sitemap page answers 2xx, no broken links (on demand)
pnpm tests:playwright:visual                # Visual regression checks
pnpm tests:playwright:visual:update         # Update visual snapshots
pnpm tests:playwright:visual:docker         # Visual regression checks via Docker (CI-compatible)
pnpm tests:playwright:visual:docker:update  # Update Linux snapshots via Docker
pnpm tests:k6:vitals                        # k6 Core Web Vitals (LCP, CLS, FCP, TTFB)
pnpm tests:k6:load:smoke                    # k6 load test, 1 visit/s for 1 minute
pnpm tests:k6:load:average                  # k6 load test, normal traffic
pnpm tests:k6:load:spike                    # k6 load test, campaign launch (5× surge)
pnpm tests:k6:load:breakpoint               # k6 load test, find the limit and check recovery
```

The k6 scripts have their own pages: [Core Web Vitals (k6)](../k6/web-vitals.md) and [Load Testing (k6)](../k6/load-testing.md).

## Accessibility Testing

`axe/axe.spec.ts` runs [axe-core](https://github.com/dequelabs/axe-core) via `@axe-core/playwright`, one test per page from `shared/urls.json`.

The target is **[WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA**. axe runs its default rules, which cover WCAG 2.0 and 2.1 A/AA plus best practices, and the spec also switches on `target-size`, axe's only WCAG 2.2 A/AA rule, which is off by default. That rule checks success criterion 2.5.8: clickable targets must be at least 24 × 24 CSS px, or have enough space around them. A smaller target can still pass under one of the [exceptions](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html): a link inside a sentence, a target with an equivalent control of the right size elsewhere on the page, a browser's own control, or a size that is essential or legally required.

axe can't check the other criteria WCAG 2.2 added at A/AA. Test them by hand:

| Criterion                       | Check                                                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2.4.11 Focus Not Obscured       | A focused element is never hidden behind a sticky header, cookie banner or other overlay                                                               |
| 2.5.7 Dragging Movements        | Everything done by dragging can also be done with single clicks                                                                                        |
| 3.2.6 Consistent Help           | Help repeated across pages (contact details, contact form, chatbot, FAQ or other self-help) appears in the same order relative to the rest of the page |
| 3.3.7 Redundant Entry           | A process doesn't ask again for what the user entered or was shown earlier in it (such as a reference code); it fills it in or offers it to select     |
| 3.3.8 Accessible Authentication | Sign-in needs no puzzle or memory test, and pasting the password works                                                                                 |

WCAG 2.2 also removed 4.1.1 Parsing; axe no longer reports it as a WCAG failure.

The suite distinguishes a hard failure from a known, accepted warning:

```typescript
const PATH_CONFIGS: Record<string, { warningRuleIds?: string[] }> = {
  "/auth/signin": { warningRuleIds: ["landmark-one-main", "region"] },
}
```

- A known, not-fixed-today violation on a specific page → add its rule ID to that page's `warningRuleIds` in `PATH_CONFIGS` (not globally).
- An element axe should ignore entirely on a page → that page's `excludeSelectors`.
- A violation that applies everywhere → the file-level `GLOBAL_WARNING_RULE_IDS` / `GLOBAL_EXCLUDE_SELECTORS`.

## SEO Testing

`seo/redirects.spec.ts` checks redirects without a browser:

- For every page in `urls.seo`, the canonical URL must answer without a redirect, and the `http://`, other `www` and trailing-slash forms must redirect permanently (301/308) to the canonical URL in one hop. The `www` form is checked on production only and is off by default (`checkWww` at the top of the spec): turn it on once DNS or the CDN redirects it.
- **Redirect rules** (group `redirects`): every redirect in `helpers/redirects.json` (`[{ "from": "/old", "to": "/new" }]`, for redirects outside the CMS such as Cloudflare, a CDN or the app's code) and every published redirect in Strapi must lead straight to its target, and the target must answer 200. Any 3xx status counts as a redirect; which one is not checked. The Strapi part needs `STRAPI_URL` and `STRAPI_REST_READONLY_API_KEY` and is skipped without them; the template's placeholder (empty `from` and `to`) is ignored, an entry with only one of them fails the test, and the test is skipped when no entries are left.

`seo/seo.spec.ts` checks title, meta description, robots, canonical URL, heading hierarchy, structured data (JSON-LD), Open Graph tags, and hreflang — one `test.describe` block per page from `shared/urls.json`:

```typescript
test.describe("Title", () => {
  test("should exist and be non-empty", async ({ page }) => {
    const title = (await page.title()).trim()
    expect(title).not.toBe("")
  })
})
```

- New page to cover → add it under its group in `shared/urls.json`. Every check runs against it automatically.
- New check → a new `test.describe` block inside the suite's `for (const { group, path } of PATHS)` loop.
- Production-only checks (robots, Heroku references) `test.skip` themselves on every environment that does not [resolve to production](#test-groups), including local runs.
- Both robots checks read `<meta name="robots">` and the `X-Robots-Tag` header: on production neither may contain `noindex`, on dev and staging one of them must.
- A page that does not answer with a 2xx status fails every check with its status, as in AXE and visual. Core Web Vitals is stricter: it needs status 200, and any other status fails its `status 200` check.

`seo/sitemap-robots.spec.ts` (group `crawling`) checks `/robots.txt` and `/sitemap.xml` once per site. It checks their structure, not their content:

| Environment | robots.txt                                                                                                                     | sitemap.xml                                                                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| every       | `text/plain`, known directives, rules after a `User-agent`, every `Sitemap:` on the tested origin loads (others are a warning) | XML, `<urlset>`/`<sitemapindex>`, `<loc>` on `BASE_URL` origin, no duplicate pages, size limits, first 3 pages per file load without redirect (prod: and are indexable) |
| prod        | no `Disallow: /` for `*`, `Sitemap:` points to `<BASE_URL>/sitemap.xml`                                                        | at least one page                                                                                                                                                       |
| dev, stg    | `Disallow: /` for `User-agent: *` and every named crawler, no `Allow`, no `Sitemap:`                                           | 404 is fine; otherwise stg: no entries, dev: structure only                                                                                                             |

- A `<sitemapindex>` is followed: the sitemaps it lists (first 50) get the same checks.
- Size limits are the sitemaps.org ones: 50,000 entries and 50 MB per file.
- The first 3 pages of each sitemap file (each part of an index) must answer 200 without a redirect; on production they also must not be `noindex` (meta tag or `X-Robots-Tag` header). The sitemap must list final, indexable addresses.
- Every language version those sampled pages list in their hreflang tags (x-default left out) must be in the sitemap too. Versions on another domain are skipped, and so is the check when a part of the sitemap can't be read or the sampled pages have no language versions.
- Directives the spec doesn't know (such as Cloudflare's `Content-Signal`) are warnings in the report, not failures, because crawlers ignore them.

Local runs skip the environment-specific expectations (the prod and dev, stg rows, and `noindex`), because the app's `APP_ENV` is unknown there. The rest still runs, including the sampled pages loading with 200 without a redirect.

To check every page instead of a sample, run `pnpm tests:playwright:sitemap-crawl` (`crawl/sitemap-crawl.spec.ts`). It requests every same-origin page in `/sitemap.xml`, including each sitemap of an index (first 50), 5 at a time, and expects 2xx without a redirect. Pages on another origin are skipped. Child sitemap 404s and other unreadable parts are reported instead of being silently dropped. Run the SEO suite too for root/child sitemap discovery and entry validation. Each failing page is reported with its status, and a redirect with its target. It is not part of `pnpm tests:playwright:seo`, because a big sitemap takes long.

The same run includes `crawl/broken-links.spec.ts`. It reads the server-rendered HTML of every page in the sitemap and collects internal links (`<a>`, `<area>`) and images (`<img>`, `<source srcset>` in `<picture>`, one candidate per image). Each unique URL is requested once and fails at HTTP 4xx or 5xx:

- Only the tested origin is checked; external links are skipped. That includes Next.js image URLs (`/_next/image?url=…`), so a missing Strapi upload shows up too.
- Redirects are followed while they stay on the origin. A redirect to another host (a login provider, say) counts as working.
- A link to a sitemap page that loaded isn't requested again.
- Each broken link is reported with the first pages it was found on.
- Links rendered only on the client (after hydration) are not seen.

To skip links found on the pages (logout, downloads, routes with side effects), add patterns to `IGNORED_LINKS` at the top of the spec. They match the path and query of the links only: every page in the sitemap is still requested, so a URL with side effects must not be in the sitemap.

To run only the broken-link check:

```bash
pnpm -F @repo/tests-playwright exec playwright test crawl/broken-links --project=sitemap-crawl
```

## Visual Regression

Visual regression tests compare screenshots of the application against previously committed baseline images to detect unintended visual changes.

### Browser coverage

| Browser         | Local | Docker / CI |
| --------------- | ----- | ----------- |
| Chromium        | ✅    | ✅          |
| Firefox         | ✅    | ✅          |
| WebKit (Safari) | ✅    | ❌          |

WebKit is excluded from Docker and CI runs because WebKit on Linux produces blank or incorrectly rendered screenshots due to missing system-level graphics dependencies. On macOS, WebKit runs natively and works correctly — so it is included in local (non-Docker) test runs only.

### Cross-platform consistency (macOS vs CI/Linux)

macOS and Linux render fonts and UI elements differently, which causes snapshots generated locally to fail when compared on a GitHub CI runner (Linux). To solve this, **baseline snapshots must be generated on Linux**.

Two approaches are available:

- **Docker (recommended for local baseline generation)** — runs Playwright inside the official Linux Docker image, producing Linux-compatible snapshots without needing to push to CI first. Requires Docker Desktop to be running.
- **CI runner** — GitHub Actions runs directly on Linux, so no Docker is needed there.

Only `*-linux-*.png` snapshots are committed to the repository. macOS (`*-darwin-*.png`) and Windows (`*-win32-*.png`) snapshots are gitignored.

### Snapshot naming convention

Each snapshot filename encodes the environment, page, browser, and platform:

```text
{env-slug}-{page}-{browser}-{platform}.png
```

- `env-slug` is derived from the `BASE_URL` hostname (`www.` is stripped automatically)
- Each environment maintains its own set of baselines — DEV compares against DEV, STG against STG, etc.
- First run on a given environment always creates baselines (pass). Failures only occur on subsequent runs when visual changes are detected.

### Workflow

**First time setup or after UI changes — generate Linux baselines locally:**

```bash
# Requires Docker Desktop to be running
pnpm tests:playwright:visual:docker:update
```

This generates `*-linux-*.png` snapshots in `qa/playwright/visual/visual.spec.ts-snapshots/`. Review them, then commit and push.

**Verify comparison locally before pushing (optional):**

```bash
pnpm tests:playwright:visual:docker
```

**CI (GitHub Actions):**

The `visual` job in `qa.yml` runs on a Linux runner and compares against committed baseline snapshots. Trigger it manually via the QA workflow with the **Visual tests** checkbox and a `base_url` value.

Commit baseline updates only with the related UI change.

## Core Web Vitals

Page speed is measured with k6, not Lighthouse. See [Core Web Vitals (k6)](../k6/web-vitals.md).
