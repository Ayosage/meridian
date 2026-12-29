import { useState } from 'react'
import type { CatanPlayerCount } from '@meridian/rules'
import { createCatanMatch, describeJoinError, hasSavedMatch, joinCatanMatch, rejoinMatch } from '../net/catan'
import { useCatanStore } from '../scene/catan/catanStore'
import { BackToHub } from './BackToHub'
import { BOT_COUNTS, PLAYER_COUNTS, Segmented } from './Segmented'

export function Lobby() {
  const status = useCatanStore((s) => s.status)
  // 'Connection lost' / dead-link notes are set by the net layer; the lobby
  // is the screen that ends up showing them.
  const note = useCatanStore((s) => (s.status === 'error' ? s.toast : null))
  const setToast = useCatanStore((s) => s.setToast)
  const [code, setCode] = useState('')
  const [players, setPlayers] = useState<CatanPlayerCount>(4)
  const [bots, setBots] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const maxBots = players - 1
  const busy = status === 'connecting'

  async function withCatch(fn: () => Promise<void>): Promise<void> {
    try {
      setError(null)
      setToast(null)
      await fn()
    } catch (e) {
      setError(describeJoinError(e))
      useCatanStore.getState().setStatus('idle')
    }
  }

  const canJoin = !busy && code.length === 4

  return (
    <main className="lobby">
      <BackToHub />
      <div className="lobby-panel">
        <h1 className="lobby-title">Meridian</h1>
        <p className="lobby-tagline">
          Settle the island, trade, and be the first to ten points. For 3 to 8 players, each on their own screen.
        </p>

        <fieldset className="lobby-group">
          <legend>Players</legend>
          <Segmented
            label="Players"
            options={PLAYER_COUNTS}
            value={players}
            prefix="players"
            disabled={busy}
            onChange={(n) => {
              setPlayers(n)
              setBots((b) => Math.min(b, n - 1))
            }}
          />
        </fieldset>

        <fieldset className="lobby-group">
          <legend>Bots to fill empty seats</legend>
          <Segmented
            label="Bots"
            options={BOT_COUNTS}
            value={bots}
            prefix="bots"
            disabled={busy}
            isDisabled={(n) => n > maxBots}
            onChange={setBots}
          />
        </fieldset>

        <button
          type="button"
          className="btn gold"
          data-testid="create-button"
          disabled={busy}
          onClick={() => void withCatch(() => createCatanMatch(players, bots))}
        >
          {busy ? 'Connecting' : 'Create match'}
        </button>

        <form
          className="lobby-join"
          onSubmit={(e) => {
            e.preventDefault()
            if (canJoin) void withCatch(() => joinCatanMatch(code))
          }}
        >
          <label htmlFor="join-code-input">Join with a code</label>
          <div className="lobby-join-row">
            <input
              id="join-code-input"
              data-testid="join-input"
              className="lobby-code"
              maxLength={4}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="ABCD"
              aria-describedby="join-code-help"
            />
            <button type="submit" className="btn" data-testid="join-button" disabled={!canJoin}>
              Join
            </button>
          </div>
          <span id="join-code-help" className="visually-hidden">
            Four letters from the host
          </span>
        </form>

        {(error || note) && (
          <div className="error" role="alert" data-testid="lobby-error">
            {error ?? note}
          </div>
        )}
        {status === 'error' && hasSavedMatch() && (
          <button type="button" className="btn gold" data-testid="rejoin" onClick={() => void rejoinMatch()}>
            Rejoin match
          </button>
        )}
        <footer className="lobby-legal"><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a></footer>
      </div>
    </main>
  )
}
