import { coordKey, TERRAIN_RESOURCE, topologyFor, type CatanBoard, type CatanClientState } from '@meridian/rules'
import { coordToWorld } from '../layout'
import { edgeWorld, TILE_TOP, vertexWorld } from './catanLayout'
import { legalEdgesForMode, legalVerticesForMode, type Mode } from './catanStore'

export interface BoardTarget {
  kind: 'vertex' | 'edge' | 'hex'
  id: string
  pos: readonly [number, number, number]
  /** Edges only: how far to turn a road-shaped marker. */
  angle: number
}

/** Every place the current mode accepts, in reading order (back to front, left to right). */
export function boardTargets(view: CatanClientState, seat: number, mode: Mode): BoardTarget[] {
  const out: BoardTarget[] = []
  const vw = vertexWorld(view.board.hexes)
  const ew = edgeWorld(view.board.hexes)
  for (const id of legalVerticesForMode(view, seat, mode)) {
    const pos = vw.get(id)
    if (pos) out.push({ kind: 'vertex', id, pos, angle: 0 })
  }
  for (const id of legalEdgesForMode(view, seat, mode)) {
    const e = ew.get(id)
    if (e) out.push({ kind: 'edge', id, pos: e.pos, angle: e.angle })
  }
  if (mode.kind === 'robber') {
    for (const hex of view.board.hexes) {
      const id = coordKey(hex.coord)
      if (id === view.board.robber) continue
      const [x, , z] = coordToWorld(hex.coord)
      out.push({ kind: 'hex', id, pos: [x, TILE_TOP, z], angle: 0 })
    }
  }
  return out.sort((a, b) => a.pos[2] - b.pos[2] || a.pos[0] - b.pos[0])
}

function hexName(hex: CatanBoard['hexes'][number]): string {
  return hex.token === null ? 'desert' : `${TERRAIN_RESOURCE[hex.terrain]} ${hex.token}`
}

/** What a target touches, in words: "wheat 8, ore 5 and the sea". */
export function describeTarget(view: CatanClientState, target: BoardTarget, nameOf: (seat: number) => string): string {
  const topo = topologyFor(view.board)
  if (target.kind === 'hex') {
    const hex = view.board.hexes.find((h) => coordKey(h.coord) === target.id)
    const owners = new Set((topo.hexVertices[target.id] ?? []).flatMap((v) => view.buildings[v]?.owner ?? []))
    const beside = [...owners].map(nameOf).join(', ')
    return `${hex ? hexName(hex) : 'tile'}${beside ? `, beside ${beside}` : ''}`
  }
  const ends = target.kind === 'vertex' ? [target.id] : [...(topo.edgeVertices[target.id] ?? [])]
  const full = target.kind === 'vertex' ? 3 : 2
  const touching = view.board.hexes.filter((h) => ends.every((v) => topo.hexVertices[coordKey(h.coord)]?.includes(v)))
  const names = touching.map(hexName)
  if (touching.length < full) names.push('the sea')
  const port = view.board.ports.find((p) => ends.some((v) => p.vertices.includes(v)))
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '')
  return `${list}${port ? `, ${port.kind === 'generic' ? '3 to 1 port' : `${port.kind} port`}` : ''}`
}

const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'] as const

/** One label per target. Spots that touch the same tiles also say which side they are on. */
export function boardLabels(view: CatanClientState, targets: readonly BoardTarget[], nameOf: (seat: number) => string): string[] {
  const plain = targets.map((t) => describeTarget(view, t, nameOf))
  const seen = new Map<string, number>()
  return plain.map((label, i) => {
    const same = targets.filter((_, j) => plain[j] === label)
    if (same.length === 1) return label
    const x = same.reduce((sum, t) => sum + t.pos[0], 0) / same.length
    const z = same.reduce((sum, t) => sum + t.pos[2], 0) / same.length
    const p = targets[i]!.pos
    const side = COMPASS[(Math.round(Math.atan2(p[2] - z, p[0] - x) / (Math.PI / 4)) + 8) % 8]
    const full = `${label}, ${side} side`
    const n = (seen.get(full) ?? 0) + 1
    seen.set(full, n)
    return n > 1 ? `${full}, number ${n}` : full
  })
}
