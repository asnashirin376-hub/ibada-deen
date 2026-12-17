// Mosque Finder Service
// Two-tier nearby mosque search:
// Tier 1: Overpass API mirrors (10km radius)
// Tier 2: OpenStreetMap Nominatim API fallback around user coordinates
import { isValidLatLng, sanitizeText } from "../utils/sanitize.js";

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
];
const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";

const OVERPASS_TIMEOUT_MS = 10000;
const NOMINATIM_TIMEOUT_MS = 10000;
const DEFAULT_RADIUS_KM = 10;
const RETRYABLE_STATUSES = new Set([429, 502, 504]);
const EXCLUDED_OVERPASS_TAGS = ["highway", "route", "waterway", "railway", "boundary"];
const EXCLUDED_NOMINATIM_CLASSES = new Set(["highway", "route", "waterway", "railway", "boundary"]);

/**
 * Performs a GET JSON request with an explicit AbortController timeout.
 */
async function fetchJsonWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal
    });

    if (!response.ok) {
      const statusError = new Error(`API returned status ${response.status}`);
      statusError.status = response.status;
      throw statusError;
    }

    return await response.json();
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Builds an Overpass QL query searching for Muslim places of worship,
 * mosque buildings, and mosque/masjid/madrassa names within radiusMeters.
 */
function buildOverpassQuery(lat, lng, radiusMeters) {
  const nameRegex = "Masjid|Mosque|Juma|Jumu'ah|Madrassa";
  return (
    `[out:json][timeout:9];(` +
    `nwr["amenity"="place_of_worship"]["religion"="muslim"](around:${radiusMeters},${lat},${lng});` +
    `nwr["building"="mosque"](around:${radiusMeters},${lat},${lng});` +
    `nwr["name"~"${nameRegex}",i](around:${radiusMeters},${lat},${lng});` +
    `);out center;`
  );
}

/**
 * Fetches an Overpass QL query across mirror endpoints sequentially,
 * falling back on network failures, timeouts, or 429/502/504/5xx responses.
 */
async function fetchOverpassWithFallback(query) {
  const encodedQuery = encodeURIComponent(query);
  let lastError = null;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      return await fetchJsonWithTimeout(`${endpoint}?data=${encodedQuery}`, OVERPASS_TIMEOUT_MS);
    } catch (err) {
      if (err.status && !RETRYABLE_STATUSES.has(err.status) && err.status < 500) {
        throw err;
      }
      if (err.name === "AbortError") {
        lastError = new Error("Overpass API request timed out.");
        continue;
      }
      lastError = err;
    }
  }

  throw lastError || new Error("Failed to fetch nearby Masjids from Overpass API.");
}

/**
 * Normalizes and deduplicates Overpass API elements into sorted mosque objects.
 */
function parseOverpassElements(elements, originLat, originLng) {
  const masjids = [];

  for (const element of elements) {
    const mLat = typeof element.lat === "number" ? element.lat : element.center?.lat;
    const mLng = typeof element.lon === "number" ? element.lon : element.center?.lon;
    if (!isValidLatLng(mLat, mLng)) continue;

    const tags = element.tags && typeof element.tags === "object" ? element.tags : {};
    const isExplicitMosque =
      (tags.amenity === "place_of_worship" && (!tags.religion || tags.religion === "muslim")) ||
      tags.building === "mosque";

    // Avoid non-mosque features (e.g. "Masjid Road") matched only by name regex
    if (!isExplicitMosque && EXCLUDED_OVERPASS_TAGS.some(tag => Boolean(tags[tag]))) {
      continue;
    }
    if (tags.amenity === "place_of_worship" && tags.religion && tags.religion !== "muslim") {
      continue;
    }

    const rawName = tags.name || tags["name:en"] || tags["name:ml"] || tags["name:ar"] || "Masjid / Mosque";
    const name = sanitizeText(rawName, 100) || "Masjid / Mosque";

    const addressParts = tags["addr:full"]
      ? [sanitizeText(tags["addr:full"], 100)]
      : [
          sanitizeText(tags["addr:street"] || "", 60),
          sanitizeText(tags["addr:suburb"] || tags["addr:village"] || tags["addr:town"] || tags["addr:city"] || "", 40)
        ].filter(Boolean);
    const address = addressParts.join(", ");

    masjids.push(buildMasjidRecord({
      id: `${element.type || "node"}_${element.id}`,
      name,
      address,
      lat: mLat,
      lng: mLng,
      originLat,
      originLng,
      source: "overpass"
    }));
  }

  return deduplicateAndSortMasjids(masjids);
}

/**
 * Computes a Nominatim viewbox string (minLng,maxLat,maxLng,minLat) around (lat, lng).
 */
function buildNominatimViewbox(lat, lng, radiusKm) {
  const deltaLat = radiusKm / 111.32;
  const cosLat = Math.max(0.01, Math.cos(deg2rad(lat)));
  const deltaLng = radiusKm / (111.32 * cosLat);

  const minLat = Math.max(-90, lat - deltaLat);
  const maxLat = Math.min(90, lat + deltaLat);
  const minLng = Math.max(-180, lng - deltaLng);
  const maxLng = Math.min(180, lng + deltaLng);

  return `${minLng.toFixed(6)},${maxLat.toFixed(6)},${maxLng.toFixed(6)},${minLat.toFixed(6)}`;
}

/**
 * Queries OpenStreetMap Nominatim for a specific search term within the viewbox.
 */
async function queryNominatimTerm(term, viewbox) {
  const url =
    `${NOMINATIM_SEARCH_URL}?format=json` +
    `&q=${encodeURIComponent(term)}` +
    `&bounded=1&viewbox=${viewbox}&limit=25`;

  const data = await fetchJsonWithTimeout(url, NOMINATIM_TIMEOUT_MS);
  return Array.isArray(data) ? data : [];
}

/**
 * Tier 2 fallback: queries OpenStreetMap Nominatim around the user's coordinates
 * for "mosque" and (if needed) "masjid".
 */
async function fetchNominatimMasjids(originLat, originLng, radiusKm) {
  const viewbox = buildNominatimViewbox(originLat, originLng, radiusKm);
  const combinedItems = [];
  let succeededCount = 0;
  let lastError = null;

  try {
    const mosqueItems = await queryNominatimTerm("mosque", viewbox);
    succeededCount += 1;
    combinedItems.push(...mosqueItems);
  } catch (err) {
    lastError = err;
  }

  // Also search "masjid" if "mosque" failed or returned fewer than 10 results
  // (especially helpful in India/Kerala where local mosques are listed as "Masjid")
  const parsedFromMosque = parseNominatimResults(combinedItems, originLat, originLng);
  if (parsedFromMosque.length < 10) {
    try {
      const masjidItems = await queryNominatimTerm("masjid", viewbox);
      succeededCount += 1;
      combinedItems.push(...masjidItems);
    } catch (err) {
      lastError = err;
    }
  }

  if (succeededCount === 0 && lastError) {
    throw lastError;
  }

  return deduplicateAndSortMasjids(parseNominatimResults(combinedItems, originLat, originLng));
}

/**
 * Normalizes Nominatim search results into mosque objects with Haversine distance.
 */
function parseNominatimResults(items, originLat, originLng) {
  const masjids = [];

  for (const item of items) {
    const mLat = Number(item?.lat);
    const mLng = Number(item?.lon);
    if (!isValidLatLng(mLat, mLng)) continue;

    if (item.class && EXCLUDED_NOMINATIM_CLASSES.has(String(item.class).toLowerCase())) {
      continue;
    }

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
      originLat,
      originLng,
      source: "nominatim"
    }));
  }

  return masjids;
}

function buildMasjidRecord({ id, name, address, lat, lng, originLat, originLng, source }) {
  const distance = calculateDistance(originLat, originLng, lat, lng);
  return {
    id,
    name,
    address,
    lat,
    lng,
    distance,
    distanceKm: distance.toFixed(2),
    formattedDistance: formatDistance(distance),
    source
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

/**
 * Searches nearby mosques within radiusKm of (lat, lng) using a two-tier strategy:
 * 1) Overpass API mirrors with expanded mosque/masjid filters.
 * 2) OpenStreetMap Nominatim API fallback if Overpass fails or returns 0 results.
 * Returns an array sorted ascending by Haversine distance.
 */
export async function searchNearbyMasjids(lat, lng, radiusKm = DEFAULT_RADIUS_KM) {
  if (!isValidLatLng(lat, lng)) {
    throw new Error("Invalid coordinates provided for Masjid search.");
  }

  const clampedKm = Math.min(25, Math.max(0.5, Number(radiusKm) || DEFAULT_RADIUS_KM));
  const radiusMeters = Math.round(clampedKm * 1000);

  let overpassError = null;
  try {
    const query = buildOverpassQuery(lat, lng, radiusMeters);
    const data = await fetchOverpassWithFallback(query);
    const elements = Array.isArray(data?.elements) ? data.elements : [];
    const overpassResults = parseOverpassElements(elements, lat, lng);

    if (overpassResults.length > 0) {
      return overpassResults;
    }
  } catch (err) {
    overpassError = err;
    console.warn("Tier 1 Overpass search failed, falling back to Nominatim:", err?.message || err);
  }

  // Tier 2: Automatic Nominatim fallback when Overpass fails or returns 0 results
  try {
    return await fetchNominatimMasjids(lat, lng, clampedKm);
  } catch (nominatimErr) {
    console.error("Tier 2 Nominatim fallback failed:", nominatimErr);
    throw overpassError || nominatimErr || new Error("Unable to fetch nearby Masjids right now.");
  }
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
