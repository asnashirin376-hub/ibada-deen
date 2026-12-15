// Islamic AI Companion Service powered by Google Gemini API
import { Storage } from "./storage.js";
import { sanitizeMultilineText } from "../utils/sanitize.js";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-2.5-flash"];
const REQUEST_TIMEOUT_MS = 25000;

const MODEL_GENERATION_CONFIG = {
  "gemini-3.8-flash": {
    // Higher ceiling accommodates Gemini 3.8 Flash thinking tokens alongside the reply.
    maxOutputTokens: 2048,
    thinkingConfig: {
      thinkingLevel: "LOW"
    }
  },
  "gemini-2.5-flash": {
    temperature: 0.7,
    maxOutputTokens: 2048
  }
};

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

/**
 * Builds alternating user/model turns for Gemini API, coalescing adjacent same-role entries
 * that can occur if an earlier request failed and left a trailing user message in history.
 */
function buildContents(history, cleanPrompt) {
  const recentHistory = Array.isArray(history) ? history.slice(-8) : [];
  const rawTurns = [];

  for (const msg of recentHistory) {
    if (!msg || typeof msg.text !== "string") continue;
    const role = msg.role === "model" ? "model" : "user";
    const text = sanitizeMultilineText(msg.text, 2000);
    if (text) rawTurns.push({ role, text });
  }

  rawTurns.push({ role: "user", text: cleanPrompt });

  const contents = [];
  for (const turn of rawTurns) {
    const prev = contents[contents.length - 1];
    if (prev && prev.role === turn.role) {
      prev.parts[0].text += `\n\n${turn.text}`;
    } else {
      contents.push({ role: turn.role, parts: [{ text: turn.text }] });
    }
  }
  return contents;
}

/**
 * Translates Gemini HTTP error responses into safe, actionable user-facing messages.
 */
function buildApiErrorMessage(status, apiMsg, model) {
  const msgLower = String(apiMsg || "").toLowerCase();
  const isKeyError =
    status === 401 ||
    status === 403 ||
    (status === 400 && (msgLower.includes("api key") || msgLower.includes("api_key")));

  if (isKeyError) {
    return "Invalid or unauthorized Gemini API key. Please verify your key in API Settings.";
  }
  if (status === 400) {
    return apiMsg || "Invalid request sent to Gemini API. Please try rephrasing your question.";
  }
  if (status === 404) {
    return apiMsg || `Gemini model "${model}" is currently unavailable.`;
  }
  if (status === 429) {
    return "Gemini API rate limit reached. Please wait a moment and try again.";
  }
  if (status >= 500) {
    return "Gemini AI service is temporarily unavailable. Please try again shortly.";
  }
  return apiMsg || `Gemini API request failed (status ${status}).`;
}

/**
 * Extracts visible answer text from a Gemini response while skipping internal thought parts.
 */
function extractReplyText(data) {
  const blockReason = data?.promptFeedback?.blockReason;
  if (blockReason) {
    throw new Error("Your message could not be processed by Gemini safety filters. Please try rephrasing.");
  }

  const candidate = data?.candidates?.[0];
  if (!candidate) {
    throw new Error("No response received from Gemini. Please try rephrasing your question.");
  }

  const parts = candidate?.content?.parts;
  const replyText = Array.isArray(parts)
    ? parts
        .filter(p => p && !p.thought && typeof p.text === "string")
        .map(p => p.text)
        .join("")
    : "";

  const cleanReply = sanitizeMultilineText(replyText, 4000);
  if (cleanReply) return cleanReply;

  const finishReason = candidate.finishReason;
  if (finishReason === "SAFETY" || finishReason === "PROHIBITED_CONTENT" || finishReason === "BLOCKLIST") {
    throw new Error("Response was blocked by safety filters. Please try rephrasing your question.");
  }
  if (finishReason === "RECITATION") {
    throw new Error("Response was withheld due to content recitation limits. Please try rephrasing.");
  }
  if (finishReason === "MAX_TOKENS") {
    throw new Error("Response exceeded the output limit before completing. Please try a shorter question.");
  }
  throw new Error("No response received from Gemini. Please try rephrasing your question.");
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

    const contents = buildContents(history, cleanPrompt);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      let response = null;
      let activeModel = GEMINI_MODELS[0];

      for (const model of GEMINI_MODELS) {
        activeModel = model;
        const payload = {
          systemInstruction: {
            parts: [{ text: ISLAMIC_SYSTEM_INSTRUCTION }]
          },
          contents,
          generationConfig: MODEL_GENERATION_CONFIG[model] || { maxOutputTokens: 2048 }
        };

        response = await callGeminiModel(model, apiKey, payload, controller.signal);
        if (response.ok) break;
        if (response.status === 404) continue;
        break;
      }

      if (!response || !response.ok) {
        const status = response ? response.status : 0;
        let apiMsg = "";
        try {
          const errJson = response ? await response.json() : null;
          apiMsg = errJson?.error?.message || "";
        } catch {
          // ignore non-JSON error body
        }
        throw new Error(buildApiErrorMessage(status, apiMsg, activeModel));
      }

      let data;
      try {
        data = await response.json();
      } catch {
        throw new Error("Received an unexpected response from Gemini AI. Please try again.");
      }

      return extractReplyText(data);
    } catch (err) {
      if (err?.name === "AbortError") {
        throw new Error("Request timed out. Please check your internet connection and try again.");
      }
      if (err instanceof TypeError) {
        throw new Error("Unable to reach Gemini AI. Please check your internet connection and try again.");
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  }
};
