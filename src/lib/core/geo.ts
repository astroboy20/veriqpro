/**
 * Geographic helpers for scan-event geo attestation and PII reduction
 * (Requirements 7.3, 8.8, 1.7 adjacency: scan-event geo truncation).
 */
export interface GeoPoint {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_KM = 6371;
const DEG_TO_RAD = Math.PI / 180;

function toRad(deg: number): number {
  return deg * DEG_TO_RAD;
}

/**
 * Great-circle distance between two points using the haversine formula,
 * returned in kilometres. Symmetric and zero only for equal coordinates.
 */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLat = lat2 - lat1;
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Proximity predicate for recycling bonus attestation: true exactly when the
 * consumer's position lies within `radiusMetres` (default 500, Req 7.3) of
 * the registered centre.
 */
export function isWithinRadius(
  a: GeoPoint,
  centre: GeoPoint,
  radiusMetres = 500,
): boolean {
  if (!Number.isFinite(radiusMetres) || radiusMetres < 0) {
    return false;
  }
  return haversineKm(a, centre) * 1000 <= radiusMetres;
}

const PRECISION_FACTOR = 100;

/**
 * Truncate coordinates to ~2 decimal places (~1.1 km grid) before persisting a
 * scan event, so raw consumer location is never stored (Requirement 8.8).
 */
export function truncateGeo(geo: GeoPoint): GeoPoint {
  const truncate = (value: number): number =>
    Math.round(value * PRECISION_FACTOR) / PRECISION_FACTOR;
  return { lat: truncate(geo.lat), lng: truncate(geo.lng) };
}
