// Mosque Finder Service
// Uses OpenStreetMap Overpass API to fetch nearby mosques within a radius
import { isValidLatLng, sanitizeText } from "../utils/sanitize.js";

const OVERPASS_ENDPOINT = "https://overpass-api.de/api/interpreter";
const REQUEST_TIMEOUT_MS = 20000;

/**
 * Queries OpenStreetMap Overpass API for mosques within radiusKm of (lat, lng).
 * Returns an array sorted ascending by distance.
 */
export async function searchNearbyMasjids(lat, lng, radiusKm = 5) {
  if (!isValidLatLng(lat, lng)) {
    throw new Error("Invalid coordinates provided for Masjid search.");
  }

  const radiusMeters = Math.round(Math.min(25, Math.max(0.5, Number(radiusKm) || 5)) * 1000);
  const query = `[out:json][timeout:25];(node["amenity"="place_of_worship"]["religion"="muslim"](around:${radiusMeters},${lat},${lng});way["amenity"="place_of_worship"]["religion"="muslim"](around:${radiusMeters},${lat},${lng});relation["amenity"="place_of_worship"]["religion"="muslim"](around:${radiusMeters},${lat},${lng}););out center;`;
  const requestUrl = `${OVERPASS_ENDPOINT}?data=${encodeURIComponent(query)}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(requestUrl, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`Overpass API returned status ${response.status}`);
    }

    const data = await response.json();
    const elements = Array.isArray(data?.elements) ? data.elements : [];

    const seenKeys = new Set();
    const masjids = [];

    for (const element of elements) {
      const mLat = typeof element.lat === "number" ? element.lat : element.center?.lat;
      const mLng = typeof element.lon === "number" ? element.lon : element.center?.lon;
      if (!isValidLatLng(mLat, mLng)) continue;

      const tags = element.tags && typeof element.tags === "object" ? element.tags : {};
      const rawName = tags.name || tags["name:en"] || tags["name:ar"] || "Masjid / Mosque";
      const name = sanitizeText(rawName, 100) || "Masjid / Mosque";

      const addressParts = [
        sanitizeText(tags["addr:street"] || "", 60),
        sanitizeText(tags["addr:suburb"] || tags["addr:city"] || "", 40)
      ].filter(Boolean);
      const address = addressParts.join(", ");

      // Deduplicate identical name + very close coordinates
      const dedupeKey = `${name.toLowerCase()}_${mLat.toFixed(4)}_${mLng.toFixed(4)}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const distance = calculateDistance(lat, lng, mLat, mLng);

      masjids.push({
        id: `${element.type || "node"}_${element.id}`,
        name,
        address,
        lat: mLat,
        lng: mLng,
        distance,
        distanceKm: distance.toFixed(2),
        formattedDistance: formatDistance(distance)
      });
    }

    return masjids.sort((a, b) => a.distance - b.distance);
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error("Search timed out while contacting OpenStreetMap Overpass API. Please try again.");
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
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
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;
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
