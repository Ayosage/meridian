import { Suspense, useMemo } from 'react'
import { CatanScene } from '../scene/catan/CatanScene'
import { lobbyBoardView } from '../scene/catan/lobbyView'
import { prefersReducedMotion } from './motion'
import { SceneBoundary } from './SceneBoundary'
import './hud.css'

/**
 * The real board behind the lobby: same scene the match uses, a local
 * beginner island with pieces on it, turning slowly beside the panel.
 * Decorative: hidden from assistive tech. App mounts it once for the lobby
 * and the waiting room together, so moving between them keeps one canvas.
 */
export function LobbyBackdrop() {
  const view = useMemo(() => lobbyBoardView(), [])
  const drift = useMemo(() => !prefersReducedMotion(), [])
  const poster = <div className="lobby-poster" />
  return (
    <div className="lobby-backdrop" aria-hidden="true" data-testid="lobby-backdrop">
      <SceneBoundary fallback={poster}>
        <Suspense fallback={poster}>
          <CatanScene view={view} backdrop drift={drift} />
        </Suspense>
      </SceneBoundary>
    </div>
  )
}
