/*
 * One-off build step: turns the geoBoundaries Kenya files (counties ADM1, constituencies
 * ADM2, wards ADM3) into the small files the map loads.
 *
 *   node tools/build-geo.mjs <dir containing KEN-ADM1.geojson, KEN-ADM2.geojson, KEN-ADM3.geojson>
 *
 * geoBoundaries has no parent links, so each constituency is assigned to the county that
 * contains its centroid, and each ward to the constituency that contains its centroid
 * (falling back to the nearest one). Coordinates are rounded to 3 decimals (~100 m).
 * Output: src/assets/geo/counties.json, hierarchy.json and county/<slug>.json
 *
 * Sources (all via geoBoundaries gbOpen, 2020):
 *   counties       RCMRD GeoPortal, Africa GeoPortal      Public Domain
 *   constituencies IEBC, OCHA ROSEA                       CC BY 3.0 IGO
 *   wards          Benedict Aboki Omare, George Omare     CC BY 4.0
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { geoArea } from 'd3-geo'

const dir = process.argv[2]
if (!dir) throw new Error('usage: node tools/build-geo.mjs <dir with KEN-ADM1/2/3.geojson>')
const out = path.resolve(import.meta.dirname, '../src/assets/geo')
mkdirSync(path.join(out, 'county'), { recursive: true })

const load = (l) => JSON.parse(readFileSync(path.join(dir, `KEN-${l}.geojson`), 'utf8')).features

const r3 = (n) => Math.round(n * 1000) / 1000
function roundRing(ring) {
  const o = []
  for (const [x, y] of ring) {
    const p = [r3(x), r3(y)]
    const last = o[o.length - 1]
    if (!last || last[0] !== p[0] || last[1] !== p[1]) o.push(p)
  }
  return o.length >= 4 ? o : null
}
function roundGeom(g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
  const kept = polys.map((poly) => poly.map(roundRing).filter(Boolean)).filter((p) => p.length)
  return kept.length === 1 ? { type: 'Polygon', coordinates: kept[0] } : { type: 'MultiPolygon', coordinates: kept }
}
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

// ---- planar helpers (lon/lat is treated as a flat plane: fine at Kenya's scale) ----
const polysOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
const signedArea = (ring) => {
  let a = 0
  for (let i = 0, n = ring.length - 1; i < n; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
  return a / 2
}
/** d3-geo wants exterior rings clockwise and holes counter-clockwise (opposite to RFC 7946). */
function rewindForD3(g) {
  const fix = (poly) =>
    poly.map((ring, i) => {
      const ccw = signedArea(ring) > 0
      return (i === 0 ? ccw : !ccw) ? [...ring].reverse() : ring
    })
  return g.type === 'Polygon' ? { ...g, coordinates: fix(g.coordinates) } : { ...g, coordinates: g.coordinates.map(fix) }
}
function bboxOf(g) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
  for (const poly of polysOf(g)) for (const [x, y] of poly[0]) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y) }
  return [w, s, e, n]
}
function inRing(ring, [x, y]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
const contains = (g, pt) => polysOf(g).some((poly) => inRing(poly[0], pt) && !poly.slice(1).some((h) => inRing(h, pt)))
/** a point guaranteed inside the shape: the middle of the widest span on a horizontal scanline */
function pointInside(g, bbox) {
  const [w, s, e, n] = bbox
  let best = null
  for (const frac of [0.5, 0.4, 0.6, 0.3, 0.7]) {
    const y = s + (n - s) * frac
    const xs = []
    for (const poly of polysOf(g)) {
      for (const ring of poly) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [xi, yi] = ring[i]
          const [xj, yj] = ring[j]
          if (yi > y !== yj > y) xs.push(((xj - xi) * (y - yi)) / (yj - yi) + xi)
        }
      }
    }
    xs.sort((a, b) => a - b)
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const span = xs[i + 1] - xs[i]
      if (!best || span > best.span) best = { span, pt: [(xs[i] + xs[i + 1]) / 2, y] }
    }
    if (best && best.span > 0) break
  }
  return best ? best.pt : [(w + e) / 2, (s + n) / 2]
}

function prep(features, prefix) {
  return features.map((f) => {
    const geometry = roundGeom(f.geometry)
    const bbox = bboxOf(geometry)
    const feature = { type: 'Feature', properties: { id: `${prefix}-${f.properties.shapeID}`, name: f.properties.shapeName }, geometry: rewindForD3(geometry) }
    return { feature, planar: geometry, bbox, centroid: pointInside(geometry, bbox) }
  })
}
const inBox = ([w, s, e, n], [x, y]) => x >= w && x <= e && y >= s && y <= n
const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2

/** the candidate containing the point, else the nearest centroid */
function parentOf(point, candidates) {
  const hit = candidates.find((c) => inBox(c.bbox, point) && contains(c.planar, point))
  if (hit) return { parent: hit, exact: true }
  let best = candidates[0]
  for (const c of candidates) if (dist2(point, c.centroid) < dist2(point, best.centroid)) best = c
  return { parent: best, exact: false }
}

const counties = prep(load('ADM1'), 'C')
const constituencies = prep(load('ADM2'), 'K')
const wards = prep(load('ADM3'), 'W')

let guessedK = 0
let guessedW = 0
for (const k of constituencies) {
  const r = parentOf(k.centroid, counties)
  k.county = r.parent
  if (!r.exact) guessedK++
}
for (const w of wards) {
  const r = parentOf(w.centroid, constituencies)
  w.constituency = r.parent
  if (!r.exact) guessedW++
}

// county list for the national view
const countyIdx = new Map(counties.map((c) => [c.feature.properties.id, c]))
const nCons = new Map()
const nWards = new Map()
for (const k of constituencies) nCons.set(k.county.feature.properties.id, (nCons.get(k.county.feature.properties.id) ?? 0) + 1)
for (const w of wards) {
  const cid = w.constituency.county.feature.properties.id
  nWards.set(cid, (nWards.get(cid) ?? 0) + 1)
}
const countyFC = {
  type: 'FeatureCollection',
  features: counties.map((c) => ({
    ...c.feature,
    properties: { ...c.feature.properties, slug: slug(c.feature.properties.name), constituencies: nCons.get(c.feature.properties.id) ?? 0, wards: nWards.get(c.feature.properties.id) ?? 0 },
  })),
}
writeFileSync(path.join(out, 'counties.json'), JSON.stringify(countyFC))

// one file per county: its constituencies and their wards
let totalBytes = 0
for (const c of counties) {
  const cid = c.feature.properties.id
  const ks = constituencies.filter((k) => k.county.feature.properties.id === cid)
  const kids = new Set(ks.map((k) => k.feature.properties.id))
  const ws = wards.filter((w) => kids.has(w.constituency.feature.properties.id))
  const body = JSON.stringify({
    county: { id: cid, name: c.feature.properties.name },
    constituencies: { type: 'FeatureCollection', features: ks.map((k) => ({ ...k.feature, properties: { ...k.feature.properties, county: cid } })) },
    wards: { type: 'FeatureCollection', features: ws.map((w) => ({ ...w.feature, properties: { ...w.feature.properties, constituency: w.constituency.feature.properties.id } })) },
  })
  totalBytes += body.length
  writeFileSync(path.join(out, 'county', `${slug(c.feature.properties.name)}.json`), body)
}

// compact index (ids, names, a point inside each shape as [lon, lat]) so figures can be rolled up without loading any geometry
const hierarchy = {
  counties: counties.map((c) => {
    const cid = c.feature.properties.id
    return {
      id: cid,
      name: c.feature.properties.name,
      slug: slug(c.feature.properties.name),
      ll: c.centroid.map(r3),
      constituencies: constituencies
        .filter((k) => k.county.feature.properties.id === cid)
        .map((k) => ({
          id: k.feature.properties.id,
          name: k.feature.properties.name,
          ll: k.centroid.map(r3),
          wards: wards.filter((w) => w.constituency.feature.properties.id === k.feature.properties.id).map((w) => ({ id: w.feature.properties.id, name: w.feature.properties.name, ll: w.centroid.map(r3) })),
        })),
    }
  }),
}
writeFileSync(path.join(out, 'hierarchy.json'), JSON.stringify(hierarchy))
console.log(`hierarchy.json ${(JSON.stringify(hierarchy).length / 1024).toFixed(0)} KB`)

const empty = counties.filter((c) => !nCons.get(c.feature.properties.id))
console.log(`counties ${counties.length}, constituencies ${constituencies.length} (${guessedK} placed by nearest centroid), wards ${wards.length} (${guessedW} placed by nearest centroid)`)
console.log(`counties.json ${(JSON.stringify(countyFC).length / 1024).toFixed(0)} KB; county files ${(totalBytes / 1024).toFixed(0)} KB total`)
if (empty.length) console.log('counties with no constituencies:', empty.map((c) => c.feature.properties.name).join(', '))

// sanity check: with correct winding no single shape covers more than a hemisphere
const bad = [...counties, ...constituencies, ...wards].filter((x) => geoArea(x.feature) > 2 * Math.PI)
console.log(bad.length ? `WARNING: ${bad.length} shapes have inverted winding` : 'winding ok (all shapes small on the sphere)')
void countyIdx
