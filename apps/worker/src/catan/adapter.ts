import {
  applyCatanIntent,
  companionIntent,
  createCatanGame,
  isCatanRuleError,
  redactCatanState,
  victoryPoints,
  type CatanIntent,
  type CatanPlayerCount,
  type CatanState,
  type CatanClientState,
  type CompanionOpts,
} from '@meridian/rules'
import { catanIntentSchema, type CatanClientIntent, type CatanEvent } from '@meridian/protocol'
import type { GameAdapter, Placement } from '@ayosage/match-core'
import { deriveCatanEvents, redactEventForSeat } from './events'
import { pilotIntent } from './pilot'

/** Per-bot-seat turn memory (server design spec §2): reset when turn.number moves. */
interface BotMemory {
  turn: number
  proposed: boolean
  bankTrades: number
  /** Set by the object while its offer window has expired; read-only here. */
  offerDeadlineHit?: boolean
}

function memoryFor(state: CatanState, memory: unknown): BotMemory {
  const turn = state.turn.number
  const m = memory as BotMemory | undefined
  const offerDeadlineHit = m?.offerDeadlineHit ?? false
  return m && m.turn === turn ? { ...m, offerDeadlineHit } : { turn, proposed: false, bankTrades: 0, offerDeadlineHit }
}

/** How long the player everyone is waiting for may do nothing before the caretaker moves for them. */
const TURN_MS = 120_000
/** The same, for someone who already ran out once and has not played since. */
const AWAY_MS = 20_000
/** Between the caretaker's own moves, once it has taken over a turn. */
const STEP_MS = 5_000

interface TurnClock {
  endsAt: number
  turnMs: number
  /** Seats that ran out of time and have not moved since. */
  away: readonly number[]
}
/** The rules know nothing about time, so the clock rides beside their state. Rooms made before it existed have none. */
type MatchState = CatanState & { clock?: TurnClock }
export type CatanView = CatanClientState & { clock?: { endsAt: number; now: number } }

/** The seats that have to act before the game can go on. */
function waitingOn(state: CatanState): number[] {
  if (state.turn.phase !== 'discard') return [state.turn.current]
  return Object.entries(state.turn.pendingDiscards).filter(([, n]) => n > 0).map(([seat]) => Number(seat))
}

/** `before` moved to `after` because `actor` played. Other players answering an offer does not buy the turn more time. */
function restartClock(before: MatchState, after: CatanState, actor: number, now: number): MatchState {
  const clock = before.clock
  if (!clock) return after
  const away = clock.away.filter((s) => s !== actor)
  const seats = waitingOn(after)
  const moved = waitingOn(before).includes(actor) || !seats.includes(before.turn.current)
  const limit = seats.every((s) => away.includes(s)) ? Math.min(AWAY_MS, clock.turnMs) : clock.turnMs
  return { ...after, clock: { ...clock, away, endsAt: moved ? now + limit : clock.endsAt } }
}

export const catanAdapter: GameAdapter<MatchState, CatanClientIntent, CatanView, CatanEvent> = {
  slug: 'catan',
  players: { min: 3, max: 8 },
  intentSchema: catanIntentSchema,
  create(opts, rng) {
    const layout = opts.layout === 'beginner' ? 'beginner' : 'random'
    const targetVp = typeof opts.targetVp === 'number' ? opts.targetVp : undefined
    const turnMs = typeof opts.turnMs === 'number' ? opts.turnMs : TURN_MS
    const state = createCatanGame({ playerCount: opts.playerCount as CatanPlayerCount, layout, targetVp }, rng)
    return { ...state, clock: { endsAt: opts.now + turnMs, turnMs, away: [] } }
  },
  apply(state, intent, rng, now) {
    const result = applyCatanIntent(state, intent as CatanIntent, rng)
    return isCatanRuleError(result) ? { code: result.code, message: result.message } : restartClock(state, result, intent.player, now)
  },
  deadline: (state) => state.clock?.endsAt ?? null,
  /** Time is up: the caretaker makes the mandatory moves, so one idle tab cannot hold the table. */
  expire(state, now, rng) {
    let next: MatchState = state
    const events: CatanEvent[] = []
    const idle = waitingOn(state)
    for (const seat of idle) {
      const intent = pilotIntent(next, seat, rng)
      if (!intent) continue
      const result = applyCatanIntent(next, intent, rng)
      if (isCatanRuleError(result)) continue
      events.push(...deriveCatanEvents(next, intent, result))
      next = { ...result, clock: next.clock }
    }
    const clock = next.clock!
    const away = [...new Set([...clock.away, ...idle])]
    const seats = waitingOn(next)
    const limit = seats.some((s) => idle.includes(s)) ? STEP_MS : seats.every((s) => away.includes(s)) ? AWAY_MS : clock.turnMs
    return { state: { ...next, clock: { ...clock, away, endsAt: now + Math.min(limit, clock.turnMs) } }, events }
  },
  /** An empty table waits: the clock starts over for the first player back. */
  resume: (state, now) => (state.clock ? { ...state, clock: { ...state.clock, endsAt: now + state.clock.turnMs } } : state),
  // the server's clock travels with the view: a player's own clock can be minutes out
  view: (state, seat) => ({
    ...redactCatanState(state, seat),
    ...(state.clock ? { clock: { endsAt: state.clock.endsAt, now: Date.now() } } : {}),
  }),
  events: (before, intent, after) => deriveCatanEvents(before, intent as CatanIntent, after),
  redactEvent: redactEventForSeat,
  drive(state, seat, kind, rng, memory) {
    // The engine's CatanIntent has readonly arrays; the wire schema infers mutable ones. Same shapes.
    type Driven = (CatanClientIntent & { player: number }) | null
    if (kind === 'pilot') return { intent: pilotIntent(state, seat, rng) as unknown as Driven, memory }
    const mem = memoryFor(state, memory)
    const opts: CompanionOpts = {
      proposedThisTurn: mem.proposed,
      resolveOfferNow: mem.offerDeadlineHit ?? false,
      bankTradesThisTurn: mem.bankTrades,
    }
    const intent = companionIntent(state, seat, rng, opts)
    if (intent?.type === 'offerTrade') mem.proposed = true
    if (intent?.type === 'bankTrade') mem.bankTrades++
    return { intent: intent as unknown as Driven, memory: mem }
  },
  driveDelayMs: (kind) => (kind === 'bot' ? 900 : 600),
  offerWindow(state) {
    const offer = state.turn.openTrade
    if (!offer) return { open: false, everyoneAnswered: false }
    const everyoneAnswered = state.players.every(
      (_, seat) => seat === state.turn.current || offer.responses[seat] !== undefined,
    )
    return { open: true, everyoneAnswered }
  },
  offerWindowMs: 10_000,
  isEnded: (state) => state.winner !== null,
  winner: (state) => state.winner,
  result(state): Placement[] {
    const vp = state.players.map((_, seat) => victoryPoints(state, seat, { includeHidden: true }))
    // the winner is first even when someone else holds as many points
    const order = vp
      .map((v, seat) => ({ v, seat }))
      .sort((a, b) => Number(b.seat === state.winner) - Number(a.seat === state.winner) || b.v - a.v || a.seat - b.seat)
    return order.map(({ seat, v }, i) => ({
      seat,
      placement: i + 1,
      winner: state.winner === seat,
      stats: {
        vp: v,
        longestRoad: state.awards.longestRoad === seat,
        largestArmy: state.awards.largestArmy === seat,
      },
    }))
  },
  turnNumber: (state) => state.turn.number,
  currentSeat: (state) => state.turn.current,
}
