#!/usr/bin/env bash
# Generates Linux-compatible visual regression baseline snapshots using the official
# Playwright Docker image. Run this locally whenever UI changes require new baselines,
# then commit the generated snapshots so GitHub CI can compare against them.
#
# Usage:
#   ./update-snapshots-docker.sh                                    # all browsers (default)
#   ./update-snapshots-docker.sh visual-chromium                    # specific browser
#   ./update-snapshots-docker.sh visual-chromium visual-firefox     # multiple browsers
#   BASE_URL=https://example.com ./update-snapshots-docker.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLAYWRIGHT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
QA_DIR="$(cd "$PLAYWRIGHT_DIR/.." && pwd)"
REPO_DIR="$(cd "$QA_DIR/.." && pwd)"
# Match the Docker image to the actually installed @playwright/test version
PLAYWRIGHT_VERSION="$(node -e "console.log(require('$PLAYWRIGHT_DIR/node_modules/@playwright/test/package.json').version)")"
if [[ -z "$PLAYWRIGHT_VERSION" ]]; then
  echo "ERROR: Could not resolve installed @playwright/test version. Run 'pnpm install' first."
  exit 1
fi
if [[ $# -eq 0 ]]; then
  PROJECTS=("visual-chromium" "visual-firefox")
else
  PROJECTS=("$@")
fi

# Load BASE_URL from .env if not already set in environment
if [[ -z "${BASE_URL:-}" ]]; then
  ENV_FILE="$QA_DIR/.env"
  if [[ -f "$ENV_FILE" ]]; then
    BASE_URL="$(grep -E '^BASE_URL=' "$ENV_FILE" | head -1 | cut -d'=' -f2-)" || true
  fi
fi

if [[ -z "${BASE_URL:-}" ]]; then
  echo "ERROR: BASE_URL is not set. Set it via environment variable or in .env file."
  exit 1
fi

if ! docker info > /dev/null 2>&1; then
  echo "ERROR: Docker is not running. Start Docker Desktop and try again."
  exit 1
fi

PROJECT_FLAGS=()
for p in "${PROJECTS[@]}"; do
  PROJECT_FLAGS+=("--project=$p")
done

echo "Playwright: v${PLAYWRIGHT_VERSION}"
echo "BASE_URL:   $BASE_URL"
echo "Browsers:   ${PROJECTS[*]}"
echo ""

docker run --rm \
  --ipc=host \
  -v "$REPO_DIR:/workspace" \
  -v "playwright_update_root_node_modules:/workspace/node_modules" \
  -v "playwright_update_node_modules:/workspace/qa/playwright/node_modules" \
  -v "playwright_update_shared_node_modules:/workspace/qa/shared/node_modules" \
  -w /workspace/qa/playwright \
  -e BASE_URL="$BASE_URL" \
  -e QA_GROUPS="${QA_GROUPS:-}" \
  -e CI=true \
  "mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble" \
  bash -c 'npm install --global "$(node -p "require(\"/workspace/package.json\").packageManager")" && pnpm install --frozen-lockfile --ignore-scripts --filter @repo/tests-playwright... && pnpm exec playwright test visual/visual.spec.ts --update-snapshots --pass-with-no-tests "$@"' -- "${PROJECT_FLAGS[@]}"

echo ""
echo "Snapshots saved to:"
echo "  qa/playwright/visual/visual.spec.ts-snapshots/"
echo ""
echo "Next steps:"
echo "  git add qa/playwright/visual/visual.spec.ts-snapshots/"
echo "  git commit -m 'test: update Linux baseline snapshots'"
