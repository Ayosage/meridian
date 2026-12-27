import type { CatanClientState } from '@meridian/rules'
import type { Mode } from './catanStore'

/**
 * Public VP for one seat, computed straight from the redacted view: hidden
 * VP dev cards never appear here by construction (CatanClientState doesn't
 * carry other seats' dev cards) — this is deliberately the *public* subset
 * of `@meridian/rules`' `victoryPoints`, not a reimplementation of it: that
 * helper is typed over the full `CatanState` (server-side, with real
 * `players[].devCards`), which a `CatanClientState` view doesn't structurally
 * match, so it can't be called here.
 */
export function publicVictoryPoints(view: CatanClientState, seat: number): number {
  let vp = 0
  for (const b of Object.values(view.buildings)) {
    if (b.owner === seat) vp += b.kind === 'city' ? 2 : 1
  }
  if (view.awards.longestRoad === seat) vp += 2
  if (view.awards.largestArmy === seat) vp += 2
  return vp
}

/**
 * Display name for a seat: the Discord-launch pre-label when one was passed
 * through (see CatanState.seatNames), else "Player N" (1-based — seats are
 * 0-based internally and must never leak as-is into the UI).
 */
const MAX_NAME = 24
export function seatLabel(seatNames: readonly string[], seat: number): string {
  const name = Array.from(seatNames[seat] || `Player ${seat + 1}`)
  // a name shares its line with what happened ("... wins"), so a very long one gives way
  return name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1).join('').trimEnd()}…` : name.join('')
}

export interface PlayerCardModel {
  seat: number
  isYou: boolean
  /** Public VP for opponents; TRUE VP (hidden VP dev cards included) for you. */
  vp: number
  resourceCount: number
  devCardCount: number
  knightsPlayed: number
  autopilot: boolean
}

/**
 * One card per seat, in seat order, for the HUD player strip. The local
 * seat's card may show more than the public view: it's the self view, so
 * its VP includes the hidden VP dev cards from `view.you.devCards`.
 */
export function playerCards(
  view: CatanClientState,
  seat: number | null,
  connected: readonly boolean[],
): PlayerCardModel[] {
  return view.players.map((p, i) => {
    const isYou = i === seat
    let vp = publicVictoryPoints(view, i)
    if (isYou) vp += view.you.devCards.filter((d) => d.card === 'vp').length
    return {
      seat: i,
      isYou,
      vp,
      resourceCount: p.resourceCount,
      devCardCount: p.devCardCount,
      knightsPlayed: p.knightsPlayed,
      autopilot: connected[i] === false,
    }
  })
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** One line under a player's name. Zeroes say nothing, so they are left out. */
export function playerStats(c: PlayerCardModel, view: CatanClientState): string {
  return [
    count(c.resourceCount, 'card'),
    c.devCardCount > 0 && count(c.devCardCount, 'dev card'),
    c.knightsPlayed > 0 && count(c.knightsPlayed, 'knight'),
    view.awards.longestRoad === c.seat && 'longest road',
    view.awards.largestArmy === c.seat && 'largest army',
    c.autopilot && 'away',
  ]
    .filter(Boolean)
    .join(', ')
}

const PLACING: Partial<Record<Mode['kind'], string>> = {
  placeRoad: 'Pick a spot for your road',
  placeSettlement: 'Pick a spot for your settlement',
  placeCity: 'Pick a settlement to grow into a city',
}

/** The sign at the top: whose turn it is, and what the table is waiting for. */
export function turnMessage(view: CatanClientState, seat: number | null, mode: Mode, nameOf: (seat: number) => string): string {
  const { current, phase, setup, openTrade } = view.turn
  if (view.winner !== null) return view.winner === seat ? 'You win' : `${nameOf(view.winner)} wins`
  if (phase === 'discard') {
    const owing = Object.keys(view.turn.pendingDiscards).map(Number).filter((s) => (view.turn.pendingDiscards[s] ?? 0) > 0)
    if (owing.includes(seat ?? -1)) return 'Seven rolled. Discard half your hand'
    return owing.length === 1 ? `Waiting for ${nameOf(owing[0]!)} to discard` : `Waiting for ${owing.length} players to discard`
  }
  if (current !== seat) return `${nameOf(current)}'s turn`
  if (phase === 'setup' && setup) return `Your turn. Place a ${setup.expect}`
  if (phase === 'preRoll') return 'Your turn. Roll the dice'
  if (phase === 'robber') return 'Pick a tile for the robber'
  if (mode.kind === 'roadBuilding') return mode.staged.length === 0 ? 'Place your first free road' : 'Place your second free road'
  if (PLACING[mode.kind]) return PLACING[mode.kind]!
  return openTrade ? 'Your offer is open' : 'Your turn. Build or trade'
}
