import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCatanGame, createRng, redactCatanState } from '@meridian/rules'
import { useCatanStore } from '../src/scene/catan/catanStore'
import { linkStorage, tokenStorage } from '../src/net/tokenStorage'
import {
  configureLobby,
  createCatanMatch,
  describeJoinError,
  joinCatanMatch,
  launchName,
  reconnectCatan, rejoinMatch,
  sendCatanIntent,
  startMatch,
} from '../src/net/catan'
import { FakeWs, untilSockets } from './fakeWs'

const lobby = (phase = 'waiting') => ({ phase, seats: ['seat-0'], connected: [true], targetPlayers: 4, botCount: 0, seatNames: [] })
const fetchCalls: { url: string; init?: RequestInit }[] = []

function stubFetch(routes: Record<string, () => Response>) {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    fetchCalls.push({ url, init })
    const path = new URL(url).pathname
    const key = `${init?.method ?? 'GET'} ${path}`
    const handler = routes[key]
    return handler ? handler() : new Response('not found', { status: 404 })
  })
}

/** Script: every socket opens and is welcomed into `seat` right away. */
function welcomeAll(seat = 0, token = 'tok-123') {
  FakeWs.script = (ws) => {
    ws.open()
    ws.receive({ t: 'welcome', seat, token })
  }
}

const view = () => redactCatanState(createCatanGame({ playerCount: 4 }, createRng(1)), 0)

beforeEach(() => {
  useCatanStore.getState().reset()
  for (const r of ['ROOM1', 'stale-room', 'flaky-room', 'slow-room']) tokenStorage.clearFor(r)
  FakeWs.reset()
  fetchCalls.length = 0
  vi.stubGlobal('WebSocket', FakeWs)
  stubFetch({
    'POST /matches/open': () => Response.json({ code: 'ROOM1', joinUrl: 'http://x/?join=ROOM1' }, { status: 201 }),
    'GET /matches/ROOM1': () => Response.json(lobby()),
    'GET /matches/flaky-room': () => Response.json(lobby('playing')),
    'GET /matches/slow-room': () => Response.json(lobby('playing')),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('catan net wiring', () => {
  it('createCatanMatch opens a room over HTTP, dials its socket, and persists a room-keyed token', async () => {
    welcomeAll()
    await createCatanMatch(4, 1)
    expect(fetchCalls[0]?.url).toMatch(/\/matches\/open$/)
    expect(JSON.parse(String(fetchCalls[0]?.init?.body))).toEqual({ players: 4, bots: 1, knobs: {} })
    expect(FakeWs.last.url).toBe('ws://localhost:8787/matches/ROOM1/ws')
    expect(FakeWs.last.sentMessages()[0]).toEqual({ t: 'hello' })
    const s = useCatanStore.getState()
    expect(s.roomId).toBe('ROOM1')
    expect(s.seat).toBe(0)
    expect(s.status).toBe('waiting')
    expect(tokenStorage.getFor('ROOM1')).toBe('tok-123')
  })

  it('a lobby message fills the roster; a snapshot is ingested; a rule error becomes a capitalised toast', async () => {
    welcomeAll()
    await createCatanMatch(4, 0)
    FakeWs.last.receive({ t: 'lobby', ...lobby(), seats: ['seat-0', 'seat-1'], connected: [true, false] })
    expect(useCatanStore.getState().seats).toEqual(['seat-0', 'seat-1'])
    expect(useCatanStore.getState().connected).toEqual([true, false])
    FakeWs.last.receive({ t: 'snapshot', seq: 0, view: view() })
    expect(useCatanStore.getState().status).toBe('playing')
    expect(useCatanStore.getState().view?.seq).toBe(0)
    FakeWs.last.receive({ t: 'error', code: 'BAD_PHASE', message: 'not your turn' })
    expect(useCatanStore.getState().toast).toBe('Not your turn')
  })

  it('ended clears the room token so it cannot be auto-resumed later, and records the reason', async () => {
    welcomeAll()
    await createCatanMatch(4, 0)
    FakeWs.last.receive({ t: 'ended', reason: 'win', winner: 1 })
    expect(tokenStorage.getFor('ROOM1')).toBeNull()
    expect(tokenStorage.getAny()).toBeNull()
    expect(useCatanStore.getState().winner).toEqual({ reason: 'win', winner: 1 })
    expect(useCatanStore.getState().status).toBe('ended')
    useCatanStore.getState().reset()
    welcomeAll()
    await createCatanMatch(4, 0)
    FakeWs.last.receive({ t: 'ended', reason: 'abandoned', winner: null })
    expect(useCatanStore.getState().winner).toEqual({ reason: 'abandoned', winner: null })
  })

  it('sendCatanIntent, configureLobby and startMatch go out as envelopes', async () => {
    welcomeAll()
    await createCatanMatch(3, 0)
    sendCatanIntent({ type: 'rollDice' })
    configureLobby(5, 2)
    startMatch()
    expect(FakeWs.last.sentMessages().slice(1)).toEqual([
      { t: 'intent', intent: { type: 'rollDice' } },
      { t: 'configure', players: 5, bots: 2 },
      { t: 'start' },
    ])
  })

  it('a later welcome moves the seat (the host arrived and took seat 0)', async () => {
    welcomeAll(0)
    await createCatanMatch(4, 0)
    expect(useCatanStore.getState().seat).toBe(0)
    FakeWs.last.receive({ t: 'welcome', seat: 1, token: 'tok-123' })
    expect(useCatanStore.getState().seat).toBe(1)
    expect(useCatanStore.getState().status).toBe('waiting')
  })

  it('joinCatanMatch probes the lobby first: an unknown code is a bad-code error, a full or started room says so', async () => {
    await expect(joinCatanMatch('zzzz')).rejects.toThrow()
    expect(useCatanStore.getState().status).toBe('connecting')
    let err: unknown
    try {
      await joinCatanMatch('zzzz')
    } catch (e) {
      err = e
    }
    expect(describeJoinError(err)).toMatch(/No match with that code/)
    expect(fetchCalls.at(-1)?.url).toMatch(/\/matches\/ZZZZ$/)
    FakeWs.script = (ws) => {
      ws.open()
      ws.receive({ t: 'error', code: 'FULL', message: 'match is full' })
    }
    try {
      await joinCatanMatch('room1')
    } catch (e) {
      err = e
    }
    expect(describeJoinError(err)).toMatch(/full/i)
  })

  it('joinCatanMatch carries the seat token from the personal link into hello', async () => {
    vi.stubGlobal('window', { location: { search: '?join=ROOM1&seat=st_abc' } })
    welcomeAll(2)
    await joinCatanMatch('ROOM1')
    expect(FakeWs.last.sentMessages()[0]).toEqual({ t: 'hello', seatToken: 'st_abc' })
    expect(useCatanStore.getState().seat).toBe(2)
  })

  it('reconnectCatan clears the token of a room that is gone', async () => {
    tokenStorage.setFor('stale-room', 'stale-tok')
    FakeWs.script = (ws) => ws.close(1006)
    const ok = await reconnectCatan({ attempts: 2, delayMs: 0 })
    expect(ok).toBe(false)
    expect(tokenStorage.getFor('stale-room')).toBeNull()
    expect(useCatanStore.getState().status).toBe('idle')
  })

  it('reconnectCatan retries with the stored token before giving up', async () => {
    tokenStorage.setFor('flaky-room', 'flaky-tok')
    FakeWs.script = (ws) => ws.close(1006)
    const ok = await reconnectCatan({ attempts: 3, delayMs: 0 })
    expect(ok).toBe(false)
    expect(FakeWs.instances).toHaveLength(3)
    expect(FakeWs.instances.map((w) => w.url)).toEqual(Array(3).fill('ws://localhost:8787/matches/flaky-room/ws'))
  })

  it('reconnectCatan succeeds on a later attempt, keeps the token, and stays out of the waiting room', async () => {
    tokenStorage.setFor('slow-room', 'slow-tok')
    let n = 0
    FakeWs.script = (ws) => {
      if (n++ === 0) return ws.close(1006)
      ws.open()
      ws.receive({ t: 'welcome', seat: 1, token: 'slow-tok' })
    }
    const ok = await reconnectCatan({ attempts: 3, delayMs: 0 })
    expect(ok).toBe(true)
    expect(FakeWs.instances).toHaveLength(2)
    expect(FakeWs.last.sentMessages()[0]).toEqual({ t: 'hello', token: 'slow-tok' })
    expect(tokenStorage.getFor('slow-room')).toBe('slow-tok')
    expect(useCatanStore.getState().status).toBe('reconnecting')
    FakeWs.last.receive({ t: 'snapshot', seq: 3, view: view() })
    expect(useCatanStore.getState().status).toBe('playing')
  })

  it('a socket drop during play reconnects automatically with the token', async () => {
    welcomeAll()
    await createCatanMatch(4, 0)
    FakeWs.last.receive({ t: 'snapshot', seq: 0, view: view() })
    const dropped = FakeWs.last
    FakeWs.script = (ws) => {
      ws.open()
      ws.receive({ t: 'welcome', seat: 0, token: 'tok-123' })
    }
    dropped.close(1006)
    await untilSockets(2)
    await new Promise((r) => setTimeout(r, 0))
    expect(FakeWs.last.sentMessages()[0]).toEqual({ t: 'hello', token: 'tok-123' })
    expect(useCatanStore.getState().roomId).toBe('ROOM1')
  })

  it('keeps the seat token when the network is down', async () => {
    tokenStorage.setFor('flaky-room', 'tok')
    FakeWs.script = (ws) => ws.close(1006)
    expect(await reconnectCatan({ attempts: 2, delayMs: 0 })).toBe(false)
    expect(tokenStorage.getFor('flaky-room')).toBe('tok')
  })

  it('takes the first snapshot after a reconnect even when nothing moved', async () => {
    welcomeAll()
    await createCatanMatch(4, 0)
    FakeWs.last.receive({ t: 'snapshot', seq: 0, view: view() })
    expect(await reconnectCatan({ attempts: 1, delayMs: 0 })).toBe(true)
    expect(useCatanStore.getState().status).toBe('reconnecting')
    FakeWs.last.receive({ t: 'snapshot', seq: 0, view: view() })
    expect(useCatanStore.getState().status).toBe('playing')
  })

  it('a background reconnect gives way to a match the player opens', async () => {
    tokenStorage.setFor('old-room', 'tok')
    const old = reconnectCatan({ attempts: 5, delayMs: 5 })
    stubFetch({ 'POST /matches/open': () => Response.json({ code: 'ROOM1' }, { status: 201 }) })
    welcomeAll()
    await createCatanMatch(4, 0)
    expect(await old).toBe(false)
    expect(useCatanStore.getState()).toMatchObject({ roomId: 'ROOM1', status: 'waiting' })
    tokenStorage.clearFor('old-room')
  })

  it('a double click sends one purchase; the next snapshot allows another', async () => {
    welcomeAll()
    await createCatanMatch(4, 0)
    sendCatanIntent({ type: 'buyDevCard' })
    sendCatanIntent({ type: 'buyDevCard' })
    expect(FakeWs.last.sentMessages().slice(1)).toHaveLength(1)
    FakeWs.last.receive({ t: 'snapshot', seq: 0, view: view() })
    sendCatanIntent({ type: 'buyDevCard' })
    expect(FakeWs.last.sentMessages().slice(1)).toHaveLength(2)
  })
})

describe('coming back to a room', () => {
  const refuseTokens = () => {
    FakeWs.script = (ws) => {
      ws.open()
      const hello = ws.sentMessages()[0] as { token?: string }
      ws.receive(hello.token ? { t: 'error', code: 'BAD_TOKEN', message: 'token invalid or expired' } : { t: 'welcome', seat: 1, token: 'tok-2' })
    }
  }
  it('the invite link in a tab that already has a seat takes that seat back', async () => {
    tokenStorage.setFor('ROOM1', 'tok-1')
    welcomeAll(0)
    await joinCatanMatch('ROOM1')
    expect(FakeWs.last.sentMessages()[0]).toEqual({ t: 'hello', token: 'tok-1' })
  })
  it('the invite link still works when the old seat is gone', async () => {
    tokenStorage.setFor('ROOM1', 'old')
    refuseTokens()
    await joinCatanMatch('ROOM1')
    expect(tokenStorage.getFor('ROOM1')).toBe('tok-2')
  })
  it('a new seat after a long time away is still the same person', async () => {
    linkStorage.setFor('ROOM1', { seatToken: 'st_ana', displayName: 'Ana' })
    tokenStorage.setFor('ROOM1', 'old')
    stubFetch({ 'GET /matches/ROOM1': () => Response.json(lobby()) })
    refuseTokens()
    expect(await reconnectCatan({ attempts: 1 })).toBe(true)
    expect(FakeWs.last.sentMessages()[0]).toEqual({ t: 'hello', seatToken: 'st_ana', displayName: 'Ana' })
  })
  it('somebody the host removed while they were away is told so, and does not sit down again', async () => {
    tokenStorage.setFor('ROOM1', 'old')
    stubFetch({ 'GET /matches/ROOM1': () => Response.json(lobby()) })
    FakeWs.script = (ws) => {
      ws.open()
      ws.receive({ t: 'error', code: 'REMOVED', message: 'The host removed you from the room.' })
    }
    await rejoinMatch()
    expect(FakeWs.instances).toHaveLength(1)
    expect(useCatanStore.getState().toast).toBe('The host removed you from the room.')
    expect(tokenStorage.getAny()).toBeNull()
  })
  it('a tab closed for a newer one says so and stays closed', async () => {
    tokenStorage.setFor('ROOM1', 'tok-1')
    stubFetch({ 'GET /matches/ROOM1': () => Response.json(lobby()) })
    welcomeAll(0)
    await joinCatanMatch('ROOM1')
    const before = FakeWs.instances.length
    FakeWs.last.receive({ t: 'lobby', ...lobby() })
    FakeWs.last.close(4000)
    await new Promise((r) => setTimeout(r, 10))
    expect(FakeWs.instances).toHaveLength(before)
    expect(useCatanStore.getState().toast).toBe('This game is open in another tab.')
  })
  it('somebody removed can join again on purpose', async () => {
    tokenStorage.setFor('ROOM1', 'old')
    stubFetch({ 'GET /matches/ROOM1': () => Response.json(lobby()) })
    FakeWs.script = (ws) => {
      ws.open()
      const hello = ws.sentMessages()[0] as { token?: string }
      ws.receive(hello.token ? { t: 'error', code: 'REMOVED', message: 'x' } : { t: 'welcome', seat: 1, token: 'tok-2' })
    }
    await joinCatanMatch('ROOM1')
    expect(tokenStorage.getFor('ROOM1')).toBe('tok-2')
  })
  it('a seat given up while the room still waits is replaced by a new one', async () => {
    tokenStorage.setFor('ROOM1', 'old')
    refuseTokens()
    expect(await reconnectCatan({ attempts: 1, delayMs: 0 })).toBe(true)
    expect(tokenStorage.getFor('ROOM1')).toBe('tok-2')
  })
  it('Rejoin says so when the match is gone', async () => {
    tokenStorage.setFor('ROOM1', 'old')
    stubFetch({})
    await rejoinMatch()
    expect(useCatanStore.getState()).toMatchObject({ status: 'error', toast: 'That match has ended.' })
  })
})

describe('the name in a join link', () => {
  const join = async (search: string) => {
    vi.stubGlobal('window', { location: { search } })
    welcomeAll()
    await joinCatanMatch('ROOM1')
    return FakeWs.last.sentMessages()[0]
  }
  it('goes to the table', async () => {
    expect(await join('?join=ROOM1&name=%20Ana%20')).toEqual({ t: 'hello', displayName: 'Ana' })
    expect(launchName('?name=' + encodeURIComponent('שלום 你好'))).toBe('שלום 你好')
  })
  it('goes along with a seat', async () => {
    expect(await join('?join=ROOM1&seat=st_x&name=Ana')).toEqual({ t: 'hello', seatToken: 'st_x', displayName: 'Ana' })
  })
  it('is left out when blank', async () => {
    expect(await join('?join=ROOM1&name=%20')).toEqual({ t: 'hello' })
    expect(launchName('?name=%00%E2%80%AE')).toBeUndefined()
    expect(launchName('?name=%E2%80%8B')).toBeUndefined()
  })
  it('is cut to 20 characters without splitting an emoji', () => {
    expect(launchName(`?name=${'a'.repeat(100)}`)).toBe('a'.repeat(20))
    expect(launchName(`?name=${encodeURIComponent('🎲'.repeat(30))}`)).toBe('🎲'.repeat(20))
  })
  it('never passes the 64 units the server takes, whole characters only', () => {
    const family = '👨‍👩‍👧‍👦'
    expect(launchName(`?name=${encodeURIComponent(family.repeat(20))}`)).toBe(family.repeat(5))
  })
  it('is not sent when taking a seat back', async () => {
    tokenStorage.setFor('ROOM1', 'tok-9')
    expect(await join('?join=ROOM1&name=Ana')).toEqual({ t: 'hello', token: 'tok-9' })
  })
})
