import { useEffect } from 'react'
import { CatanScene } from './scene/catan/CatanScene'
import { useCatanStore } from './scene/catan/catanStore'
import { Lobby } from './ui/Lobby'
import { LobbyBackdrop } from './ui/LobbyBackdrop'
import { Returning } from './ui/Returning'
import { WaitingRoom } from './ui/WaitingRoom'
import { BuildBar } from './ui/BuildBar'
import { DiscardModal } from './ui/DiscardModal'
import { StealChooser } from './ui/StealChooser'
import { CatanHud } from './ui/CatanHud'
import { TradePanel } from './ui/TradePanel'
import { IncomingOffer } from './ui/IncomingOffer'
import { DevCardStrip } from './ui/DevCardStrip'
import { YearOfPlentyModal } from './ui/YearOfPlentyModal'
import { MonopolyModal } from './ui/MonopolyModal'
import { BoardFailed, SceneBoundary } from './ui/SceneBoundary'
import { describeInviteError, joinCatanMatch, launchJoinCode, reconnectCatan } from './net/catan'
import './ui/hud.css'

export function App() {
  const status = useCatanStore((s) => s.status)
  const view = useCatanStore((s) => s.view)
  const buildOpen = useCatanStore((s) => s.buildOpen)

  useEffect(() => {
    const code = launchJoinCode(window.location.search)
    if (code) {
      // a refused code lands back in the Lobby ('error' renders it) with the
      // reason the Worker gave — full, already started, dead link, or offline
      joinCatanMatch(code).catch((e: unknown) => {
        useCatanStore.getState().setToast(describeInviteError(e))
        useCatanStore.getState().setStatus('error')
      })
      // strip the param so a reload after the match doesn't rejoin a dead room
      window.history.replaceState(null, '', window.location.pathname)
    } else {
      void reconnectCatan()
    }
  }, [])

  // once a snapshot has arrived, 'reconnecting' and 'ended' keep the board up
  const inMatch = view !== null && (status === 'playing' || status === 'reconnecting' || status === 'ended')
  if (!inMatch)
    return (
      <>
        <LobbyBackdrop />
        {status === 'waiting' ? <WaitingRoom /> : status === 'reconnecting' ? <Returning /> : <Lobby />}
      </>
    )

  return (
    <div className="match">
      <SceneBoundary fallback={<BoardFailed />}>
        <CatanScene view={view} />
      </SceneBoundary>
      <CatanHud />
      <div className={buildOpen ? 'left-dock open' : 'left-dock'}>
        <DevCardStrip />
        <BuildBar />
      </div>
      <TradePanel />
      <IncomingOffer />
      <YearOfPlentyModal />
      <MonopolyModal />
      <DiscardModal />
      <StealChooser />
    </div>
  )
}
