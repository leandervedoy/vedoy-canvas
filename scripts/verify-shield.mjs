import assert from 'node:assert/strict'

// Public HTTP checks only. Never pass a login code, cookie or bypass token.
const base = new URL(process.argv[2] || 'https://canvas.vedoystudio.no')
assert.ok(base.protocol === 'https:' && base.href === base.origin + '/', 'Use a plain HTTPS origin')

async function check(path, { privatePage = false, method = 'GET', statuses = [200] } = {}) {
  const response = await fetch(new URL(path, base), {
    method, redirect: 'manual', signal: AbortSignal.timeout(12000),
  })
  assert.ok(statuses.includes(response.status), path + ' returned ' + response.status)
  const h = response.headers
  const equal = (key, expected) => assert.equal(h.get(key), expected, path + ' ' + key)
  equal('x-content-type-options', 'nosniff')
  equal('permissions-policy', 'camera=(), microphone=(), geolocation=()')
  equal('x-permitted-cross-domain-policies', 'none')
  equal('referrer-policy', privatePage ? 'no-referrer' : 'strict-origin-when-cross-origin')
  const age = h.get('strict-transport-security')?.match(/max-age=(\d+)/i)
  assert.ok(age && Number(age[1]) >= 63072000, path + ' HSTS')
  const csp = h.get('content-security-policy')?.split(';').map(part => part.trim()) ?? []
  assert.ok(csp.includes("base-uri 'self'") && csp.includes("object-src 'none'"), path + ' CSP')
  assert.deepEqual(csp.filter(part => part.startsWith('frame-ancestors ')), [
    privatePage ? "frame-ancestors 'none'" : "frame-ancestors 'self' https://vedoystudio.no https://www.vedoystudio.no",
  ], path + ' frame policy')
  if (privatePage) {
    equal('x-frame-options', 'DENY')
    assert.match(h.get('cache-control') || '', /\bprivate\b/i)
    assert.match(h.get('cache-control') || '', /\bno-store\b/i)
  } else {
    equal('x-frame-options', null)
  }
  const body = await response.text()
  console.log(method, path, response.status, 'Shield OK')
  return body
}

const home = await check('/')
assert.match(home, /<title>[^<]*Canvas/i)
const callback = await check('/auth/callback', { privatePage: true })
assert.match(callback, /Fullfører innlogging/)
if (home.includes('href="/canvas"')) {
  await check('/canvas')
  await check('/canvas/internal', { privatePage: true })
  await check('/decision', { privatePage: true })
} else {
  assert.match(home, /Eksporter dokument/)
  assert.match(await check('/retningslinjer'), /Retningslinjer og kontakt/)
  // A HEAD request checks the POST-only endpoint without generating a website.
  await check('/api/website', { method: 'HEAD', statuses: [405], privatePage: true })
}
