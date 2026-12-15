import type { LatLng } from '../types'

const earthRadiusKm = 6371
const radians = (degrees: number) => degrees * Math.PI / 180

export function distanceKm(from: LatLng, to: LatLng): number {
  const latDifference = radians(to.lat - from.lat)
  const lngDifference = radians(to.lng - from.lng)
  const haversine = Math.sin(latDifference / 2) ** 2
    + Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * Math.sin(lngDifference / 2) ** 2

  return 2 * earthRadiusKm * Math.asin(Math.sqrt(Math.min(1, haversine)))
}

export function directionsUrl({ lat, lng }: LatLng): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
}
