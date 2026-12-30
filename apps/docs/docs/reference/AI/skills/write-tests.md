---
sidebar_position: 20
---

# write-tests

Add or extend tests for a feature or a bug, following the project's existing testing setup (fast unit tests and browser/end-to-end suites). The skill picks the right kind of test, mirrors existing ones, writes it, and runs it.

## Use it when

- You want coverage for new or existing behavior.
- You want to reproduce a bug with a failing test before fixing it.

## What it helps solve

- Adds confidence around new behavior.
- Reproduces bugs before they are fixed.
- Protects important user flows from regressions.
- Documents expected behavior in executable form.

It uses the test tools already in the project.

## Mutation testing

When the skill adds a Vitest test for a module that had no tests before, it also makes sure that module is in the app's `stryker.config.mjs` `mutate` list (automatic in UI, added by hand in Strapi), so [mutation testing](../../../QA/mutation-testing.md) covers it. As its last check it runs [mutation-test](./mutation-test.md) on that module and strengthens the new tests until the mutants in the tested behaviour are killed.

## Playwright feature groups

Playwright tests run by [feature group](../../../QA/playwright/index.md#test-groups), so the skill follows these rules for Playwright specs:

- Every e2e spec, smoke or mock, imports `test` and `expect` from `qa/playwright/helpers/fixtures.ts` (a mock spec imports `mockTest as test`), never from `@playwright/test`. Otherwise the automatic `consoleErrors` check, which fails a test on a JavaScript error from the app, doesn't run.
- It tags every top-level `test.describe` with `tags("<group>")` from `qa/shared/test-groups.ts`, never with a hand-written `{ tag: … }`. An untagged test stops running once an environment's groups are narrowed.
- It marks tests that must stay off production with `no-prod`, or `NO_PROD` on a nested test.
- For the `seo`, `axe` and `visual` suites, it adds pages under their group in `shared/urls.json` and reads them with `urlsByGroup`.
- After adding or retagging tests, it runs the untagged-test check from the [Playwright docs](../../../QA/playwright/index.md#checking-for-untagged-tests). The check lists the groups from `TEST_GROUPS` (now `homepage`, `auth`, `errors`, `crawling`, `consent`, `redirects` and `cms`) and matches a tag only at the start of a word, so an email in a test title doesn't count.
- When it adds a feature group, it also adds it to `ENV_GROUPS` and to the group list of that check, in the Playwright docs and in the skill.

## Accessibility tests

The axe suite targets [WCAG 2.2 AA](../../../QA/playwright/index.md#accessibility-testing): axe's default rules plus `target-size`, which the spec switches on. The skill doesn't narrow the run with `withTags`, which would drop the best-practice rules. A known violation that can't be fixed yet becomes a warning in `GLOBAL_WARNING_RULE_IDS` or the page's `PATH_CONFIGS` entry; the skill doesn't skip the page.

## k6 load and Core Web Vitals tests

For throughput and latency under traffic, the skill extends `qa/k6/load/load-test.ts` instead of adding files: new pages go under `load` in `shared/urls.json`, new load shapes go in its `PROFILES`. See [Load Testing (k6)](../../../QA/k6/load-testing.md).

For LCP, CLS, FCP and TTFB, it extends `qa/k6/perfo/web-vitals.ts` the same way: a new page goes under `perfo` in `shared/urls.json`, no script change needed. Both k6 scripts pick their pages through `k6/helpers/target.ts`. Run it with `pnpm tests:k6:vitals`. See [Core Web Vitals (k6)](../../../QA/k6/web-vitals.md).

See also: [Testing](../../../QA/overview.md).
