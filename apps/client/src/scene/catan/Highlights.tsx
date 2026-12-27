import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { CatanClientState } from '@meridian/rules'
import { prefersReducedMotion } from '../../ui/motion'
import { boardTargets } from './boardTargets'
import { useCatanStore } from './catanStore'

const Y_LIFT = 0.03 // sits above TILE_TOP so it never z-fights the board
const GOLD = '#ffd766'

// One geometry per marker shape for the whole layer (up to ~100 markers on a
// radius-3 board during setup).
const RING = new THREE.RingGeometry(0.13, 0.19, 28)
const RING_FILL = new THREE.CircleGeometry(0.13, 28)
const HEX_RING = new THREE.RingGeometry(0.5, 0.58, 40)
const BAR = new THREE.BoxGeometry(0.5, 0.05, 0.13)
const FLAT: [number, number, number] = [-Math.PI / 2, 0, 0]

function material(opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
}

/**
 * Gold marks on every spot a click would accept. All of them breathe off one
 * shared material, so a board full of markers costs one write per frame. The
 * spot picked with the keyboard is drawn larger and solid.
 */
export function Highlights({ view }: { view: CatanClientState }) {
  const seat = useCatanStore((s) => s.seat)
  const mode = useCatanStore((s) => s.mode)
  const cursor = useCatanStore((s) => s.cursor)
  const targets = useMemo(() => (seat === null ? [] : boardTargets(view, seat, mode)), [view, seat, mode])
  const mats = useMemo(() => ({ line: material(0.95), fill: material(0.25), picked: material(1) }), [])
  const still = useMemo(prefersReducedMotion, [])
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats])
  useFrame(({ clock }) => {
    if (still || targets.length === 0) return
    mats.line.opacity = 0.8 + 0.2 * Math.sin(clock.elapsedTime * 3.2)
  })

  return (
    <group>
      {targets.map((t) => {
        const picked = t.id === cursor
        const position: [number, number, number] = [t.pos[0], t.pos[1] + Y_LIFT, t.pos[2]]
        const mat = picked ? mats.picked : mats.line
        if (t.kind === 'edge')
          return <mesh key={t.id} geometry={BAR} material={mat} position={position} rotation={[0, t.angle, 0]} scale={picked ? [1.15, 3, 2] : 1} />
        if (t.kind === 'hex')
          return <mesh key={t.id} geometry={HEX_RING} material={mat} position={position} rotation={FLAT} scale={picked ? 1.3 : 1} />
        return (
          <group key={t.id} position={position} scale={picked ? 1.8 : 1}>
            <mesh geometry={RING} material={mat} rotation={FLAT} />
            <mesh geometry={RING_FILL} material={picked ? mats.picked : mats.fill} rotation={FLAT} />
          </group>
        )
      })}
    </group>
  )
}
