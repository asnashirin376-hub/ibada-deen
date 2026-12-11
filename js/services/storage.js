// LocalStorage & SessionStorage Safe Management Service for Ibadah Daily
const STORAGE_KEYS = {
  THEME: "ibadah_theme",
  TASBEEH_STATE: "ibadah_tasbeeh_state",
  CUSTOM_DHIKRS: "ibadah_custom_dhikrs",
  DHIKR_COUNTS: "ibadah_dhikr_counts",
  BOOKMARKS: "ibadah_bookmarks",
  LAST_READ: "ibadah_last_read",
  SETTINGS: "ibadah_settings",
  LOCATION: "ibadah_location",
  HISTORY: "ibadah_tasbeeh_history",
  NOTIFICATIONS: "ibadah_notifications",
  HABITS: "ibadah_daily_habits",
  GEMINI_API_KEY: "ibadah_gemini_api_key",
  AI_CHAT_HISTORY: "ibadah_ai_chat_history"
};

function getDefaultLocalStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function getDefaultSessionStorage() {
  try {
    return globalThis.sessionStorage || null;
  } catch {
    return null;
  }
}

function safeGetItem(key, fallback = null, storageArea = getDefaultLocalStorage()) {
  try {
    if (!storageArea) return fallback;
    const val = storageArea.getItem(key);
    return val !== null ? val : fallback;
  } catch (err) {
    console.warn(`Storage read failed for "${key}":`, err);
    return fallback;
  }
}

function safeSetItem(key, value, storageArea = getDefaultLocalStorage()) {
  try {
    if (!storageArea) return false;
    storageArea.setItem(key, String(value));
    return true;
  } catch (err) {
    console.warn(`Storage write failed for "${key}":`, err);
    return false;
  }
}

function safeRemoveItem(key, storageArea = getDefaultLocalStorage()) {
  try {
    if (!storageArea) return false;
    storageArea.removeItem(key);
    return true;
  } catch (err) {
    console.warn(`Storage remove failed for "${key}":`, err);
    return false;
  }
}

function safeGetJson(key, fallback, storageArea = getDefaultLocalStorage()) {
  try {
    if (!storageArea) return fallback;
    const raw = storageArea.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object") {
      return fallback;
    }
    if (Array.isArray(fallback) && !Array.isArray(parsed)) {
      return fallback;
    }
    return parsed;
  } catch (err) {
    console.warn(`Corrupted JSON in storage for "${key}", using fallback:`, err);
    return fallback;
  }
}

function safeSetJson(key, value, storageArea = getDefaultLocalStorage()) {
  try {
    if (!storageArea) return false;
    storageArea.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.warn(`Storage JSON write failed for "${key}":`, err);
    return false;
  }
}

export const Storage = {
  safeSessionGet(key, fallback = null) {
    return safeGetJson(key, fallback, getDefaultSessionStorage());
  },

  safeSessionSet(key, value) {
    return safeSetJson(key, value, getDefaultSessionStorage());
  },

  getTheme() {
    const theme = safeGetItem(STORAGE_KEYS.THEME, "light");
    return theme === "dark" ? "dark" : "light";
  },

  setTheme(theme) {
    safeSetItem(STORAGE_KEYS.THEME, theme === "dark" ? "dark" : "light");
  },

  getSettings() {
    return safeGetJson(STORAGE_KEYS.SETTINGS, {
      sound: true,
      vibrate: true,
      calcMethod: 2, // ISNA
      madhab: "Shafi",
      arabicFontSize: 26,
      translationFontSize: 15
    });
  },

  saveSettings(settings) {
    safeSetJson(STORAGE_KEYS.SETTINGS, settings);
  },

  getLocation() {
    const fallback = {
      lat: 21.4225, // Fallback to Mecca
      lng: 39.8262,
      cityName: "Makkah Al-Mukarramah",
      country: "Saudi Arabia",
      isAuto: false
    };
    const loc = safeGetJson(STORAGE_KEYS.LOCATION, fallback);
    if (
      typeof loc.lat !== "number" ||
      typeof loc.lng !== "number" ||
      !Number.isFinite(loc.lat) ||
      !Number.isFinite(loc.lng)
    ) {
      return fallback;
    }
    return loc;
  },

  saveLocation(location) {
    safeSetJson(STORAGE_KEYS.LOCATION, location);
  },

  getCustomDhikrs() {
    return safeGetJson(STORAGE_KEYS.CUSTOM_DHIKRS, []);
  },

  saveCustomDhikr(dhikr) {
    const dhikrs = this.getCustomDhikrs();
    dhikrs.unshift(dhikr);
    safeSetJson(STORAGE_KEYS.CUSTOM_DHIKRS, dhikrs);
    return dhikrs;
  },

  deleteCustomDhikr(id) {
    const dhikrs = this.getCustomDhikrs().filter(d => d && d.id !== id);
    safeSetJson(STORAGE_KEYS.CUSTOM_DHIKRS, dhikrs);
    return dhikrs;
  },

  getDhikrCounts() {
    return safeGetJson(STORAGE_KEYS.DHIKR_COUNTS, {});
  },

  saveDhikrCount(dhikrId, count) {
    const counts = this.getDhikrCounts();
    counts[dhikrId] = count;
    safeSetJson(STORAGE_KEYS.DHIKR_COUNTS, counts);
  },

  getTasbeehActive() {
    return safeGetJson(STORAGE_KEYS.TASBEEH_STATE, {
      activeId: "s_1",
      customTarget: 33,
      totalLifetimeCount: 0
    });
  },

  saveTasbeehActive(state) {
    safeSetJson(STORAGE_KEYS.TASBEEH_STATE, state);
  },

  getBookmarks() {
    return safeGetJson(STORAGE_KEYS.BOOKMARKS, []);
  },

  toggleBookmark(bookmark) {
    const bookmarks = this.getBookmarks();
    const index = bookmarks.findIndex(b => b && b.surah === bookmark.surah && b.ayah === bookmark.ayah);
    if (index >= 0) {
      bookmarks.splice(index, 1);
    } else {
      bookmarks.unshift(bookmark);
    }
    safeSetJson(STORAGE_KEYS.BOOKMARKS, bookmarks);
    return bookmarks;
  },

  getLastRead() {
    return safeGetJson(STORAGE_KEYS.LAST_READ, {
      surahNumber: 1,
      surahName: "Al-Fatihah",
      ayahNumber: 1
    });
  },

  setLastRead(surahNumber, surahName, ayahNumber) {
    safeSetJson(STORAGE_KEYS.LAST_READ, { surahNumber, surahName, ayahNumber });
  },

  getTasbeehHistory() {
    return safeGetJson(STORAGE_KEYS.HISTORY, []);
  },

  saveTasbeehSession(session) {
    const history = this.getTasbeehHistory();
    const existingIndex = history.findIndex(s => s && s.id === session.id);
    if (existingIndex >= 0) {
      history[existingIndex] = { ...history[existingIndex], ...session };
    } else {
      history.unshift(session);
    }
    if (history.length > 150) {
      history.pop();
    }
    safeSetJson(STORAGE_KEYS.HISTORY, history);
    return history;
  },

  deleteTasbeehSession(sessionId) {
    const history = this.getTasbeehHistory().filter(s => s && s.id !== sessionId);
    safeSetJson(STORAGE_KEYS.HISTORY, history);
    return history;
  },

  clearTasbeehHistory() {
    safeRemoveItem(STORAGE_KEYS.HISTORY);
    return [];
  },

  getNotificationSettings() {
    return safeGetJson(STORAGE_KEYS.NOTIFICATIONS, {
      enabled: false,
      fajr: true,
      dhuhr: true,
      asr: true,
      maghrib: true,
      isha: true,
      morningDhikr: true,
      eveningDhikr: true,
      morningTime: "06:30",
      eveningTime: "17:30"
    });
  },

  saveNotificationSettings(settings) {
    safeSetJson(STORAGE_KEYS.NOTIFICATIONS, settings);
  },

  getAllDailyHabits() {
    return safeGetJson(STORAGE_KEYS.HABITS, {});
  },

  getDailyHabits(dateKey) {
    const all = this.getAllDailyHabits();
    return all[dateKey] || {
      fajr: false,
      dhuhr: false,
      asr: false,
      maghrib: false,
      isha: false,
      morningAdhkar: false,
      eveningAdhkar: false,
      tahajjud: false,
      duha: false,
      quran: false,
      sadaqah: false
    };
  },

  saveDailyHabits(dateKey, habits) {
    const all = this.getAllDailyHabits();
    all[dateKey] = habits;
    safeSetJson(STORAGE_KEYS.HABITS, all);
  },

  getWeeklyAnalytics() {
    const history = this.getTasbeehHistory();
    const habitsAll = this.getAllDailyHabits();
    const result = [];

    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateKey = d.toISOString().split("T")[0];
      const dayLabel = d.toLocaleDateString("en-US", { weekday: "short" });

      const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const dayEnd = dayStart + 86400000;
      const daySessions = history.filter(s => s && s.timestamp >= dayStart && s.timestamp < dayEnd);
      const totalCount = daySessions.reduce((sum, s) => sum + (s.completedCount || 0), 0);

      const dayHabits = habitsAll[dateKey] || {};
      const habitsCompleted = Object.values(dayHabits).filter(Boolean).length;

      result.push({
        dateKey,
        dayLabel,
        totalCount,
        habitsCompleted,
        sessionsCount: daySessions.length
      });
    }

    return result;
  },

  getMonthlyAnalytics() {
    const history = this.getTasbeehHistory();
    const habitsAll = this.getAllDailyHabits();
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    const monthStart = new Date(currentYear, currentMonth, 1).getTime();
    const monthEnd = new Date(currentYear, currentMonth + 1, 0, 23, 59, 59).getTime();

    const monthSessions = history.filter(s => s && s.timestamp >= monthStart && s.timestamp <= monthEnd);
    const totalRecitations = monthSessions.reduce((sum, s) => sum + (s.completedCount || 0), 0);
    const completedSessions = monthSessions.filter(s => s.status === "completed").length;

    let streak = 0;
    for (let i = 0; i < 60; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateKey = d.toISOString().split("T")[0];
      const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const dayEnd = dayStart + 86400000;

      const hasSession = history.some(s => s && s.timestamp >= dayStart && s.timestamp < dayEnd);
      const habits = habitsAll[dateKey];
      const hasHabits = habits && Object.values(habits).some(Boolean);

      if (hasSession || hasHabits) {
        streak++;
      } else if (i > 0) {
        break;
      }
    }

    return {
      monthName: now.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
      totalRecitations,
      totalSessions: monthSessions.length,
      completedSessions,
      activeStreak: streak,
      dailyAverage: Math.round(totalRecitations / Math.max(1, now.getDate()))
    };
  },

  getGeminiApiKey() {
    return safeGetItem(STORAGE_KEYS.GEMINI_API_KEY, "") || "";
  },

  saveGeminiApiKey(apiKey) {
    return safeSetItem(STORAGE_KEYS.GEMINI_API_KEY, String(apiKey || "").trim());
  },

  clearGeminiApiKey() {
    return safeRemoveItem(STORAGE_KEYS.GEMINI_API_KEY);
  },

  getAiChatHistory() {
    return safeGetJson(STORAGE_KEYS.AI_CHAT_HISTORY, []);
  },

  saveAiChatHistory(messages) {
    const trimmed = Array.isArray(messages) ? messages.slice(-30) : [];
    return safeSetJson(STORAGE_KEYS.AI_CHAT_HISTORY, trimmed);
  },

  clearAiChatHistory() {
    return safeRemoveItem(STORAGE_KEYS.AI_CHAT_HISTORY);
  }
};
