import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { geoBounds, geoContains, geoMercator, geoPath } from 'd3-geo'
import type { AreaFeature } from '../data/geo'

/*
 * The drilling map, drawn in the cobe style: areas are stippled with a grid of dots (shaded
 * by the measure on screen) over a pale base, with blue pins and dark mono labels. A canvas
 * draws the dots; invisible SVG shapes on top carry hover, focus and click, so every area
 * stays a real keyboard-reachable button at any depth.
 */
const W = 800
const H = 620
const PAD = 22
const SPACING = 7.2

export interface MapPin {
  id: string
  name: string
  sub?: string
  /** place by longitude/latitude... */
  ll?: [number, number]
  /** ...or at a repeatable spot inside one of the shapes */
  inside?: string
  /** an onboarded school: darker, always labelled */
  onboarded?: boolean
}

interface Props {
  shapes: AreaFeature[]
  /** what the view zooms to: all shapes, or some of them */
  focusIds?: string[]
  /** a CSS colour, or a var(--token) */
  fill: (id: string) => string
  /** drawn quietly, as context */
  quiet?: (id: string) => boolean
  activeId?: string | null
  label: (id: string) => string
  tip: (id: string) => ReactNode
  onPick: (id: string) => void
  pins?: MapPin[]
  activePin?: string | null
  onPin?: (id: string) => void
  dark: boolean
}

function hash(str: string) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function pointInside(feature: AreaFeature, seed: string): [number, number] {
  const [[w, s], [e, n]] = geoBounds(feature)
  let a = hash(seed)
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  for (let i = 0; i < 400; i++) {
    const p: [number, number] = [w + (e - w) * next(), s + (n - s) * next()]
    if (geoContains(feature, p)) return p
  }
  return [(w + e) / 2, (s + n) / 2]
}

function resolve(color: string, cs: CSSStyleDeclaration) {
  return color.startsWith('var(') ? cs.getPropertyValue(color.slice(4, -1).trim()).trim() || '#888' : color
}

export function DotMap({ shapes, focusIds, fill, quiet, activeId, label, tip, onPick, pins, activePin, onPin, dark }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null)

  // geometry: projection, SVG paths, and the stipple grid, rebuilt only when the shapes change
  const geo = useMemo(() => {
    const focus = focusIds?.length ? shapes.filter((s) => focusIds.includes(s.properties.id)) : shapes
    const projection = geoMercator().fitExtent(
      [
        [PAD, PAD],
        [W - PAD, H - PAD],
      ],
      { type: 'FeatureCollection', features: focus.length ? focus : shapes },
    )
    const path = geoPath(projection)
    const probe = document.createElement('canvas').getContext('2d')!
    const paths = shapes.map((s) => ({ id: s.properties.id, d: path(s) ?? '' }))
    const dots: { x: number; y: number; id: string }[] = []
    shapes.forEach((s, i) => {
      const d = paths[i].d
      if (!d) return
      const p2d = new Path2D(d)
      const [[x0, y0], [x1, y1]] = path.bounds(s)
      const dy = SPACING * 0.866
      let row = 0
      for (let y = Math.max(0, y0); y <= Math.min(H, y1); y += dy, row++) {
        for (let x = x0 + (row % 2 ? SPACING / 2 : 0); x <= x1; x += SPACING) {
          if (x >= 0 && x <= W && probe.isPointInPath(p2d, x, y)) dots.push({ x, y, id: s.properties.id })
        }
      }
    })
    return { projection, paths, dots }
  }, [shapes, focusIds])

  // paint the dots; repaint on hover, selection, colour or theme changes
  useEffect(() => {
    const el = canvas.current
    const wrap = box.current
    if (!el || !wrap) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const k = wrap.clientWidth / W
    el.width = Math.round(W * k * dpr)
    el.height = Math.round(H * k * dpr)
    const ctx = el.getContext('2d')!
    ctx.setTransform(k * dpr, 0, 0, k * dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    const cs = getComputedStyle(document.documentElement)
    const colours = new Map<string, string>()
    for (const d of geo.dots) if (!colours.has(d.id)) colours.set(d.id, resolve(fill(d.id), cs))
    for (const d of geo.dots) {
      const hot = d.id === hover?.id || d.id === activeId
      ctx.globalAlpha = quiet?.(d.id) ? 0.4 : 1
      ctx.fillStyle = colours.get(d.id)!
      ctx.beginPath()
      ctx.arc(d.x, d.y, hot ? 3.05 : 2.2, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }, [geo, fill, quiet, hover?.id, activeId, dark])

  const placed = useMemo(() => {
    return (pins ?? []).flatMap((p) => {
      let ll = p.ll
      if (!ll && p.inside) {
        const s = shapes.find((x) => x.properties.id === p.inside)
        if (s) ll = pointInside(s, p.id)
      }
      const xy = ll ? geo.projection(ll) : null
      return xy ? [{ ...p, x: xy[0], y: xy[1] }] : []
    })
  }, [pins, shapes, geo])

  // keep always-on labels from overlapping: try above, then below, else show only on hover
  const labelled = useMemo(() => {
    const out: ((typeof placed)[number] & { side: 'up' | 'down' | 'none' })[] = []
    for (const p of placed) {
      let side: 'up' | 'down' | 'none' = 'up'
      if (p.onboarded) {
        const clash = (sd: 'up' | 'down') => out.some((o) => o.onboarded && o.side === sd && Math.abs(o.x - p.x) < 130 && Math.abs(o.y - p.y) < 38)
        if (clash('up')) side = clash('down') ? 'none' : 'down'
      }
      out.push({ ...p, side })
    }
    return out
  }, [placed])

  const key = (id: string) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onPick(id)
    }
  }

  return (
    <div className="dotmap" ref={box} onMouseLeave={() => setHover(null)} style={{ aspectRatio: `${W} / ${H}` }}>
      <canvas ref={canvas} aria-hidden />
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Map of areas. Each area can be opened to see its figures.">
        {geo.paths.map((p) => (
          <path
            key={p.id}
            d={p.d}
            className={`geo-hit ${activeId === p.id ? 'active' : ''}`}
            role="button"
            tabIndex={0}
            aria-label={label(p.id)}
            onClick={() => onPick(p.id)}
            onKeyDown={key(p.id)}
            onMouseMove={(e) => {
              const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
              setHover({ id: p.id, x: e.clientX - r.left, y: e.clientY - r.top })
            }}
          />
        ))}
      </svg>
      {labelled.map((p) => (
        <button
          key={p.id}
          className={`pin ${p.onboarded ? 'onboarded' : ''} ${p.side} ${activePin === p.id ? 'active' : ''}`}
          style={{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%` } as CSSProperties}
          onClick={() => onPin?.(p.id)}
          aria-label={`${p.name}${p.sub ? `: ${p.sub}` : ''}`}
        >
          <span className="pin-tag">
            {p.name}
            {p.sub && <small>{p.sub}</small>}
          </span>
        </button>
      ))}
      {hover && (
        <div className="kmap-tip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          {tip(hover.id)}
        </div>
      )}
    </div>
  )
}
