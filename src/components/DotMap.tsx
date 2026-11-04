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
  /** an onboarded school: darker, labelled first */
  onboarded?: boolean
  /** 'area' pins open a place (a county); 'school' pins open a school */
  kind?: 'area' | 'school'
  /** who wins a label when labels would collide; higher first */
  priority?: number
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
  /** px square kept free of labels in the top-right corner (for the globe) */
  reserve?: number
  /** changes whenever the view changes; drives the zoom */
  viewKey?: string
  /** how deep the view is (country 0 … ward 3): deeper zooms in, shallower zooms out */
  depth?: number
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

export function DotMap({ shapes, focusIds, fill, quiet, activeId, label, tip, onPick, pins, activePin, onPin, dark, reserve = 0, viewKey, depth = 0 }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null)
  const [width, setWidth] = useState(0)
  // zoom from the spot that was just clicked: in when going deeper, out when going back up
  const origin = useRef({ x: 50, y: 50 })
  const lastDepth = useRef(depth)
  const [motion, setMotion] = useState<{ dir: 'in' | 'out'; x: number; y: number; k: string } | null>(null)
  useEffect(() => {
    if (viewKey === undefined) return
    const dir = depth >= lastDepth.current ? 'in' : 'out'
    lastDepth.current = depth
    setMotion({ dir, ...origin.current, k: viewKey })
  }, [viewKey, depth])
  const remember = (el: Element) => {
    const wrap = box.current
    if (!wrap) return
    const a = el.getBoundingClientRect()
    const b = wrap.getBoundingClientRect()
    origin.current = { x: ((a.left + a.width / 2 - b.left) / b.width) * 100, y: ((a.top + a.height / 2 - b.top) / b.height) * 100 }
  }

  useEffect(() => {
    const wrap = box.current
    if (!wrap) return
    setWidth(wrap.clientWidth)
    const ro = new ResizeObserver(() => setWidth(wrap.clientWidth))
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [])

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
  }, [geo, fill, quiet, hover?.id, activeId, dark, width, motion?.k])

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

  // Labels go where they fit: above, below, beside, or (when the place is too crowded) only on hover.
  // Pins are placed highest priority first, and a label never covers another pin or label.
  const labelled = useMemo(() => {
    const k = (width || W) / W // screen px per map unit
    type Rect = { x0: number; y0: number; x1: number; y1: number }
    const hit = (a: Rect, b: Rect) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0
    const dots: Rect[] = placed.map((p) => ({ x0: p.x - 8 / k, y0: p.y - 8 / k, x1: p.x + 8 / k, y1: p.y + 8 / k }))
    const taken: Rect[] = reserve ? [{ x0: W - reserve / k, y0: 0, x1: W, y1: reserve / k }] : []
    const sides = new Map<string, 'up' | 'down' | 'left' | 'right' | 'none'>()
    const order = placed.map((p, i) => ({ p, i })).sort((a, b) => Number(!!b.p.onboarded) - Number(!!a.p.onboarded) || (b.p.priority ?? 0) - (a.p.priority ?? 0))
    for (const { p, i } of order) {
      const small = p.kind === 'school'
      const w = (p.name.length * (small ? 5.9 : 6.5) + 14) / k
      const h = 19 / k
      const g = 14 / k
      const cand: Record<string, Rect> = {
        up: { x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y - g - h, y1: p.y - g },
        down: { x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y + g, y1: p.y + g + h },
        right: { x0: p.x + g, x1: p.x + g + w, y0: p.y - h / 2, y1: p.y + h / 2 },
        left: { x0: p.x - g - w, x1: p.x - g, y0: p.y - h / 2, y1: p.y + h / 2 },
      }
      let side: 'up' | 'down' | 'left' | 'right' | 'none' = 'none'
      for (const sd of ['up', 'down', 'right', 'left'] as const) {
        const r = cand[sd]
        if (r.x0 < 0 || r.x1 > W || r.y0 < 0 || r.y1 > H) continue
        if (taken.some((t) => hit(t, r)) || dots.some((d, j) => j !== i && hit(d, r))) continue
        side = sd
        taken.push(r)
        break
      }
      sides.set(p.id, side)
    }
    return placed.map((p) => ({ ...p, side: sides.get(p.id) ?? 'none' }))
  }, [placed, width, reserve])

  const key = (id: string) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      remember(e.currentTarget)
      onPick(id)
    }
  }

  return (
    <div className="dotmap" ref={box} onMouseLeave={() => setHover(null)} style={{ aspectRatio: `${W} / ${H}` }}>
      <div key={motion?.k ?? 'still'} className={`dotmap-layer ${motion ? `zoom-${motion.dir}` : ''}`} style={motion ? ({ '--ox': `${motion.x}%`, '--oy': `${motion.y}%` } as CSSProperties) : undefined}>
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
            onClick={(e) => (remember(e.currentTarget), onPick(p.id))}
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
          className={`pin ${p.kind ?? 'school'} ${p.onboarded ? 'onboarded' : ''} ${p.side} ${activePin === p.id ? 'active' : ''}`}
          style={{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%` } as CSSProperties}
          onClick={(e) => (remember(e.currentTarget), onPin?.(p.id))}
          aria-label={`${p.name}${p.sub ? `: ${p.sub}` : ''}`}
        >
          <span className="pin-tag">
            {p.name}
            {p.sub && <small>{p.sub}</small>}
          </span>
        </button>
      ))}
      </div>
      {hover && (
        <div className="kmap-tip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          {tip(hover.id)}
        </div>
      )}
    </div>
  )
}
