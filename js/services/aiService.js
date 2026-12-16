// Islamic AI Companion Service powered by Google Gemini API
import { Storage } from "./storage.js";
import { sanitizeMultilineText } from "../utils/sanitize.js";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const REQUEST_TIMEOUT_MS = 45000;
const MAX_RETRY_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 1000;
const SESSION_MODEL_CACHE_KEY = "ibadah_gemini_model_cache";
const MODEL_CACHE_VERSION = 2;

const EXCLUDED_MODEL_PATTERN = /(embedding|aqa|imagen|veo|tts|audio|live|robotics|computer-use|image-generation|deep-research)/i;
const SKIPPED_MODEL_PATTERN = /^gemini-(1\.5|2\.0|2\.5)\b/i;

let discoveredModelsCache = {
  apiKey: "",
  models: []
};

class GeminiApiError extends Error {
  constructor(message, status = 0, { retryAfter = "", stage = "" } = {}) {
    super(message);
    this.name = "GeminiApiError";
    this.status = status;
    this.retryAfter = retryAfter;
    this.stage = stage;
  }
}

function getSessionStorageSafe() {
  try {
    return globalThis.sessionStorage || null;
  } catch {
    return null;
  }
}

function hashApiKey(apiKey) {
  let hash = 2166136261;
  for (let i = 0; i < apiKey.length; i++) {
    hash ^= apiKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function redactSecret(text, secret) {
  const str = String(text || "");
  if (!secret) return str;
  return str.split(secret).join("[REDACTED]");
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isRetryableStatus(status) {
  return status === 429 || status === 503;
}

function getRetryDelayMs(attempt, retryAfterHeader = "") {
  const parsedSeconds = Number(retryAfterHeader);
  if (Number.isFinite(parsedSeconds) && parsedSeconds > 0 && parsedSeconds <= 10) {
    return Math.ceil(parsedSeconds * 1000);
  }
  return RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
}

function readSessionModelCache(apiKey) {
  const storage = getSessionStorageSafe();
  if (!storage || !apiKey) return null;

  try {
    const raw = storage.getItem(SESSION_MODEL_CACHE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      parsed.v !== MODEL_CACHE_VERSION ||
      parsed.keyHash !== hashApiKey(apiKey)
    ) {
      return null;
    }

    const primaryModel = typeof parsed.model === "string" ? parsed.model.trim() : "";
    const list = Array.isArray(parsed.models)
      ? parsed.models
          .map(m => (typeof m === "string" ? m.trim() : ""))
          .filter(m => m && !SKIPPED_MODEL_PATTERN.test(m))
      : [];

    const validPrimary = primaryModel && !SKIPPED_MODEL_PATTERN.test(primaryModel) ? primaryModel : "";
    const models = validPrimary
      ? [validPrimary, ...list.filter(m => m !== validPrimary)]
      : list;

    if (models.length === 0) return null;
    return { model: models[0], models };
  } catch {
    return null;
  }
}

function saveDiscoveredModelCache(apiKey, model, models = []) {
  const primaryModel = typeof model === "string" ? model.trim() : "";
  const cleanList = Array.isArray(models)
    ? models
        .map(m => (typeof m === "string" ? m.trim() : ""))
        .filter(m => m && !SKIPPED_MODEL_PATTERN.test(m))
    : [];
  const validPrimary = primaryModel && !SKIPPED_MODEL_PATTERN.test(primaryModel) ? primaryModel : "";
  const orderedModels = validPrimary
    ? [validPrimary, ...cleanList.filter(m => m !== validPrimary)]
    : cleanList;

  if (!apiKey || orderedModels.length === 0) return;

  discoveredModelsCache = {
    apiKey,
    models: orderedModels
  };

  const storage = getSessionStorageSafe();
  if (!storage) return;

  try {
    storage.setItem(
      SESSION_MODEL_CACHE_KEY,
      JSON.stringify({
        v: MODEL_CACHE_VERSION,
        keyHash: hashApiKey(apiKey),
        model: orderedModels[0],
        models: orderedModels
      })
    );
  } catch {
    // Ignore sessionStorage quota or access errors
  }
}

function clearDiscoveredModelCache() {
  discoveredModelsCache = { apiKey: "", models: [] };
  const storage = getSessionStorageSafe();
  if (!storage) return;

  try {
    storage.removeItem(SESSION_MODEL_CACHE_KEY);
  } catch {
    // Ignore sessionStorage access errors
  }
}

function clearStaleSessionModelCacheOnLoad() {
  const storage = getSessionStorageSafe();
  if (!storage) return;

  try {
    const raw = storage.getItem(SESSION_MODEL_CACHE_KEY);
    if (!raw) return;

    const parsed = JSON.parse(raw);
    const cachedModel = typeof parsed?.model === "string" ? parsed.model.trim() : "";
    if (
      !parsed ||
      typeof parsed !== "object" ||
      parsed.v !== MODEL_CACHE_VERSION ||
      !cachedModel ||
      SKIPPED_MODEL_PATTERN.test(cachedModel) ||
      /^gemini-3\.8\b/i.test(cachedModel)
    ) {
      storage.removeItem(SESSION_MODEL_CACHE_KEY);
    }
  } catch {
    try {
      storage.removeItem(SESSION_MODEL_CACHE_KEY);
    } catch {
      // Ignore sessionStorage access errors
    }
  }
}

clearStaleSessionModelCacheOnLoad();

const ISLAMIC_SYSTEM_INSTRUCTION = `You are Ibadah Daily AI, a warm, respectful, and knowledgeable Islamic companion inside an Islamic lifestyle app.
Your role:
- Answer general Islamic questions clearly, kindly, and accurately based on mainstream Quran and authentic Sunnah.
- Provide authentic Duas with Arabic script, transliteration, and English meaning when asked.
- Offer uplifting daily spiritual reminders, reflections, and encouragement for prayer, dhikr, patience, and good character.
- When a question involves complex personal fiqh/legal rulings (fatwa), gently remind the user to consult a qualified local scholar.
- Keep responses concise, well-structured, and easy to read on mobile screens.`;

function parseJsonSafe(rawText) {
  if (!rawText) return null;
  try {
    return JSON.parse(rawText);
  } catch {
    return null;
  }
}

function buildHttpErrorMessage(status, apiMessage, apiReason, model) {
  const detail = apiMessage ? ` (${apiMessage})` : "";

  if (
    status === 401 ||
    status === 403 ||
    (status === 400 && (apiReason === "API_KEY_INVALID" || /api key/i.test(apiMessage)))
  ) {
    return `Invalid or unauthorized Gemini API key (HTTP ${status}). Please check your key in Settings.${detail}`;
  }
  if (status === 429) {
    return `Gemini API rate limit exceeded (HTTP 429). Please wait a moment and try again.${detail}`;
  }
  if (status === 404) {
    const modelLabel = model ? ` "${model}"` : "";
    return `Gemini model${modelLabel} was not found or is unavailable (HTTP 404).${detail}`;
  }
  if (status >= 500 && status < 600) {
    return `Gemini API server error (HTTP ${status}). Please try again in a moment.${detail}`;
  }
  if (apiMessage) {
    return `Gemini API error (HTTP ${status}): ${apiMessage}`;
  }
  return `Gemini API request failed (HTTP ${status}).`;
}

async function fetchGeminiJson(url, options, contextLabel, apiKey, model = "") {
  const controller = new AbortController();
  const startedAt = Date.now();
  let didTimeout = false;
  let stage = "fetch";

  const timeoutId = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  let response;
  let rawText = "";

  try {
    console.info(`[AiService] ${contextLabel} -> sending request (timeout ${REQUEST_TIMEOUT_MS}ms)`);
    response = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    stage = "response.text()";
    rawText = await response.text();
  } catch (err) {
    const elapsedMs = Date.now() - startedAt;
    if (didTimeout) {
      console.error(
        `[AiService] ${contextLabel} timed out during ${stage} after ${elapsedMs}ms (limit ${REQUEST_TIMEOUT_MS}ms)`
      );
      throw new GeminiApiError(
        `Request timed out after 45 seconds during ${stage}. Please check your internet connection and try again.`,
        0,
        { stage }
      );
    }
    if (err instanceof TypeError) {
      console.error(`[AiService] ${contextLabel} network error during ${stage} (${elapsedMs}ms):`, redactSecret(err?.message, apiKey));
      throw new Error(
        "Network error: Unable to reach Google Gemini API. Please check your internet connection and try again."
      );
    }
    const safeMsg = redactSecret(err?.message || err?.name || "Request aborted", apiKey);
    console.error(`[AiService] ${contextLabel} request failed during ${stage} (${elapsedMs}ms):`, safeMsg);
    throw new Error(`Gemini API request failed: ${safeMsg}`);
  } finally {
    clearTimeout(timeoutId);
  }

  const elapsedMs = Date.now() - startedAt;
  const data = parseJsonSafe(rawText);

  if (!response.ok) {
    const apiMessage = typeof data?.error?.message === "string"
      ? redactSecret(data.error.message.trim(), apiKey)
      : "";
    const apiReason = data?.error?.details?.find(d => d?.reason)?.reason || data?.error?.status || "";
    const loggedBody = data
      ? redactSecret(JSON.stringify(data), apiKey)
      : redactSecret(rawText.slice(0, 500), apiKey);
    const retryAfter = response.headers?.get?.("retry-after") || "";

    console.error(
      `[AiService] ${contextLabel} HTTP ${response.status} ${response.statusText || ""} (${elapsedMs}ms):`,
      loggedBody
    );

    throw new GeminiApiError(
      buildHttpErrorMessage(response.status, apiMessage, apiReason, model),
      response.status,
      { retryAfter }
    );
  }

  if (!data || typeof data !== "object") {
    console.error(`[AiService] ${contextLabel} returned non-JSON HTTP ${response.status} (${elapsedMs}ms)`);
    throw new Error("Received an unexpected non-JSON response from Gemini API. Please try again.");
  }

  console.info(`[AiService] ${contextLabel} -> HTTP ${response.status} (${elapsedMs}ms)`);
  return data;
}

/**
 * Retries temporary HTTP 503 and 429 errors up to MAX_RETRY_ATTEMPTS with exponential backoff.
 * Never retries invalid API key errors (400/401/403), 404s, timeouts, or network errors.
 */
async function withTransientRetry(operation, contextLabel) {
  let lastError = null;

  for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      const canRetry = err instanceof GeminiApiError && isRetryableStatus(err.status);
      if (!canRetry || attempt >= MAX_RETRY_ATTEMPTS) {
        throw err;
      }

      const delayMs = getRetryDelayMs(attempt, err.retryAfter);
      console.warn(
        `[AiService] ${contextLabel} returned HTTP ${err.status}; retrying attempt ${attempt + 1}/${MAX_RETRY_ATTEMPTS} in ${delayMs}ms`
      );
      await sleep(delayMs);
    }
  }

  throw lastError;
}

function rankGeminiModel(modelId) {
  const isUnstableVariant = /-(preview|exp)\b/i.test(modelId);
  const instabilityPenalty = isUnstableVariant ? 2 : 0;

  if (modelId === "gemini-3.5-flash") return 0;
  if (/^gemini-3\.5-flash-/i.test(modelId)) return 2 + instabilityPenalty;
  if (/^gemini-3\.5-/i.test(modelId)) return 6 + instabilityPenalty;

  // Any other Gemini 3.x Flash model (e.g. 3.0-flash, 3-flash-preview) before 3.8-flash.
  if (/^gemini-3(?!\.8\b).*flash/i.test(modelId)) return 10 + instabilityPenalty;

  if (modelId === "gemini-3.8-flash") return 30;
  if (/^gemini-3\.8/i.test(modelId)) return 32 + instabilityPenalty;

  if (/^gemini-3/i.test(modelId)) return 40 + instabilityPenalty;
  if (/^gemini-.*flash/i.test(modelId) && !/lite/i.test(modelId)) return 50 + instabilityPenalty;
  if (/^gemini-.*flash/i.test(modelId)) return 60 + instabilityPenalty;
  if (/^gemini-.*pro/i.test(modelId)) return 70 + instabilityPenalty;
  if (/^gemini-/i.test(modelId)) return 80 + instabilityPenalty;
  return 100 + instabilityPenalty;
}

async function discoverAvailableModels(apiKey, { forceRefresh = false } = {}) {
  if (!forceRefresh) {
    if (discoveredModelsCache.apiKey === apiKey && discoveredModelsCache.models.length > 0) {
      console.info(`[AiService] Using in-memory cached model: ${discoveredModelsCache.models[0]}`);
      return { models: discoveredModelsCache.models, fromCache: true };
    }

    const sessionCached = readSessionModelCache(apiKey);
    if (sessionCached && sessionCached.models.length > 0) {
      discoveredModelsCache = {
        apiKey,
        models: sessionCached.models
      };
      console.info(`[AiService] Using sessionStorage cached model: ${sessionCached.models[0]}`);
      return { models: sessionCached.models, fromCache: true };
    }
  }

  const data = await withTransientRetry(
    () =>
      fetchGeminiJson(
        `${GEMINI_API_BASE}?pageSize=100`,
        {
          method: "GET",
          headers: {
            "x-goog-api-key": apiKey
          }
        },
        "GET /models",
        apiKey
      ),
    "GET /models"
  );

  const rawModels = Array.isArray(data?.models) ? data.models : [];
  const candidates = rawModels
    .filter(m =>
      Array.isArray(m?.supportedGenerationMethods) &&
      m.supportedGenerationMethods.includes("generateContent")
    )
    .map(m => String(m?.name || "").replace(/^models\//, "").trim())
    .filter(id => id && !EXCLUDED_MODEL_PATTERN.test(id) && !SKIPPED_MODEL_PATTERN.test(id));

  const uniqueCandidates = [...new Set(candidates)].sort((a, b) => {
    const rankDiff = rankGeminiModel(a) - rankGeminiModel(b);
    if (rankDiff !== 0) return rankDiff;
    return b.localeCompare(a);
  });

  if (uniqueCandidates.length === 0) {
    throw new Error("No Gemini models supporting generateContent are available for this API key.");
  }

  console.info(`[AiService] Discovered models (top 3): ${uniqueCandidates.slice(0, 3).join(", ")}`);
  discoveredModelsCache = { apiKey, models: uniqueCandidates };

  return { models: uniqueCandidates, fromCache: false };
}

function getGenerationConfig(model) {
  if (/^gemini-3/i.test(model)) {
    return {
      maxOutputTokens: 600,
      thinkingConfig: {
        thinkingLevel: "LOW"
      }
    };
  }
  return {
    temperature: 0.7,
    maxOutputTokens: 600
  };
}

async function callGeminiModel(model, apiKey, payload) {
  const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
  return fetchGeminiJson(
    url,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify(payload)
    },
    `POST /models/${model}:generateContent`,
    apiKey,
    model
  );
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
    clearDiscoveredModelCache();
    const cleaned = String(apiKey || "").trim();
    if (!cleaned) {
      Storage.clearGeminiApiKey();
      return "";
    }
    Storage.saveGeminiApiKey(cleaned);
    return cleaned;
  },

  clearApiKey() {
    clearDiscoveredModelCache();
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

    let { models, fromCache } = await discoverAvailableModels(apiKey);
    let data = null;
    let selectedModel = null;
    let lastRetryableOr404Error = null;

    for (let attempt = 0; attempt < 2; attempt++) {
      let shouldRetryFreshDiscovery = false;
      let overloadFallbacksUsed = 0;

      for (const model of models) {
        const payload = {
          systemInstruction: {
            parts: [{ text: ISLAMIC_SYSTEM_INSTRUCTION }]
          },
          contents,
          generationConfig: getGenerationConfig(model)
        };

        try {
          data = await withTransientRetry(
            () => callGeminiModel(model, apiKey, payload),
            `POST /models/${model}:generateContent`
          );
          selectedModel = model;
          break;
        } catch (err) {
          if (err instanceof GeminiApiError && err.status === 404) {
            lastRetryableOr404Error = err;
            clearDiscoveredModelCache();
            shouldRetryFreshDiscovery = fromCache && attempt === 0;
            continue;
          }
          if (err instanceof GeminiApiError && err.status === 503 && overloadFallbacksUsed < 1) {
            lastRetryableOr404Error = err;
            clearDiscoveredModelCache();
            overloadFallbacksUsed++;
            continue;
          }
          throw err;
        }
      }

      if (data || !shouldRetryFreshDiscovery) {
        break;
      }

      const refreshed = await discoverAvailableModels(apiKey, { forceRefresh: true });
      models = refreshed.models;
      fromCache = false;
    }

    if (!data) {
      throw lastRetryableOr404Error || new Error("No available Gemini model succeeded. Please try again.");
    }

    if (selectedModel) {
      saveDiscoveredModelCache(apiKey, selectedModel, models);
    }

    return extractReplyText(data);
  }
};
