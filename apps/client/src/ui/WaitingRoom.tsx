import { useEffect, useState } from 'react'
import { configureLobby, leaveCatanMatch, removePlayer, setReady, startMatch } from '../net/catan'
import { useCatanStore } from '../scene/catan/catanStore'
import { seatColor } from '../scene/catan/palette'
import { BackToHub } from './BackToHub'
import { HowToPlay } from './HowToPlay'
import { humanTarget, inviteLink, maxBots, notReady, seatLabel, startPlan, tableSummary, waitingFor } from './waitingRoomLogic'
import { BOT_COUNTS, PLAYER_COUNTS, Segmented } from './Segmented'

/** Copies text and reports "Copied" for a moment, or says that copying is blocked. */
function useCopy(): [copied: string | null, copy: (label: string, text: string) => void] {
  const [copied, setCopied] = useState<string | null>(null)
  useEffect(() => {
    if (copied === null) return
    const t = setTimeout(() => setCopied(null), 1600)
    return () => clearTimeout(t)
  }, [copied])
  const copy = (label: string, text: string) => {
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
    if (!clipboard?.writeText) return setCopied('blocked')
    void clipboard.writeText(text).then(() => setCopied(label), () => setCopied('blocked'))
  }
  return [copied, copy]
}

export function WaitingRoom() {
  const roomId = useCatanStore((s) => s.roomId)
  const seat = useCatanStore((s) => s.seat)
  const seats = useCatanStore((s) => s.seats)
  const connected = useCatanStore((s) => s.connected)
  const targetPlayers = useCatanStore((s) => s.targetPlayers)
  const botCount = useCatanStore((s) => s.botCount)
  const seatNames = useCatanStore((s) => s.seatNames)
  const people = useCatanStore((s) => s.people)
  const refused = useCatanStore((s) => s.toast)
  const refusedSeq = useCatanStore((s) => s.toastSeq)
  const [copied, copy] = useCopy()

  // a refusal is true for a moment: gone by the time they are ready, and before the match opens
  useEffect(() => {
    if (!refused) return
    const id = setTimeout(() => useCatanStore.getState().setToast(null), 4000)
    return () => clearTimeout(id)
  }, [refused, refusedSeq])

  const code = roomId ?? ''
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const link = inviteLink(origin, code)
  const humans = humanTarget(targetPlayers, botCount)
  const isHost = seat === 0
  const start = startPlan({ isHost, seated: seats.length, targetPlayers, botCount })
  const table = targetPlayers ?? 4
  const botCap = maxBots(table, seats.length)
  const slow = notReady(people, connected)
  const ready = seat !== null && !!people?.[seat]?.ready
  const fillText =
    start.kind === 'ready'
      ? start.fill === 0
        ? 'Everyone is here.'
        : start.fill === 1
          ? 'Start now fills 1 empty seat with a bot.'
          : `Start now fills ${start.fill} empty seats with bots.`
      : ''

  return (
    <main className="lobby waiting-room">
      <BackToHub leave={leaveCatanMatch} />
      <div className="lobby-panel">
      <h1 className="lobby-title">Meridian</h1>

      <section className="wr-invite" aria-labelledby="wr-code-label">
        <div id="wr-code-label" className="wr-label">
          Match code
        </div>
        <div className="wr-code" data-testid="join-code">
          {code}
        </div>
        <p className="wr-help">
          Send the code or the link to your friends. The match starts when everyone is ready and {isHost ? 'you press Start now' : 'the host presses Start now'}; bots take any empty seats.
        </p>
        <div className="wr-actions">
          <button type="button" className="btn" data-testid="copy-code" onClick={() => copy('code', code)}>
            {copied === 'code' ? 'Copied' : 'Copy code'}
          </button>
          <button type="button" className="btn" data-testid="copy-link" onClick={() => copy('link', link)}>
            {copied === 'link' ? 'Copied' : 'Copy invite link'}
          </button>
        </div>
        {copied === 'blocked' && <p className="error" role="alert">Copying is blocked here. Read the code out instead.</p>}
      </section>

      <ul className="seat-list" aria-label="seats">
        {seats.map((_, i) => (
          <li key={i}>
            <span className="dot" style={{ background: seatColor(i) }} aria-hidden="true" />
            <span className="seat-name" dir="auto">{seatLabel(seatNames, i)}</span>
            <span className="seat-note">{!connected[i] ? 'Reconnecting' : i === 0 ? (i === seat ? 'You, host' : 'Host') : !people ? (i === seat ? 'You' : '') : `${people[i]?.ready ? 'Ready' : 'Not ready'}${i === seat ? ' (you)' : ''}`}</span>
            {isHost && i !== seat && people?.[i] && (
              <button type="button" className="seat-remove" aria-label={`Remove ${seatLabel(seatNames, i)}`} onClick={() => removePlayer(people[i]!.id)}>Remove</button>
            )}
          </li>
        ))}
        {Array.from({ length: botCount }, (_, i) => (
          <li key={`bot-${i}`} data-testid={`bot-seat-${i}`}>
            <span className="dot" style={{ background: seatColor(seats.length + i) }} aria-hidden="true" />
            <span className="seat-name">Bot {i + 1}</span>
          </li>
        ))}
      </ul>

      <div className="wr-status" role="status" aria-live="polite" data-testid="status">
        Waiting for players ({seats.length}/{humans > 0 ? humans : '?'})
      </div>

      {isHost ? (
        <>
          <fieldset className="lobby-group">
            <legend>Players at the table</legend>
            <Segmented
              label="Players"
              options={PLAYER_COUNTS}
              value={table}
              prefix="players"
              isDisabled={(n) => n < seats.length}
              onChange={(n) => configureLobby(n, Math.min(botCount, maxBots(n, seats.length)))}
            />
          </fieldset>
          <fieldset className="lobby-group">
            <legend>Bots to fill empty seats</legend>
            <Segmented
              label="Bots"
              options={BOT_COUNTS}
              value={botCount}
              prefix="bots"
              isDisabled={(n) => n > botCap}
              onChange={(n) => configureLobby(table, n)}
            />
          </fieldset>
          {start.kind === 'ready' && (
            <>
              <button type="button" className="btn gold" data-testid="start-now" disabled={slow.length > 0} onClick={startMatch}>
                {slow.length > 0 ? waitingFor(slow, seatNames) : 'Start now'}
              </button>
              <p className="wr-help" data-testid="start-hint">
                {fillText}
              </p>
            </>
          )}
        </>
      ) : (
        <>
          {people && (
            <button type="button" className={ready ? 'btn' : 'btn gold'} data-testid="ready" onClick={() => setReady(!ready)}>
              {ready ? "I'm not ready" : "I'm ready"}
            </button>
          )}
          <p className="wr-help" data-testid="table-summary">
            Table: {tableSummary(table, botCount)}. The host can change it before the match starts.
          </p>
        </>
      )}
      {refused && <p className="error" role="alert" data-testid="wr-error">{refused}</p>}
      <HowToPlay />

      <button type="button" className="btn quiet" data-testid="leave-match" onClick={leaveCatanMatch}>
        Leave match
      </button>
      </div>
    </main>
  )
}
