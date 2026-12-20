import assert from 'node:assert/strict'
import test from 'node:test'
import next from '../next.config.mjs'
import { canvasShieldRoutes } from '../lib/canvas-shield.mjs'
import { SHIELD_SITE_HEADERS, SHIELD_PRIVATE_HEADERS } from '../lib/vedoy-shield-headers.mjs'

const routes = canvasShieldRoutes()
const rules = await next.headers()

function nextHeaders(path) {
  const headers = new Headers()
  for (const rule of rules) {
    assert.ok(rule.source.endsWith('/:path*'))
    const prefix = rule.source.slice(0, -'/:path*'.length)
    if (path !== prefix && !path.startsWith(prefix + '/')) continue
    for (const { key, value } of rule.headers) headers.set(key, value)
  }
  return headers
}

function cdnHeaders(path, candidates = routes) {
  const headers = new Headers({ 'strict-transport-security': 'max-age=63072000' })
  for (const { route } of candidates) {
    if (!new RegExp(route.src).test(path)) continue
    for (const change of route.transforms) headers.set(change.target.key, change.args)
  }
  return headers
}

test('Shield only changes response headers and leaves platform HSTS intact', () => {
  assert.equal(routes.length, 2)
  for (const { enabled, srcSyntax, route } of routes) {
    assert.equal(enabled, true)
    assert.equal(srcSyntax, 'regex')
    assert.deepEqual(Object.keys(route).sort(), ['src', 'transforms'])
    const keys = new Set()
    for (const change of route.transforms) {
      assert.equal(change.type, 'response.headers')
      assert.equal(change.op, 'set')
      const key = change.target.key.toLowerCase()
      assert.notEqual(key, 'strict-transport-security')
      assert.ok(!keys.has(key))
      keys.add(key)
    }
  }
})

test('Studio defaults are reused without mutating or weakening the common policy', async () => {
  assert.deepEqual(await next.headers(), rules)
  assert.deepEqual(canvasShieldRoutes(), routes)
  const headers = nextHeaders('/')
  for (const { key, value } of SHIELD_SITE_HEADERS) {
    if (key === 'Content-Security-Policy') assert.ok(headers.get(key).startsWith(value + ';'))
    else if (key === 'Strict-Transport-Security') assert.equal(headers.get(key), 'max-age=63072000')
    else assert.equal(headers.get(key), value)
  }
  assert.equal(headers.get('x-content-type-options'), 'nosniff')
  assert.equal(headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()')
  assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
  assert.equal(headers.get('x-permitted-cross-domain-policies'), 'none')
})

test('public editor, guest route, assets and unrelated prefixes remain embeddable by Studio', () => {
  for (const path of ['/', '/canvas', '/canvas/', '/retningslinjer', '/_next/static/a.js',
    '/icon.png', '/apiary', '/authentic', '/decision-tools', '/canvas/internal-tools']) {
    const h = nextHeaders(path)
    assert.deepEqual([...h], [...cdnHeaders(path)], path)
    assert.equal(h.get('content-security-policy'),
      "base-uri 'self'; object-src 'none'; frame-ancestors 'self' https://vedoystudio.no https://www.vedoystudio.no")
    assert.equal(h.has('x-frame-options'), false)
    assert.equal(h.has('cache-control'), false)
  }
})

test('private and callback routes deny embedding, referrer disclosure and storage', () => {
  for (const path of ['/auth', '/auth/callback', '/login', '/login/', '/api', '/api/website',
    '/api/ai/chat', '/canvas/internal', '/canvas/internal/', '/canvas/internal/a/b', '/decision', '/decision/1']) {
    const h = nextHeaders(path)
    assert.deepEqual([...h], [...cdnHeaders(path)], path)
    assert.deepEqual([...h], [...cdnHeaders(path, [routes[1]])], path)
    for (const { key, value } of SHIELD_PRIVATE_HEADERS) assert.equal(h.get(key), value)
    assert.equal(h.get('x-frame-options'), 'DENY')
    assert.equal(h.get('referrer-policy'), 'no-referrer')
    assert.equal(h.get('cache-control'), 'private, no-store')
    assert.equal(h.get('content-security-policy'), "base-uri 'self'; object-src 'none'; frame-ancestors 'none'")
  }
})
