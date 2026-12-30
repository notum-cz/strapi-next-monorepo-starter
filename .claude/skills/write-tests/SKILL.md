---
name: write-tests
description: >
  Use when asked to add or extend automated tests — e.g. "write test",
  "add test", "cover X with tests", "reproduce with a test", "test
  this", "e2e test", "playwright test", "load test", "k6", "web vitals",
  "core web vitals", "accessibility test", "seo test", "visual regression".
argument-hint: "[file-or-feature-to-cover]"
---

# Write Tests

Covers Vitest (`apps/ui`, `apps/strapi`), Playwright (`qa/playwright`: e2e, visual, axe, seo) and the k6 load and Core Web Vitals tests (`qa/k6/load`, `qa/k6/perfo`).

Add or extend tests using the starter's existing conventions. Do not introduce new test frameworks. Do not invent new helpers when an existing one fits.

Reference: `apps/docs/docs/QA/overview.md` (layers), `unit-testing.md` (Vitest), `playwright/index.md` (E2E).

## Decide the test layer first

Pick before writing. Wrong layer = wasted test.

| Goal                                                                               | Layer                          | Where                                                                                                                |
| ---------------------------------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Pure function / utility / hook (no network, no DOM)                                | **Vitest unit** (`apps/ui`)    | `*.test.ts` next to source (`apps/ui/src/**/*.test.ts`)                                                              |
| Strapi service / util / schema / middleware behaviour                              | **Vitest** (`apps/strapi`)     | `apps/strapi/tests/**/*.test.ts`                                                                                     |
| Critical-path browser flow against the real app/backend (POM)                      | **Playwright e2e/smoke**       | spec: `qa/playwright/e2e/smoke/*.spec.ts`, page object: `qa/playwright/helpers/pages/<Page>Page.ts`                  |
| UI behavior that needs a specific/edge-case backend response (POM + route mocking) | **Playwright e2e/mock**        | spec: `qa/playwright/e2e/mock/*.spec.ts`, same page objects, network stubbed via `qa/playwright/helpers/fixtures.ts` |
| Pure HTTP check (status/redirect/JSON), no browser needed                          | **Playwright e2e** (`request`) | `qa/playwright/e2e/smoke/*.spec.ts` — no POM, use the `request` fixture directly                                     |
| Visual regression                                                                  | **Playwright visual**          | `qa/playwright/visual/*.spec.ts`                                                                                     |
| Accessibility                                                                      | **Playwright axe**             | `qa/playwright/axe/*.spec.ts`                                                                                        |
| SEO meta, head, robots                                                             | **Playwright seo**             | `qa/playwright/seo/*.spec.ts`                                                                                        |
| Throughput / latency under traffic (web pages)                                     | **k6 load**                    | `qa/k6/load/load-test.ts` — runs in k6, not Node (no npm packages, `.ts` import extensions)                          |
| LCP / CLS / FCP / TTFB of a page (Core Web Vitals)                                 | **k6 Web Vitals**              | `qa/k6/perfo/web-vitals.ts` — k6 browser module; pages come from `perfo` in `shared/urls.json`                       |

Unit > integration > e2e. Push tests down the pyramid when behavior allows.

## Phase 1 — Locate convention

Before writing, read **one existing test in the same layer** to mirror style:

- UI unit ref: `apps/ui/src/lib/dates.test.ts`
- Strapi pure-logic ref: `apps/strapi/tests/hierarchy-compute.test.ts`
- Strapi schema-from-disk ref: `apps/strapi/tests/app.test.ts` (reads `schema.json` directly — no Strapi boot)
- Strapi service-with-mocked-`strapi`-global ref: `apps/strapi/tests/revalidate.test.ts` (`vi.stubGlobal("strapi", …)`)
- Playwright e2e/smoke ref: `qa/playwright/e2e/smoke/homepage.spec.ts`
- Playwright e2e/mock ref: `qa/playwright/e2e/mock/sign-in.spec.ts`
- Playwright visual ref: `qa/playwright/visual/visual.spec.ts`
- Playwright axe ref: `qa/playwright/axe/axe.spec.ts`
- Playwright seo ref: `qa/playwright/seo/seo.spec.ts`
- k6 load ref: `qa/k6/load/load-test.ts` (extend it rather than adding files; new load shapes go in `PROFILES`)
- k6 Web Vitals ref: `qa/k6/perfo/web-vitals.ts` (extend it rather than adding files; a new page only needs an entry under `perfo` in `urls.json`)

Match imports, helper usage, describe/it nesting, naming.

## Phase 2 — Write the test

### Vitest (UI + Strapi)

- Import from `vitest`: `describe`, `it`, `expect`, `beforeAll`, `afterAll`.
- `globals: true` already set — but **still import explicitly** (matches existing code).
- File pattern: `*.test.ts`. UI include: `src/**/*.test.ts`. Strapi include: `tests/**/*.test.ts`.
- Path alias `@` resolves to `apps/ui/src` (UI tests only).
- **Mutation testing list.** `apps/ui` derives its `mutate` list from colocated `*.test.ts` files, so nothing to do there. In `apps/strapi`, a new test file for a module not tested before means adding that module to `stryker.config.mjs` `mutate`. Otherwise StrykerJS never measures it.
- **Strapi tests do not boot Strapi.** Import the unit under test directly and either keep it pure, read `schema.json` from disk (`app.test.ts`), or mock the `strapi` global with `vi.stubGlobal("strapi", …)` (`revalidate.test.ts`). There is no `setupStrapi` helper — do not add a DB or a real instance.

### Playwright — e2e (Page Object Model)

Any e2e spec that drives the browser (navigation, clicks, assertions on rendered content) uses the **Page Object Model**, whether it's a smoke or a mock spec. Every page under test gets one POM class in `qa/playwright/helpers/pages/<Page>Page.ts`, shared by both its smoke and mock specs — a page has one POM, not one per test kind.

Pure HTTP checks (status code, redirect location, JSON body via the `request` fixture — no DOM involved) skip the POM entirely.

#### Smoke vs mock — which folder

- **`e2e/smoke/`** — drives the browser against the real running app and its real backend. Small, critical-path set: does the page load, does the core flow complete.
- **`e2e/mock/`** — drives the browser but stubs the network layer with [Playwright's route mocking](https://playwright.dev/docs/mock), via the shared fixture in `qa/playwright/helpers/fixtures.ts` (built with [Playwright's test-fixtures pattern](https://playwright.dev/docs/test-fixtures)). Use it for backend states that are hard or slow to produce for real — a specific error shape, a dropped connection, data that would need seeding — not to re-test something the real backend already exercises for free in a smoke spec. If a scenario doesn't need a specific stubbed response, it belongs in `smoke/`, not `mock/`.

`qa/playwright/helpers/fixtures.ts` exports `test`, Playwright's `test` with an automatic `consoleErrors` fixture: it fails the test on an uncaught exception or `console.error` from the tested origin and ignores third-party scripts. Every e2e spec, smoke or mock, imports `test`/`expect` from there, never from `@playwright/test`, or it skips the console check. It also exports `mockTest` (that `test` extended with a `mockJson` fixture — fulfills a route with a JSON body/status, no real request made) and re-exports `expect`. Import `mockTest as test` from there instead of `@playwright/test` in a mock spec — matches `sign-in.spec.ts`, the reference. For a non-JSON case (e.g. simulating a dropped connection), call `page.route(url, (route) => route.abort())` directly — the fixture doesn't need to cover everything Playwright's routing API already does.

#### POM class template

```typescript
import type { Locator, Page } from "@playwright/test"

export class ExamplePage {
  private readonly page: Page

  readonly heading: Locator
  readonly editButtons: Locator
  readonly editFooButton: Locator // editButtons.nth(0)

  constructor(page: Page) {
    this.page = page
    this.heading = page.getByRole("heading", { name: "Example", exact: true })
    this.editButtons = page.getByRole("button", { name: "Edit", exact: true })
    this.editFooButton = this.editButtons.nth(0)
  }

  async goTo() {
    const response = await this.page.goto("/example", {
      waitUntil: "domcontentloaded",
    })
    await this.page.waitForLoadState("networkidle")

    return response
  }
}
```

Rules:

- `import type { Locator, Page }` as a top-level type import, not an inline `{ type Locator }` specifier.
- Multiple elements with the same accessible name → `.nth(0)`, `.nth(1)`, exposed as named locators (not raw indices in the spec).
- Dialog locators are scoped: `page.getByRole("dialog").getByRole(...)`, never a bare `page.getByRole(...)` that could match content behind the dialog.
- POM classes do NOT import `expect` and do NOT define assertion methods — they only expose locators and navigation/interaction methods. Assertions live in the spec.
- `goTo()` returns the navigation `Response` when the spec needs to assert on it (e.g. a smoke test checking `response?.ok()`); otherwise it can return `void`.

#### Spec file template — smoke

Specs live one level deeper than before (`e2e/smoke/`, `e2e/mock/`), so the import path back to `helpers/` is `../../helpers/...`, not `../helpers/...`. Test groups and page lists come from the `@repo/tests-shared` package (`qa/shared/`): import them by package name, not by relative path.

```typescript
import { tags } from "@repo/tests-shared/test-groups"

import { expect, test } from "../../helpers/fixtures"
import { ExamplePage } from "../../helpers/pages/ExamplePage"

// The page's feature group from TEST_GROUPS.
test.describe("Example page", tags("homepage"), () => {
  let examplePage: ExamplePage

  test.beforeEach(async ({ page }) => {
    examplePage = new ExamplePage(page)
    await examplePage.goTo()
  })

  test("shows page heading", async () => {
    await expect(examplePage.heading).toBeVisible()
  })
})
```

Use `test.beforeEach` to construct the POM and navigate once a file has more than one test. For a single-test file, skip `beforeEach` and construct the POM directly inside the one `test(...)` instead.

- Navigation is handled by `goTo()` on the POM — never call `page.goto()` directly in a new spec.
- Prefer role-based locators (`getByRole`) over CSS selectors — more resilient to markup changes.
- Do not hardcode ports/hosts — `baseURL` comes from `BASE_URL` (set in `playwright.config.ts`'s `use.baseURL`).

#### Spec file template — mock

Same POM, imported alongside `mockTest as test` and `expect` from the fixtures file instead of `@playwright/test` directly, so `mockJson` is available on the test context:

```typescript
import { tags } from "@repo/tests-shared/test-groups"

import { expect, mockTest as test } from "../../helpers/fixtures"
import { ExamplePage } from "../../helpers/pages/ExamplePage"

test.describe("Example page — mocked backend", tags("homepage"), () => {
  test("shows an error when the backend rejects the request", async ({
    page,
    mockJson,
  }) => {
    await mockJson(
      "**/api/example",
      { message: "Something went wrong" },
      { status: 500 }
    )

    const examplePage = new ExamplePage(page)
    await examplePage.goTo()

    await expect(page.getByText("Something went wrong")).toBeVisible()
  })
})
```

Set up the route mock **before** navigating/triggering the request it intercepts — a mock registered after the request has already fired does nothing.

#### Checklist when adding a new e2e page

1. Create `qa/playwright/helpers/pages/<Page>Page.ts` with locators + a `goTo()` method. One POM, reused by both its smoke and mock specs.
2. Decide smoke, mock, or both (see "Smoke vs mock — which folder" above).
3. Create `qa/playwright/e2e/smoke/<page>.spec.ts` and/or `qa/playwright/e2e/mock/<page>.spec.ts`, importing the POM as `../../helpers/pages/<Page>Page`.
4. Keep assertions in the spec, not the POM.
5. If the flow doesn't touch the DOM at all (pure status/redirect/JSON check), skip the POM and use the `request` fixture directly instead.

### Playwright — visual, axe, seo

- **Feature groups**: every Playwright test belongs to a group from `TEST_GROUPS` in `qa/shared/test-groups.ts` (`homepage`, `auth`, …). `playwright.config.ts` runs only the groups selected by `QA_GROUPS`, or by `ENV_GROUPS` for the target environment, so an untagged test silently stops running as soon as an environment is narrowed.
  - Tag every top-level `test.describe` with `tags("homepage")` from `shared/test-groups.ts`, or `tags("auth", "no-prod")` for more than one tag. The first name must be a group.
  - A nested test that only has to stay off production takes `NO_PROD` from the same file; its describe already carries the group.
  - Never write `{ tag: … }` by hand. `tags()` throws on a mistyped name when the spec loads; nothing checks a hand-written tag.
  - After adding or retagging tests, run this from the monorepo root and expect `Total: 0 tests`: `BASE_URL=http://localhost:3000 QA_GROUPS= pnpm -F @repo/tests-playwright exec playwright test --list --pass-with-no-tests --grep-invert "(?<!\S)@(homepage|auth|errors|crawling|consent|redirects|cms)(?![\w-])"`. The localhost `BASE_URL` and empty `QA_GROUPS` (which overrides `.env`) turn off the config filter, which a CLI `--grep` does not replace. The alternation lists `TEST_GROUPS` and a tag must start a word, so other `@` words, such as an email in a title, don't count.
  - A new feature gets a new group in `TEST_GROUPS`, in `ENV_GROUPS` where it is live, and in the audit alternation (here and in `apps/docs/docs/QA/playwright/index.md`).
- **Page lists**: `seo`, `axe` and `visual` read their paths from `qa/shared/urls.json`, keyed by group. A group is one list for every environment, or `{ "dev": [...], "stg": [...], "prod": [...] }` when the content differs. Resolve them with `urlsByGroup(urls.<suite>)` from `helpers/flatten-urls.ts` and tag each generated test with its `group`; never index a key directly (`urls.axe.homepage`). `urlsByGroup` throws when `BASE_URL` is not set. To cover a new page, add it under its group in `urls.json`; no spec change is needed.
- **Production (`@no-prod`)**: a spec that cannot pass on production, or must not change data there, gets `"no-prod"` in the `tags(…)` of its `test` or `test.describe`, with a one-line comment saying why. `playwright.config.ts` leaves those tests out whenever `BASE_URL` resolves to production, locally and in the pipeline. A feature that is not deployed on production yet needs no tag; its group is simply missing from `ENV_GROUPS.prod`.
- **Visual**: see `visual.spec.ts`. If no baseline snapshot exists yet for a page/browser combination, the spec creates one and skips comparison for that run instead of failing — inspect a newly created baseline before committing it. Update existing baselines only when the change is intentional: `pnpm tests:playwright:visual:update` (local OS) or `pnpm tests:playwright:visual:docker:update` (Linux, commit-ready — matches what CI compares against).
- **Axe**: add per-page exceptions via `GLOBAL_WARNING_RULE_IDS` / `PATH_CONFIGS` in `axe.spec.ts` rather than skipping a page outright — a known, unfixable violation becomes a warning, not a silent gap. The target is WCAG 2.2 AA: axe's default rules plus `target-size`, enabled in the spec. Don't narrow the run with `withTags`, which would drop the best-practice rules.
- **SEO**: mirror `seo.spec.ts`'s per-page `test.describe` blocks (Title, Meta description, Robots, Canonical, H1, Heading hierarchy, Structured data, Open Graph).
- Do not hardcode ports/hosts — always resolve via `BASE_URL` / `baseURL`.

## Phase 3 — Naming + structure

- One `describe` per unit-under-test (function, component, route).
- One `it` per behavior. Behavior phrased as outcome: `it("returns null when input is empty")`, not `it("test 1")`.
- AAA: arrange, act, assert. Separate with a blank line if it aids reading.
- No console.log left behind. No `.only` / `.skip` committed.
- Strapi tests mock the `strapi` global where needed (`vi.stubGlobal`); they never connect to a real database.
- Playwright Strapi admin specs go in `qa/playwright/cms/`, tagged `@cms`; the `cms` project in `playwright.config.ts` runs that folder in desktop Chromium with one worker, and the browser projects ignore it. `@cms` specs that only read use `test.beforeAll(ensureStrapiAdmin)` from `helpers/strapi-db.ts`. Specs that change content import `strapiCmsTest as test` from `helpers/strapi-fixtures.ts` instead: before every test it skips without a local Strapi and resets the DB (`resetStrapiDb`), and it provides the page objects as fixtures (`async ({ pagesPage }) => …`) and `strapiUrl`; no `test.skip`, `beforeEach(resetStrapiDb)` or `STRAPI_URL` in the spec, and helper functions take the page object as a parameter. Run them with `pnpm tests:playwright:cms`; no `mode: "serial"`, since every test starts from the restored DB and the `cms` project's single worker keeps resets apart. The first reset imports the seed and saves a snapshot in the `e2e_snapshot` schema; later resets restore it in under a second, admin included. Read-only specs never reset. `strapiCmsTest` builds on `strapiAdminTest` from `helpers/strapi-auth.ts` (signs in through the API once per worker and reuses the session saved in `.auth/` across runs; Strapi allows 5 sign-ins per email in 5 minutes) instead of signing in through the form. Every Strapi page object extends `StrapiAdminPage` (`open(path)`, `toast(text)`). Content Manager page objects add only their content type's fields on top of shared bases: `StrapiEditorPage` (save, toasts, validation, repeatable components), `StrapiCollectionPage` for collection types (list, publish, delete; see `StrapiPagesPage`, `StrapiRedirectsPage`) and `StrapiSingleTypePage` for single types (see `StrapiNavbarPage`, `StrapiFooterPage`); the Media Library uses `StrapiMediaLibraryPage` (`cms/media-library.spec.ts`), with upload files built in the test, not stored in the repo. Tests that act on an existing page pick one from the seed with `openListedEntry()` on `StrapiPagesPage`, without naming it, and open it again with `entryUrl()` and `openEntryUrl()`, never by title or slug; collections the seed leaves empty, such as redirects, create their entry in the test. Single-type tests read the seed's entries (labels, order) instead of naming them. References: `cms/pages.spec.ts`, `cms/redirects.spec.ts`, `cms/navbar.spec.ts`, `cms/hierarchy.spec.ts` (the starter's Update hierarchy), `cms/admin-roles.spec.ts` (an invited admin registers in a second, signed-out browser context).

## Phase 4 — Run

Run only the relevant package, not the whole monorepo, while iterating.

| Test                                           | Command                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------- |
| UI unit (all)                                  | `pnpm test:ui`                                                      |
| Strapi unit (all)                              | `pnpm test:strapi`                                                  |
| Single Vitest file                             | `pnpm --filter @repo/ui exec vitest run <path>` (or `@repo/strapi`) |
| Vitest watch                                   | `pnpm --filter @repo/ui test:watch`                                 |
| Playwright e2e (smoke + mock)                  | `pnpm tests:playwright:e2e:test`                                    |
| Playwright e2e smoke only                      | `pnpm tests:playwright:e2e:smoke`                                   |
| Playwright e2e mock only                       | `pnpm tests:playwright:e2e:mock`                                    |
| Playwright CMS (`cms` project, one worker)     | `pnpm tests:playwright:cms`                                         |
| Playwright e2e interactive                     | `pnpm tests:playwright:e2e:test:interactive`                        |
| Playwright visual                              | `pnpm tests:playwright:visual`                                      |
| Playwright visual (Docker, Linux-matched)      | `pnpm tests:playwright:visual:docker`                               |
| Playwright axe                                 | `pnpm tests:playwright:axe`                                         |
| Playwright seo                                 | `pnpm tests:playwright:seo`                                         |
| Update visual snapshots (local OS)             | `pnpm tests:playwright:visual:update`                               |
| Update visual snapshots (Docker, commit-ready) | `pnpm tests:playwright:visual:docker:update`                        |
| k6 Core Web Vitals                             | `pnpm tests:k6:vitals`                                              |
| k6 load                                        | `pnpm tests:k6:load:smoke` / `:average` / `:spike` / `:breakpoint`  |
| All workspace tests                            | `pnpm test`                                                         |
| Mutation testing (test quality)                | `pnpm test:mutation:ui` / `pnpm test:mutation:strapi`               |

Playwright requires a running app (`pnpm dev` or built+started). If e2e fails with connection refused, start the app first.

## Phase 5 — Verify before reporting done

1. Run the new test — it must pass.
2. Run the file's full suite — no regressions.
3. If reproducing a bug: first confirm the test **fails** without the fix, then apply the fix, then confirm it **passes**. Do not skip the failing step.
4. Snapshot updates: never update without inspecting the diff visually.
5. **Vitest only — mutation check.** Run the `mutation-test` skill on the module under test (one file, takes seconds). Kill survivors that sit in the behaviour you just tested; list the rest in the report. Skip for Playwright and k6.

## Report

Print:

```
Tests added: <n>
Files: <paths>
Layer: vitest-ui | vitest-strapi | playwright-e2e-smoke | playwright-e2e-mock | playwright-visual | playwright-axe | playwright-seo | k6-load | k6-web-vitals
Result: pass
Mutation score: <file> <before>% -> <after>%   (Vitest only)
Command: <exact command to re-run>
```

## Notes

- Do not add new dev dependencies for testing without explicit user request.
- Do not introduce Jest, Mocha, Cypress, or other competing frameworks. POM is the required pattern for every new e2e page-interaction spec — see "Playwright — e2e (Page Object Model)" above.
- No Cucumber/Gherkin runner is wired in either — `apps/docs/docs/QA/test-cases/` (see `write-test-cases`) is documentation, not executable. Don't add a step-definition framework to make it runnable.
- Coverage reports configured in `vitest.config.ts` — don't reconfigure per-test.
- Strapi tests run in a `node` environment without booting Strapi — keep them fast and focused; isolate logic so it's testable without a running instance.
- Playwright `MOBILE_VIEWPORTS_TESTING_ENABLED=true` env var opts in mobile projects (see `playwright.config.ts`).
- Visual snapshots are platform-sensitive — generated on macOS may diff on CI. Note in PR if you regenerated locally.
