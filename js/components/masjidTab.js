// Masjid Locator Component
// Interactive Leaflet Map + Two-Tier OpenStreetMap Search (Overpass + Nominatim) to find & navigate to nearby Masjids within 10km
import { searchNearbyMasjids, getDirectionsUrl, getGoogleMapsSearchUrl } from "../services/mosqueFinder.js";
import { Storage } from "../services/storage.js";
import { escapeHtml, isValidLatLng } from "../utils/sanitize.js";

const SEARCH_RADIUS_KM = 10;

export class MasjidTab {
  constructor(app) {
    this.app = app;
    this.container = document.getElementById("tab-masjid");
    this.map = null;
    this.userMarker = null;
    this.accuracyCircle = null;
    this.mosqueMarkers = new Map();
    this.masjids = [];
    this.activeLat = null;
    this.activeLng = null;
    this.gpsAccuracy = null;
    this.isGpsLive = false;
    this.isLoadingGps = false;
    this.isLoadingMasjids = false;
    this.alertMessage = "";
    this.alertType = "info"; // "info" | "warning" | "error"
  }

  render() {
    if (!this.container) return;

    const savedLoc = Storage.getLocation();
    const initialLat = isValidLatLng(this.activeLat, this.activeLng) ? this.activeLat : savedLoc.lat;
    const initialLng = isValidLatLng(this.activeLat, this.activeLng) ? this.activeLng : savedLoc.lng;
    const initialMapsSearchUrl = escapeHtml(getGoogleMapsSearchUrl(initialLat, initialLng));

    this.container.innerHTML = `
      <div class="space-y-4 max-w-4xl mx-auto pb-12">
        <!-- Header & Refresh GPS Controls -->
        <div class="p-4 sm:p-5 bg-white dark:bg-slate-800/95 border border-slate-200 dark:border-slate-700 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div>
            <h1 class="text-lg sm:text-xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <i data-lucide="map-pin" class="w-5 h-5 text-emerald-600 dark:text-emerald-400"></i>
              Nearby Masjid Finder
            </h1>
            <p id="masjid-gps-status" class="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
              Detecting your GPS location...
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <span class="px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              ${SEARCH_RADIUS_KM} km radius
            </span>
            <a
              id="btn-google-maps-masjids"
              href="${initialMapsSearchUrl}"
              target="_blank"
              rel="noopener noreferrer"
              class="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5 shadow-sm transition active-bounce"
            >
              <i data-lucide="external-link" class="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400"></i>
              Search Masjids on Google Maps
            </a>
            <button
              id="btn-refresh-gps"
              type="button"
              class="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition active-bounce"
            >
              <i data-lucide="crosshair" class="w-3.5 h-3.5"></i>
              Refresh GPS
            </button>
          </div>
        </div>

        <!-- Fallback / Error / Info Banner -->
        <div id="masjid-alert-banner" class="hidden rounded-2xl p-3.5 text-xs font-medium flex items-start justify-between gap-3 border">
          <div class="flex items-start gap-2.5">
            <i data-lucide="alert-circle" class="w-4 h-4 shrink-0 mt-0.5"></i>
            <span id="masjid-alert-text"></span>
          </div>
          <button id="btn-retry-masjids" type="button" class="hidden shrink-0 px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-900/60 text-xs font-bold border border-current/20 hover:opacity-90 transition">
            Retry
          </button>
        </div>

        <!-- Leaflet Map Container -->
        <div class="relative rounded-3xl overflow-hidden shadow-md border border-slate-200 dark:border-slate-700/80">
          <div id="masjid-map" style="height: 400px; width: 100%;" class="z-10"></div>
        </div>

        <!-- Nearby Masjids Scrollable List -->
        <div class="bg-white dark:bg-slate-800/95 rounded-3xl p-4 sm:p-5 border border-slate-200 dark:border-slate-700 shadow-md">
          <div class="flex items-center justify-between gap-2 mb-3">
            <div>
              <h2 class="text-base font-bold text-slate-800 dark:text-slate-100">Mosques Near You</h2>
              <p class="text-xs text-slate-500 dark:text-slate-400">Sorted by closest distance within ${SEARCH_RADIUS_KM} km</p>
            </div>
            <span id="masjid-count-badge" class="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 text-xs font-bold">
              0 found
            </span>
          </div>

          <div id="masjid-list-container" class="max-h-[420px] overflow-y-auto space-y-2.5 pr-1">
            <!-- Populated dynamically -->
          </div>
        </div>
      </div>
    `;

    this.attachEvents();
    if (window.lucide) window.lucide.createIcons();

    setTimeout(() => {
      this.initMap();
      this.locateAndSearch();
    }, 60);
  }

  attachEvents() {
    this.container.querySelector("#btn-refresh-gps")?.addEventListener("click", () => {
      this.locateAndSearch({ forceGps: true });
    });

    this.container.querySelector("#btn-retry-masjids")?.addEventListener("click", () => {
      if (isValidLatLng(this.activeLat, this.activeLng)) {
        this.fetchAndRenderMasjids(this.activeLat, this.activeLng);
      } else {
        this.locateAndSearch({ forceGps: true });
      }
    });
  }

  initMap() {
    const mapDiv = document.getElementById("masjid-map");
    if (!mapDiv || typeof L === "undefined") return;

    if (this.map) {
      this.map.remove();
      this.map = null;
    }

    const savedLoc = Storage.getLocation();
    const initialLat = isValidLatLng(this.activeLat, this.activeLng) ? this.activeLat : savedLoc.lat;
    const initialLng = isValidLatLng(this.activeLat, this.activeLng) ? this.activeLng : savedLoc.lng;

    this.map = L.map("masjid-map").setView([initialLat, initialLng], 14);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19
    }).addTo(this.map);
  }

  updateGpsStatus(text, tone = "neutral") {
    const statusEl = this.container?.querySelector("#masjid-gps-status");
    if (!statusEl) return;

    statusEl.textContent = text;
    statusEl.classList.remove(
      "text-slate-500",
      "dark:text-slate-400",
      "text-emerald-600",
      "dark:text-emerald-400",
      "text-amber-600",
      "dark:text-amber-400",
      "text-red-500"
    );

    if (tone === "active") {
      statusEl.classList.add("text-emerald-600", "dark:text-emerald-400");
    } else if (tone === "warning") {
      statusEl.classList.add("text-amber-600", "dark:text-amber-400");
    } else if (tone === "error") {
      statusEl.classList.add("text-red-500");
    } else {
      statusEl.classList.add("text-slate-500", "dark:text-slate-400");
    }
  }

  setBanner(message = "", type = "info", showRetry = false) {
    const banner = this.container?.querySelector("#masjid-alert-banner");
    const textEl = this.container?.querySelector("#masjid-alert-text");
    const retryBtn = this.container?.querySelector("#btn-retry-masjids");
    if (!banner || !textEl) return;

    if (!message) {
      banner.classList.add("hidden");
      return;
    }

    textEl.textContent = message;
    banner.className = "rounded-2xl p-3.5 text-xs font-medium flex items-start justify-between gap-3 border";

    if (type === "error") {
      banner.classList.add("bg-red-50", "dark:bg-red-950/40", "text-red-700", "dark:text-red-300", "border-red-200", "dark:border-red-800");
    } else if (type === "warning") {
      banner.classList.add("bg-amber-50", "dark:bg-amber-950/30", "text-amber-800", "dark:text-amber-200", "border-amber-200", "dark:border-amber-800");
    } else {
      banner.classList.add("bg-emerald-50", "dark:bg-emerald-950/30", "text-emerald-800", "dark:text-emerald-200", "border-emerald-200", "dark:border-emerald-800");
    }

    if (retryBtn) {
      retryBtn.classList.toggle("hidden", !showRetry);
    }
  }

  locateAndSearch({ forceGps = false } = {}) {
    if (this.isLoadingGps) return;

    if (!("geolocation" in navigator)) {
      this.handleGpsFallback("GPS is not supported by your browser. Showing Masjids near your saved city.");
      return;
    }

    this.isLoadingGps = true;
    this.setBanner("");
    this.updateGpsStatus("Detecting live GPS location...", "neutral");
    this.renderMasjidListLoading("Acquiring your GPS position...");

    navigator.geolocation.getCurrentPosition(
      (position) => {
        this.isLoadingGps = false;
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const accuracy = Number(position.coords.accuracy) || 50;

        if (!isValidLatLng(lat, lng)) {
          this.handleGpsFallback("Received invalid GPS coordinates. Using saved location instead.");
          return;
        }

        this.activeLat = lat;
        this.activeLng = lng;
        this.gpsAccuracy = accuracy;
        this.isGpsLive = true;

        this.updateGpsStatus(`GPS Active (±${Math.round(accuracy)} m)`, "active");
        this.updateGoogleMapsShortcut(lat, lng);
        this.updateUserLocationOnMap(lat, lng, accuracy, true);
        this.fetchAndRenderMasjids(lat, lng);
      },
      (error) => {
        this.isLoadingGps = false;
        let reason = "Unable to detect GPS location.";
        if (error.code === error.PERMISSION_DENIED) {
          reason = "GPS permission was denied. Enable location access and tap Refresh GPS, or browse results near your saved location.";
        } else if (error.code === error.POSITION_UNAVAILABLE) {
          reason = "GPS signal is unavailable right now. Showing Masjids near your saved location.";
        } else if (error.code === error.TIMEOUT) {
          reason = "GPS request timed out. Showing Masjids near your saved location.";
        }
        this.handleGpsFallback(reason);
      },
      {
        enableHighAccuracy: true,
        maximumAge: forceGps ? 0 : 30000,
        timeout: 12000
      }
    );
  }

  handleGpsFallback(message) {
    const saved = Storage.getLocation();
    this.activeLat = saved.lat;
    this.activeLng = saved.lng;
    this.gpsAccuracy = null;
    this.isGpsLive = false;

    this.updateGpsStatus(`Fallback: ${saved.cityName || "Saved Location"}`, "warning");
    this.setBanner(message, "warning", false);
    this.updateGoogleMapsShortcut(saved.lat, saved.lng);
    this.updateUserLocationOnMap(saved.lat, saved.lng, null, false);
    this.fetchAndRenderMasjids(saved.lat, saved.lng);
  }

  updateGoogleMapsShortcut(lat, lng) {
    const shortcutBtn = this.container?.querySelector("#btn-google-maps-masjids");
    if (!shortcutBtn) return;
    shortcutBtn.setAttribute("href", getGoogleMapsSearchUrl(lat, lng));
  }

  updateUserLocationOnMap(lat, lng, accuracy, isLive) {
    if (!this.map || typeof L === "undefined") return;

    const userPos = [lat, lng];
    this.map.setView(userPos, 14);

    if (this.userMarker) {
      this.map.removeLayer(this.userMarker);
      this.userMarker = null;
    }
    if (this.accuracyCircle) {
      this.map.removeLayer(this.accuracyCircle);
      this.accuracyCircle = null;
    }

    const userIcon = L.divIcon({
      className: "ibadah-user-pin",
      html: `
        <div class="relative flex items-center justify-center w-6 h-6">
          <span class="absolute w-6 h-6 rounded-full bg-sky-500/35 animate-ping"></span>
          <span class="relative w-3.5 h-3.5 rounded-full bg-sky-600 border-2 border-white shadow-md"></span>
        </div>
      `,
      iconSize: [24, 24],
      iconAnchor: [12, 12]
    });

    const popupLabel = isLive ? "Your Live GPS Location" : "Saved Location (Fallback)";
    this.userMarker = L.marker(userPos, { icon: userIcon, title: popupLabel })
      .addTo(this.map)
      .bindPopup(`<div class="text-xs font-bold text-slate-800">${escapeHtml(popupLabel)}</div>`);

    if (accuracy && accuracy > 0) {
      this.accuracyCircle = L.circle(userPos, {
        radius: Math.min(accuracy, 1500),
        color: "#0284c7",
        weight: 1,
        fillColor: "#0ea5e9",
        fillOpacity: 0.12
      }).addTo(this.map);
    }
  }

  createGreenMosqueIcon() {
    return L.divIcon({
      className: "ibadah-mosque-pin",
      html: `
        <div style="width:32px;height:38px;display:flex;flex-direction:column;align-items:center;">
          <div style="width:28px;height:28px;border-radius:9999px;background:#059669;border:2.5px solid #ffffff;box-shadow:0 4px 10px rgba(6,78,59,0.4);display:flex;align-items:center;justify-content:center;color:#ffffff;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2c-1.5 2-4 3.5-4 6v2h8V8c0-2.5-2.5-4-4-6z"/>
              <path d="M5 10h14v10H5z"/>
              <path d="M10 20v-5a2 2 0 0 1 4 0v5"/>
            </svg>
          </div>
          <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:7px solid #059669;margin-top:-2px;"></div>
        </div>
      `,
      iconSize: [32, 38],
      iconAnchor: [16, 36],
      popupAnchor: [0, -32]
    });
  }

  async fetchAndRenderMasjids(lat, lng) {
    if (this.isLoadingMasjids) return;
    this.isLoadingMasjids = true;
    if (this.isGpsLive) {
      this.setBanner("");
    }
    this.renderMasjidListLoading(`Searching mosques within ${SEARCH_RADIUS_KM} km...`);

    try {
      const results = await searchNearbyMasjids(lat, lng, SEARCH_RADIUS_KM);
      this.masjids = results;
      this.renderMosqueMarkers();
      this.renderMasjidList();
    } catch (err) {
      console.error("Failed to fetch nearby Masjids:", err);
      this.masjids = [];
      this.clearMosqueMarkers();
      this.setBanner(
        err?.message || "Could not load nearby mosques from OpenStreetMap. Please check your internet connection.",
        "error",
        true
      );
      this.renderMasjidListError();
    } finally {
      this.isLoadingMasjids = false;
    }
  }

  clearMosqueMarkers() {
    if (!this.map) return;
    this.mosqueMarkers.forEach(marker => this.map.removeLayer(marker));
    this.mosqueMarkers.clear();
  }

  renderMosqueMarkers() {
    if (!this.map || typeof L === "undefined") return;
    this.clearMosqueMarkers();

    if (!this.masjids || this.masjids.length === 0) return;

    const greenIcon = this.createGreenMosqueIcon();

    this.masjids.forEach(masjid => {
      const safeName = escapeHtml(masjid.name);
      const safeAddress = masjid.address ? `<p class="text-[11px] text-slate-500 mt-0.5 mb-1">${escapeHtml(masjid.address)}</p>` : "";
      const safeDistance = escapeHtml(masjid.formattedDistance || `${masjid.distanceKm} km`);
      const directionsUrl = escapeHtml(getDirectionsUrl(masjid.lat, masjid.lng));

      const marker = L.marker([masjid.lat, masjid.lng], {
        icon: greenIcon,
        title: masjid.name
      })
        .addTo(this.map)
        .bindPopup(`
          <div class="p-1 min-w-[170px]">
            <h6 class="font-bold text-slate-800 text-sm m-0 leading-snug">${safeName}</h6>
            ${safeAddress}
            <p class="text-xs font-semibold text-emerald-700 my-1">Distance: ${safeDistance}</p>
            <a
              href="${directionsUrl}"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 mt-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg transition no-underline"
              style="color: #ffffff !important;"
            >
              Get Directions
            </a>
          </div>
        `);

      this.mosqueMarkers.set(masjid.id, marker);
    });
  }

  renderMasjidListLoading(message) {
    const listEl = this.container?.querySelector("#masjid-list-container");
    const badgeEl = this.container?.querySelector("#masjid-count-badge");
    if (badgeEl) badgeEl.textContent = "Searching...";
    if (!listEl) return;

    listEl.innerHTML = `
      <div class="py-10 text-center space-y-2">
        <div class="w-8 h-8 mx-auto border-2 border-emerald-600 border-t-transparent rounded-full animate-spin"></div>
        <p class="text-xs font-semibold text-slate-500 dark:text-slate-400">${escapeHtml(message)}</p>
      </div>
    `;
  }

  renderMasjidListError() {
    const listEl = this.container?.querySelector("#masjid-list-container");
    const badgeEl = this.container?.querySelector("#masjid-count-badge");
    if (badgeEl) badgeEl.textContent = "Error";
    if (!listEl) return;

    listEl.innerHTML = `
      <div class="py-10 text-center space-y-2">
        <p class="text-sm font-bold text-slate-700 dark:text-slate-200">Unable to load nearby mosques</p>
        <p class="text-xs text-slate-500 dark:text-slate-400">Tap Retry above or Refresh GPS to try again.</p>
      </div>
    `;
  }

  renderMasjidList() {
    const listEl = this.container?.querySelector("#masjid-list-container");
    const badgeEl = this.container?.querySelector("#masjid-count-badge");
    if (badgeEl) {
      badgeEl.textContent = `${this.masjids.length} found`;
    }
    if (!listEl) return;

    if (this.masjids.length === 0) {
      listEl.innerHTML = `
        <div class="py-10 text-center space-y-1">
          <p class="text-sm font-bold text-slate-700 dark:text-slate-200">No mosques found within ${SEARCH_RADIUS_KM} km</p>
          <p class="text-xs text-slate-500 dark:text-slate-400">Try refreshing GPS or moving to an area mapped on OpenStreetMap.</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = this.masjids
      .map(masjid => {
        const safeId = escapeHtml(masjid.id);
        const safeName = escapeHtml(masjid.name);
        const safeAddress = masjid.address ? `<p class="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">${escapeHtml(masjid.address)}</p>` : "";
        const safeDistance = escapeHtml(masjid.formattedDistance || `${masjid.distanceKm} km`);
        const directionsUrl = escapeHtml(getDirectionsUrl(masjid.lat, masjid.lng));

        return `
          <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-emerald-500/40 transition">
            <div class="flex items-start gap-3 min-w-0">
              <div class="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-200 dark:border-emerald-800">
                <i data-lucide="map-pin" class="w-4 h-4"></i>
              </div>
              <div class="min-w-0">
                <h3 class="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">${safeName}</h3>
                ${safeAddress}
                <span class="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold border border-emerald-200/80 dark:border-emerald-800/60">
                  ${safeDistance} away
                </span>
              </div>
            </div>

            <div class="flex items-center gap-2 shrink-0 self-end sm:self-center">
              <button
                type="button"
                data-focus-masjid="${safeId}"
                class="btn-focus-masjid px-3 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-200 dark:border-slate-700 transition"
              >
                Focus
              </button>
              <a
                href="${directionsUrl}"
                target="_blank"
                rel="noopener noreferrer"
                class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition"
              >
                <i data-lucide="navigation" class="w-3.5 h-3.5"></i>
                Get Directions
              </a>
            </div>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll(".btn-focus-masjid").forEach(btn => {
      btn.addEventListener("click", () => {
        const masjidId = btn.getAttribute("data-focus-masjid");
        const found = this.masjids.find(m => m.id === masjidId);
        const marker = this.mosqueMarkers.get(masjidId);
        if (found && this.map) {
          this.map.setView([found.lat, found.lng], 16, { animate: true });
          if (marker) marker.openPopup();
          document.getElementById("masjid-map")?.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    });

    if (window.lucide) window.lucide.createIcons();
  }

  destroy() {
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
    this.userMarker = null;
    this.accuracyCircle = null;
    this.mosqueMarkers.clear();
  }
}
