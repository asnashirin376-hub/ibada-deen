// Activities & Tasbeeh Tracker Component
// Features: Dynamic Dhikr Selector, Custom Dhikr Modal, Live SVG Progress Counter,
// Completion Celebration & Sound/Haptics, Scrollable Recitation History,
// Daily 11-Item Habit Checklist, and Daily/Weekly Analytics
import { ADHKAR_CATEGORIES, DEFAULT_ADHKAR } from "../data/adhkar.js";
import { Storage } from "../services/storage.js";
import { sounds } from "../services/soundEffects.js";

const MAX_TARGET = 1000000;
const MAX_NAME_LENGTH = 80;
const MAX_ARABIC_LENGTH = 300;
const RING_RADIUS = 88;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const HABIT_GROUPS = [
  {
    title: "5 Obligatory Prayers (Fard)",
    subtitle: "Daily Salah tracker",
    items: [
      { key: "fajr", label: "Fajr", sublabel: "Dawn prayer", icon: "sunrise" },
      { key: "dhuhr", label: "Dhuhr", sublabel: "Midday prayer", icon: "sun" },
      { key: "asr", label: "Asr", sublabel: "Afternoon prayer", icon: "sun-medium" },
      { key: "maghrib", label: "Maghrib", sublabel: "Sunset prayer", icon: "sunset" },
      { key: "isha", label: "Isha", sublabel: "Night prayer", icon: "moon" }
    ]
  },
  {
    title: "Sunnah & Daily Spiritual Deeds",
    subtitle: "Consistent daily ibadah",
    items: [
      { key: "morningAdhkar", label: "Morning Adhkar", sublabel: "Protection & remembrance", icon: "sparkles" },
      { key: "eveningAdhkar", label: "Evening Adhkar", sublabel: "Gratitude & refuge", icon: "shield-check" },
      { key: "tahajjud", label: "Tahajjud / Qiyam", sublabel: "Night voluntary prayer", icon: "star" },
      { key: "duha", label: "Salat al-Duha", sublabel: "Forenoon Sunnah prayer", icon: "sun-dim" },
      { key: "quran", label: "Daily Quran Reading", sublabel: "Recitation & reflection", icon: "book-open" },
      { key: "sadaqah", label: "Sadaqah / Charity", sublabel: "Giving or kind act", icon: "heart-handshake" }
    ]
  }
];

const TOTAL_HABITS_COUNT = HABIT_GROUPS.reduce((sum, g) => sum + g.items.length, 0);

function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/`/g, "&#96;");
}

function sanitizeText(value, maxLength = MAX_NAME_LENGTH) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function parseSafeInt(value, min, max, fallback) {
  const num = Number.parseInt(String(value), 10);
  if (!Number.isFinite(num) || Number.isNaN(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function getTodayDateKey() {
  return new Date().toISOString().split("T")[0];
}

function formatDateTime(timestamp) {
  if (!timestamp || !Number.isFinite(Number(timestamp))) return "Unknown time";
  try {
    return new Date(Number(timestamp)).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit"
    });
  } catch {
    return "Unknown time";
  }
}

export class TasbeehTab {
  constructor(app) {
    this.app = app;
    this.container = document.getElementById("tab-tasbeeh");
    this.activeView = "counter"; // "counter" | "checklist" | "analytics"
    this.activeCategory = "all";
    this.historyFilter = "all"; // "all" | "completed" | "in_progress"
    this.selectedHabitDate = getTodayDateKey();
    this.navigationHistory = [];

    this.customDhikrs = [];
    this.activeDhikr = null;
    this.activeDhikrId = Storage.getTasbeehActive()?.activeId || "s_1";
    this.currentCount = 0;
    this.currentTarget = 33;
    this.currentSessionId = null;
    this.isCompletedAlertShown = false;
    this.isCustomModalOpen = false;

    this.celebrationTimer = null;
    this.toastTimer = null;
    this.keydownHandler = null;
    this.delegatedClickHandler = null;
    this.delegatedKeydownHandler = null;

    this.syncActiveDhikrState();
    this.bindDelegatedManualCountEvents();
  }

  getAllDhikrs() {
    const rawCustom = Storage.getCustomDhikrs();
    const safeCustom = Array.isArray(rawCustom)
      ? rawCustom
          .filter(d => d && typeof d === "object" && d.id)
          .map(d => ({
            id: sanitizeText(String(d.id), 64),
            category: "custom",
            title: sanitizeText(d.title || d.name || "Custom Dhikr", MAX_NAME_LENGTH) || "Custom Dhikr",
            arabic: sanitizeText(d.arabic || "", MAX_ARABIC_LENGTH),
            transliteration: sanitizeText(d.transliteration || "", 200),
            translation: sanitizeText(d.translation || "", 240),
            target: parseSafeInt(d.target, 1, MAX_TARGET, 33),
            isCustom: true,
            createdAt: Number(d.createdAt) || Date.now()
          }))
      : [];

    this.customDhikrs = safeCustom;
    return [...DEFAULT_ADHKAR, ...safeCustom];
  }

  getDhikrTitle(dhikr) {
    if (!dhikr) return "Tasbeeh";
    return sanitizeText(dhikr.title || dhikr.name || "Tasbeeh", MAX_NAME_LENGTH) || "Tasbeeh";
  }

  getCategoryLabel(category) {
    if (category === "custom") return "CUSTOM";
    const found = ADHKAR_CATEGORIES.find(c => c.id === category);
    if (found) return found.name.replace(/\s*\(.*?\)/g, "").toUpperCase();
    return (category || "GENERAL").toUpperCase();
  }

  syncActiveDhikrState() {
    const allDhikrs = this.getAllDhikrs();
    this.activeDhikr =
      allDhikrs.find(d => d.id === this.activeDhikrId) ||
      allDhikrs.find(d => d.id === "s_1") ||
      allDhikrs[0] ||
      null;

    if (this.activeDhikr) {
      this.activeDhikrId = this.activeDhikr.id;
      this.currentTarget = parseSafeInt(this.activeDhikr.target, 1, MAX_TARGET, 33);
      const counts = Storage.getDhikrCounts() || {};
      this.currentCount = parseSafeInt(counts[this.activeDhikrId], 0, MAX_TARGET, 0);
      this.isCompletedAlertShown = this.currentCount >= this.currentTarget;

      // Restore matching in-progress session if present
      const history = Storage.getTasbeehHistory() || [];
      const activeSession = history.find(
        s => s && s.dhikrId === this.activeDhikrId && s.status === "in_progress"
      );
      this.currentSessionId = activeSession ? activeSession.id : null;
    } else {
      this.currentTarget = 33;
      this.currentCount = 0;
      this.currentSessionId = null;
      this.isCompletedAlertShown = false;
    }
  }

  persistActiveSelection() {
    const prev = Storage.getTasbeehActive() || {};
    Storage.saveTasbeehActive({
      ...prev,
      activeId: this.activeDhikrId,
      customTarget: this.currentTarget
    });
  }

  pushNavigationState(view) {
    if (this.activeView === view) return;
    this.navigationHistory.push(this.activeView);
    this.activeView = view;
    this.render();
  }

  popNavigationState() {
    if (this.navigationHistory.length > 0) {
      this.activeView = this.navigationHistory.pop();
      this.render();
    } else if (this.app && typeof this.app.switchTab === "function") {
      this.app.switchTab("home");
    }
  }

  playFeedback(type) {
    const settings = Storage.getSettings() || { sound: true, vibrate: true };
    if (type === "complete") {
      if (settings.sound !== false) sounds.playCelebrationChime();
      if (settings.vibrate !== false) sounds.vibrate([40, 60, 80]);
    } else {
      if (settings.sound !== false) sounds.playBeadClick();
      if (settings.vibrate !== false) sounds.vibrate(15);
    }
  }

  selectDhikr(dhikrId) {
    const allDhikrs = this.getAllDhikrs();
    const found = allDhikrs.find(d => d.id === dhikrId);
    if (!found) return;

    this.activeDhikrId = found.id;
    this.persistActiveSelection();
    this.syncActiveDhikrState();
    this.render();
  }

  saveProgressAndCheckCompletion({ isNewTap = false, delta = 0 } = {}) {
    if (!this.activeDhikr) return;

    Storage.saveDhikrCount(this.activeDhikrId, this.currentCount);

    // Update lifetime count in active state
    if (delta > 0) {
      const state = Storage.getTasbeehActive() || {};
      Storage.saveTasbeehActive({
        ...state,
        activeId: this.activeDhikrId,
        customTarget: this.currentTarget,
        totalLifetimeCount: (Number(state.totalLifetimeCount) || 0) + delta
      });
    }

    const reachedTarget = this.currentCount >= this.currentTarget;
    const title = this.getDhikrTitle(this.activeDhikr);

    if (this.currentCount > 0) {
      if (!this.currentSessionId) {
        this.currentSessionId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      }

      const sessionStatus = reachedTarget ? "completed" : "in_progress";
      Storage.saveTasbeehSession({
        id: this.currentSessionId,
        dhikrId: this.activeDhikrId,
        title,
        arabic: this.activeDhikr.arabic || "",
        target: this.currentTarget,
        completedCount: this.currentCount,
        status: sessionStatus,
        timestamp: Date.now()
      });
    }

    if (reachedTarget && !this.isCompletedAlertShown) {
      this.isCompletedAlertShown = true;
      this.playFeedback("complete");
      this.showCelebrationBanner(title, this.currentCount, this.currentTarget);
      this.refreshHistorySection();
    } else if (isNewTap) {
      this.playFeedback("tap");
      // Refresh history when a brand-new in-progress session starts
      if (this.currentCount === 1) {
        this.refreshHistorySection();
      }
    }
  }

  incrementCounter() {
    if (this.currentCount >= MAX_TARGET) return;
    this.currentCount += 1;
    this.saveProgressAndCheckCompletion({ isNewTap: true, delta: 1 });
    this.updateCounterVisuals();
  }

  resetCounter({ startNewRound = false } = {}) {
    this.currentCount = 0;
    this.currentSessionId = null;
    this.isCompletedAlertShown = false;
    Storage.saveDhikrCount(this.activeDhikrId, 0);
    if (startNewRound) {
      this.hideCelebrationBanner();
      this.showInlineToast("Started a fresh round. Bismillah!");
    }
    this.render();
  }

  bindDelegatedManualCountEvents() {
    if (!this.container) {
      this.container = document.getElementById("tab-tasbeeh");
    }
    if (!this.container) return;

    if (!this.delegatedClickHandler) {
      this.delegatedClickHandler = e => {
        const saveBtn = e.target?.closest?.("#btn-save-manual-count");
        if (!saveBtn || !this.container.contains(saveBtn)) return;
        e.preventDefault();
        const input = this.container.querySelector("#input-manual-count");
        if (!input) return;
        this.applyManualCount(input.value);
      };
      this.container.addEventListener("click", this.delegatedClickHandler);
    }

    if (!this.delegatedKeydownHandler) {
      this.delegatedKeydownHandler = e => {
        if (e.key !== "Enter") return;
        const input = e.target?.closest?.("#input-manual-count");
        if (!input || !this.container.contains(input)) return;
        e.preventDefault();
        this.applyManualCount(input.value);
      };
      this.container.addEventListener("keydown", this.delegatedKeydownHandler);
    }
  }

  applyManualCount(rawValue) {
    const addVal = parseInt(String(rawValue ?? "").trim(), 10);
    if (!Number.isSafeInteger(addVal) || addVal <= 0 || addVal > MAX_TARGET) {
      this.showInlineToast("Please enter a valid whole number between 1 and 1,000,000.", "error");
      return false;
    }

    const baseCount = Number(this.currentCount) || 0;
    if (baseCount + addVal > MAX_TARGET) {
      const maxAddable = MAX_TARGET - baseCount;
      this.showInlineToast(
        `Adding ${addVal.toLocaleString()} exceeds the maximum count of ${MAX_TARGET.toLocaleString()} (max addable: ${maxAddable.toLocaleString()}).`,
        "error"
      );
      return false;
    }

    this.currentCount = baseCount + addVal;

    const manualInput = this.container?.querySelector("#input-manual-count");
    if (manualInput) {
      manualInput.value = "";
    }

    console.log("[Tasbeeh] Added manual count:", addVal, "-> New total:", this.currentCount);

    const wasAlertShown = this.isCompletedAlertShown;
    this.updateCounterVisuals();
    this.saveProgressAndCheckCompletion({ isNewTap: false, delta: addVal });

    const triggeredCelebration = this.currentCount >= this.currentTarget && !wasAlertShown;
    if (!triggeredCelebration) {
      this.refreshHistorySection();
      this.showInlineToast(
        `Added ${addVal.toLocaleString()} to count! Total: ${this.currentCount.toLocaleString()}`
      );
    }

    return true;
  }

  updateCounterVisuals() {
    const countEl = this.container.querySelector("#counter-display-value");
    const targetBadgeEl = this.container.querySelector("#counter-target-inline");
    const remainingEl = this.container.querySelector("#counter-remaining-value");
    const ringEl = this.container.querySelector("#counter-progress-ring");
    const barEl = this.container.querySelector("#counter-progress-bar");
    const percentEl = this.container.querySelector("#counter-percent-label");
    const tapBtn = this.container.querySelector("#btn-increment-counter");
    const newRoundBtn = this.container.querySelector("#btn-new-round");

    const pct = Math.min(100, Math.round((this.currentCount / Math.max(1, this.currentTarget)) * 100));
    const remaining = Math.max(0, this.currentTarget - this.currentCount);
    const offset = RING_CIRCUMFERENCE - (pct / 100) * RING_CIRCUMFERENCE;
    const isComplete = this.currentCount >= this.currentTarget;

    if (countEl) countEl.textContent = this.currentCount.toLocaleString();
    if (targetBadgeEl) targetBadgeEl.textContent = `/ ${this.currentTarget.toLocaleString()}`;
    if (remainingEl) remainingEl.textContent = remaining.toLocaleString();
    if (percentEl) percentEl.textContent = `${pct}%`;

    if (ringEl) {
      ringEl.style.strokeDashoffset = String(offset);
      ringEl.classList.toggle("text-amber-400", isComplete);
      ringEl.classList.toggle("text-emerald-500", !isComplete);
    }

    if (barEl) {
      barEl.style.width = `${pct}%`;
      barEl.classList.toggle("bg-amber-500", isComplete);
      barEl.classList.toggle("bg-emerald-600", !isComplete);
    }

    if (tapBtn) {
      tapBtn.classList.toggle("ring-4", isComplete);
      tapBtn.classList.toggle("ring-amber-400/50", isComplete);
    }

    if (newRoundBtn) {
      newRoundBtn.classList.toggle("hidden", !isComplete);
    }
  }

  showCelebrationBanner(title, count, target) {
    const banner = this.container.querySelector("#tasbeeh-celebration-banner");
    const headingEl = this.container.querySelector("#celebration-heading");
    const detailEl = this.container.querySelector("#celebration-detail");
    if (!banner || !headingEl || !detailEl) return;

    const messages = [
      "Masha Allah! Target Completed",
      "Alhamdulillah! Keep going"
    ];
    headingEl.textContent = messages[0];
    detailEl.textContent = `Alhamdulillah! Keep going — ${title} (${count.toLocaleString()}/${target.toLocaleString()}) logged to history.`;

    banner.classList.remove("hidden", "opacity-0", "translate-y-4");
    banner.classList.add("opacity-100", "translate-y-0");

    if (this.celebrationTimer) clearTimeout(this.celebrationTimer);
    this.celebrationTimer = setTimeout(() => {
      this.hideCelebrationBanner();
    }, 5500);
  }

  hideCelebrationBanner() {
    const banner = this.container.querySelector("#tasbeeh-celebration-banner");
    if (!banner) return;
    banner.classList.add("opacity-0", "translate-y-4");
    setTimeout(() => {
      banner.classList.add("hidden");
    }, 200);
  }

  showInlineToast(message, variant = "info") {
    const toast = this.container.querySelector("#tasbeeh-inline-toast");
    const textEl = this.container.querySelector("#tasbeeh-inline-toast-text");
    if (!toast || !textEl) return;

    textEl.textContent = message;
    toast.classList.remove(
      "hidden",
      "bg-emerald-900",
      "bg-red-600",
      "border-emerald-500/40",
      "border-red-400/50"
    );

    if (variant === "error") {
      toast.classList.add("bg-red-600", "border-red-400/50");
    } else {
      toast.classList.add("bg-emerald-900", "border-emerald-500/40");
    }

    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      toast.classList.add("hidden");
    }, 3200);
  }

  getFilteredDhikrs() {
    const allDhikrs = this.getAllDhikrs();
    if (this.activeCategory === "all") return allDhikrs;
    return allDhikrs.filter(d => d.category === this.activeCategory);
  }

  renderHistoryMarkup() {
    const rawHistory = Storage.getTasbeehHistory();
    const history = Array.isArray(rawHistory) ? rawHistory.filter(Boolean) : [];
    const filtered = history.filter(item => {
      if (this.historyFilter === "all") return true;
      return item.status === this.historyFilter;
    });

    if (filtered.length === 0) {
      return `
        <div class="py-10 text-center">
          <div class="w-12 h-12 mx-auto rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mb-3">
            <i data-lucide="history" class="w-6 h-6"></i>
          </div>
          <p class="text-sm font-semibold text-slate-600 dark:text-slate-300">No recitation logs yet</p>
          <p class="text-xs text-slate-400 mt-1">Complete a Dhikr target to see it recorded automatically here.</p>
        </div>
      `;
    }

    return filtered
      .map(item => {
        const safeId = escapeHtml(item.id || "");
        const safeTitle = escapeHtml(sanitizeText(item.title || "Tasbeeh", MAX_NAME_LENGTH) || "Tasbeeh");
        const safeArabic = escapeHtml(sanitizeText(item.arabic || "", 120));
        const count = parseSafeInt(item.completedCount, 0, MAX_TARGET, 0);
        const target = parseSafeInt(item.target, 1, MAX_TARGET, 33);
        const isCompleted = item.status === "completed";
        const formattedTime = escapeHtml(formatDateTime(item.timestamp));

        return `
          <div class="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-3">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="font-bold text-sm text-slate-800 dark:text-slate-100 truncate">${safeTitle}</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${
                  isCompleted
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                    : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                }">
                  ${isCompleted ? "Completed" : "In Progress"}
                </span>
              </div>
              ${
                safeArabic
                  ? `<p class="font-arabic text-base text-emerald-700 dark:text-emerald-400 truncate mt-0.5" dir="rtl">${safeArabic}</p>`
                  : ""
              }
              <div class="flex items-center gap-3 mt-1 text-xs text-slate-500 dark:text-slate-400">
                <span class="font-semibold text-slate-700 dark:text-slate-200">${count.toLocaleString()} / ${target.toLocaleString()}</span>
                <span>•</span>
                <span>${formattedTime}</span>
              </div>
            </div>

            <div class="flex items-center gap-1.5 shrink-0">
              ${
                !isCompleted
                  ? `<button type="button" data-resume-session="${safeId}" class="btn-resume-session px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-sm">Resume</button>`
                  : ""
              }
              <button type="button" data-delete-session="${safeId}" title="Remove entry" aria-label="Remove history entry" class="btn-delete-session p-1.5 rounded-xl text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition">
                <i data-lucide="trash-2" class="w-4 h-4"></i>
              </button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  refreshHistorySection() {
    const listEl = this.container.querySelector("#tasbeeh-history-list");
    if (!listEl) return;
    listEl.innerHTML = this.renderHistoryMarkup();
    this.bindHistoryEvents();
    if (window.lucide) window.lucide.createIcons();
  }

  renderChecklistView() {
    const habits = Storage.getDailyHabits(this.selectedHabitDate);
    const completedCount = Object.values(habits).filter(Boolean).length;
    const pct = Math.round((completedCount / TOTAL_HABITS_COUNT) * 100);
    const todayKey = getTodayDateKey();
    const isToday = this.selectedHabitDate === todayKey;

    return `
      <div class="space-y-5">
        <!-- Date & Progress Header Card -->
        <div class="bg-white dark:bg-slate-800/90 rounded-3xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700 shadow-md">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span class="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">Daily Ibadah Checklist</span>
              <h2 class="text-xl font-bold text-slate-800 dark:text-slate-100 mt-0.5">Prayers & Sunnah Deeds</h2>
              <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Track your 5 obligatory prayers and 6 daily spiritual habits.</p>
            </div>

            <div class="flex items-center gap-2">
              <button id="btn-habit-prev-day" type="button" title="Previous day" class="p-2 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition">
                <i data-lucide="chevron-left" class="w-4 h-4"></i>
              </button>
              <input id="habit-date-picker" type="date" max="${escapeHtml(todayKey)}" value="${escapeHtml(this.selectedHabitDate)}" class="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-emerald-500" />
              <button id="btn-habit-next-day" type="button" title="Next day" ${isToday ? "disabled" : ""} class="p-2 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition disabled:opacity-40 disabled:cursor-not-allowed">
                <i data-lucide="chevron-right" class="w-4 h-4"></i>
              </button>
              ${
                !isToday
                  ? `<button id="btn-habit-today" type="button" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition">Today</button>`
                  : ""
              }
            </div>
          </div>

          <div class="mt-5 p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700/70">
            <div class="flex items-center justify-between text-xs font-bold mb-2">
              <span id="checklist-summary-label" class="text-slate-700 dark:text-slate-200">${completedCount}/${TOTAL_HABITS_COUNT} Completed • ${pct}%</span>
              <span class="text-emerald-700 dark:text-emerald-400">${completedCount === TOTAL_HABITS_COUNT ? "Masha Allah! Complete Day" : `${TOTAL_HABITS_COUNT - completedCount} remaining`}</span>
            </div>
            <div class="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
              <div id="checklist-progress-bar" class="h-full rounded-full transition-all duration-300 ${completedCount === TOTAL_HABITS_COUNT ? "bg-amber-500" : "bg-emerald-600"}" style="width: ${pct}%"></div>
            </div>
          </div>
        </div>

        <!-- Habit Groups -->
        ${HABIT_GROUPS.map(group => `
          <div class="bg-white dark:bg-slate-800/90 rounded-3xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700 shadow-md">
            <div class="mb-4">
              <h3 class="text-base font-bold text-slate-800 dark:text-slate-100">${escapeHtml(group.title)}</h3>
              <p class="text-xs text-slate-500 dark:text-slate-400">${escapeHtml(group.subtitle)}</p>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              ${group.items
                .map(item => {
                  const checked = Boolean(habits[item.key]);
                  return `
                    <label class="habit-item-card flex items-center justify-between gap-3 p-3.5 rounded-2xl border cursor-pointer transition-all ${
                      checked
                        ? "bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-400/60 dark:border-emerald-700"
                        : "bg-slate-50/70 dark:bg-slate-900/60 border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-400/50"
                    }">
                      <div class="flex items-center gap-3 min-w-0">
                        <div class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          checked
                            ? "bg-emerald-600 text-white"
                            : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700"
                        }">
                          <i data-lucide="${escapeHtml(item.icon)}" class="w-4 h-4"></i>
                        </div>
                        <div class="min-w-0">
                          <span class="block text-sm font-bold text-slate-800 dark:text-slate-100 truncate">${escapeHtml(item.label)}</span>
                          <span class="block text-[11px] text-slate-500 dark:text-slate-400 truncate">${escapeHtml(item.sublabel)}</span>
                        </div>
                      </div>

                      <input
                        type="checkbox"
                        data-habit-key="${escapeHtml(item.key)}"
                        ${checked ? "checked" : ""}
                        class="habit-checkbox w-5 h-5 rounded-md accent-emerald-600 cursor-pointer shrink-0"
                      />
                    </label>
                  `;
                })
                .join("")}
            </div>
          </div>
        `).join("")}
      </div>
    `;
  }

  renderAnalyticsView() {
    const weekly = Storage.getWeeklyAnalytics() || [];
    const monthly = Storage.getMonthlyAnalytics() || {
      monthName: new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" }),
      totalRecitations: 0,
      totalSessions: 0,
      completedSessions: 0,
      activeStreak: 0,
      dailyAverage: 0
    };
    const todayData = weekly[weekly.length - 1] || { totalCount: 0, habitsCompleted: 0, sessionsCount: 0 };
    const weeklyTotal = weekly.reduce((sum, d) => sum + (d.totalCount || 0), 0);
    const maxDailyCount = Math.max(1, ...weekly.map(d => d.totalCount || 0));

    // Aggregate top Dhikrs from history
    const history = Storage.getTasbeehHistory() || [];
    const byDhikrMap = new Map();
    for (const entry of history) {
      if (!entry) continue;
      const key = sanitizeText(entry.title || "Tasbeeh", MAX_NAME_LENGTH) || "Tasbeeh";
      const prev = byDhikrMap.get(key) || { title: key, count: 0, sessions: 0 };
      prev.count += parseSafeInt(entry.completedCount, 0, MAX_TARGET * 10, 0);
      prev.sessions += 1;
      byDhikrMap.set(key, prev);
    }
    const topDhikrs = Array.from(byDhikrMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
    const maxTopDhikrCount = Math.max(1, ...topDhikrs.map(d => d.count));

    return `
      <div class="space-y-5">
        <!-- Summary KPI Grid -->
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="bg-white dark:bg-slate-800/90 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 shadow-sm">
            <div class="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
              <span>Today's Dhikr</span>
              <i data-lucide="sparkles" class="w-4 h-4 text-emerald-600"></i>
            </div>
            <p class="text-2xl font-extrabold text-slate-800 dark:text-slate-100 mt-2">${Number(todayData.totalCount || 0).toLocaleString()}</p>
            <p class="text-[11px] text-emerald-600 dark:text-emerald-400 mt-0.5 font-semibold">${todayData.sessionsCount || 0} sessions today</p>
          </div>

          <div class="bg-white dark:bg-slate-800/90 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 shadow-sm">
            <div class="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
              <span>Weekly Total</span>
              <i data-lucide="bar-chart-3" class="w-4 h-4 text-amber-500"></i>
            </div>
            <p class="text-2xl font-extrabold text-slate-800 dark:text-slate-100 mt-2">${weeklyTotal.toLocaleString()}</p>
            <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Avg ${Math.round(weeklyTotal / 7).toLocaleString()} / day</p>
          </div>

          <div class="bg-white dark:bg-slate-800/90 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 shadow-sm">
            <div class="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
              <span>${escapeHtml(monthly.monthName)}</span>
              <i data-lucide="award" class="w-4 h-4 text-emerald-600"></i>
            </div>
            <p class="text-2xl font-extrabold text-slate-800 dark:text-slate-100 mt-2">${Number(monthly.totalRecitations || 0).toLocaleString()}</p>
            <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">${Number(monthly.completedSessions || 0)} completed rounds</p>
          </div>

          <div class="bg-white dark:bg-slate-800/90 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 shadow-sm">
            <div class="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
              <span>Active Streak</span>
              <i data-lucide="flame" class="w-4 h-4 text-amber-500"></i>
            </div>
            <p class="text-2xl font-extrabold text-slate-800 dark:text-slate-100 mt-2">${Number(monthly.activeStreak || 0)} <span class="text-sm font-semibold text-slate-500">days</span></p>
            <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Monthly avg ${Number(monthly.dailyAverage || 0).toLocaleString()}/day</p>
          </div>
        </div>

        <!-- Weekly 7-Day Visual Bar Chart -->
        <div class="bg-white dark:bg-slate-800/90 rounded-3xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700 shadow-md">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
            <div>
              <h3 class="text-base font-bold text-slate-800 dark:text-slate-100">7-Day Dhikr & Ibadah Overview</h3>
              <p class="text-xs text-slate-500 dark:text-slate-400">Daily Tasbeeh counts and checklist completion over the last 7 days</p>
            </div>
            <div class="flex items-center gap-3 text-[11px] font-semibold">
              <span class="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span class="w-2.5 h-2.5 rounded-sm bg-emerald-600 inline-block"></span> Past Days
              </span>
              <span class="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span class="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block"></span> Today
              </span>
            </div>
          </div>

          <div class="grid grid-cols-7 gap-2 sm:gap-3 items-end h-52 pt-6 pb-2 px-1 border-b border-slate-200 dark:border-slate-700">
            ${weekly
              .map((day, idx) => {
                const count = Number(day.totalCount || 0);
                const barHeightPct = count > 0 ? Math.max(8, Math.round((count / maxDailyCount) * 100)) : 4;
                const isTodayBar = idx === weekly.length - 1;
                const habitRatio = Math.round(((day.habitsCompleted || 0) / TOTAL_HABITS_COUNT) * 100);

                return `
                  <div class="flex flex-col items-center justify-end h-full gap-1.5">
                    <span class="text-[10px] font-bold ${isTodayBar ? "text-amber-600 dark:text-amber-400" : "text-slate-500 dark:text-slate-400"}">
                      ${count > 0 ? count.toLocaleString() : "0"}
                    </span>
                    <div class="w-full max-w-[38px] flex-1 flex items-end justify-center">
                      <div
                        title="${escapeHtml(day.dayLabel)}: ${count} Dhikr, ${day.habitsCompleted || 0}/${TOTAL_HABITS_COUNT} Habits"
                        class="w-full rounded-t-xl transition-all duration-300 ${
                          count === 0
                            ? "bg-slate-200 dark:bg-slate-700/70"
                            : isTodayBar
                            ? "bg-gradient-to-t from-amber-600 to-amber-400 shadow-sm"
                            : "bg-gradient-to-t from-emerald-800 to-emerald-500"
                        }"
                        style="height: ${barHeightPct}%"
                      ></div>
                    </div>
                    <div class="text-center">
                      <span class="block text-[11px] font-bold ${isTodayBar ? "text-emerald-700 dark:text-emerald-400" : "text-slate-600 dark:text-slate-300"}">${escapeHtml(day.dayLabel)}</span>
                      <span class="block text-[9px] text-slate-400">${day.habitsCompleted || 0}/11</span>
                      <div class="w-8 h-1 rounded-full bg-slate-200 dark:bg-slate-700 mt-0.5 overflow-hidden mx-auto">
                        <div class="h-full bg-emerald-500 rounded-full" style="width: ${habitRatio}%"></div>
                      </div>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>

        <!-- Top Recited Dhikrs Breakdown -->
        <div class="bg-white dark:bg-slate-800/90 rounded-3xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700 shadow-md">
          <h3 class="text-base font-bold text-slate-800 dark:text-slate-100">Most Recited Dhikrs</h3>
          <p class="text-xs text-slate-500 dark:text-slate-400 mb-4">Cumulative counts from your recorded Tasbeeh sessions</p>

          ${
            topDhikrs.length === 0
              ? `<p class="text-xs text-slate-400 py-6 text-center">Start counting in the Tasbeeh tab to build your Dhikr breakdown.</p>`
              : `<div class="space-y-3.5">
                  ${topDhikrs
                    .map(item => {
                      const widthPct = Math.max(6, Math.round((item.count / maxTopDhikrCount) * 100));
                      return `
                        <div>
                          <div class="flex items-center justify-between text-xs mb-1">
                            <span class="font-bold text-slate-700 dark:text-slate-200 truncate pr-2">${escapeHtml(item.title)}</span>
                            <span class="font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">${item.count.toLocaleString()} (${item.sessions}x)</span>
                          </div>
                          <div class="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-900 overflow-hidden">
                            <div class="h-full rounded-full bg-gradient-to-r from-emerald-700 to-emerald-500 transition-all duration-300" style="width: ${widthPct}%"></div>
                          </div>
                        </div>
                      `;
                    })
                    .join("")}
                </div>`
          }
        </div>
      </div>
    `;
  }

  renderCustomDhikrModal() {
    if (!this.isCustomModalOpen) return "";

    return `
      <div id="modal-custom-dhikr" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
        <div class="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 shadow-2xl space-y-4">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2.5">
              <div class="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                <i data-lucide="plus-circle" class="w-5 h-5"></i>
              </div>
              <div>
                <h3 class="text-base font-bold text-slate-800 dark:text-slate-100">Add Custom Dhikr</h3>
                <p class="text-[11px] text-slate-500 dark:text-slate-400">Create a personalized Dhikr & target count</p>
              </div>
            </div>
            <button id="btn-close-custom-modal" type="button" aria-label="Close modal" class="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition">
              <i data-lucide="x" class="w-4 h-4"></i>
            </button>
          </div>

          <form id="form-custom-dhikr" class="space-y-4" novalidate>
            <div>
              <label for="custom-dhikr-name" class="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Dhikr Name <span class="text-red-500">*</span>
              </label>
              <input
                id="custom-dhikr-name"
                type="text"
                maxlength="${MAX_NAME_LENGTH}"
                required
                placeholder="e.g., Astaghfirullah al-Azim"
                class="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label for="custom-dhikr-arabic" class="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Arabic Text <span class="text-slate-400 font-normal">(optional)</span>
              </label>
              <input
                id="custom-dhikr-arabic"
                type="text"
                dir="rtl"
                maxlength="${MAX_ARABIC_LENGTH}"
                placeholder="أَسْتَغْفِرُ اللَّهَ الْعَظِيمَ"
                class="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base font-arabic text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label for="custom-dhikr-target" class="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Target Count <span class="text-red-500">*</span>
              </label>
              <input
                id="custom-dhikr-target"
                type="number"
                min="1"
                max="${MAX_TARGET}"
                value="33"
                required
                class="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
              <div class="flex flex-wrap gap-2 mt-2">
                ${[33, 99, 100, 500, 1000]
                  .map(
                    preset => `
                  <button type="button" data-target-preset="${preset}" class="btn-target-preset px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-emerald-100 dark:hover:bg-emerald-950 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition">
                    ${preset}
                  </button>
                `
                  )
                  .join("")}
              </div>
            </div>

            <p id="custom-dhikr-error" class="hidden text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 px-3 py-2 rounded-xl border border-red-200 dark:border-red-900"></p>

            <div class="flex items-center justify-end gap-2 pt-2">
              <button id="btn-cancel-custom-modal" type="button" class="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition">
                Cancel
              </button>
              <button type="submit" class="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md transition">
                Save Dhikr
              </button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  render() {
    this.syncActiveDhikrState();

    const todayHabits = Storage.getDailyHabits(this.selectedHabitDate);
    const habitsCount = Object.values(todayHabits).filter(Boolean).length;
    const filteredDhikrs = this.getFilteredDhikrs();
    const settings = Storage.getSettings() || { sound: true, vibrate: true };
    const isFeedbackEnabled = settings.sound !== false;

    const activeTitle = this.getDhikrTitle(this.activeDhikr);
    const activeArabic = sanitizeText(this.activeDhikr?.arabic || "", MAX_ARABIC_LENGTH);
    const activeTranslit = sanitizeText(this.activeDhikr?.transliteration || "", 200);
    const activeTranslation = sanitizeText(this.activeDhikr?.translation || "", 240);
    const categoryLabel = this.getCategoryLabel(this.activeDhikr?.category);

    const pct = Math.min(100, Math.round((this.currentCount / Math.max(1, this.currentTarget)) * 100));
    const remaining = Math.max(0, this.currentTarget - this.currentCount);
    const strokeOffset = RING_CIRCUMFERENCE - (pct / 100) * RING_CIRCUMFERENCE;
    const isComplete = this.currentCount >= this.currentTarget;

    const categoriesWithCustom = [
      ...ADHKAR_CATEGORIES,
      { id: "custom", name: `Custom (${this.customDhikrs.length})`, icon: "plus-circle" }
    ];

    this.container.innerHTML = `
      <div class="space-y-5 max-w-4xl mx-auto pb-12 relative">
        <!-- Celebration Popup Banner -->
        <div id="tasbeeh-celebration-banner" class="hidden opacity-0 translate-y-4 fixed bottom-24 md:bottom-8 left-4 right-4 max-w-md mx-auto z-50 bg-gradient-to-r from-emerald-900 via-emerald-800 to-teal-900 text-white rounded-2xl p-4 shadow-2xl border border-amber-400/50 transition-all duration-200">
          <div class="flex items-start gap-3">
            <div class="w-10 h-10 rounded-xl bg-amber-400/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
              <i data-lucide="sparkles" class="w-5 h-5"></i>
            </div>
            <div class="flex-1 min-w-0">
              <h4 id="celebration-heading" class="text-sm font-extrabold text-amber-300">Masha Allah! Target Completed</h4>
              <p id="celebration-detail" class="text-xs text-emerald-100 mt-0.5 leading-relaxed"></p>
              <div class="flex items-center gap-2 mt-2.5">
                <button id="btn-celebration-new-round" type="button" class="px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-emerald-950 text-[11px] font-extrabold transition">
                  Start New Round
                </button>
                <button id="btn-celebration-dismiss" type="button" class="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold transition">
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Inline Notification Toast -->
        <div id="tasbeeh-inline-toast" class="hidden fixed top-20 right-4 z-50 max-w-xs px-4 py-2.5 rounded-2xl bg-emerald-900 text-white text-xs font-bold shadow-xl border border-emerald-500/40">
          <span id="tasbeeh-inline-toast-text"></span>
        </div>

        <!-- Top Header & Sub-Tabs -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div class="flex items-center gap-3">
            <button id="btn-back-nav" type="button" aria-label="Go back" class="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition shadow-sm">
              <i data-lucide="arrow-left" class="w-4 h-4"></i>
            </button>
            <div>
              <h1 class="text-xl sm:text-2xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <i data-lucide="activity" class="w-6 h-6 text-emerald-600 dark:text-emerald-400"></i>
                Activities & Tasbeeh Tracker
              </h1>
            </div>
          </div>

          <div class="flex items-center bg-slate-100 dark:bg-slate-800/90 p-1 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-sm self-start sm:self-auto">
            <button id="tab-btn-counter" type="button" class="px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${this.activeView === "counter" ? "bg-emerald-700 text-white shadow-md" : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"}">
              Tasbeeh
            </button>
            <button id="tab-btn-checklist" type="button" class="px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${this.activeView === "checklist" ? "bg-emerald-700 text-white shadow-md" : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"}">
              Checklist (${habitsCount}/${TOTAL_HABITS_COUNT})
            </button>
            <button id="tab-btn-analytics" type="button" class="px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${this.activeView === "analytics" ? "bg-emerald-700 text-white shadow-md" : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"}">
              Analytics
            </button>
          </div>
        </div>

        <!-- View 1: Tasbeeh Counter + Selector + History -->
        <div id="view-counter-section" class="${this.activeView === "counter" ? "space-y-6" : "hidden"}">
          <!-- Category Pills & Dhikr Selector Bar -->
          <div class="bg-white dark:bg-slate-800/90 rounded-3xl p-4 sm:p-5 border border-slate-200 dark:border-slate-700 shadow-sm space-y-3.5">
            <div class="flex items-center gap-2 overflow-x-auto scrollbar-none pb-1">
              ${categoriesWithCustom
                .map(cat => {
                  const isActive = this.activeCategory === cat.id;
                  return `
                    <button
                      type="button"
                      data-dhikr-category="${escapeHtml(cat.id)}"
                      class="btn-dhikr-category shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold transition border ${
                        isActive
                          ? "bg-emerald-700 text-white border-emerald-700 shadow-sm"
                          : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500/50"
                      }"
                    >
                      ${escapeHtml(cat.name)}
                    </button>
                  `;
                })
                .join("")}
            </div>

            <div class="flex items-center gap-2">
              <div class="relative flex-1">
                <select
                  id="dhikr-selector"
                  aria-label="Select Dhikr"
                  class="w-full appearance-none px-4 py-2.5 pr-9 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  ${
                    filteredDhikrs.length === 0
                      ? `<option value="">No Dhikr in this category — tap + to add one</option>`
                      : filteredDhikrs
                          .map(d => {
                            const label = `${this.getDhikrTitle(d)} - ${parseSafeInt(d.target, 1, MAX_TARGET, 33)}`;
                            return `<option value="${escapeHtml(d.id)}" ${d.id === this.activeDhikrId ? "selected" : ""}>${escapeHtml(label)}</option>`;
                          })
                          .join("")
                  }
                </select>
                <i data-lucide="chevron-down" class="w-4 h-4 text-slate-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"></i>
              </div>

              <!-- Prominent + Button to Add Custom Dhikr -->
              <button
                id="btn-open-custom-dhikr"
                type="button"
                title="Add Custom Dhikr"
                aria-label="Add Custom Dhikr"
                class="shrink-0 h-[42px] px-3.5 rounded-2xl bg-gradient-to-tr from-emerald-700 to-emerald-500 hover:from-emerald-600 hover:to-emerald-400 text-white font-extrabold text-sm shadow-md shadow-emerald-900/15 flex items-center gap-1.5 transition active-bounce"
              >
                <i data-lucide="plus" class="w-5 h-5"></i>
                <span class="hidden sm:inline text-xs font-bold">Custom</span>
              </button>

              ${
                this.activeDhikr?.isCustom
                  ? `<button id="btn-delete-custom-dhikr" type="button" title="Delete this custom Dhikr" aria-label="Delete custom Dhikr" class="shrink-0 h-[42px] w-[42px] rounded-2xl bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800 flex items-center justify-center transition">
                      <i data-lucide="trash-2" class="w-4 h-4"></i>
                    </button>`
                  : ""
              }
            </div>
          </div>

          <!-- Main Tasbeeh Counter Card -->
          <div class="bg-white dark:bg-slate-800/90 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-md text-center relative overflow-hidden">
            <div class="flex items-center justify-between mb-3">
              <span class="w-8"></span>
              <span class="px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-bold uppercase tracking-wider">
                ${escapeHtml(categoryLabel)}
              </span>
              <button
                id="btn-toggle-feedback"
                type="button"
                title="${isFeedbackEnabled ? "Mute sound & haptics" : "Enable sound & haptics"}"
                aria-label="Toggle sound and vibration"
                class="p-2 rounded-xl bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-emerald-600 transition"
              >
                <i data-lucide="${isFeedbackEnabled ? "volume-2" : "volume-x"}" class="w-4 h-4"></i>
              </button>
            </div>

            <!-- Selected Dhikr Name + Target Count & Arabic Text -->
            <h2 class="text-xl sm:text-2xl font-extrabold text-slate-800 dark:text-slate-100">
              ${escapeHtml(activeTitle)} - ${this.currentTarget.toLocaleString()}
            </h2>

            ${
              activeArabic
                ? `<p class="font-arabic text-2xl sm:text-3xl leading-relaxed text-emerald-800 dark:text-emerald-300 mt-3 px-2" dir="rtl">${escapeHtml(activeArabic)}</p>`
                : ""
            }
            ${
              activeTranslit
                ? `<p class="text-xs italic text-slate-500 dark:text-slate-400 mt-1.5 max-w-xl mx-auto">${escapeHtml(activeTranslit)}</p>`
                : ""
            }
            ${
              activeTranslation
                ? `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xl mx-auto">${escapeHtml(activeTranslation)}</p>`
                : ""
            }

            <!-- Live Stats Strip -->
            <div class="grid grid-cols-3 gap-2 max-w-sm mx-auto mt-5 p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700/70">
              <div>
                <span class="block text-[10px] font-bold uppercase text-slate-400">Target</span>
                <span class="text-sm font-extrabold text-slate-800 dark:text-slate-100">${this.currentTarget.toLocaleString()}</span>
              </div>
              <div class="border-x border-slate-200 dark:border-slate-700">
                <span class="block text-[10px] font-bold uppercase text-slate-400">Progress</span>
                <span id="counter-percent-label" class="text-sm font-extrabold text-emerald-700 dark:text-emerald-400">${pct}%</span>
              </div>
              <div>
                <span class="block text-[10px] font-bold uppercase text-slate-400">Remaining</span>
                <span id="counter-remaining-value" class="text-sm font-extrabold text-amber-600 dark:text-amber-400">${remaining.toLocaleString()}</span>
              </div>
            </div>

            <!-- Interactive SVG Progress Ring & Counter Tap Zone -->
            <div class="my-7 flex justify-center">
              <div class="relative w-56 h-56 flex items-center justify-center">
                <svg class="absolute inset-0 w-full h-full -rotate-90 pointer-events-none" viewBox="0 0 200 200">
                  <circle
                    cx="100"
                    cy="100"
                    r="${RING_RADIUS}"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="10"
                    class="text-slate-200 dark:text-slate-700"
                  />
                  <circle
                    id="counter-progress-ring"
                    cx="100"
                    cy="100"
                    r="${RING_RADIUS}"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="10"
                    stroke-linecap="round"
                    stroke-dasharray="${RING_CIRCUMFERENCE}"
                    stroke-dashoffset="${strokeOffset}"
                    class="transition-all duration-200 ${isComplete ? "text-amber-400" : "text-emerald-500"}"
                  />
                </svg>

                <button
                  id="btn-increment-counter"
                  type="button"
                  aria-label="Tap to count Dhikr"
                  class="relative z-10 w-44 h-44 rounded-full bg-gradient-to-tr from-emerald-800 to-emerald-600 text-white shadow-xl hover:scale-[1.03] active:scale-95 transition-transform flex flex-col items-center justify-center border-4 border-emerald-500/20 ${isComplete ? "ring-4 ring-amber-400/50" : ""}"
                >
                  <span id="counter-display-value" class="font-extrabold text-5xl leading-none tracking-tight">${this.currentCount.toLocaleString()}</span>
                  <span id="counter-target-inline" class="text-xs font-bold text-emerald-200 mt-1.5">/ ${this.currentTarget.toLocaleString()}</span>
                  <span class="text-[10px] uppercase tracking-widest text-emerald-200/80 mt-2 font-semibold">Tap to Count</span>
                </button>
              </div>
            </div>

            <!-- Linear Progress Bar -->
            <div class="max-w-sm mx-auto mb-5">
              <div class="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-900 overflow-hidden">
                <div id="counter-progress-bar" class="h-full rounded-full transition-all duration-200 ${isComplete ? "bg-amber-500" : "bg-emerald-600"}" style="width: ${pct}%"></div>
              </div>
            </div>

            <!-- Counter Actions -->
            <div class="flex items-center justify-center gap-2.5 flex-wrap">
              <button id="btn-reset-counter" type="button" class="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-200 dark:border-slate-700 transition">
                <i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i>
                Reset
              </button>
              <button id="btn-new-round" type="button" class="${isComplete ? "" : "hidden"} px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-emerald-950 text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition">
                <i data-lucide="sparkles" class="w-3.5 h-3.5"></i>
                Start New Round
              </button>
            </div>

            <!-- Manual Count Entry -->
            <div class="mt-6 p-4 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 max-w-sm mx-auto">
              <label for="input-manual-count" class="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 uppercase">Manual Count Entry</label>
              <div class="flex gap-2 justify-center">
                <input
                  id="input-manual-count"
                  type="number"
                  min="1"
                  max="${MAX_TARGET}"
                  placeholder="Add count"
                  class="px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl w-36 text-center focus:outline-none focus:border-emerald-500"
                />
                <button id="btn-save-manual-count" type="button" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-xl transition">
                  Save
                </button>
              </div>
            </div>
          </div>

          <!-- Scrollable Recitation History Log -->
          <div class="bg-white dark:bg-slate-800/90 rounded-3xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700 shadow-md">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h3 class="text-base font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <i data-lucide="history" class="w-4 h-4 text-emerald-600 dark:text-emerald-400"></i>
                  Recitation History
                </h3>
                <p class="text-xs text-slate-500 dark:text-slate-400">Completed and ongoing Dhikr sessions</p>
              </div>

              <div class="flex items-center gap-1.5 flex-wrap">
                ${[
                  { id: "all", label: "All" },
                  { id: "completed", label: "Completed" },
                  { id: "in_progress", label: "In Progress" }
                ]
                  .map(
                    f => `
                  <button type="button" data-history-filter="${f.id}" class="btn-history-filter px-2.5 py-1 rounded-xl text-xs font-bold transition ${
                      this.historyFilter === f.id
                        ? "bg-emerald-700 text-white"
                        : "bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }">
                    ${f.label}
                  </button>
                `
                  )
                  .join("")}
                <button id="btn-clear-history" type="button" class="px-2.5 py-1 rounded-xl text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition">
                  Clear
                </button>
              </div>
            </div>

            <div id="tasbeeh-history-list" class="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              ${this.renderHistoryMarkup()}
            </div>
          </div>
        </div>

        <!-- View 2: Checklist (0/11) -->
        <div id="view-checklist-section" class="${this.activeView === "checklist" ? "" : "hidden"}">
          ${this.activeView === "checklist" ? this.renderChecklistView() : ""}
        </div>

        <!-- View 3: Analytics -->
        <div id="view-analytics-section" class="${this.activeView === "analytics" ? "" : "hidden"}">
          ${this.activeView === "analytics" ? this.renderAnalyticsView() : ""}
        </div>

        ${this.renderCustomDhikrModal()}
      </div>
    `;

    this.registerEventListeners();
    if (window.lucide) window.lucide.createIcons();
  }

  bindHistoryEvents() {
    this.container.querySelectorAll(".btn-resume-session").forEach(btn => {
      btn.addEventListener("click", () => {
        const sessionId = btn.getAttribute("data-resume-session");
        const history = Storage.getTasbeehHistory() || [];
        const session = history.find(s => s && s.id === sessionId);
        if (!session) return;

        const allDhikrs = this.getAllDhikrs();
        const targetDhikr = allDhikrs.find(d => d.id === session.dhikrId);
        if (targetDhikr) {
          this.activeDhikrId = targetDhikr.id;
          this.persistActiveSelection();
        }
        const restoredCount = parseSafeInt(session.completedCount, 0, MAX_TARGET, 0);
        Storage.saveDhikrCount(this.activeDhikrId, restoredCount);
        this.currentSessionId = session.id;
        this.activeView = "counter";
        this.render();
        this.showInlineToast(`Resumed ${this.getDhikrTitle(this.activeDhikr)} at ${restoredCount}.`);
      });
    });

    this.container.querySelectorAll(".btn-delete-session").forEach(btn => {
      btn.addEventListener("click", () => {
        const sessionId = btn.getAttribute("data-delete-session");
        if (!sessionId) return;
        Storage.deleteTasbeehSession(sessionId);
        if (this.currentSessionId === sessionId) {
          this.currentSessionId = null;
        }
        this.refreshHistorySection();
      });
    });
  }

  registerEventListeners() {
    // Back navigation
    this.container.querySelector("#btn-back-nav")?.addEventListener("click", () => {
      this.popNavigationState();
    });

    // Sub-tabs
    this.container.querySelector("#tab-btn-counter")?.addEventListener("click", () => {
      this.pushNavigationState("counter");
    });
    this.container.querySelector("#tab-btn-checklist")?.addEventListener("click", () => {
      this.pushNavigationState("checklist");
    });
    this.container.querySelector("#tab-btn-analytics")?.addEventListener("click", () => {
      this.pushNavigationState("analytics");
    });

    // Category filter pills
    this.container.querySelectorAll(".btn-dhikr-category").forEach(btn => {
      btn.addEventListener("click", () => {
        const cat = btn.getAttribute("data-dhikr-category") || "all";
        this.activeCategory = cat;
        const filtered = this.getFilteredDhikrs();
        if (filtered.length > 0 && !filtered.some(d => d.id === this.activeDhikrId)) {
          this.activeDhikrId = filtered[0].id;
          this.persistActiveSelection();
        }
        this.render();
      });
    });

    // Dhikr selector dropdown
    this.container.querySelector("#dhikr-selector")?.addEventListener("change", e => {
      const id = e.target.value;
      if (id) this.selectDhikr(id);
    });

    // Open Custom Dhikr modal (+ button)
    this.container.querySelector("#btn-open-custom-dhikr")?.addEventListener("click", () => {
      this.isCustomModalOpen = true;
      this.render();
      setTimeout(() => {
        this.container.querySelector("#custom-dhikr-name")?.focus();
      }, 20);
    });

    // Delete custom Dhikr
    this.container.querySelector("#btn-delete-custom-dhikr")?.addEventListener("click", () => {
      if (!this.activeDhikr?.isCustom) return;
      const deletedTitle = this.getDhikrTitle(this.activeDhikr);
      Storage.deleteCustomDhikr(this.activeDhikr.id);
      this.activeCategory = "all";
      this.activeDhikrId = "s_1";
      this.persistActiveSelection();
      this.render();
      this.showInlineToast(`Deleted custom Dhikr "${deletedTitle}".`);
    });

    // Toggle sound & vibration
    this.container.querySelector("#btn-toggle-feedback")?.addEventListener("click", () => {
      const settings = Storage.getSettings() || {};
      const next = !(settings.sound !== false);
      Storage.saveSettings({ ...settings, sound: next, vibrate: next });
      this.render();
      this.showInlineToast(next ? "Sound & haptics enabled." : "Sound & haptics muted.");
    });

    // Counter tap
    this.container.querySelector("#btn-increment-counter")?.addEventListener("click", () => {
      this.incrementCounter();
    });

    // Reset & New Round
    this.container.querySelector("#btn-reset-counter")?.addEventListener("click", () => {
      this.resetCounter({ startNewRound: false });
    });
    this.container.querySelector("#btn-new-round")?.addEventListener("click", () => {
      this.resetCounter({ startNewRound: true });
    });

    // Celebration Banner Actions
    this.container.querySelector("#btn-celebration-new-round")?.addEventListener("click", () => {
      this.resetCounter({ startNewRound: true });
    });
    this.container.querySelector("#btn-celebration-dismiss")?.addEventListener("click", () => {
      this.hideCelebrationBanner();
    });

    // Manual Count Entry is handled via event delegation on this.container (see bindDelegatedManualCountEvents)
    this.bindDelegatedManualCountEvents();

    // History Filters & Clear
    this.container.querySelectorAll(".btn-history-filter").forEach(btn => {
      btn.addEventListener("click", () => {
        this.historyFilter = btn.getAttribute("data-history-filter") || "all";
        this.render();
      });
    });

    this.container.querySelector("#btn-clear-history")?.addEventListener("click", () => {
      const history = Storage.getTasbeehHistory() || [];
      if (history.length === 0) return;
      Storage.clearTasbeehHistory();
      this.currentSessionId = null;
      this.refreshHistorySection();
      this.showInlineToast("Recitation history cleared.");
    });

    this.bindHistoryEvents();

    // Checklist Events
    this.container.querySelectorAll(".habit-checkbox").forEach(cb => {
      cb.addEventListener("change", () => {
        const key = cb.getAttribute("data-habit-key");
        if (!key) return;
        const habits = Storage.getDailyHabits(this.selectedHabitDate);
        if (!Object.prototype.hasOwnProperty.call(habits, key)) return;
        habits[key] = Boolean(cb.checked);
        Storage.saveDailyHabits(this.selectedHabitDate, habits);
        this.playFeedback("tap");
        this.render();
      });
    });

    this.container.querySelector("#habit-date-picker")?.addEventListener("change", e => {
      const chosen = e.target.value;
      const todayKey = getTodayDateKey();
      if (/^\d{4}-\d{2}-\d{2}$/.test(chosen)) {
        this.selectedHabitDate = chosen > todayKey ? todayKey : chosen;
        this.render();
      }
    });

    this.container.querySelector("#btn-habit-prev-day")?.addEventListener("click", () => {
      const d = new Date(`${this.selectedHabitDate}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      this.selectedHabitDate = d.toISOString().split("T")[0];
      this.render();
    });

    this.container.querySelector("#btn-habit-next-day")?.addEventListener("click", () => {
      const todayKey = getTodayDateKey();
      if (this.selectedHabitDate >= todayKey) return;
      const d = new Date(`${this.selectedHabitDate}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 1);
      const nextKey = d.toISOString().split("T")[0];
      this.selectedHabitDate = nextKey > todayKey ? todayKey : nextKey;
      this.render();
    });

    this.container.querySelector("#btn-habit-today")?.addEventListener("click", () => {
      this.selectedHabitDate = getTodayDateKey();
      this.render();
    });

    // Custom Dhikr Modal Events
    const modal = this.container.querySelector("#modal-custom-dhikr");
    if (modal) {
      const closeModal = () => {
        this.isCustomModalOpen = false;
        this.render();
      };

      this.container.querySelector("#btn-close-custom-modal")?.addEventListener("click", closeModal);
      this.container.querySelector("#btn-cancel-custom-modal")?.addEventListener("click", closeModal);
      modal.addEventListener("click", e => {
        if (e.target === modal) closeModal();
      });

      this.container.querySelectorAll(".btn-target-preset").forEach(btn => {
        btn.addEventListener("click", () => {
          const val = btn.getAttribute("data-target-preset");
          const targetInput = this.container.querySelector("#custom-dhikr-target");
          if (targetInput && val) targetInput.value = val;
        });
      });

      this.container.querySelector("#form-custom-dhikr")?.addEventListener("submit", e => {
        e.preventDefault();
        const nameInput = this.container.querySelector("#custom-dhikr-name");
        const arabicInput = this.container.querySelector("#custom-dhikr-arabic");
        const targetInput = this.container.querySelector("#custom-dhikr-target");
        const errorEl = this.container.querySelector("#custom-dhikr-error");

        const cleanName = sanitizeText(nameInput?.value || "", MAX_NAME_LENGTH);
        const cleanArabic = sanitizeText(arabicInput?.value || "", MAX_ARABIC_LENGTH);
        const rawTarget = Number(targetInput?.value);

        if (!cleanName) {
          if (errorEl) {
            errorEl.textContent = "Please enter a valid Dhikr name.";
            errorEl.classList.remove("hidden");
          }
          return;
        }

        if (!Number.isInteger(rawTarget) || rawTarget < 1 || rawTarget > MAX_TARGET) {
          if (errorEl) {
            errorEl.textContent = `Target count must be a whole number between 1 and ${MAX_TARGET.toLocaleString()}.`;
            errorEl.classList.remove("hidden");
          }
          return;
        }

        const newDhikr = {
          id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          category: "custom",
          title: cleanName,
          arabic: cleanArabic,
          target: rawTarget,
          isCustom: true,
          createdAt: Date.now()
        };

        Storage.saveCustomDhikr(newDhikr);
        Storage.saveDhikrCount(newDhikr.id, 0);
        this.activeCategory = "custom";
        this.activeDhikrId = newDhikr.id;
        this.isCustomModalOpen = false;
        this.persistActiveSelection();
        this.render();
        this.showInlineToast(`Added "${cleanName}" (${rawTarget.toLocaleString()}).`);
      });
    }

    // Escape key to close modal cleanly
    if (this.keydownHandler) {
      document.removeEventListener("keydown", this.keydownHandler);
      this.keydownHandler = null;
    }
    if (this.isCustomModalOpen) {
      this.keydownHandler = e => {
        if (e.key === "Escape" && this.isCustomModalOpen) {
          this.isCustomModalOpen = false;
          this.render();
        }
      };
      document.addEventListener("keydown", this.keydownHandler);
    }
  }

  destroy() {
    if (this.celebrationTimer) {
      clearTimeout(this.celebrationTimer);
      this.celebrationTimer = null;
    }
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.keydownHandler) {
      document.removeEventListener("keydown", this.keydownHandler);
      this.keydownHandler = null;
    }
    if (this.delegatedClickHandler && this.container) {
      this.container.removeEventListener("click", this.delegatedClickHandler);
      this.delegatedClickHandler = null;
    }
    if (this.delegatedKeydownHandler && this.container) {
      this.container.removeEventListener("keydown", this.delegatedKeydownHandler);
      this.delegatedKeydownHandler = null;
    }
  }
}
