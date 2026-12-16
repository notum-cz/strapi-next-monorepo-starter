import { expect, test, type APIResponse } from "@playwright/test"
import { resolveTestEnv, tags } from "@repo/tests-shared/test-groups"
import urls from "@repo/tests-shared/urls.json"

import { urlsByGroup } from "../helpers/flatten-urls"

// The 404 page is rendered by the app too, so it needs the same headers.
// A path no site has, so the test works on any project without setup.
const NOT_FOUND_PATH = "/security-headers-check-404"

const TARGETS = [
  ...urlsByGroup(urls.security).map((target) => ({
    ...target,
    notFound: false,
  })),
  { group: "security" as const, path: NOT_FOUND_PATH, notFound: true },
]

// A local dev server runs without HTTPS and with 'unsafe-eval' for hot reload.
const IS_LOCAL = resolveTestEnv() === undefined

// One year, the minimum the HSTS preload list accepts.
const MIN_HSTS_MAX_AGE = 31_536_000

// Policies that never send the full URL to another origin.
const SAFE_REFERRER_POLICIES = new Set([
  "no-referrer",
  "same-origin",
  "strict-origin",
  "strict-origin-when-cross-origin",
])

/** CSP directives by name: `{ "script-src": ["'self'", …] }`. */
function cspDirectives(csp: string): Map<string, string[]> {
  const directives = new Map<string, string[]>()
  for (const part of csp.split(";")) {
    const [name, ...values] = part.trim().split(/\s+/)
    if (name && !directives.has(name.toLowerCase())) {
      directives.set(name.toLowerCase(), values)
    }
  }

  return directives
}

function header(response: APIResponse, name: string): string | undefined {
  return response.headers()[name.toLowerCase()]
}

// Cookies that carry a login or session; scripts never need to read them.
const SESSION_COOKIE = /session|auth|token|jwt|sid/i

type SetCookie = { name: string; attributes: Map<string, string> }

/** Every `Set-Cookie` of the response, with its attributes by lowercased name. */
function setCookies(response: APIResponse): SetCookie[] {
  return response
    .headersArray()
    .filter(({ name }) => name.toLowerCase() === "set-cookie")
    .map(({ value }) => {
      const [pair = "", ...parts] = value.split(";")
      const attributes = new Map<string, string>()
      for (const part of parts) {
        const [key = "", ...rest] = part.trim().split("=")
        attributes.set(key.toLowerCase(), rest.join("=").trim().toLowerCase())
      }

      return { name: pair.split("=")[0]?.trim() ?? "", attributes }
    })
}

test.describe.configure({ mode: "parallel" })

for (const { group, path, notFound } of TARGETS) {
  const title = notFound ? `the 404 page (${path})` : path

  test.describe(`Security headers on ${title}`, tags(group), () => {
    let response: APIResponse

    test.beforeEach(async ({ request }) => {
      response = await request.get(path)
      if (notFound) {
        expect(response.status(), `GET ${path}`).toBe(404)
      } else {
        expect(response.status(), `GET ${path}`).toBeLessThan(400)
      }
    })

    test("Content-Security-Policy should restrict scripts, plugins and the base URL", () => {
      const csp = header(response, "Content-Security-Policy")
      expect(csp, "Content-Security-Policy is missing").toBeTruthy()

      const directives = cspDirectives(csp ?? "")
      const scriptSrc =
        directives.get("script-src") ?? directives.get("default-src")
      expect.soft(scriptSrc, "no script-src or default-src").toBeDefined()
      // A warning, not a failure: Google Tag Manager needs 'unsafe-eval' for
      // Custom HTML tags and Custom JavaScript variables, and most projects use it.
      if (!IS_LOCAL && scriptSrc?.includes("'unsafe-eval'")) {
        const warning = `script-src allows 'unsafe-eval' on ${path}. Google Tag Manager needs it for Custom HTML tags and Custom JavaScript variables; remove it if the container uses neither.`
        console.warn(`🟠 ${warning}`)
        test.info().annotations.push({ type: "warning", description: warning })
      }
      expect
        .soft(directives.get("object-src"), "object-src")
        .toEqual(["'none'"])
      expect.soft(directives.has("base-uri"), "base-uri is not set").toBe(true)
    })

    test("the page should not be framed by other sites", () => {
      const frameAncestors = cspDirectives(
        header(response, "Content-Security-Policy") ?? ""
      ).get("frame-ancestors")
      const frameOptions = header(response, "X-Frame-Options")?.toUpperCase()

      expect(
        frameAncestors !== undefined ||
          frameOptions === "DENY" ||
          frameOptions === "SAMEORIGIN",
        `Neither CSP frame-ancestors nor X-Frame-Options DENY/SAMEORIGIN is set (X-Frame-Options: ${frameOptions ?? "missing"})`
      ).toBe(true)
      expect
        .soft(frameAncestors ?? [], "frame-ancestors allows any site")
        .not.toContain("*")
    })

    test("Strict-Transport-Security should force HTTPS for at least a year", () => {
      test.skip(
        IS_LOCAL || !response.url().startsWith("https:"),
        "HSTS applies to HTTPS only"
      )

      const hsts = header(response, "Strict-Transport-Security")
      expect(hsts, "Strict-Transport-Security is missing").toBeTruthy()

      const maxAge = Number(/max-age=(\d+)/i.exec(hsts ?? "")?.[1] ?? 0)
      expect(maxAge, `max-age in "${hsts}"`).toBeGreaterThanOrEqual(
        MIN_HSTS_MAX_AGE
      )
    })

    test("X-Content-Type-Options should be nosniff", () => {
      expect(header(response, "X-Content-Type-Options")?.toLowerCase()).toBe(
        "nosniff"
      )
    })

    test("Referrer-Policy should not leak full URLs to other sites", () => {
      // Browsers apply the last policy they understand.
      const policy = header(response, "Referrer-Policy")
        ?.split(",")
        .map((value) => value.trim().toLowerCase())
        .at(-1)

      expect(policy, "Referrer-Policy is missing").toBeTruthy()
      expect(
        SAFE_REFERRER_POLICIES.has(policy ?? ""),
        `Referrer-Policy "${policy}" is not one of ${[...SAFE_REFERRER_POLICIES].join(", ")}`
      ).toBe(true)
    })

    test("Permissions-Policy should be set", () => {
      expect(
        header(response, "Permissions-Policy"),
        "Permissions-Policy is missing"
      ).toBeTruthy()
    })

    test("cookies should be Secure, SameSite and, for a session, HttpOnly", () => {
      const cookies = setCookies(response)
      test.skip(cookies.length === 0, `GET ${path} sets no cookies`)

      const isHttps = !IS_LOCAL && response.url().startsWith("https:")
      for (const { name, attributes } of cookies) {
        if (isHttps) {
          expect
            .soft(attributes.has("secure"), `cookie ${name} is not Secure`)
            .toBe(true)
        }
        expect
          .soft(
            ["strict", "lax", "none"].includes(
              attributes.get("samesite") ?? ""
            ),
            `cookie ${name} has no valid SameSite`
          )
          .toBe(true)
        if (SESSION_COOKIE.test(name)) {
          expect
            .soft(attributes.has("httponly"), `cookie ${name} is not HttpOnly`)
            .toBe(true)
        }
      }
    })

    // The framework shows anyway (/_next/ paths, X-Nextjs-* headers); only a
    // version number tells an attacker which known vulnerabilities to try.
    test("Server header should not include a version", () => {
      const server = header(response, "Server")
      expect(server ?? "", `Server header "${server}"`).not.toMatch(/\d/)
    })
  })
}
