// Mosque Finder Service
// Uses OpenStreetMap Nominatim API directly with sessionStorage caching
// Supports local place/town geocoding and closer 3-5km Juma Masjid / Masjid / Mosque search
import { isValidLatLng, sanitizeText } from "../utils/sanitize.js";

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
const DEFAULT_RADIUS_KM = 5;
const MIN_RADIUS_KM = 1;
const MAX_RADIUS_KM = 10;
const NOMINATIM_LIMIT = 30;
const REQUEST_TIMEOUT_MS = 10000;
const SEARCH_TERMS = ["juma masjid", "masjid", "mosque"];
const MASJID_CACHE_PREFIX = "ibadah_masjid_cache_v2_";
const PLACE_CACHE_PREFIX = "ibadah_place_cache_v1_";
const EXCLUDED_NOMINATIM_CLASSES = new Set(["highway", "route", "waterway", "railway", "boundary"]);

/**
 * Fetches JSON from a URL with an explicit AbortController timeout.
 */
async function fetchJsonWithTimeout(url, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal
    });

    if (!response.ok) {
      const statusError = new Error(`Nominatim API returned status ${response.status}`);
      statusError.status = response.status;
      throw statusError;
    }

    return await response.json();
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error("Search timed out while contacting OpenStreetMap Nominatim. Please try again.");
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Computes a Nominatim viewbox string (minLng,maxLat,maxLng,minLat)
 * for radiusKm around (lat, lng).
 */
function buildNominatimViewbox(lat, lng, radiusKm) {
  const deltaLat = radiusKm / 111.32;
  const cosLat = Math.max(0.01, Math.cos(deg2rad(lat)));
  const deltaLng = radiusKm / (111.32 * cosLat);

  const minLng = Math.max(-180, lng - deltaLng);
  const maxLat = Math.min(90, lat + deltaLat);
  const maxLng = Math.min(180, lng + deltaLng);
  const minLat = Math.max(-90, lat - deltaLat);

  return `${minLng.toFixed(6)},${maxLat.toFixed(6)},${maxLng.toFixed(6)},${minLat.toFixed(6)}`;
}

/**
 * Queries OpenStreetMap Nominatim for a single search term inside viewbox.
 */
async function queryNominatimTerm(term, viewbox) {
  const url =
    `${NOMINATIM_SEARCH_URL}?format=json` +
    `&q=${encodeURIComponent(term)}` +
    `&bounded=1&viewbox=${viewbox}&limit=${NOMINATIM_LIMIT}`;

  const data = await fetchJsonWithTimeout(url, REQUEST_TIMEOUT_MS);
  return Array.isArray(data) ? data : [];
}

/**
 * Geocodes a user-entered town or locality (e.g., "Manjeri, Perinthalmanna") via Nominatim.
 * Caches resolved places in sessionStorage for instant repeat lookups.
 */
export async function geocodePlace(placeQuery) {
  const cleanQuery = sanitizeText(placeQuery, 120);
  if (!cleanQuery) {
    throw new Error("Please enter a town, locality, or place name to search.");
  }

  const cacheKey = `${PLACE_CACHE_PREFIX}${cleanQuery.toLowerCase()}`;
  const cachedPlace = readCachedPlace(cacheKey);
  if (cachedPlace) {
    return cachedPlace;
  }

  const url = `${NOMINATIM_SEARCH_URL}?format=json&q=${encodeURIComponent(cleanQuery)}&limit=1`;
  const data = await fetchJsonWithTimeout(url, REQUEST_TIMEOUT_MS);
  const first = Array.isArray(data) ? data[0] : null;

  if (!first) {
    throw new Error(`Could not find "${cleanQuery}". Try adding your district or state (e.g., "Manjeri, Kerala").`);
  }

  const lat = Number(first.lat);
  const lng = Number(first.lon);
  if (!isValidLatLng(lat, lng)) {
    throw new Error(`Invalid coordinates returned for "${cleanQuery}".`);
  }

  const displayParts = typeof first.display_name === "string"
    ? first.display_name.split(",").map(p => p.trim()).filter(Boolean)
    : [];
  const label = sanitizeText(displayParts.slice(0, 3).join(", ") || first.name || cleanQuery, 100) || cleanQuery;

  const result = { lat, lng, label };
  writeCachedPlace(cacheKey, result);
  return result;
}

/**
 * Normalizes Nominatim results into mosque records with Haversine distance.
 */
function parseNominatimResults(items, originLat, originLng, maxRadiusKm) {
  const masjids = [];

  for (const item of items) {
    const mLat = Number(item?.lat);
    const mLng = Number(item?.lon);
    if (!isValidLatLng(mLat, mLng)) continue;

    if (item.class && EXCLUDED_NOMINATIM_CLASSES.has(String(item.class).toLowerCase())) {
      continue;
    }

    const distance = calculateDistance(originLat, originLng, mLat, mLng);
    if (distance > maxRadiusKm) continue;

    const displayParts = typeof item.display_name === "string"
      ? item.display_name.split(",").map(part => part.trim()).filter(Boolean)
      : [];

    const rawName = item.name || displayParts[0] || "Masjid / Mosque";
    const name = sanitizeText(rawName, 100) || "Masjid / Mosque";
    const address = sanitizeText(displayParts.slice(1, 4).join(", "), 100);
    const fallbackId = `${mLat.toFixed(5)}_${mLng.toFixed(5)}`;

    masjids.push(buildMasjidRecord({
      id: `nom_${item.place_id || item.osm_id || fallbackId}`,
      name,
      address,
      lat: mLat,
      lng: mLng,
      distance
    }));
  }

  return masjids;
}

function buildMasjidRecord({ id, name, address, lat, lng, distance }) {
  return {
    id,
    name,
    address,
    lat,
    lng,
    distance,
    distanceKm: distance.toFixed(2),
    formattedDistance: formatDistance(distance)
  };
}

function deduplicateAndSortMasjids(masjids) {
  const seenKeys = new Set();
  const unique = [];

  for (const masjid of masjids) {
    const dedupeKey = `${masjid.name.toLowerCase()}_${masjid.lat.toFixed(4)}_${masjid.lng.toFixed(4)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    unique.push(masjid);
  }

  return unique.sort((a, b) => a.distance - b.distance);
}

function buildMasjidCacheKey(lat, lng, radiusKm) {
  return `${MASJID_CACHE_PREFIX}${radiusKm}_${lat.toFixed(3)}_${lng.toFixed(3)}`;
}

function readCachedMasjids(cacheKey, originLat, originLng, radiusKm) {
  try {
    if (typeof sessionStorage === "undefined") return null;
    const raw = sessionStorage.getItem(cacheKey);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;

    const hydrated = [];
    for (const item of parsed) {
      const mLat = Number(item?.lat);
      const mLng = Number(item?.lng);
      if (!isValidLatLng(mLat, mLng)) continue;

      const distance = calculateDistance(originLat, originLng, mLat, mLng);
      if (distance > radiusKm) continue;

      hydrated.push(buildMasjidRecord({
        id: sanitizeText(String(item.id || `${mLat}_${mLng}`), 80),
        name: sanitizeText(String(item.name || "Masjid / Mosque"), 100) || "Masjid / Mosque",
        address: sanitizeText(String(item.address || ""), 100),
        lat: mLat,
        lng: mLng,
        distance
      }));
    }

    return hydrated.length > 0 ? deduplicateAndSortMasjids(hydrated) : null;
  } catch {
    return null;
  }
}

function writeCachedMasjids(cacheKey, masjids) {
  try {
    if (typeof sessionStorage === "undefined" || !Array.isArray(masjids) || masjids.length === 0) {
      return;
    }
    const payload = masjids.map(({ id, name, address, lat, lng }) => ({ id, name, address, lat, lng }));
    sessionStorage.setItem(cacheKey, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or restricted-mode errors
  }
}

function readCachedPlace(cacheKey) {
  try {
    if (typeof sessionStorage === "undefined") return null;
    const raw = sessionStorage.getItem(cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const lat = Number(parsed?.lat);
    const lng = Number(parsed?.lng);
    if (!isValidLatLng(lat, lng)) return null;
    return {
      lat,
      lng,
      label: sanitizeText(String(parsed?.label || ""), 100)
    };
  } catch {
    return null;
  }
}

function writeCachedPlace(cacheKey, place) {
  try {
    if (typeof sessionStorage === "undefined" || !place) return;
    sessionStorage.setItem(cacheKey, JSON.stringify(place));
  } catch {
    // Ignore storage quota or restricted-mode errors
  }
}

/**
 * Searches nearby mosques within radiusKm (default 5km) around (lat, lng)
 * using OpenStreetMap Nominatim for "juma masjid", "masjid", and "mosque",
 * caching results in sessionStorage and returning an array sorted nearest-first.
 */
export async function searchNearbyMasjids(lat, lng, radiusKm = DEFAULT_RADIUS_KM) {
  if (!isValidLatLng(lat, lng)) {
    throw new Error("Invalid coordinates provided for Masjid search.");
  }

  const clampedRadiusKm = Math.min(MAX_RADIUS_KM, Math.max(MIN_RADIUS_KM, Number(radiusKm) || DEFAULT_RADIUS_KM));
  const cacheKey = buildMasjidCacheKey(lat, lng, clampedRadiusKm);
  const cached = readCachedMasjids(cacheKey, lat, lng, clampedRadiusKm);
  if (cached) {
    return cached;
  }

  const viewbox = buildNominatimViewbox(lat, lng, clampedRadiusKm);
  const collected = [];
  let succeededCount = 0;
  let lastError = null;

  for (const term of SEARCH_TERMS) {
    try {
      const items = await queryNominatimTerm(term, viewbox);
      succeededCount += 1;
      collected.push(...parseNominatimResults(items, lat, lng, clampedRadiusKm));
    } catch (err) {
      lastError = err;
    }
  }

  if (succeededCount === 0 && lastError) {
    throw lastError;
  }

  const results = deduplicateAndSortMasjids(collected);
  writeCachedMasjids(cacheKey, results);
  return results;
}

/**
 * Builds a Google Maps directions URL to the destination Masjid coordinates.
 */
export function getDirectionsUrl(destinationLat, destinationLng) {
  const lat = Number(destinationLat);
  const lng = Number(destinationLng);
  if (!isValidLatLng(lat, lng)) {
    return "https://www.google.com/maps";
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

/**
 * Builds a direct Google Maps search URL for Masjids centered on (lat, lng).
 */
export function getGoogleMapsSearchUrl(targetLat, targetLng) {
  const lat = Number(targetLat);
  const lng = Number(targetLng);
  if (!isValidLatLng(lat, lng)) {
    return "https://www.google.com/maps/search/masjid";
  }
  return `https://www.google.com/maps/search/masjid/@${lat},${lng},14z`;
}

function formatDistance(distanceKm) {
  if (distanceKm < 1) {
    return `${Math.round(distanceKm * 1000)} m`;
  }
  return `${distanceKm.toFixed(2)} km`;
}

function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = deg2rad(lat2 - lat1);
  const dLon = deg2rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function deg2rad(deg) {
  return deg * (Math.PI / 180);
}
