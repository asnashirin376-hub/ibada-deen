// Floating "Ask AI" Button & Islamic AI Companion Chat Drawer/Modal
import { AiService } from "../services/aiService.js";
import { Storage } from "../services/storage.js";
import { escapeHtml, sanitizeMultilineText } from "../utils/sanitize.js";

// Every quick prompt maps directly to a 0ms built-in offline answer (English & Malayalam)
const QUICK_PROMPTS = [
  "Dua for peace of heart",
  "Daily spiritual reminder",
  "Improve focus (Khushu) in Salah",
  "Dua before work or study",
  "Dua for parents",
  "മനസ്സമാധാനത്തിനുള്ള ദുആ"
];

/**
 * Escapes HTML first, then applies minimal safe formatting for bold (**text**), italic (*text*), and line breaks.
 */
function formatSafeAiText(rawText) {
  const escaped = escapeHtml(sanitizeMultilineText(rawText, 4000));
  return escaped
    .replace(/\*\*(.+?)\*\*/g, '<strong class="font-bold">$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em class="italic">$2</em>')
    .replace(/\n/g, "<br>");
}

export class AiCompanion {
  constructor(app) {
    this.app = app;
    this.root = null;
    this.isOpen = false;
    this.isSettingsOpen = false;
    this.isSending = false;
    this.showKey = false;
    this.messages = Storage.getAiChatHistory();
    this.keydownHandler = null;
  }

  init() {
    this.root = document.getElementById("ai-companion-root");
    if (!this.root) return;
    // Always keep API key settings hidden by default for clients
    this.isSettingsOpen = false;
    this.render();
  }

  renderMessagesMarkup() {
    if (!Array.isArray(this.messages) || this.messages.length === 0) {
      return `
        <div class="text-center py-6 space-y-4">
          <div class="w-12 h-12 mx-auto rounded-2xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 flex items-center justify-center border border-emerald-200 dark:border-emerald-800">
            <i data-lucide="sparkles" class="w-6 h-6"></i>
          </div>
          <div>
            <h4 class="text-sm font-bold text-slate-800 dark:text-slate-100">As-Salamu Alaykum!</h4>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs mx-auto leading-relaxed">
              Ask Islamic questions, Duas, or Dhikr benefits in English or Malayalam—works instantly even offline.
            </p>
          </div>
          <div class="flex flex-wrap justify-center gap-2 pt-1">
            ${QUICK_PROMPTS.map(prompt => `
              <button
                type="button"
                data-ai-quick-prompt="${escapeHtml(prompt)}"
                class="btn-ai-quick-prompt text-left px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-semibold border border-emerald-200/80 dark:border-emerald-800/70 transition"
              >
                ${escapeHtml(prompt)}
              </button>
            `).join("")}
          </div>
        </div>
      `;
    }

    const bubbles = this.messages
      .map(msg => {
        const isUser = msg.role === "user";
        const formatted = formatSafeAiText(msg.text || "");
        const timeStr = msg.timestamp
          ? new Date(msg.timestamp).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
          : "";

        return `
          <div class="flex ${isUser ? "justify-end" : "justify-start"}">
            <div class="max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-sm ${
              isUser
                ? "bg-emerald-700 text-white rounded-br-sm"
                : "bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700 rounded-bl-sm select-text"
            }">
              <div class="break-words">${formatted}</div>
              ${timeStr ? `<span class="block text-[9px] mt-1 opacity-70 ${isUser ? "text-right" : "text-left"}">${escapeHtml(timeStr)}</span>` : ""}
            </div>
          </div>
        `;
      })
      .join("");

    const typingMarkup = this.isSending
      ? `
        <div class="flex justify-start">
          <div class="rounded-2xl rounded-bl-sm px-3.5 py-2.5 bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 flex items-center gap-1.5">
            <span class="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-bounce"></span>
            <span class="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-bounce" style="animation-delay: 0.15s"></span>
            <span class="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-bounce" style="animation-delay: 0.3s"></span>
          </div>
        </div>
      `
      : "";

    return bubbles + typingMarkup;
  }

  render() {
    if (!this.root) return;

    const customKey = AiService.getCustomApiKey();
    const hasCustomKey = Boolean(customKey);

    this.root.innerHTML = `
      <!-- Floating Ask AI Button -->
      <button
        id="floating-ask-ai-btn"
        type="button"
        aria-label="Ask Islamic AI Companion"
        class="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-40 px-4 py-3 rounded-full bg-gradient-to-tr from-emerald-800 via-emerald-700 to-teal-600 hover:from-emerald-700 hover:to-teal-500 text-white shadow-xl shadow-emerald-950/30 border border-amber-300/40 flex items-center gap-2 transition-all active-bounce"
      >
        <span class="w-6 h-6 rounded-full bg-amber-400/20 text-amber-300 flex items-center justify-center">
          <i data-lucide="sparkles" class="w-3.5 h-3.5"></i>
        </span>
        <span class="text-xs font-extrabold tracking-wide">Ask AI</span>
      </button>

      <!-- AI Companion Chat Drawer / Modal -->
      <div
        id="ai-companion-modal"
        class="${this.isOpen ? "flex" : "hidden"} fixed inset-0 z-50 items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/60 backdrop-blur-sm"
      >
        <div class="w-full sm:max-w-lg h-[85vh] sm:h-[620px] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
          <!-- Modal Header -->
          <div class="px-4 py-3.5 bg-gradient-to-r from-emerald-900 to-emerald-800 text-white flex items-center justify-between gap-2 shrink-0">
            <div class="flex items-center gap-2.5 min-w-0">
              <div class="w-9 h-9 rounded-xl bg-amber-400/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
                <i data-lucide="sparkles" class="w-4 h-4"></i>
              </div>
              <div class="min-w-0">
                <h3 class="text-sm font-extrabold truncate">Ibadah Daily AI</h3>
                <p class="text-[10px] text-emerald-200 truncate">Islamic AI Ready</p>
              </div>
            </div>

            <div class="flex items-center gap-1 shrink-0">
              <button
                id="ai-toggle-settings-btn"
                type="button"
                title="Optional Admin API Key"
                aria-label="Optional Admin API Key"
                class="p-1.5 rounded-xl ${this.isSettingsOpen ? "bg-white/20 text-amber-300" : "hover:bg-white/10 text-emerald-200/70 hover:text-white"} transition"
              >
                <i data-lucide="key-round" class="w-3.5 h-3.5"></i>
              </button>
              <button
                id="ai-clear-chat-btn"
                type="button"
                title="Clear chat history"
                aria-label="Clear chat history"
                class="p-2 rounded-xl hover:bg-white/10 text-emerald-100 transition"
              >
                <i data-lucide="trash-2" class="w-4 h-4"></i>
              </button>
              <button
                id="ai-close-modal-btn"
                type="button"
                aria-label="Close AI Companion"
                class="p-2 rounded-xl hover:bg-white/10 text-emerald-100 transition"
              >
                <i data-lucide="x" class="w-4 h-4"></i>
              </button>
            </div>
          </div>

          <!-- Optional Hidden Admin API Key Panel (closed by default) -->
          <div id="ai-key-settings-panel" class="${this.isSettingsOpen ? "" : "hidden"} px-4 py-3 bg-slate-50 dark:bg-slate-800/95 border-b border-slate-200 dark:border-slate-700 space-y-2 shrink-0">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-slate-800 dark:text-slate-100">Admin API Key Override (Optional)</span>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                class="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                Get key
              </a>
            </div>
            <div class="flex items-center gap-2">
              <div class="relative flex-1">
                <input
                  id="ai-api-key-input"
                  type="${this.showKey ? "text" : "password"}"
                  value="${escapeHtml(customKey)}"
                  placeholder="Leave blank to use built-in default"
                  autocomplete="off"
                  class="w-full px-3 py-2 pr-9 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
                <button
                  id="ai-toggle-key-visibility"
                  type="button"
                  aria-label="Toggle API key visibility"
                  class="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <i data-lucide="${this.showKey ? "eye-off" : "eye"}" class="w-3.5 h-3.5"></i>
                </button>
              </div>
              <button id="ai-save-key-btn" type="button" class="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition">
                Save
              </button>
              ${
                hasCustomKey
                  ? `<button id="ai-clear-key-btn" type="button" class="px-2.5 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-red-100 dark:hover:bg-red-950/60 text-slate-700 dark:text-slate-200 text-xs font-bold transition">Reset</button>`
                  : ""
              }
            </div>
            <p class="text-[10px] text-slate-500 dark:text-slate-400">
              Built-in offline Islamic answers and default key work automatically. Only set this if an admin wants a custom key.
            </p>
          </div>

          <!-- Optional Subtle Validation Banner (for admin key input only) -->
          <div id="ai-error-banner" class="hidden px-4 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300 text-xs font-semibold shrink-0"></div>

          <!-- Chat Messages Feed -->
          <div id="ai-messages-feed" class="flex-1 overflow-y-auto p-4 space-y-3">
            ${this.renderMessagesMarkup()}
          </div>

          <!-- Chat Input Form -->
          <form id="ai-chat-form" class="p-3 bg-slate-50 dark:bg-slate-900/95 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0">
            <input
              id="ai-chat-input"
              type="text"
              maxlength="1500"
              placeholder="Ask in English or Malayalam..."
              ${this.isSending ? "disabled" : ""}
              class="flex-1 px-3.5 py-2.5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500 disabled:opacity-60"
            />
            <button
              id="ai-send-btn"
              type="submit"
              ${this.isSending ? "disabled" : ""}
              aria-label="Send message"
              class="p-2.5 rounded-2xl bg-emerald-700 hover:bg-emerald-600 text-white shadow-sm transition disabled:opacity-50"
            >
              <i data-lucide="send" class="w-4 h-4"></i>
            </button>
          </form>
        </div>
      </div>
    `;

    this.attachEvents();
    if (window.lucide) window.lucide.createIcons();

    if (this.isOpen) {
      const feed = this.root.querySelector("#ai-messages-feed");
      if (feed) feed.scrollTop = feed.scrollHeight;
    }
  }

  showError(message) {
    const errEl = this.root?.querySelector("#ai-error-banner");
    if (!errEl) return;
    if (!message) {
      errEl.classList.add("hidden");
      errEl.textContent = "";
      return;
    }
    errEl.textContent = message;
    errEl.classList.remove("hidden");
  }

  async sendPrompt(rawPrompt) {
    if (this.isSending) return;
    const cleanPrompt = sanitizeMultilineText(rawPrompt, 1500);
    if (!cleanPrompt) return;

    this.showError("");

    const userMsg = { role: "user", text: cleanPrompt, timestamp: Date.now() };
    const priorHistory = [...this.messages];
    this.messages.push(userMsg);

    // 1. Instant 0ms offline match: render user + answer immediately without spinner or network call
    const instantReply = AiService.getOfflineResponse(cleanPrompt);
    if (instantReply) {
      this.messages.push({ role: "model", text: instantReply, timestamp: Date.now() });
      Storage.saveAiChatHistory(this.messages);
      this.isSending = false;
      this.render();
      return;
    }

    // 2. Fast online fallback with graceful Islamic guidance if offline/slow
    Storage.saveAiChatHistory(this.messages);
    this.isSending = true;
    this.render();

    try {
      const reply = await AiService.askIslamicCompanion(cleanPrompt, priorHistory);
      this.messages.push({ role: "model", text: reply, timestamp: Date.now() });
      Storage.saveAiChatHistory(this.messages);
    } catch {
      this.messages.push({
        role: "model",
        text: "I am unable to reach the online service right now. Please try again in a moment, or ask about Duas, Adhkar, Istighfar, Prayer steps, or Salawat for instant offline guidance.",
        timestamp: Date.now()
      });
      Storage.saveAiChatHistory(this.messages);
    } finally {
      this.isSending = false;
      this.render();
    }
  }

  attachEvents() {
    this.root.querySelector("#floating-ask-ai-btn")?.addEventListener("click", () => {
      this.isOpen = true;
      this.render();
      setTimeout(() => {
        this.root.querySelector("#ai-chat-input")?.focus();
      }, 30);
    });

    const closeModal = () => {
      this.isOpen = false;
      this.render();
    };

    this.root.querySelector("#ai-close-modal-btn")?.addEventListener("click", closeModal);
    this.root.querySelector("#ai-companion-modal")?.addEventListener("click", e => {
      if (e.target.id === "ai-companion-modal") closeModal();
    });

    this.root.querySelector("#ai-toggle-settings-btn")?.addEventListener("click", () => {
      this.isSettingsOpen = !this.isSettingsOpen;
      this.render();
    });

    this.root.querySelector("#ai-toggle-key-visibility")?.addEventListener("click", () => {
      this.showKey = !this.showKey;
      this.render();
    });

    this.root.querySelector("#ai-save-key-btn")?.addEventListener("click", () => {
      const input = this.root.querySelector("#ai-api-key-input");
      const key = (input?.value || "").trim();
      if (!key) {
        this.showError("Enter a custom API key, or close this panel to use the built-in default.");
        return;
      }
      AiService.setApiKey(key);
      this.isSettingsOpen = false;
      this.render();
      this.app?.showToast?.("Custom API key saved.");
    });

    this.root.querySelector("#ai-clear-key-btn")?.addEventListener("click", () => {
      AiService.clearApiKey();
      this.isSettingsOpen = false;
      this.render();
      this.app?.showToast?.("Reverted to built-in default key.");
    });

    this.root.querySelector("#ai-clear-chat-btn")?.addEventListener("click", () => {
      this.messages = [];
      Storage.clearAiChatHistory();
      this.render();
    });

    this.root.querySelectorAll(".btn-ai-quick-prompt").forEach(btn => {
      btn.addEventListener("click", () => {
        const prompt = btn.getAttribute("data-ai-quick-prompt");
        if (prompt) this.sendPrompt(prompt);
      });
    });

    this.root.querySelector("#ai-chat-form")?.addEventListener("submit", e => {
      e.preventDefault();
      const input = this.root.querySelector("#ai-chat-input");
      const val = input?.value || "";
      if (val.trim()) {
        this.sendPrompt(val);
      }
    });

    if (this.keydownHandler) {
      document.removeEventListener("keydown", this.keydownHandler);
      this.keydownHandler = null;
    }
    if (this.isOpen) {
      this.keydownHandler = e => {
        if (e.key === "Escape" && this.isOpen) {
          closeModal();
        }
      };
      document.addEventListener("keydown", this.keydownHandler);
    }
  }
}
