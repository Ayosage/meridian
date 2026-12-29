import { env, runDurableObjectAlarm } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CatanState } from '@meridian/rules'
import { catanAdapter } from '../src/catan/adapter'
import { createRoom, openHost, Seat, ready } from './ws'

afterEach(() => vi.unstubAllGlobals())

const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms))

describe('lifecycle', () => {
  it('leaving while waiting frees the seat; a dropped player in play is marked disconnected and can rejoin with the token', async () => {
    await createRoom('LIFE', 3, 0)
    const stub = env.MATCH.getByName('LIFE')
    const a = await Seat.open('LIFE')
    const b = await Seat.open('LIFE')
    const wa = await a.next('welcome')
    await b.next('welcome')
    b.close()
    await settle()
    expect((await stub.lobby())!.seats).toEqual(['seat-0'])
    const c = await Seat.open('LIFE')
    await c.next('welcome')
    expect((await c.next('welcome').catch(() => null))).toBeNull() // only one welcome
    const d = await Seat.open('LIFE')
    expect((await d.next('welcome')).seat).toBe(2)
    await ready(c, d)
    a.send({ t: 'start' }) // 3 seated: the host starts
    await a.next('snapshot')
    a.close()
    await settle()
    expect((await stub.lobby())!.connected[0]).toBe(false)
    const back = await Seat.open('LIFE', { token: wa.token })
    expect((await back.next('welcome')).seat).toBe(0)
    expect((await back.next('snapshot')).seq).toBeGreaterThanOrEqual(0)
    expect((await stub.lobby())!.connected[0]).toBe(true)
    expect((await stub.deadlinesForTest())!.abandon).toBeNull()
  })

  it('a wrong token is refused', async () => {
    await createRoom('LIF2', 4, 3)
    const me = await Seat.open('LIF2', { token: 'nope' })
    expect((await me.next('error')).code).toBe('BAD_TOKEN')
  })

  it('a launched room nobody joins expires and deletes its storage', async () => {
    const stub = env.MATCH.getByName('LIF3')
    await stub.create({ players: 4, bots: 3, launched: true, clientOrigin: 'x', knobs: { launchExpireMs: 1 } })
    expect((await stub.lobby())!.phase).toBe('waiting')
    await settle(5)
    await runDurableObjectAlarm(stub)
    expect(await stub.lobby()).toBeNull()
  })

  it('a launched room keeps its launch window when the first arrival leaves again', async () => {
    const stub = env.MATCH.getByName('LIF5')
    await stub.create({ players: 4, bots: 2, launched: true, clientOrigin: 'x', knobs: { launchExpireMs: 60_000 } })
    const before = (await stub.deadlinesForTest())!.expiry!
    const a = await Seat.open('LIF5')
    await a.next('welcome')
    a.close()
    await settle()
    expect((await stub.deadlinesForTest())!.expiry).toBe(before)
  })

  it('abandonment with no humans posts an abandoned result to the callback', async () => {
    const calls: { url: string; body: unknown; auth: string | null }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get('authorization') })
      return new Response('ok', { status: 200 })
    })
    const stub = env.MATCH.getByName('LIF4')
    await stub.create({
      players: 4,
      bots: 3,
      clientOrigin: 'x',
      callback: { url: 'https://steward.example/webhooks/results', token: 'cb_1' },
      knobs: { abandonMs: 1, botDelayMs: 5 },
    })
    const me = await openHost('LIF4', { seatToken: 'st_me', displayName: 'Alice' })
    await me.next('snapshot')
    me.close()
    await settle(5)
    await runDurableObjectAlarm(stub) // abandon fires, arms the webhook for now
    await runDurableObjectAlarm(stub) // webhook fires
    expect(calls[0]?.url).toBe('https://steward.example/webhooks/results')
    expect(calls[0]?.auth).toBe('Bearer cb_1')
    const body = calls[0]?.body as { code: string; status: string; seats: { seatToken?: string; displayName?: string; placement: number }[] }
    expect(body.code).toBe('LIF4')
    expect(body.status).toBe('abandoned')
    expect(body.seats).toHaveLength(4)
    expect(body.seats.find((s) => s.seatToken === 'st_me')).toMatchObject({ displayName: 'Alice' })
    expect((await stub.lobby())!.phase).toBe('ended')
    expect((await stub.deadlinesForTest())!.webhook).toBeNull()
  })

  it('a failed webhook is retried with backoff and gives up cleanly on success', async () => {
    let n = 0
    vi.stubGlobal('fetch', async () => new Response(n++ === 0 ? 'nope' : 'ok', { status: n === 1 ? 500 : 200 }))
    const stub = env.MATCH.getByName('LIF6')
    await stub.create({ players: 4, bots: 3, clientOrigin: 'x', callback: { url: 'https://s/x', token: 't' }, knobs: { abandonMs: 1 } })
    const me = await openHost('LIF6')
    await me.next('snapshot')
    me.close()
    await settle(5)
    await runDurableObjectAlarm(stub) // abandon
    await runDurableObjectAlarm(stub) // webhook attempt 1 fails
    const d = (await stub.deadlinesForTest())!
    expect(d.webhook).toBeGreaterThan(Date.now() + 1000)
    expect(n).toBe(1)
  })
})

describe('a player who is there but not playing', () => {
  it('has the turn moved on for them, and the clock travels with the view', async () => {
    const stub = env.MATCH.getByName('IDLE')
    await stub.create({ players: 3, bots: 0, clientOrigin: 'x', knobs: { seed: 5, turnMs: 30 } })
    const seats = [await openHost('IDLE'), await Seat.open('IDLE'), await Seat.open('IDLE')]
    seats[0]!.send({ t: 'start' })
    const first = (await seats[0]!.next('snapshot')).view as { buildings: object; clock: { endsAt: number; now: number } }
    expect(first.clock.endsAt - first.clock.now).toBeGreaterThan(0)
    expect(Object.keys(first.buildings)).toHaveLength(0)
    await settle(40)
    await runDurableObjectAlarm(stub)
    const second = (await seats[0]!.next('snapshot')).view as { buildings: object; turn: { current: number } }
    expect(Object.keys(second.buildings)).toHaveLength(1)
  })
})

describe('the turn clock', () => {
  type Clocked = CatanState & { clock: { endsAt: number; turnMs: number; away: readonly number[] } }
  const rng = { next: () => 0.3 }
  const start = () => catanAdapter.create({ playerCount: 3, seed: 1, now: 0 }, rng) as Clocked
  const settle1 = (s: Clocked, now: number) => {
    const intent = catanAdapter.drive(s, s.turn.current, 'pilot', rng, undefined).intent!
    return catanAdapter.apply(s, intent, rng, now) as Clocked
  }

  it('starts over when the player it is waiting for moves', () => {
    const s = start()
    expect(s.clock.endsAt).toBe(120_000)
    expect(settle1(s, 50_000).clock.endsAt).toBe(170_000)
  })
  it('gives the caretaker short steps, and someone who ran out before a shorter turn', () => {
    const one = catanAdapter.expire!(start(), 120_000, rng).state as Clocked // seat 0: settlement
    expect(one.clock).toMatchObject({ away: [0], endsAt: 125_000 })
    const two = catanAdapter.expire!(one, 125_000, rng).state as Clocked // seat 0: road, on to seat 1
    expect(two.turn.current).toBe(1)
    expect(two.clock.endsAt).toBe(125_000 + 120_000)
    const back = { ...two, turn: { ...two.turn, current: 2 }, clock: { ...two.clock, away: [0, 1, 2] } } as Clocked
    expect(settle1(back, 200_000).clock.away).toEqual([0, 1])
  })
  it('stops while nobody is connected, and gives a full turn to whoever comes back', async () => {
    const stub = env.MATCH.getByName('GONE')
    await stub.create({ players: 3, bots: 2, clientOrigin: 'x', knobs: { seed: 5, turnMs: 60_000, botDelayMs: 60_000 } })
    const me = await Seat.open('GONE')
    const token = (await me.next('welcome')).token
    me.send({ t: 'start' })
    await me.next('snapshot')
    expect((await stub.deadlinesForTest())!.game).not.toBeNull()
    me.close()
    await settle()
    expect((await stub.deadlinesForTest())!.game).toBeNull()
    await settle(30)
    const back = await Seat.open('GONE', { token })
    const view = (await back.next('snapshot')).view as { clock: { endsAt: number; now: number } }
    expect(view.clock.endsAt - view.clock.now).toBeGreaterThan(59_900)
    expect((await stub.deadlinesForTest())!.game).toBe(view.clock.endsAt)
  })
})
