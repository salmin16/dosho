import { resolveRegionMetadata } from '../data/tanzaniaRegionsGeoJson'

export const TANZANIA_COORD_BOUNDS = {
  minLat: -12.0,
  maxLat: -0.9,
  minLng: 29.2,
  maxLng: 40.6,
} as const

export type CoordinatePrecision = 'exact_gps' | 'district_level'

export interface ParsedTanzaniaCoordinates {
  ok: true
  lat: number
  lng: number
}

export interface InvalidTanzaniaCoordinates {
  ok: false
  error: string
}

export function isWithinTanzaniaBounds(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= TANZANIA_COORD_BOUNDS.minLat &&
    lat <= TANZANIA_COORD_BOUNDS.maxLat &&
    lng >= TANZANIA_COORD_BOUNDS.minLng &&
    lng <= TANZANIA_COORD_BOUNDS.maxLng
  )
}

/**
 * Validates optional user-entered "lat, lng" coordinates against Tanzania geographic bounds
 * (`lat: -12.0 to -0.9`, `lng: 29.2 to 40.6`) and catches swapped longitude/latitude early.
 */
export function parseAndValidateTanzaniaCoordinates(
  raw?: string | null,
): ParsedTanzaniaCoordinates | InvalidTanzaniaCoordinates {
  const trimmed = (raw || '').trim()
  if (!trimmed) {
    return { ok: false, error: 'Coordinates are empty.' }
  }

  const parts = trimmed
    .split(/[,\s;]+/)
    .map((s) => s.trim())
    .filter(Boolean)

  if (parts.length !== 2) {
    return {
      ok: false,
      error:
        'Enter coordinates as "latitude, longitude" (e.g. -2.8712, 32.2294).',
    }
  }

  const first = Number(parts[0])
  const second = Number(parts[1])

  if (!Number.isFinite(first) || !Number.isFinite(second)) {
    return {
      ok: false,
      error:
        'Coordinates must be valid decimal numbers (e.g. -2.8712, 32.2294).',
    }
  }

  // Catch swapped lng/lat (e.g., 32.2294, -2.8712)
  if (!isWithinTanzaniaBounds(first, second) && isWithinTanzaniaBounds(second, first)) {
    return {
      ok: false,
      error: `Coordinates appear swapped (longitude before latitude). Try "${second.toFixed(4)}, ${first.toFixed(4)}" instead.`,
    }
  }

  if (!isWithinTanzaniaBounds(first, second)) {
    return {
      ok: false,
      error: `Coordinates must fall within Tanzania bounds (Latitude ${TANZANIA_COORD_BOUNDS.minLat} to ${TANZANIA_COORD_BOUNDS.maxLat}, Longitude ${TANZANIA_COORD_BOUNDS.minLng} to ${TANZANIA_COORD_BOUNDS.maxLng}).`,
    }
  }

  return { ok: true, lat: first, lng: second }
}

/**
 * Normalized district key stripping administrative council suffixes (DC/MC/TC/CC/City)
 * so fixture names like "Kahama" or "Mpanda" match "Kahama MC" / "Mpanda MC".
 */
export function normalizeDistrictKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\b(dc|mc|tc|cc|city|council|district)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function matchesDistrictFilter(
  itemDistrict: string | undefined | null,
  selectedDistrict: string | undefined | null,
): boolean {
  if (!selectedDistrict) return true
  if (!itemDistrict) return false
  const a = normalizeDistrictKey(itemDistrict)
  const b = normalizeDistrictKey(selectedDistrict)
  if (!a || !b) return false
  return a === b || a.includes(b) || b.includes(a)
}

/**
 * Representative District (Wilaya) coordinates across Tanzania's 31 regions.
 * Used as an accurate fallback when listings do not supply explicit GPS coordinates.
 */
export const TANZANIA_DISTRICT_COORDINATES: Record<string, [number, number]> = {
  // Arusha
  arusha: [-3.3869, 36.683],
  karatu: [-3.3375, 35.6725],
  longido: [-2.7333, 36.6972],
  meru: [-3.3667, 36.8667],
  monduli: [-3.2986, 36.4533],
  ngorongoro: [-3.2397, 35.4875],
  // Dar es Salaam
  ilala: [-6.8235, 39.2695],
  kigamboni: [-6.854, 39.354],
  kinondoni: [-6.7747, 39.2225],
  temeke: [-6.868, 39.261],
  ubungo: [-6.787, 39.188],
  // Dodoma
  bahi: [-5.9833, 35.3167],
  chamwino: [-6.105, 36.054],
  chemba: [-5.252, 35.893],
  dodoma: [-6.163, 35.7516],
  kondoa: [-4.9056, 35.7775],
  kongwa: [-6.1972, 36.4172],
  mpwapwa: [-6.3489, 36.4894],
  // Geita
  bukombe: [-3.468, 31.922],
  chato: [-2.637, 31.766],
  geita: [-2.8712, 32.2294],
  mbogwe: [-3.541, 32.025],
  "nyang'hwale": [-3.218, 32.642],
  'nyang hwale': [-3.218, 32.642],
  // Iringa
  iringa: [-7.77, 35.69],
  kilolo: [-7.855, 36.042],
  mafinga: [-8.25, 35.2833],
  mufindi: [-8.55, 35.3],
  // Kagera
  biharamulo: [-2.6319, 31.3089],
  bukoba: [-1.3317, 31.8122],
  karagwe: [-1.55, 31.1333],
  kyerwa: [-1.375, 30.822],
  missenyi: [-1.22, 31.42],
  muleba: [-1.8397, 31.6544],
  ngara: [-2.5122, 30.6558],
  // Katavi
  mlele: [-6.68, 31.27],
  mpanda: [-6.3438, 31.0695],
  mpimbwe: [-7.12, 31.44],
  nsimbo: [-6.18, 31.26],
  tanganyika: [-6.05, 30.52],
  // Kigoma
  buhigwe: [-4.442, 29.93],
  kakonko: [-3.281, 30.96],
  kasulu: [-4.5767, 30.1025],
  kibondo: [-3.5864, 30.7203],
  kigoma: [-4.8769, 29.6267],
  'kigoma ujiji': [-4.8769, 29.6267],
  uvinza: [-5.1036, 30.3911],
  // Kilimanjaro
  hai: [-3.255, 37.163],
  moshi: [-3.3349, 37.3404],
  mwanga: [-3.65, 37.57],
  rombo: [-3.165, 37.62],
  same: [-4.0667, 37.7333],
  siha: [-3.08, 37.05],
  // Lindi
  kilwa: [-8.926, 39.512],
  lindi: [-9.9971, 39.7165],
  liwale: [-9.7667, 37.9333],
  nachingwea: [-10.3725, 38.7625],
  ruangwa: [-10.0667, 38.9333],
  // Manyara
  babati: [-4.2167, 35.75],
  hanang: [-4.4333, 35.3833],
  kiteto: [-5.4167, 36.85],
  mbulu: [-3.85, 35.5333],
  simanjiro: [-3.9833, 36.75],
  // Mara
  bunda: [-2.05, 33.8667],
  butiama: [-1.7667, 33.9667],
  musoma: [-1.5, 33.8],
  rorya: [-1.25, 34.15],
  serengeti: [-1.8833, 34.6833],
  tarime: [-1.35, 34.3833],
  // Mbeya
  busokelo: [-9.27, 33.83],
  chunya: [-8.5333, 33.4167],
  kyela: [-9.5833, 33.85],
  mbarali: [-8.5167, 34.3333],
  mbeya: [-8.9, 33.45],
  rungwe: [-9.25, 33.6667],
  // Morogoro
  gairo: [-6.14, 36.87],
  ifakara: [-8.1333, 36.6833],
  kilombero: [-8.3167, 36.45],
  kilosa: [-6.8333, 36.9833],
  malinyi: [-8.9333, 36.1333],
  mlimba: [-8.7833, 35.8167],
  morogoro: [-6.8278, 37.6591],
  mvomero: [-6.25, 37.45],
  ulanga: [-8.6833, 36.7167],
  // Mtwara
  masasi: [-10.7167, 38.8],
  mtwara: [-10.2736, 40.1828],
  'mtwara mikindani': [-10.2736, 40.1828],
  nanyamba: [-10.65, 39.78],
  nanyumbu: [-10.95, 38.35],
  newala: [-10.95, 39.2833],
  tandahimba: [-10.75, 39.6333],
  // Mwanza
  buchosa: [-2.47, 32.42],
  ilemela: [-2.46, 32.92],
  kwimba: [-2.95, 33.35],
  magu: [-2.5833, 33.4333],
  misungwi: [-2.85, 33.0833],
  nyamagana: [-2.5164, 32.9175],
  sengerema: [-2.6419, 32.6203],
  ukerewe: [-2.0333, 33.0],
  // Njombe
  ludewa: [-10.1, 34.6833],
  makambako: [-8.85, 34.8333],
  makete: [-9.25, 34.1333],
  njombe: [-9.3333, 34.7667],
  "wanging'ombe": [-9.05, 34.62],
  'wanging ombe': [-9.05, 34.62],
  // Pwani
  bagamoyo: [-6.4422, 38.9042],
  chalinze: [-6.64, 38.35],
  kibaha: [-6.7667, 38.9167],
  kibiti: [-7.72, 38.95],
  kisarawe: [-6.9, 39.0667],
  mafia: [-7.9167, 39.6667],
  mkuranga: [-7.1167, 39.2],
  rufiji: [-8.0, 38.85],
  // Rukwa
  kalambo: [-8.48, 31.35],
  nkasi: [-7.4333, 31.05],
  sumbawanga: [-7.9667, 31.6167],
  // Ruvuma
  madaba: [-9.92, 35.38],
  mbinga: [-10.9333, 35.0],
  namtumbo: [-10.4667, 36.1333],
  nyasa: [-11.3, 34.85],
  songea: [-10.6833, 35.65],
  tunduru: [-11.0667, 37.35],
  // Shinyanga
  kahama: [-3.8333, 32.6],
  kishapu: [-3.6167, 33.8667],
  msalala: [-3.65, 32.85],
  shinyanga: [-3.6639, 33.4211],
  ushetu: [-4.12, 32.25],
  // Simiyu
  bariadi: [-2.8, 33.9833],
  busega: [-2.35, 33.65],
  itilima: [-2.93, 34.15],
  maswa: [-3.1833, 33.7667],
  meatu: [-3.4333, 34.4],
  // Singida
  ikungi: [-5.1333, 34.7667],
  iramba: [-4.4167, 34.3667],
  itigi: [-5.7, 34.4833],
  manyoni: [-5.75, 34.8333],
  mkalama: [-4.2, 34.7],
  singida: [-4.8163, 34.7435],
  // Songwe
  ileje: [-9.45, 33.1833],
  mbozi: [-9.1, 32.9333],
  momba: [-8.85, 32.45],
  songwe: [-8.4833, 33.0333],
  tunduma: [-9.3, 32.7667],
  // Tabora
  igunga: [-4.2833, 33.8833],
  kaliua: [-5.0667, 31.7833],
  nzega: [-4.2167, 33.1833],
  sikonge: [-5.6333, 32.7667],
  tabora: [-5.0162, 32.8266],
  urambo: [-5.0667, 32.0667],
  uyui: [-4.95, 32.98],
  // Tanga
  bumbuli: [-4.86, 38.47],
  handeni: [-5.4167, 38.0167],
  kilindi: [-5.5833, 37.55],
  korogwe: [-5.1558, 38.4503],
  lushoto: [-4.7833, 38.2833],
  mkinga: [-4.73, 39.06],
  muheza: [-5.1667, 38.7833],
  pangani: [-5.4333, 38.9667],
  tanga: [-5.0689, 39.0988],
  // Zanzibar
  micheweni: [-4.9667, 39.8333],
  wete: [-5.0559, 39.7294],
  'kaskazini a': [-5.85, 39.31],
  'kaskazini b': [-5.98, 39.25],
  'chake chake': [-5.2459, 39.7666],
  mkoani: [-5.3667, 39.65],
  kati: [-6.13, 39.36],
  kusini: [-6.35, 39.46],
  'magharibi a': [-6.12, 39.23],
  'magharibi b': [-6.22, 39.24],
  mjini: [-6.1659, 39.2026],
}

function stableHash(str: string): number {
  let hash = 2166136261
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return Math.abs(hash)
}

/**
 * Resolves coordinates for a given Region & District, falling back cleanly
 * to the Region centroid if a district is not in the explicit lookup table.
 */
export function getDistrictCoordinates(
  region: string,
  district?: string | null,
): [number, number] {
  const normDist = normalizeDistrictKey(district || '')
  if (normDist && TANZANIA_DISTRICT_COORDINATES[normDist]) {
    return TANZANIA_DISTRICT_COORDINATES[normDist]
  }
  // Try partial match on district table
  if (normDist) {
    for (const [key, coords] of Object.entries(TANZANIA_DISTRICT_COORDINATES)) {
      if (normDist.includes(key) || key.includes(normDist)) {
        return coords
      }
    }
  }
  const regionMeta = resolveRegionMetadata(region)
  if (regionMeta?.center && regionMeta.center.length === 2) {
    return [regionMeta.center[0], regionMeta.center[1]]
  }
  return [-6.369, 34.8888]
}

export interface ResolvedPinLocation {
  lat: number
  lng: number
  precision: CoordinatePrecision
  precisionLabel: 'Exact GPS coordinates' | 'District-level location'
}

/**
 * Resolves final map coordinates for a batch of listings:
 * - Uses exact GPS coordinates when explicitly provided and within Tanzania bounds.
 * - Falls back to District (Wilaya) coordinates when GPS coordinates are omitted.
 * - Applies slight deterministic radial anti-overlap jitter when multiple pins
 *   share the same district coordinate so every pin remains individually clickable.
 */
export function resolveMapCoordinatesForItems<
  T extends {
    id: string
    region: string
    district?: string | null
    lat?: number | null
    lng?: number | null
    hasExactGps?: boolean
  },
>(items: readonly T[]): Map<string, ResolvedPinLocation> {
  const result = new Map<string, ResolvedPinLocation>()
  const districtBuckets = new Map<string, T[]>()

  for (const item of items) {
    const validExplicit =
      typeof item.lat === 'number' &&
      typeof item.lng === 'number' &&
      isWithinTanzaniaBounds(item.lat, item.lng)

    if (item.hasExactGps && validExplicit) {
      result.set(item.id, {
        lat: item.lat!,
        lng: item.lng!,
        precision: 'exact_gps',
        precisionLabel: 'Exact GPS coordinates',
      })
      continue
    }

    const bucketKey = `${item.region.toLowerCase()}::${normalizeDistrictKey(item.district || item.region)}`
    const arr = districtBuckets.get(bucketKey) ?? []
    arr.push(item)
    districtBuckets.set(bucketKey, arr)
  }

  for (const [, bucket] of districtBuckets) {
    bucket.forEach((item, idx) => {
      const validExplicit =
        typeof item.lat === 'number' &&
        typeof item.lng === 'number' &&
        isWithinTanzaniaBounds(item.lat, item.lng)

      const [baseLat, baseLng] = validExplicit
        ? [item.lat!, item.lng!]
        : getDistrictCoordinates(item.region, item.district)

      if (bucket.length === 1) {
        result.set(item.id, {
          lat: baseLat,
          lng: baseLng,
          precision: 'district_level',
          precisionLabel: 'District-level location',
        })
        return
      }

      // Deterministic anti-overlap spiral offset (~4–6 km radius) so pins sharing a district stay readable
      const seed = stableHash(item.id)
      const angle = ((idx * 137.508 + (seed % 45)) * Math.PI) / 180
      const radius = 0.038 + (idx % 3) * 0.016
      const jitterLat = Math.max(
        TANZANIA_COORD_BOUNDS.minLat + 0.05,
        Math.min(TANZANIA_COORD_BOUNDS.maxLat - 0.05, baseLat + Math.sin(angle) * radius),
      )
      const jitterLng = Math.max(
        TANZANIA_COORD_BOUNDS.minLng + 0.05,
        Math.min(TANZANIA_COORD_BOUNDS.maxLng - 0.05, baseLng + Math.cos(angle) * radius),
      )

      result.set(item.id, {
        lat: Number(jitterLat.toFixed(5)),
        lng: Number(jitterLng.toFixed(5)),
        precision: 'district_level',
        precisionLabel: 'District-level location',
      })
    })
  }

  return result
}
