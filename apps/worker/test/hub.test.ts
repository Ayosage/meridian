import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import worker from '../src/index'

const HUB = 'https://hub.example'
const GAME = 'https://game.example'
const spent = { limit: async () => ({ success: false }) } as unknown as RateLimit

/** TEST_KNOBS off, as in production, so the limits apply. */
const call = (method: string, path: string, headers: Record<string, string> = {}, over: object = {}, body?: string) =>
  worker.fetch(
    new Request(`https://x${path}`, { method, headers, ...(body === undefined ? {} : { body }) }),
    { ...env, TEST_KNOBS: '', LAUNCH_TOKEN: 'test-token', CLIENT_ORIGIN: GAME, HUB_ORIGIN: HUB, OPEN_LIMIT: undefined, LOOKUP_LIMIT: undefined, ...over } as never,
  )
const allowed = (res: Response) => res.headers.get('access-control-allow-origin')
const room = JSON.stringify({ players: 4, bots: 0 })

describe('the games hub', () => {
  it('may open a room, look it up, and see that the game is up', async () => {
    const opened = await call('POST', '/matches/open', { origin: HUB, 'content-type': 'application/json' }, {}, room)
    expect(opened.status).toBe(201)
    expect(allowed(opened)).toBe(HUB)
    const { code, joinUrl } = (await opened.json()) as { code: string; joinUrl: string }
    expect(joinUrl).toBe(`${GAME}/?join=${code}`)
    const found = await call('GET', `/matches/${code}`, { origin: HUB })
    expect([found.status, allowed(found)]).toEqual([200, HUB])
    expect(((await found.json()) as { phase: string }).phase).toBe('waiting')
    expect(allowed(await call('GET', '/healthz', { origin: HUB }))).toBe(HUB)
  })

  it('can read a refusal: 404, 413 and 429', async () => {
    const none = await call('GET', '/matches/ZZZZ', { origin: HUB })
    const big = await call('POST', '/matches/open', { origin: HUB }, {}, 'x'.repeat(64 * 1024))
    const busy = await call('POST', '/matches/open', { origin: HUB }, { OPEN_LIMIT: spent }, room)
    expect([none, big, busy].map((r) => [r.status, allowed(r)])).toEqual([[404, HUB], [413, HUB], [429, HUB]])
  })

  it('passes the preflight for those routes', async () => {
    for (const path of ['/matches/open', '/matches/ABCD']) {
      const res = await call('OPTIONS', path, { origin: HUB })
      expect(allowed(res)).toBe(HUB)
      expect(res.headers.get('access-control-allow-headers')).toContain('content-type')
    }
  })

  it('cannot use the launcher route from a browser', async () => {
    expect(allowed(await call('POST', '/matches', { origin: HUB }, {}, room))).toBe(GAME)
    expect(allowed(await call('OPTIONS', '/matches', { origin: HUB }))).toBe(GAME)
  })

  it('is the only other origin, and nobody is when it is not set', async () => {
    expect(allowed(await call('GET', '/matches/ZZZZ', { origin: 'https://evil.example' }))).toBe(GAME)
    expect(allowed(await call('GET', '/matches/ZZZZ'))).toBe(GAME)
    expect(allowed(await call('GET', '/matches/ZZZZ', { origin: HUB }, { HUB_ORIGIN: undefined }))).toBe(GAME)
  })

  it('leaves a socket upgrade alone', async () => {
    const { code } = (await (await call('POST', '/matches/open', { origin: HUB, 'content-type': 'application/json' }, {}, room)).json()) as { code: string }
    const res = await call('GET', `/matches/${code}/ws`, { origin: HUB, upgrade: 'websocket' })
    expect(res.status).toBe(101)
    expect(res.webSocket).toBeTruthy()
    res.webSocket!.accept()
    res.webSocket!.close()
  })
})

describe('Steward looking up its rooms', () => {
  it('is not held to the per-address limit, but a wrong token is', async () => {
    const lookup = (headers: Record<string, string>) => call('GET', '/matches/ZZZZ', headers, { LOOKUP_LIMIT: spent })
    expect((await lookup({ authorization: 'Bearer test-token' })).status).toBe(404)
    expect((await lookup({ authorization: 'Bearer nope' })).status).toBe(429)
    expect((await lookup({})).status).toBe(429)
    const unset = await call('GET', '/matches/ZZZZ', { authorization: 'Bearer ' }, { LOOKUP_LIMIT: spent, LAUNCH_TOKEN: '' })
    expect(unset.status).toBe(429)
    const missing = await call('GET', '/matches/ZZZZ', { authorization: 'Bearer undefined' }, { LOOKUP_LIMIT: spent, LAUNCH_TOKEN: undefined })
    expect(missing.status).toBe(429)
  })
})
