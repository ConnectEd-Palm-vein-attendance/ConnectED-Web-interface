// Implements: FR-08
import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { School } from '../data/types'
import type { SchoolStatus } from '../data/network'

export interface Pin {
  school: School
  /** null while the school's figures are still being computed */
  status: SchoolStatus | null
  /** shown in the hover label, e.g. "94.1% attendance" */
  label: string
}

/** True when the page is showing its dark theme (explicit choice or the system setting). */
function useDark() {
  const read = () => {
    const t = document.documentElement.getAttribute('data-theme')
    return t ? t === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches
  }
  const [dark, setDark] = useState(read)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setDark(read())
    const obs = new MutationObserver(update)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    mq.addEventListener('change', update)
    return () => {
      obs.disconnect()
      mq.removeEventListener('change', update)
    }
  }, [])
  return dark
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * Leaflet map of the network's schools. One pin per school, coloured and shaped by status;
 * clicking (or Enter on a focused pin) selects it. `fitIds` frames the map on those schools
 * whenever the list changes.
 */
export function SchoolMap({
  pins,
  selectedId,
  onSelect,
  fitIds,
}: {
  pins: Pin[]
  selectedId: string
  onSelect: (schoolId: string) => void
  fitIds: string[]
}) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const select = useRef(onSelect)
  select.current = onSelect
  const dark = useDark()

  useEffect(() => {
    const m = L.map(el.current!, { scrollWheelZoom: false, zoomSnap: 0.5, minZoom: 2, worldCopyJump: true })
    m.attributionControl.setPrefix(false)
    // Wheel zoom only once someone has clicked into the map, so the page still scrolls.
    m.on('click', () => m.scrollWheelZoom.enable())
    m.on('mouseout', () => m.scrollWheelZoom.disable())
    // Standard OpenStreetMap tiles: no key needed, fine for a prototype's light use. A
    // production deployment should use a tile provider under contract (OSM tile policy).
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m)
    layer.current = L.layerGroup().addTo(m)
    map.current = m
    return () => {
      m.remove()
      map.current = null
    }
  }, [])

  useEffect(() => {
    const g = layer.current!
    g.clearLayers()
    // Draw the selected pin last so it sits on top of close neighbours.
    const ordered = [...pins].sort((a, b) => Number(a.school.school_id === selectedId) - Number(b.school.school_id === selectedId))
    for (const p of ordered) {
      const sel = p.school.school_id === selectedId
      const size = sel ? 26 : p.status === 'attention' ? 20 : 16
      const cls = ['map-pin', p.status ?? 'pending', sel && 'selected', p.school.pilot && 'pilot'].filter(Boolean).join(' ')
      const marker = L.marker([p.school.lat, p.school.lng], {
        icon: L.divIcon({ className: 'pin-icon', html: `<span class="${cls}"></span>`, iconSize: [size, size] }),
        title: `${p.school.name}: ${p.label}`,
        alt: p.school.name,
        riseOnHover: true,
        zIndexOffset: sel ? 1000 : 0,
      })
      marker.bindTooltip(`<b>${esc(p.school.name)}</b><br>${esc(p.school.town)} · ${esc(p.label)}`, { direction: 'top', offset: [0, -size / 2] })
      marker.on('click', () => select.current(p.school.school_id))
      g.addLayer(marker)
    }
  }, [pins, selectedId])

  // Frame the chosen set of schools.
  const fitKey = fitIds.join('|')
  useEffect(() => {
    const pts = pins.filter((p) => fitIds.includes(p.school.school_id)).map((p) => L.latLng(p.school.lat, p.school.lng))
    if (pts.length === 0) return
    if (pts.length === 1) map.current!.setView(pts[0], 9)
    else map.current!.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom: 9 })
    // only when the set changes, not on every figure update
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey])

  // Bring a school picked from the table into view.
  useEffect(() => {
    const m = map.current!
    const p = pins.find((x) => x.school.school_id === selectedId)
    if (p && !m.getBounds().pad(-0.1).contains([p.school.lat, p.school.lng])) m.panTo([p.school.lat, p.school.lng])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  // Leaflet owns the inner element's classes, so the theme class sits on a wrapper.
  return (
    <div className={dark ? 'map-frame dark' : 'map-frame'}>
      <div ref={el} className="school-map" role="region" aria-label="Map of member schools. Use the table below for a list." />
    </div>
  )
}
