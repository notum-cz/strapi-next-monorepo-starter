---
sidebar_position: 1
---

# Installation

Set up the monorepo on a fresh machine.

## Prerequisites

| Tool                                 | Version   | Why                                                   |
| ------------------------------------ | --------- | ----------------------------------------------------- |
| Node.js                              | `26.x`    | Workspace constraint (`engines.node: ^26.0.0`)        |
| pnpm                                 | `12.18.0` | Workspace manager — pinned via `packageManager` field |
| Docker                               | latest    | Local Postgres for Strapi (+ optional imgproxy)       |
| Git                                  | any       | clone + hooks                                         |
| [nvm](https://github.com/nvm-sh/nvm) | optional  | switch Node versions                                  |

Optional but recommended: install VSCode extensions from `.vscode/extensions.json`.

## Clone

```bash
git clone https://github.com/notum-cz/strapi-next-monorepo-starter
cd strapi-next-monorepo-starter
git checkout main
```

:::tip New project remote

If you cloned this starter to build a new project, change `origin` before further development so pushes go to your project repository instead of the starter:

```bash
git remote set-url origin <your-repository-url>
git remote -v
```

Keep the original remote only when you intentionally work on the upstream starter.

:::

## Install dependencies

```bash
nvm use
npm install -g pnpm@12.18.0
pnpm install
```

Node.js 25 and later no longer bundle Corepack. Install pnpm once for each Node.js version you switch to with `nvm`. Without it, `pnpm` is missing or resolves to a copy installed under another Node.js version. Use the version in the root `package.json` `packageManager` field.

`pnpm install` also:

- runs `setup:apps` (root `postinstall`) — copies every `*.example` file to its non-`.example` sibling (creates `.env`, `.env.local` from templates)
- installs the Lefthook git hooks, through the `lefthook` package's own install script. It skips this in CI. If the hooks are missing, run `pnpm exec lefthook install`.

## Environment files

After install, you'll have:

- `apps/strapi/.env` — Strapi backend
- `apps/ui/.env.local` — Next.js UI

Both start from `.env.example` templates. Most values work out of the box; you'll need to fill at minimum a Strapi API token before the UI can fetch content — covered in [Quick Start](./quick-start.md).
