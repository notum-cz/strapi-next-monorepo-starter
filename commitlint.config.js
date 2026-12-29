const { default: conventional } = require("@commitlint/config-conventional")
const { default: pnpmScopes } = require("@commitlint/config-pnpm-scopes")

const [typeLevel, typeApplicable, types] = conventional.rules["type-enum"]

module.exports = {
  extends: [
    "@commitlint/config-conventional",
    "@commitlint/config-pnpm-scopes",
  ],
  rules: {
    // `security` triggers a patch release (packages/semantic-release-config).
    "type-enum": [typeLevel, typeApplicable, [...types, "security"]],
    // Workspace package names, plus `deps`: `chore(deps)` triggers a patch
    // release and is listed under Dependencies in the release notes.
    "scope-enum": async (ctx) => {
      const [level, applicable, scopes] =
        await pnpmScopes.rules["scope-enum"](ctx)

      return [level, applicable, [...scopes, "deps"]]
    },
  },
}
