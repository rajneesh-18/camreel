'use client'
import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import type { OrthographicCamera, PerspectiveCamera } from 'three'
import { createPanel, type Panel } from './panel.js'
import { useScrollState } from './reel.js'

/**
 * Development panel: lists the camera's shots, and lets you drag the camera
 * and copy the result as a shot. Place it inside `<Reel>`.
 */
export function ReelDebug(): null {
  const scroll = useScrollState()
  const camera = useThree((state) => state.camera) as PerspectiveCamera | OrthographicCamera
  const invalidate = useThree((state) => state.invalidate)
  const panel = useRef<Panel>(null)

  useLayoutEffect(() => {
    const created = createPanel(scroll, camera, invalidate)
    panel.current = created
    invalidate()
    return () => {
      created.dispose()
      panel.current = null
    }
  }, [scroll, camera, invalidate])

  useFrame(() => panel.current?.update())
  return null
}
