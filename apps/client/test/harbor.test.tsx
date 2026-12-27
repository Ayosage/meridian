// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createCatanGame, createRng, redactCatanState } from '@meridian/rules'
import { useCatanStore } from '../src/scene/catan/catanStore'
import { boardLabels, boardTargets, describeTarget } from '../src/scene/catan/boardTargets'
import { playerCards, playerStats, seatLabel, turnMessage } from '../src/scene/catan/hudLogic'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const net = vi.hoisted(() => ({ sendCatanIntent: vi.fn(), leaveCatanMatch: vi.fn() }))
vi.mock('../src/net/catan', () => net)
import { BoardKeys } from '../src/ui/BoardKeys'
import { ActionLogView } from '../src/ui/ActionLog'
import { CatanHud } from '../src/ui/CatanHud'
import { SceneBoundary } from '../src/ui/SceneBoundary'
vi.mock('../src/ui/DiceCanvas', () => ({ DiceCanvas: () => { throw new Error('no WebGL') } }))
import { Dialog } from '../src/ui/Dialog'

const view = () => redactCatanState(createCatanGame({ playerCount: 4 }, createRng(1)), 0)
const name = (s: number) => `P${s}`
const key = (el: Element, k: string) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })))

afterEach(() => { useCatanStore.getState().reset(); document.body.innerHTML = ''; net.sendCatanIntent.mockReset() })

describe('playing without a mouse', () => {
  it('arrow keys walk the legal spots and Enter places on the one shown', () => {
    useCatanStore.getState().ingestSnapshot({ seq: 0, view: view() })
    const host = document.body.appendChild(document.createElement('div'))
    act(() => createRoot(host).render(<BoardKeys />))
    const b = host.querySelector<HTMLButtonElement>('#board-keys')!
    const targets = boardTargets(useCatanStore.getState().view!, 0, useCatanStore.getState().mode)
    expect(b.textContent).toContain(`Spot 1 of ${targets.length}`)
    act(() => b.focus())
    key(b, 'ArrowRight')
    expect(useCatanStore.getState().cursor).toBe(targets[1]!.id)
    act(() => b.click())
    expect(net.sendCatanIntent).toHaveBeenCalledWith({ type: 'placeSetupSettlement', vertex: targets[1]!.id })
  })
  it('tells two spots that touch the same tiles apart', () => {
    const v = view()
    const labels = boardLabels(v, boardTargets(v, 0, { kind: 'placeSettlement' }), name)
    expect(new Set(labels).size).toBe(labels.length)
  })
  it('hears its own roll and what it brought', () => {
    const host = document.body.appendChild(document.createElement('div'))
    act(() => createRoot(host).render(<ActionLogView seat={0} eventLog={[{ id: 1, event: { kind: 'roll', player: 0, dice: [3, 5], total: 8, gains: { 0: { wheat: 2 } } } as never }]} />))
    expect(host.querySelector('[role="status"]')?.textContent).toBe('You rolled 8, You +2 wheat')
  })
  it('says what every spot touches', () => {
    const v = view()
    for (const t of boardTargets(v, 0, { kind: 'placeSettlement' })) expect(describeTarget(v, t, name)).toMatch(/\d|desert/)
    expect(boardTargets(v, 0, { kind: 'robber' })).toHaveLength(18)
  })
})

describe('Dialog', () => {
  it('takes focus, keeps Tab inside, closes on Escape and gives focus back', () => {
    const opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    const close = vi.fn()
    act(() => root.render(<Dialog title="T" onClose={close}><button>a</button><button>b</button></Dialog>))
    const panel = host.querySelector('[role="dialog"]')!
    expect(document.activeElement).toBe(panel)
    const [a, b] = [...host.querySelectorAll('button')]
    b!.focus()
    key(b!, 'Tab')
    expect(document.activeElement).toBe(a)
    key(a!, 'Escape')
    expect(close).toHaveBeenCalledOnce()
    // a stepper that reaches its limit is disabled, and the browser drops focus to the page
    a!.blur()
    expect(document.activeElement).toBe(document.body)
    key(document.body, 'Tab')
    expect(document.activeElement).toBe(a)
    act(() => root.unmount())
    expect(document.activeElement).toBe(opener)
  })
})

describe('when the board cannot be drawn', () => {
  it('a roll still shows its total, and the rest of the screen stays', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const v = view()
    useCatanStore.getState().ingestSnapshot({ seq: 0, view: { ...v, turn: { ...v.turn, dice: [3, 5] } } })
    const host = document.body.appendChild(document.createElement('div'))
    act(() => createRoot(host).render(<CatanHud />))
    expect(host.querySelector('[data-testid="dice-total"]')?.textContent).toBe('8')
    expect(host.querySelector('[data-testid="turn-banner"]')).not.toBeNull()
    quiet.mockRestore()
  })
  it('shows the fallback in its place', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const host = document.body.appendChild(document.createElement('div'))
    const Broken = (): never => { throw new Error('no WebGL') }
    act(() => createRoot(host).render(<SceneBoundary fallback={<p>reload</p>}><Broken /></SceneBoundary>))
    expect(host.textContent).toBe('reload')
    quiet.mockRestore()
  })
})

describe('leaving', () => {
  it('takes two presses, and a double click is only one', () => {
    useCatanStore.getState().ingestSnapshot({ seq: 0, view: view() })
    const host = document.body.appendChild(document.createElement('div'))
    act(() => createRoot(host).render(<CatanHud />))
    const click = (detail: number) => act(() => void host.querySelector('[data-testid="leave-match"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail })))
    click(1)
    click(2)
    expect(net.leaveCatanMatch).not.toHaveBeenCalled()
    click(1)
    expect(net.leaveCatanMatch).toHaveBeenCalledOnce()
  })
})

describe('the turn passing', () => {
  const at = (current: number, phase = 'main') => { const v = view(); return { ...v, turn: { ...v.turn, setup: undefined, phase, current } } as never }
  it('closes the trade panel, but leaves the build sheet someone opened to read their cards', () => {
    const s = useCatanStore.getState()
    s.ingestSnapshot({ seq: 0, view: at(0) })
    s.toggleTrade()
    expect(useCatanStore.getState().tradeOpen).toBe(true)
    s.ingestSnapshot({ seq: 1, view: at(1) })
    expect(useCatanStore.getState().tradeOpen).toBe(false)
    s.toggleBuildSheet()
    s.ingestSnapshot({ seq: 2, view: at(1) })
    expect(useCatanStore.getState().buildOpen).toBe(true)
  })
  it('the steal question can go back to the tile choice', () => {
    useCatanStore.setState({ mode: { kind: 'steal', hex: { q: 0, r: 0 }, victims: [1, 2] } })
    useCatanStore.getState().cancelSteal()
    expect(useCatanStore.getState().mode).toEqual({ kind: 'robber' })
  })
})

describe('the signs', () => {
  it('leaves zeroes out of a player line', () => {
    const v = view()
    const [me] = playerCards(v, 0, [])
    expect(playerStats(me!, v)).toBe('0 cards')
    expect(playerStats({ ...me!, resourceCount: 1, knightsPlayed: 2 }, { ...v, awards: { longestRoad: 0, largestArmy: null } })).toBe('1 card, 2 knights, longest road')
  })
  it('shortens a very long name, so the rest of the line still shows', () => {
    expect(seatLabel(['x'.repeat(100)], 0)).toBe('x'.repeat(23) + '…')
    expect(seatLabel(['🐙'.repeat(24)], 0)).toBe('🐙'.repeat(24))
  })
  it('says what the table is waiting for', () => {
    const v = view()
    expect(turnMessage(v, 0, { kind: 'idle' }, name)).toBe('Your turn. Place a settlement')
    expect(turnMessage(v, 1, { kind: 'idle' }, name)).toBe("P0's turn")
    const seven = { ...v, turn: { ...v.turn, phase: 'discard' as const, pendingDiscards: { 2: 4 } } }
    expect(turnMessage(seven, 0, { kind: 'idle' }, name)).toBe('Waiting for P2 to discard')
  })
})
