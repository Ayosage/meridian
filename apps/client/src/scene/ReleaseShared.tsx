import { useLayoutEffect, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { BufferGeometry, Material, Object3D, Texture } from 'three'

interface Disposable {
  dispose(): void
}

/** Every geometry, material and texture under `root`. */
export function collectShared(root: Object3D, into: Set<Disposable>): Set<Disposable> {
  root.traverse((o) => {
    const mesh = o as Object3D & { geometry?: BufferGeometry; material?: Material | Material[] }
    if (mesh.geometry) into.add(mesh.geometry)
    if (!mesh.material) return
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      into.add(m)
      for (const v of Object.values(m)) if ((v as Texture | null)?.isTexture) into.add(v as Texture)
    }
  })
  return into
}

/**
 * The effect passes draw with full-screen shapes that their libraries share
 * between every composer. They hang off the passes, not off the scene.
 */
export function collectPasses(node: unknown, into: Set<Disposable>, depth = 0): void {
  if (node === null || typeof node !== 'object' || depth > 4) return
  const n = node as { isBufferGeometry?: boolean; isObject3D?: boolean; isTexture?: boolean; isMaterial?: boolean }
  if (n.isBufferGeometry) return void into.add(node as BufferGeometry)
  if (n.isObject3D) return void collectShared(node as Object3D, into)
  if (n.isTexture || n.isMaterial || ArrayBuffer.isView(node)) return
  for (const v of Array.isArray(node) ? node : Object.values(node)) collectPasses(v, into, depth + 1)
}

/** Often enough to see a marker or a piece that comes and goes. */
const EVERY = 30

/**
 * Loaded models and module-level shapes outlive a canvas, and three leaves one
 * dispose listener on each of them per renderer that drew them. The listener
 * holds the renderer, so without this every finished match stayed in memory.
 * Disposing drops the listeners; the next canvas to draw one uploads it again.
 *
 * Put it FIRST in the Canvas: its cleanup has to run before its siblings leave.
 */
export function ReleaseShared({ composer }: { composer?: RefObject<{ passes: unknown[] } | null> }) {
  const scene = useThree((s) => s.scene)
  useLayoutEffect(() => {
    const seen = new Set<Disposable>()
    const passes = new Set<unknown>()
    scene.userData['passes'] = passes
    scene.userData['drawn'] = seen
    return () => {
      collectShared(scene, seen)
      for (const pass of passes) collectPasses({ ...(pass as object), renderer: null }, seen)
      for (const d of seen) d.dispose()
      seen.clear()
    }
  }, [scene])
  useFrame(({ gl }) => {
    const seen = scene.userData['drawn'] as Set<Disposable> | undefined
    if (!seen || gl.info.render.frame % EVERY !== 0) return
    collectShared(scene, seen)
    const passes = scene.userData['passes'] as Set<unknown>
    composer?.current?.passes.forEach((p) => passes.add(p))
  })
  return null
}
