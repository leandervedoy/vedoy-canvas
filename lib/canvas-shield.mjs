// Vendored unchanged from leandervedoy/Vedoy-Studio at 28290df249e2938e20cdedffadaee9a71e663df2.
import { SHIELD_PRIVATE_HEADERS, SHIELD_SITE_HEADERS } from './vedoy-shield-headers.mjs'

const privatePaths = ['/auth', '/login', '/api', '/canvas/internal', '/decision']
const publicParents = "'self' https://vedoystudio.no https://www.vedoystudio.no"

function siteHeaders() {
  return SHIELD_SITE_HEADERS.map(({ key, value }) => {
    if (key === 'Content-Security-Policy') {
      return { key, value: value + '; frame-ancestors ' + publicParents }
    }
    // Keep the existing two-year HTTPS policy on the Canvas domain.
    if (key === 'Strict-Transport-Security') return { key, value: 'max-age=63072000' }
    return { key, value }
  })
}

function privateHeaders() {
  // A CSP ancestor restriction takes precedence over X-Frame-Options.
  const csp = SHIELD_SITE_HEADERS.find(({ key }) => key === 'Content-Security-Policy')
  return [
    ...SHIELD_PRIVATE_HEADERS.map(header => ({ ...header })),
    { key: csp.key, value: csp.value + "; frame-ancestors 'none'" },
    { key: 'Referrer-Policy', value: 'no-referrer' },
  ]
}

export function canvasShieldHeaders() {
  return [
    { source: '/:path*', headers: siteHeaders() },
    ...privatePaths.map(prefix => ({ source: prefix + '/:path*', headers: privateHeaders() })),
  ]
}

// The live CLI build and the Git branch have different application code.
// Derive the same response-only rules for the project CDN without changing the live build.
export function canvasShieldRoutes() {
  function rule(name, src, headers) {
    return {
      name,
      enabled: true,
      srcSyntax: 'regex',
      route: {
        src,
        transforms: headers.map(({ key, value }) => ({
          type: 'response.headers', op: 'set', target: { key }, args: value,
        })),
      },
    }
  }
  // Vercel manages HSTS per domain, including preload on its own hostnames.
  const managed = siteHeaders().filter(({ key }) => key !== 'Strict-Transport-Security')
  // A private rule must still carry the complete baseline when applied on its own.
  const overrides = privateHeaders()
  const privatePolicy = [
    ...managed.filter(({ key }) => !overrides.some(header => header.key === key)),
    ...overrides,
  ]
  const sensitive = privatePaths.map(path => path.slice(1)).join('|')
  return [
    rule('Vedoy Shield Web - Canvas', '^/.*$', managed),
    rule('Vedoy Shield Web - Private Canvas routes', '^/(' + sensitive + ')(/.*)?$', privatePolicy),
  ]
}
