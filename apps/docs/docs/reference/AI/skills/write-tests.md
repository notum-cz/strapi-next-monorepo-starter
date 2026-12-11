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

## Playwright feature groups

Playwright tests run by [feature group](../../../QA/playwright/index.md#test-groups), so the skill follows these rules for Playwright specs:

- It tags every top-level `test.describe` with `tags("<group>")` from `qa/tests/playwright/helpers/test-groups.ts`, never with a hand-written `{ tag: … }`. An untagged test stops running once an environment's groups are narrowed.
- It marks tests that must stay off production with `no-prod`, or `NO_PROD` on a nested test.
- For the `seo`, `axe` and `visual` suites, it adds pages under their group in `helpers/urls.json` and reads them with `urlsByGroup`.
- After adding or retagging tests, it runs the untagged-test check from the [Playwright docs](../../../QA/playwright/index.md#checking-for-untagged-tests). The check lists the groups from `TEST_GROUPS` (now `homepage`, `auth` and `crawling`) and matches a tag only at the start of a word, so an email in a test title doesn't count.
- When it adds a feature group, it also adds it to `ENV_GROUPS` and to the group list of that check, in the Playwright docs and in the skill.

## k6 load and Core Web Vitals tests

For throughput and latency under traffic, the skill extends `qa/tests/playwright/load/load-test.ts` instead of adding files: new pages go under `load` in `helpers/urls.json`, new load shapes go in its `PROFILES`. See [Load Testing (k6)](../../../QA/playwright/load-testing.md).

For LCP, CLS, FCP and TTFB, it extends `qa/tests/playwright/perfo/web-vitals.ts` the same way: a new page goes under `perfo` in `helpers/urls.json`, no script change needed. Both k6 scripts pick their pages through `helpers/k6/target.ts`. Run it with `pnpm tests:k6:vitals`. See [Core Web Vitals (k6)](../../../QA/playwright/web-vitals.md).

See also: [Testing](../../../QA/overview.md).
