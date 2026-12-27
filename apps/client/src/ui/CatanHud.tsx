import { useEffect, useRef, useState } from 'react'
import { type CatanClientState } from '@meridian/rules'
import { leaveCatanMatch, sendCatanIntent } from '../net/catan'
import { useCatanStore, type Mode } from '../scene/catan/catanStore'
import { playerCards, playerStats, seatLabel, turnMessage } from '../scene/catan/hudLogic'
import { seatColor } from '../scene/catan/palette'
import { ActionLog } from './ActionLog'
import { BoardKeys } from './BoardKeys'
import { ConnectionBanner } from './ConnectionBanner'
import { Dialog } from './Dialog'
import { DiceCanvas } from './DiceCanvas'
import { HandStrip } from './HandStrip'
import { SceneBoundary } from './SceneBoundary'
// Only App.tsx imports hud.css today; this also mounts standalone wherever
// CatanHud is used, so it owns its own stylesheet dependency rather than
// relying on whichever entry point happens to import it first.
import './hud.css'

/** Shown for the last half minute only: a turn nobody is stalling needs no clock. */
const CLOCK_FROM_MS = 30_000
const CANCELLABLE: ReadonlySet<Mode['kind']> = new Set(['placeRoad', 'placeSettlement', 'placeCity', 'roadBuilding'])

function TurnClock() {
  const endsAt = useCatanStore((s) => s.turnEndsAt)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (endsAt === null) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [endsAt])
  if (endsAt === null || endsAt - now > CLOCK_FROM_MS) return null
  const s = Math.max(0, Math.ceil((endsAt - now) / 1000))
  return <span className="turn-clock" data-testid="turn-clock">0:{String(s).padStart(2, '0')}</span>
}

function TurnBanner({ view, seat, connected }: { view: CatanClientState; seat: number | null; connected: boolean[] }) {
  const seatNames = useCatanStore((s) => s.seatNames)
  const mode = useCatanStore((s) => s.mode)
  const cancelMode = useCatanStore((s) => s.cancelMode)
  const { current, phase } = view.turn
  const mine = seat !== null && current === seat
  return (
    <div className={mine ? 'turn-banner sign mine' : 'turn-banner sign'} data-testid="turn-banner">
      {!mine && <span className="dot" style={{ background: seatColor(current) }} aria-hidden="true" />}
      <span className="turn-text" role="status">{turnMessage(view, seat, mode, (s) => seatLabel(seatNames, s))}</span>
      {!mine && connected[current] === false && <span className="autopilot-badge">away</span>}
      {view.winner === null && <TurnClock />}
      {mine && phase !== 'setup' && CANCELLABLE.has(mode.kind) && (
        <button type="button" className="turn-cancel" data-testid="cancel-mode" onClick={cancelMode}>Cancel</button>
      )}
    </div>
  )
}

function DiceDisplay({ dice }: { dice: readonly [number, number] | null }) {
  if (dice === null) return null
  const total = dice[0] + dice[1]
  return (
    <div className="dice-display sign">
      <SceneBoundary fallback={null}>
        <DiceCanvas dice={dice} />
      </SceneBoundary>
      <span className="dice-total" data-testid="dice-total" aria-label={`Rolled ${dice[0]} and ${dice[1]}, ${total}`}>{total}</span>
    </div>
  )
}

function PlayerStrip({ view, seat, connected, details }: { view: CatanClientState; seat: number | null; connected: boolean[]; details: boolean }) {
  const seatNames = useCatanStore((s) => s.seatNames)
  return (
    <ul className={`opponent-strip${view.players.length > 4 ? ' compact' : ''}${details ? ' details' : ''}`} aria-label="Players">
      {playerCards(view, seat, connected).map((c) => (
        <li
          className={`opponent-card sign${c.isYou ? ' you-card' : ''}${view.turn.current === c.seat ? ' current' : ''}`}
          key={c.seat}
          data-testid={c.isYou ? 'player-you' : `opponent-${c.seat}`}
        >
          <span className="dot" style={{ background: seatColor(c.seat) }} aria-hidden="true" />
          <span className="opponent-name" dir="auto">{c.isYou ? 'You' : seatLabel(seatNames, c.seat)}</span>
          <span className="opponent-stats"> {playerStats(c, view)}</span>
          <span className="opponent-vp" data-testid={`vp-${c.seat}`}>
            {c.vp}
            <span className="visually-hidden"> {c.vp === 1 ? 'point' : 'points'}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

function Toast() {
  const toast = useCatanStore((s) => s.toast)
  const toastSeq = useCatanStore((s) => s.toastSeq)
  const setToast = useCatanStore((s) => s.setToast)

  // Keyed on toastSeq, not the text: two identical rule errors in a row must
  // restart the dismiss rather than letting the first timer close the second.
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(t)
  }, [toast, toastSeq, setToast])

  // the region is always there, so a screen reader hears what lands in it
  return (
    <div role="status" aria-live="polite" className="toast-region">
      {toast && <div className="toast" data-testid="rule-error">{toast}</div>}
    </div>
  )
}

/** Leaving gives up your seat for good, so it takes a second press. */
function LeaveButton() {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) return
    const id = setTimeout(() => setAsking(false), 4000)
    return () => clearTimeout(id)
  }, [asking])
  return (
    <button type="button" className="tool" data-testid="leave-match" onClick={(e) => { if (e.detail < 2) (asking ? leaveCatanMatch : () => setAsking(true))() }}>
      {asking ? 'Leave for good?' : 'Leave'}
    </button>
  )
}

export function WinOverlay({ view }: { view: CatanClientState }) {
  const seat = useCatanStore((s) => s.seat)
  const seatNames = useCatanStore((s) => s.seatNames)
  const result = useCatanStore((s) => s.winner)
  const abandoned = result?.reason === 'abandoned'
  if (view.winner === null && !abandoned) return null
  const winner = view.winner
  const cards = view.winnerVpCards ?? 0
  const title = abandoned ? 'Match closed' : winner === seat ? 'You win' : `${seatLabel(seatNames, winner ?? 0)} wins`
  const final = playerCards(view, seat, [])
    // your own card already counts your hidden points; the winner's are shown to everyone now
    .map((c) => ({ ...c, vp: c.vp + (c.seat === winner && c.seat !== seat ? cards : 0) }))
    .sort((a, b) => Number(b.seat === winner) - Number(a.seat === winner) || b.vp - a.vp || a.seat - b.seat)
  return (
    <Dialog title={title} testId="win-overlay" className="win-overlay">
      {abandoned && <p className="win-vp-cards">Everyone was away for ten minutes, so this match ended without a winner.</p>}
      {!abandoned && (
        <ol className="final">
          {final.map((c) => (
            <li key={c.seat} className={c.seat === winner ? 'first' : ''}>
              <span className="dot" style={{ background: seatColor(c.seat) }} aria-hidden="true" />
              <span className="seat-name" dir="auto">{c.isYou ? 'You' : seatLabel(seatNames, c.seat)}</span>
              <b>{c.vp}</b>
            </li>
          ))}
        </ol>
      )}
      {!abandoned && cards > 0 && (
        <p className="win-vp-cards">{cards === 1 ? 'One of the points was a hidden card.' : `${cards} of the points were hidden cards.`}</p>
      )}
      <button type="button" className="btn gold" data-testid="back-to-lobby" onClick={leaveCatanMatch}>
        Back to lobby
      </button>
    </Dialog>
  )
}

/** Bottom right: the one thing to press next, with Trade above it. */
function ActionDock({ view, seat }: { view: CatanClientState; seat: number | null }) {
  const tradeOpen = useCatanStore((s) => s.tradeOpen)
  const toggleTrade = useCatanStore((s) => s.toggleTrade)
  const buildOpen = useCatanStore((s) => s.buildOpen)
  const toggleBuildSheet = useCatanStore((s) => s.toggleBuildSheet)
  if (view.turn.phase === 'setup' || view.winner !== null) return null
  const mine = seat !== null && view.turn.current === seat
  const main = mine && view.turn.phase === 'main'
  return (
    <div className="act-dock">
      <button type="button" className="btn build-toggle" aria-expanded={buildOpen} onClick={toggleBuildSheet}>
        {buildOpen ? 'Close' : 'Build'}
      </button>
      {main && (
        <button type="button" className={tradeOpen ? 'btn active' : 'btn'} aria-expanded={tradeOpen} data-testid="trade-toggle" onClick={toggleTrade}>
          Trade
        </button>
      )}
      {mine && view.turn.phase === 'preRoll' && (
        <button type="button" className="btn gold big" data-testid="roll-button" onClick={() => sendCatanIntent({ type: 'rollDice' })}>
          Roll
        </button>
      )}
      {main && (
        <button type="button" className="btn gold big" data-testid="end-turn" onClick={() => sendCatanIntent({ type: 'endTurn' })}>
          End turn
        </button>
      )}
    </div>
  )
}

/**
 * Playing by keyboard: the control you just used often disappears (Roll, a
 * board spot, a dialog) and focus falls back to the page. Put it on the next
 * thing to press. Never moves focus that is somewhere, or for a mouse player.
 */
function useKeyboardFlow() {
  const view = useCatanStore((s) => s.view)
  const mode = useCatanStore((s) => s.mode)
  const keyboard = useRef(false)
  useEffect(() => {
    const key = () => void (keyboard.current = true)
    const pointer = () => void (keyboard.current = false)
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', pointer, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('pointerdown', pointer, true)
    }
  }, [])
  useEffect(() => {
    if (!keyboard.current) return
    const id = requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return
      ;(document.getElementById('board-keys') ?? document.querySelector<HTMLElement>('.act-dock .big'))?.focus()
    })
    return () => cancelAnimationFrame(id)
  }, [view, mode])
}

/**
 * Live-match HUD: dice top left, one sign that says whose turn it is and what
 * to do, players top right, your hand and the main button at the bottom.
 * Mounted alongside CatanScene once `view` is non-null (see App.tsx).
 */
export function CatanHud() {
  const view = useCatanStore((s) => s.view)
  const seat = useCatanStore((s) => s.seat)
  const connected = useCatanStore((s) => s.connected)
  const tradeOpen = useCatanStore((s) => s.tradeOpen)
  const tradeMute = useCatanStore((s) => s.tradeMute)
  const toggleTradeMute = useCatanStore((s) => s.toggleTradeMute)
  const [details, setDetails] = useState(false)
  useKeyboardFlow()

  if (view === null) return null

  return (
    <div className="overlay catan-hud">
      <h1 className="visually-hidden">Meridian</h1>
      <DiceDisplay dice={view.turn.dice} />
      <div className="top-center">
        <TurnBanner view={view} seat={seat} connected={connected} />
        <BoardKeys />
        <ConnectionBanner />
        {view.turn.phase === 'setup' && (
          <div className="orbit-hint" data-testid="orbit-hint">
            drag to rotate · scroll to zoom
          </div>
        )}
      </div>
      <div className="right-rail">
        <PlayerStrip view={view} seat={seat} connected={connected} details={details} />
        <ActionLog />
        <div className="tools">
          <button type="button" className="tool details-toggle" aria-pressed={details} onClick={() => setDetails((d) => !d)}>
            Player details
          </button>
          <button type="button" className="tool" aria-pressed={tradeMute} data-testid="trade-mute-toggle" onClick={toggleTradeMute}>
            {tradeMute ? 'Offers muted' : 'Mute offers'}
          </button>
          <LeaveButton />
        </div>
      </div>
      {/* empty until the first real turn, and it would sit on spots you can build on */}
      {view.turn.phase !== 'setup' && <HandStrip view={view} showBank={tradeOpen} />}
      <ActionDock view={view} seat={seat} />
      <Toast />
      <WinOverlay view={view} />
    </div>
  )
}
