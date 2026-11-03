import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson'

/*
 * Boundary geometry for the map, built by tools/build-geo.mjs from geoBoundaries (Kenya,
 * 2020). Counties load up front (about 300 KB); constituencies and wards load one county
 * at a time, only when someone drills into it.
 *
 * Boundaries: counties RCMRD GeoPortal (public domain); constituencies IEBC / OCHA ROSEA
 * (CC BY 3.0 IGO); wards Omare & Omare (CC BY 4.0). Via geoBoundaries (wmgeolab).
 */
export interface AreaProps {
  id: string
  name: string
}
export interface CountyProps extends AreaProps {
  slug: string
  constituencies: number
  wards: number
}
export type AreaFeature<P = AreaProps> = Feature<Polygon | MultiPolygon, P>

export interface CountyGeo {
  county: AreaProps
  constituencies: FeatureCollection<Polygon | MultiPolygon, AreaProps & { county: string }>
  wards: FeatureCollection<Polygon | MultiPolygon, AreaProps & { constituency: string }>
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Couldn't load map data (${res.status}).`)
  return (await res.json()) as T
}

export const loadCounties = () =>
  getJson<FeatureCollection<Polygon | MultiPolygon, CountyProps>>(new URL('../assets/geo/counties.json', import.meta.url).href)

export const loadCounty = (slug: string) => getJson<CountyGeo>(new URL(`../assets/geo/county/${slug}.json`, import.meta.url).href)
