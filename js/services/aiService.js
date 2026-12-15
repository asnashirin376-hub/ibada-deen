// Islamic AI Companion Service powered by Google Gemini API
import { Storage } from "./storage.js";
import { sanitizeMultilineText } from "../utils/sanitize.js";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const REQUEST_TIMEOUT_MS = 25000;
const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;

const PREFERRED_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash",
  "gemini-3.0-flash",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-1.5-flash"
];

const EXCLUDED_MODEL_PATTERN = /(embedding|aqa|imagen|veo|tts|audio|live|robotics|computer-use|image-generation)/i;

let discoveredModelsCache = {
  apiKey: "",
  models: [],
  expiresAt: 0
};

const ISLAMIC_SYSTEM_INSTRUCTION = `You are Ibadah Daily AI, a warm, respectful, and knowledgeable Islamic companion inside an Islamic lifestyle app.
Your role:
- Answer general Islamic questions clearly, kindly, and accurately based on mainstream Quran and authentic Sunnah.
- Provide authentic Duas with Arabic script, transliteration, and English meaning when asked.
- Offer uplifting daily spiritual reminders, reflections, and encouragement for prayer, dhikr, patience, and good character.
- When a question involves complex personal fiqh/legal rulings (fatwa), gently remind the user to consult a qualified local scholar.
- Keep responses concise, well-structured, and easy to read on mobile screens.`;

async function readApiErrorMessage(response) {
  try {
    const errJson = await response.json();
    if (typeof errJson?.error?.message === "string" && errJson.error.message.trim()) {
      return errJson.error.message.trim();
    }
  } catch {
    // ignore non-JSON error body
  }
  const statusDetail = response.statusText ? ` ${response.statusText}` : "";
  return `Gemini API request failed (HTTP ${response.status}${statusDetail}).`;
}

function rankGeminiModel(modelId) {
  const exactIdx = PREFERRED_MODELS.indexOf(modelId);
  if (exactIdx !== -1) return exactIdx;

  const prefixIdx = PREFERRED_MODELS.findIndex(prefix => modelId.startsWith(`${prefix}-`));
  if (prefixIdx !== -1) return PREFERRED_MODELS.length + prefixIdx;

  if (/^gemini-.*flash/i.test(modelId) && !/lite/i.test(modelId)) return 50;
  if (/^gemini-.*flash/i.test(modelId)) return 60;
  if (/^gemini-.*pro/i.test(modelId)) return 70;
  if (/^gemini-/i.test(modelId)) return 80;
  return 100;
}

async function discoverAvailableModels(apiKey, signal) {
  const now = Date.now();
  if (
    discoveredModelsCache.apiKey === apiKey &&
    discoveredModelsCache.models.length > 0 &&
    now < discoveredModelsCache.expiresAt
  ) {
    return discoveredModelsCache.models;
  }

  const response = await fetch(`${GEMINI_API_BASE}?pageSize=100`, {
    method: "GET",
    headers: {
      "x-goog-api-key": apiKey
    },
    signal
  });

  if (!response.ok) {
    throw new Error(await readApiErrorMessage(response));
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("Received an unexpected model list response from Gemini API.");
  }

  const rawModels = Array.isArray(data?.models) ? data.models : [];
  const candidates = rawModels
    .filter(m =>
      Array.isArray(m?.supportedGenerationMethods) &&
      m.supportedGenerationMethods.includes("generateContent")
    )
    .map(m => String(m?.name || "").replace(/^models\//, "").trim())
    .filter(id => id && !EXCLUDED_MODEL_PATTERN.test(id));

  const uniqueCandidates = [...new Set(candidates)].sort((a, b) => {
    const rankDiff = rankGeminiModel(a) - rankGeminiModel(b);
    if (rankDiff !== 0) return rankDiff;
    return b.localeCompare(a);
  });

  if (uniqueCandidates.length === 0) {
    throw new Error("No Gemini models supporting generateContent are available for this API key.");
  }

  discoveredModelsCache = {
    apiKey,
    models: uniqueCandidates,
    expiresAt: now + MODEL_CACHE_TTL_MS
  };

  return uniqueCandidates;
}

function getGenerationConfig(model) {
  if (/^gemini-3/i.test(model)) {
    return {
      // Higher ceiling accommodates Gemini 3 thinking tokens alongside the reply.
      maxOutputTokens: 2048,
      thinkingConfig: {
        thinkingLevel: "LOW"
      }
    };
  }
  return {
    temperature: 0.7,
    maxOutputTokens: 2048
  };
}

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
    discoveredModelsCache = { apiKey: "", models: [], expiresAt: 0 };
    const cleaned = String(apiKey || "").trim();
    if (!cleaned) {
      Storage.clearGeminiApiKey();
      return "";
    }
    Storage.saveGeminiApiKey(cleaned);
    return cleaned;
  },

  clearApiKey() {
    discoveredModelsCache = { apiKey: "", models: [], expiresAt: 0 };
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
      const models = await discoverAvailableModels(apiKey, controller.signal);
      let response = null;

      for (const model of models) {
        const payload = {
          systemInstruction: {
            parts: [{ text: ISLAMIC_SYSTEM_INSTRUCTION }]
          },
          contents,
          generationConfig: getGenerationConfig(model)
        };

        response = await callGeminiModel(model, apiKey, payload, controller.signal);
        if (response.ok) break;
        if (response.status === 404) {
          discoveredModelsCache.expiresAt = 0;
          continue;
        }
        break;
      }

      if (!response || !response.ok) {
        throw new Error(response ? await readApiErrorMessage(response) : "No response received from Gemini API.");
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
