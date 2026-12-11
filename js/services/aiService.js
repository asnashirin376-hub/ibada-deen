// Islamic AI Companion Service powered by Google Gemini API
import { Storage } from "./storage.js";
import { sanitizeMultilineText } from "../utils/sanitize.js";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash"];
const REQUEST_TIMEOUT_MS = 25000;

const ISLAMIC_SYSTEM_INSTRUCTION = `You are Ibadah Daily AI, a warm, respectful, and knowledgeable Islamic companion inside an Islamic lifestyle app.
Your role:
- Answer general Islamic questions clearly, kindly, and accurately based on mainstream Quran and authentic Sunnah.
- Provide authentic Duas with Arabic script, transliteration, and English meaning when asked.
- Offer uplifting daily spiritual reminders, reflections, and encouragement for prayer, dhikr, patience, and good character.
- When a question involves complex personal fiqh/legal rulings (fatwa), gently remind the user to consult a qualified local scholar.
- Keep responses concise, well-structured, and easy to read on mobile screens.`;

async function callGeminiModel(model, apiKey, payload, signal) {
  const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
  return fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    body: JSON.stringify(payload),
    signal
  });
}

export const AiService = {
  getApiKey() {
    return Storage.getGeminiApiKey();
  },

  setApiKey(apiKey) {
    const cleaned = String(apiKey || "").trim();
    if (!cleaned) {
      Storage.clearGeminiApiKey();
      return "";
    }
    Storage.saveGeminiApiKey(cleaned);
    return cleaned;
  },

  clearApiKey() {
    Storage.clearGeminiApiKey();
  },

  hasApiKey() {
    return Boolean(this.getApiKey());
  },

  /**
   * Sends a user prompt and recent chat history to Google Gemini API.
   */
  async askIslamicCompanion(prompt, history = []) {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new Error("Please add your free Google Gemini API key in Settings first.");
    }

    const cleanPrompt = sanitizeMultilineText(prompt, 1500);
    if (!cleanPrompt) {
      throw new Error("Please enter a question or Dua request.");
    }

    const recentHistory = Array.isArray(history) ? history.slice(-8) : [];
    const contents = [];

    for (const msg of recentHistory) {
      if (!msg || typeof msg.text !== "string") continue;
      const role = msg.role === "model" ? "model" : "user";
      const text = sanitizeMultilineText(msg.text, 2000);
      if (text) {
        contents.push({ role, parts: [{ text }] });
      }
    }

    contents.push({
      role: "user",
      parts: [{ text: cleanPrompt }]
    });

    const payload = {
      systemInstruction: {
        parts: [{ text: ISLAMIC_SYSTEM_INSTRUCTION }]
      },
      contents,
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 1024
      }
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      let response = null;
      let lastErrorText = "";

      for (const model of GEMINI_MODELS) {
        response = await callGeminiModel(model, apiKey, payload, controller.signal);
        if (response.ok) break;

        if (response.status === 404) {
          lastErrorText = `Model ${model} unavailable.`;
          continue;
        }
        break;
      }

      if (!response || !response.ok) {
        const status = response ? response.status : 0;
        let apiMsg = lastErrorText;
        try {
          const errJson = response ? await response.json() : null;
          apiMsg = errJson?.error?.message || apiMsg;
        } catch {
          // ignore parse failure
        }

        if (status === 400 || status === 401 || status === 403) {
          throw new Error("Invalid or unauthorized Gemini API key. Please verify your key in API Settings.");
        }
        if (status === 429) {
          throw new Error("Gemini API rate limit reached. Please wait a moment and try again.");
        }
        throw new Error(apiMsg || `Gemini API request failed (status ${status}).`);
      }

      const data = await response.json();
      const parts = data?.candidates?.[0]?.content?.parts;
      const replyText = Array.isArray(parts)
        ? parts.map(p => (typeof p?.text === "string" ? p.text : "")).join("")
        : "";

      const cleanReply = sanitizeMultilineText(replyText, 4000);
      if (!cleanReply) {
        throw new Error("No response received from Gemini. Please try rephrasing your question.");
      }

      return cleanReply;
    } catch (err) {
      if (err.name === "AbortError") {
        throw new Error("Request timed out. Please check your internet connection and try again.");
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  }
};
