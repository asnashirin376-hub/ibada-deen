// Masjid Locator Component
// Interactive Leaflet Map + OpenStreetMap Nominatim Search to find & navigate to nearby Juma Masjids (5km - 50km)
import { searchNearbyMasjids, geocodePlace, getDirectionsUrl, getGoogleMapsSearchUrl } from "../services/mosqueFinder.js";
import { Storage } from "../services/storage.js";
import { escapeHtml, isValidLatLng } from "../utils/sanitize.js";

const DEFAULT_RADIUS_KM = 10;
const RADIUS_OPTIONS_KM = [5, 10, 25, 50];
const COARSE_GPS_THRESHOLD_M = 2000;
const RADIUS_ZOOM_LEVELS = {
  5: 14,
  10: 13,
  25: 11,
  50: 10
};

export class MasjidTab {
  constructor(app) {
    this.app = app;
    this.container = document.getElementById("tab-masjid");
    this.map = null;
    this.userMarker = null;
    this.accuracyCircle = null;
    this.mosqueMarkers = new Map();
    this.masjids = [];
    this.searchRadiusKm = DEFAULT_RADIUS_KM;
    this.effectiveRadiusKm = DEFAULT_RADIUS_KM;
    this.activeLat = null;
    this.activeLng = null;
    this.activePlaceLabel = "";
    this.gpsAccuracy = null;
    this.isGpsLive = false;
    this.isLoadingGps = false;
    this.isSearchingPlace = false;
    this.bannerType = "";
    this.searchToken = 0;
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

        <!-- Manual Town / Area Search Bar & Radius Selector Pills -->
        <div class="p-3 sm:p-3.5 bg-white dark:bg-slate-800/95 border border-slate-200 dark:border-slate-700 rounded-2xl space-y-2.5 shadow-sm">
          <form
            id="masjid-place-search-form"
            class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <div class="relative flex-1">
              <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"></i>
              <input
                id="masjid-place-input"
                type="search"
                autocomplete="off"
                placeholder="Search town/place, e.g., Manjeri, Kozhikode..."
                class="w-full pl-10 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500"
              />
            </div>
            <button
              id="btn-search-place"
              type="submit"
              class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition active-bounce shrink-0"
            >
              <i data-lucide="map-pinned" class="w-3.5 h-3.5"></i>
              Find Masjids
            </button>
          </form>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Search Radius (auto-expands if sparse):
            </span>
            <div class="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800" role="group" aria-label="Search radius">
              ${RADIUS_OPTIONS_KM.map(km => `
                <button
                  type="button"
                  data-radius-km="${km}"
                  class="btn-radius-option px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    this.searchRadiusKm === km
                      ? "bg-emerald-600 text-white shadow-sm"
                      : "text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50"
                  }"
                >
                  ${km} km
                </button>
              `).join("")}
            </div>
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
              <p id="masjid-radius-subtitle" class="text-xs text-slate-500 dark:text-slate-400">Sorted by closest distance within ${this.searchRadiusKm} km</p>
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
      this.locateAndSearch();
    });

    this.container.querySelector("#btn-retry-masjids")?.addEventListener("click", () => {
      if (isValidLatLng(this.activeLat, this.activeLng)) {
        this.fetchAndRenderMasjids(this.activeLat, this.activeLng);
      } else {
        this.locateAndSearch();
      }
    });

    this.container.querySelector("#masjid-place-search-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      this.handlePlaceSearch();
    });

    this.container.querySelectorAll(".btn-radius-option").forEach(btn => {
      btn.addEventListener("click", () => {
        const nextRadius = Number(btn.getAttribute("data-radius-km"));
        if (!RADIUS_OPTIONS_KM.includes(nextRadius) || nextRadius === this.searchRadiusKm) return;
        this.searchRadiusKm = nextRadius;
        this.updateRadiusControls();
        if (isValidLatLng(this.activeLat, this.activeLng)) {
          this.fetchAndRenderMasjids(this.activeLat, this.activeLng);
        }
      });
    });
  }

  updateRadiusControls(displayRadiusKm = this.searchRadiusKm) {
    this.container?.querySelectorAll(".btn-radius-option").forEach(btn => {
      const km = Number(btn.getAttribute("data-radius-km"));
      const isSelected = km === this.searchRadiusKm;
      btn.className = `btn-radius-option px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
        isSelected
          ? "bg-emerald-600 text-white shadow-sm"
          : "text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50"
      }`;
    });

    const subtitleEl = this.container?.querySelector("#masjid-radius-subtitle");
    if (subtitleEl) {
      subtitleEl.textContent = `Sorted by closest distance within ${displayRadiusKm} km`;
    }
  }

  async handlePlaceSearch() {
    if (this.isSearchingPlace) return;

    const inputEl = this.container?.querySelector("#masjid-place-input");
    const submitBtn = this.container?.querySelector("#btn-search-place");
    const query = inputEl?.value?.trim() || "";

    if (!query) {
      this.setBanner("Enter a town or place name (e.g., Manjeri, Kozhikode) to search nearby Masjids.", "warning", false);
      inputEl?.focus();
      return;
    }

    const activeToken = ++this.searchToken;
    this.isSearchingPlace = true;
    this.isLoadingGps = false;
    if (submitBtn) submitBtn.disabled = true;

    this.setBanner("");
    this.updateGpsStatus(`Searching "${query}"...`, "neutral");
    this.renderMasjidListLoading(`Locating ${query}...`);

    try {
      const place = await geocodePlace(query);
      if (activeToken !== this.searchToken) return;

      this.activeLat = place.lat;
      this.activeLng = place.lng;
      this.activePlaceLabel = place.label;
      this.gpsAccuracy = null;
      this.isGpsLive = false;

      this.updateGpsStatus(`Selected Area: ${place.label}`, "active");
      this.updateGoogleMapsShortcut(place.lat, place.lng);
      this.updateUserLocationOnMap(place.lat, place.lng, null, false, `Searched Area: ${place.label}`);
      await this.fetchAndRenderMasjids(place.lat, place.lng, activeToken);
    } catch (err) {
      if (activeToken !== this.searchToken) return;
      this.updateGpsStatus("Area search failed", "error");
      this.setBanner(err?.message || "Could not find that place. Try another town or area name.", "error", false);
      this.renderMasjidListError();
    } finally {
      this.isSearchingPlace = false;
      if (submitBtn) submitBtn.disabled = false;
    }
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
      this.bannerType = "";
      banner.classList.add("hidden");
      return;
    }

    this.bannerType = type;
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

  locateAndSearch() {
    if (this.isLoadingGps) return;

    const activeToken = ++this.searchToken;

    if (!("geolocation" in navigator)) {
      this.handleGpsFallback("GPS is not supported by your browser. Search your town above or browse Masjids near your saved city.", activeToken);
      return;
    }

    this.isLoadingGps = true;
    this.activePlaceLabel = "";
    this.setBanner("");
    this.updateGpsStatus("Detecting high-accuracy GPS location...", "neutral");
    this.renderMasjidListLoading("Acquiring your GPS position...");

    navigator.geolocation.getCurrentPosition(
      (position) => {
        this.isLoadingGps = false;
        if (activeToken !== this.searchToken) return;

        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const accuracy = Number(position.coords.accuracy) || 50;

        if (!isValidLatLng(lat, lng)) {
          this.handleGpsFallback("Received invalid GPS coordinates. Using saved location instead.", activeToken);
          return;
        }

        this.activeLat = lat;
        this.activeLng = lng;
        this.gpsAccuracy = accuracy;
        this.isGpsLive = true;

        const isCoarseLocation = accuracy > COARSE_GPS_THRESHOLD_M;
        if (isCoarseLocation) {
          const approxKm = (accuracy / 1000).toFixed(0);
          this.updateGpsStatus(`Approximate IP/Network Location (±${approxKm} km)`, "warning");
          this.setBanner(
            `Your device reported an approximate location (±${approxKm} km). Type your town or locality in the search bar above for exact local Juma Masjids.`,
            "warning",
            false
          );
        } else {
          this.updateGpsStatus(`GPS Active (±${Math.round(accuracy)} m)`, "active");
          this.setBanner("");
        }

        this.updateGoogleMapsShortcut(lat, lng);
        this.updateUserLocationOnMap(lat, lng, accuracy, true);
        this.fetchAndRenderMasjids(lat, lng, activeToken);
      },
      (error) => {
        this.isLoadingGps = false;
        if (activeToken !== this.searchToken) return;

        let reason = "Unable to detect GPS location. Search your town above or browse near your saved location.";
        if (error.code === error.PERMISSION_DENIED) {
          reason = "GPS permission was denied. Search your town above, or enable location access and tap Refresh GPS.";
        } else if (error.code === error.POSITION_UNAVAILABLE) {
          reason = "GPS signal is unavailable right now. Search your town above or browse near your saved location.";
        } else if (error.code === error.TIMEOUT) {
          reason = "GPS request timed out. Search your town above or browse near your saved location.";
        }
        this.handleGpsFallback(reason, activeToken);
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
      }
    );
  }

  handleGpsFallback(message, activeToken = this.searchToken) {
    const saved = Storage.getLocation();
    this.activeLat = saved.lat;
    this.activeLng = saved.lng;
    this.activePlaceLabel = saved.cityName || "Saved Location";
    this.gpsAccuracy = null;
    this.isGpsLive = false;

    this.updateGpsStatus(`Fallback: ${this.activePlaceLabel}`, "warning");
    this.setBanner(message, "warning", false);
    this.updateGoogleMapsShortcut(saved.lat, saved.lng);
    this.updateUserLocationOnMap(saved.lat, saved.lng, null, false, `Saved Location: ${this.activePlaceLabel}`);
    this.fetchAndRenderMasjids(saved.lat, saved.lng, activeToken);
  }

  updateGoogleMapsShortcut(lat, lng) {
    const shortcutBtn = this.container?.querySelector("#btn-google-maps-masjids");
    if (!shortcutBtn) return;
    shortcutBtn.setAttribute("href", getGoogleMapsSearchUrl(lat, lng));
  }

  updateUserLocationOnMap(lat, lng, accuracy, isLive, customLabel = "") {
    if (!this.map || typeof L === "undefined") return;

    const userPos = [lat, lng];
    const zoom = RADIUS_ZOOM_LEVELS[this.searchRadiusKm] ?? 13;
    this.map.setView(userPos, zoom);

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

    const popupLabel = customLabel || (isLive ? "Your Live GPS Location" : "Saved Location (Fallback)");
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

  async fetchAndRenderMasjids(lat, lng, expectedToken = null) {
    const activeToken = expectedToken ?? ++this.searchToken;
    this.effectiveRadiusKm = this.searchRadiusKm;
    if (this.bannerType === "info" || this.bannerType === "error") {
      this.setBanner("");
    }
    this.updateRadiusControls(this.searchRadiusKm);
    this.renderMasjidListLoading(`Searching Juma Masjids & mosques within ${this.searchRadiusKm} km...`);

    try {
      const { masjids, effectiveRadiusKm, autoExpanded } = await searchNearbyMasjids(lat, lng, this.searchRadiusKm);
      if (activeToken !== this.searchToken) return;

      this.masjids = masjids;
      this.effectiveRadiusKm = effectiveRadiusKm;
      this.updateRadiusControls(effectiveRadiusKm);

      if (autoExpanded) {
        const bannerEl = this.container?.querySelector("#masjid-alert-banner");
        if (bannerEl?.classList.contains("hidden")) {
          this.setBanner(
            `No mosques found within ${this.searchRadiusKm} km — auto-expanded search to ${effectiveRadiusKm} km.`,
            "info",
            false
          );
        }
        if (this.map) {
          this.map.setView([lat, lng], RADIUS_ZOOM_LEVELS[effectiveRadiusKm] ?? 11);
        }
      } else if (this.map) {
        this.map.setView([lat, lng], RADIUS_ZOOM_LEVELS[this.searchRadiusKm] ?? 13);
      }

      this.renderMosqueMarkers();
      this.renderMasjidList();
    } catch (err) {
      if (activeToken !== this.searchToken) return;

      console.error("Failed to fetch nearby Masjids:", err);
      this.masjids = [];
      this.clearMosqueMarkers();
      this.setBanner(
        err?.message || "Could not load nearby mosques from OpenStreetMap. Please check your internet connection.",
        "error",
        true
      );
      this.renderMasjidListError();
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
        <p class="text-xs text-slate-500 dark:text-slate-400">Tap Retry above, search your town, or tap Refresh GPS.</p>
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
          <p class="text-sm font-bold text-slate-700 dark:text-slate-200">No mosques found within ${this.effectiveRadiusKm} km</p>
          <p class="text-xs text-slate-500 dark:text-slate-400">Try searching a nearby major town above, or tap Search Masjids on Google Maps.</p>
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
