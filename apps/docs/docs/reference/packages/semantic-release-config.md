---
sidebar_position: 7
---

# `@repo/semantic-release-config`

Shared [semantic-release](https://semantic-release.gitbook.io/) config used by the root release workflow (`.github/workflows/release.yml`).

It publishes GitHub releases only. There is no npm publish step, no `CHANGELOG.md`, and `version` in `package.json` is not updated.

## Rules

Commits are parsed with the [conventionalcommits](https://github.com/conventional-changelog/conventional-changelog/tree/master/packages/conventional-changelog-conventionalcommits) preset, which reads `!` as a breaking change. The default (angular) preset does not, so a `feat!:` commit would not be released at all.

| Commit                                                                   | Release | Release notes section    |
| ------------------------------------------------------------------------ | ------- | ------------------------ |
| `!` after the type or scope, or a `BREAKING CHANGE:` footer, on any type | major   | ⚠ BREAKING CHANGES       |
| `feat: …`                                                                | minor   | Features                 |
| `fix: …`                                                                 | patch   | Bug Fixes                |
| `perf: …`                                                                | patch   | Performance Improvements |
| `revert: …` or a `git revert` commit                                     | patch   | Reverts                  |
| `security: …`                                                            | patch   | Security                 |
| `chore(deps): …`                                                         | patch   | Dependencies             |
| anything else                                                            | none    | not listed               |

A breaking change is always a major release, also on `chore(deps)` and `security` commits. commitlint (`commitlint.config.js`) allows the `security` type and the `deps` scope, so these commits pass the commit hook.

## Preset version

The config imports `conventional-changelog-conventionalcommits` 9 directly instead of naming the preset (`preset: "conventionalcommits"`). By name, the plugins can load the copy that commitlint depends on, and its 10.x needs `conventional-changelog-writer` 9, which semantic-release 25 does not ship: the release fails with `Missing helper`. Dependabot skips major updates of both packages; move them together by hand.

## Check a change

Before changing the rules, run a dry run from the monorepo root. It prints the next version and the release notes without publishing anything:

```bash
pnpm exec semantic-release --dry-run --no-ci --extends @repo/semantic-release-config
```

Run it on an up-to-date `main` with its tags fetched, and with `GITHUB_TOKEN` set, which the GitHub plugin checks even in a dry run.
