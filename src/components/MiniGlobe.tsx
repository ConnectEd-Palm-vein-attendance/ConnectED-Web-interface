import { useEffect, useRef } from 'react'
import createGlobe from 'cobe'

/*
 * A small real cobe globe (https://cobe.vercel.app, MIT) that shows where the area being
 * viewed sits on Earth. It turns smoothly to each new area as you drill in. Decorative:
 * everything it says is also in the panel beside it.
 */
const RAD = Math.PI / 180
const SIZE = 150

export function MiniGlobe({ lon, lat, dark }: { lon: number; lat: number; dark: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const target = useRef({ lon, lat })
  target.current = { lon, lat }

  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let phi = -(target.current.lon + 90) * RAD
    let theta = target.current.lat * RAD
    let t = 0
    let shown = { ...target.current }
    const marker = (p: { lon: number; lat: number }) => [{ location: [p.lat, p.lon] as [number, number], size: 0.09 }]
    const globe = createGlobe(el, {
      devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      width: SIZE,
      height: SIZE,
      phi,
      theta,
      dark: dark ? 1 : 0,
      diffuse: dark ? 1.2 : 1.5,
      mapSamples: 16000,
      mapBrightness: dark ? 6 : 10,
      baseColor: dark ? [0.16, 0.2, 0.19] : [1, 1, 1],
      markerColor: [0.3, 0.45, 0.85],
      glowColor: dark ? [0.1, 0.14, 0.13] : [0.94, 0.93, 0.91],
      markers: marker(shown),
    })
    let raf = 0
    const frame = () => {
      const goal = target.current
      let dPhi = -(goal.lon + 90) * RAD - phi
      dPhi = Math.atan2(Math.sin(dPhi), Math.cos(dPhi)) // shortest way round
      phi += dPhi * 0.07
      theta += (goal.lat * RAD + 0.15 - theta) * 0.07
      if (!reduce) t += 0.01
      if (shown.lon !== goal.lon || shown.lat !== goal.lat) {
        shown = { ...goal }
        globe.update({ markers: marker(shown) })
      }
      globe.update({ phi: phi + (reduce ? 0 : Math.sin(t) * 0.05), theta })
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      globe.destroy()
    }
  }, [dark])

  return <canvas ref={canvas} width={SIZE} height={SIZE} style={{ width: SIZE, height: SIZE }} aria-hidden />
}
