"use strict";

// AI photo recognition via a local Ollama vision model (no paid services).

const DEFAULT_URL = ""; // set OLLAMA_URL, e.g. http://ollama:11434 or http://127.0.0.1:11434
const DEFAULT_MODEL = "qwen2.5vl:7b";

function aiConfig() {
  const enabledRaw = String(process.env.AI_SCAN_ENABLED ?? "true").trim().toLowerCase();
  const enabled = !["0", "false", "no", "off"].includes(enabledRaw);
  const url = String(process.env.OLLAMA_URL || DEFAULT_URL).trim().replace(/\/+$/, "");
  const model = String(process.env.OLLAMA_VISION_MODEL || DEFAULT_MODEL).trim();
  const timeoutMs = Math.max(5000, Number(process.env.AI_SCAN_TIMEOUT_MS) || 90000);
  const coldTimeoutMs = Math.max(timeoutMs, Number(process.env.AI_SCAN_COLD_TIMEOUT_MS) || 150000);
  const keepAlive = String(process.env.AI_SCAN_KEEP_ALIVE || "30m").trim() || "30m";
  const openai = String(process.env.AI_PROVIDER || "ollama").trim().toLowerCase() === "openai";
  const apiKey = String(process.env.AI_API_KEY || "").trim();
  return { enabled: enabled && Boolean(url) && Boolean(model), url, model, timeoutMs, coldTimeoutMs, keepAlive, openai, apiKey };
}

const progress = { phase: "idle", message: "", startedAt: 0, error: "" };
let warmPromise = null;

function setProgress(phase, message, error = "") {
  const busy = ["warming", "analyzing", "restarting"].includes(phase);
  const wasBusy = ["warming", "analyzing", "restarting"].includes(progress.phase);
  if (busy && (!wasBusy || progress.phase !== phase && phase !== "analyzing")) progress.startedAt = Date.now();
  if (busy && !progress.startedAt) progress.startedAt = Date.now();
  progress.phase = phase;
  progress.message = message;
  progress.error = error;
}

function progressView() {
  const busy = ["warming", "analyzing", "restarting"].includes(progress.phase);
  return {
    phase: progress.phase,
    message: progress.message,
    error: progress.error || "",
    elapsedMs: busy && progress.startedAt ? Date.now() - progress.startedAt : 0,
  };
}

function modelMatches(name, want) {
  const n = String(name || "");
  const w = String(want || "");
  if (!n || !w) return false;
  if (n === w) return true;
  const base = (s) => (s.includes(":") ? s : `${s}:latest`);
  return base(n) === base(w);
}

async function modelLoaded(cfg) {
  if (cfg.openai) return true; // hosted/routed model: nothing to load
  const res = await fetchWithTimeout(`${cfg.url}/api/ps`, {}, 4000);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return (data.models || []).some((m) => modelMatches(m.name || m.model, cfg.model));
}

const PROMPT = `You are identifying a Hot Wheels die-cast car from a photo (card front, card back, or loose car).
Read only what is actually printed or visible in THIS image. Return ONLY a JSON object with these keys:
- "name": the car/casting name (if only the card back is shown and no car name is printed, use "")
- "series": the series or sub-line printed on the card (e.g. "Then and Now", "HW J-Imports", "Tooned"), or ""
- "year": the 4-digit model/copyright year if clearly printed, or null
- "color": the car's body color if the car is visible, or ""
- "toyNumber": the Mattel toy code (3-4 letters + 2-3 digits; if printed as CODE-SUFFIX like FKB19-D5C6, return only the first part before the hyphen), or ""
- "collectorNumber": the collector fraction like N/250 or N/365 if printed on the card, or ""
- "treasureHunt": "STH" for Super Treasure Hunt (Spectraflame paint, Real Riders rubber tires, TH logo), "TH" if you see the flame-in-circle logo or text "treasure-hunt vehicle", else ""
- "confidence": number 0 to 1 for how sure you are of the car's identity
- "notes": one short sentence about what you actually saw
Never invent values or copy placeholder words like "Not specified". Use "" or null when unseen.
Ignore glare and reflections on the plastic blister; read the printed text carefully, character by character, especially the toy code and the collector number.`;

const MULTI_NOTE = (n) => `\nYou are given ${n} photos of the SAME car/card (for example front and back, or a close-up). Combine them into ONE answer: take the car name from wherever it is printed, and the toy code and collector number from the card back. Prefer values that are clearly printed over guesses.`;

const LOOSE_PROMPT = `You are identifying a LOOSE Hot Wheels die-cast car (no card, no packaging) from 1-4 photos. Photos may show the top/side of the car and/or its underside (the base). The base is the most reliable source: it is stamped with the casting name, a copyright year, the Mattel/Hot Wheels marks, the country, and often a toy code.
Read only what is actually visible. Return ONLY a JSON object with these keys:
- "name": the casting name stamped on the base (e.g. "'55 Chevy", "HW50 Concept"); if the base is not shown, your best guess from the body shape, or "" if unsure
- "series": "" (a loose car does not show its series)
- "year": the 4-digit copyright year stamped on the base (this is the casting's first year, NOT the release year), or null if the base is not shown
- "color": the main body color, plus a short note of the paint/graphics if distinctive (e.g. "Red with flames")
- "toyNumber": the toy code from the base (3-4 letters + 2-3 digits, e.g. JJH68; ignore stamps like "1186 MJ, 1, NL" and date codes like "V18N"), or ""
- "collectorNumber": ""
- "treasureHunt": "STH" only if Spectraflame paint, Real Riders rubber tires and a TH logo are all visible; "TH" if you see the flame-in-circle logo; else ""
- "confidence": number 0 to 1 for how sure you are of the casting name
- "notes": one short sentence saying whether the base was readable and what you saw
Never invent values or copy placeholder words like "Not specified". Use "" or null when unseen. If only the body is shown, keep confidence at or below 0.6 and say in notes that the base photo is needed.`;

const LOOSE_NOTE = (n) => `\nYou are given ${n} photos of the SAME loose car (for example top and underside). Combine them into ONE answer: take the casting name, copyright year and toy code from the base photo, and the color and graphics from the top/side photo.`;

function buildPrompt(mode, n) {
  if (mode === "loose") return LOOSE_PROMPT + (n > 1 ? LOOSE_NOTE(n) : "");
  return PROMPT + (n > 1 ? MULTI_NOTE(n) : "");
}

const MAX_IMAGES = 4;

function toImageList(input) {
  const list = Array.isArray(input) ? input : [input];
  const out = list.filter((x) => x != null && String(x).trim() !== "").slice(0, MAX_IMAGES).map(stripDataUrl);
  if (!out.length) {
    const err = new Error("Send at least one photo.");
    err.status = 400;
    throw err;
  }
  return out;
}

const SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string" },
    series: { type: "string" },
    year: { type: ["integer", "null"] },
    color: { type: "string" },
    toyNumber: { type: "string" },
    collectorNumber: { type: "string" },
    treasureHunt: { type: "string" },
    confidence: { type: "number" },
    notes: { type: "string" },
  },
  required: ["name", "series", "year", "color", "toyNumber", "collectorNumber", "confidence"],
};

function stripDataUrl(image) {
  const raw = String(image || "").trim();
  const match = raw.match(/^data:image\/(jpeg|jpg|png|webp|gif);base64,(.+)$/s);
  const b64 = (match ? match[2] : raw).replace(/\s+/g, "");
  if (!b64 || !/^[A-Za-z0-9+/=]+$/.test(b64)) {
    const err = new Error("Send a JPEG/PNG/WebP image as a data URL or base64 string.");
    err.status = 400;
    throw err;
  }
  if (b64.length > 8 * 1024 * 1024) {
    const err = new Error("Image is too large; resize it to about 1024px first.");
    err.status = 413;
    throw err;
  }
  return b64;
}

function parseJsonLoose(text) {
  const src = String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  try { return JSON.parse(src); } catch (_) { /* fall through */ }
  const start = src.indexOf("{");
  const end = src.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { return JSON.parse(src.slice(start, end + 1)); } catch (_) { /* ignore */ }
  }
  return null;
}

function cleanStr(v, maxLen) {
  const s = v == null ? "" : String(v).trim();
  if (/^(not specified|unknown|none|n\/a|na|null|unseen)$/i.test(s)) return "";
  return s.slice(0, maxLen);
}

function cleanResult(obj) {
  const o = obj && typeof obj === "object" ? obj : {};
  let year = Number(String(o.year ?? "").match(/\b(19[6-9]\d|20[0-3]\d)\b/)?.[1]);
  if (!(year >= 1968 && year <= 2035)) year = null;
  const rawToy = String(o.toyNumber || "").toUpperCase().trim();
  const toyMatch = rawToy.match(/\b([A-Z]{3,4})[-\s]?(\d{2,3})\b/);
  const toy = toyMatch ? `${toyMatch[1]}${toyMatch[2]}` : "";
  let collector = String(o.collectorNumber || "").replace(/\s+/g, "");
  if (!/^\d{1,3}\/\d{1,4}$/.test(collector)) collector = "";
  let th = String(o.treasureHunt || "").trim().toUpperCase();
  if (!["STH", "TH"].includes(th)) th = "";
  let confidence = Number(o.confidence);
  if (!Number.isFinite(confidence)) confidence = 0;
  if (confidence > 1 && confidence <= 100) confidence /= 100;
  confidence = Math.max(0, Math.min(1, confidence));
  return {
    name: cleanStr(o.name, 120),
    series: cleanStr(o.series, 120),
    year,
    color: cleanStr(o.color, 60),
    toyNumber: toy,
    collectorNumber: collector,
    treasureHunt: th,
    confidence,
    notes: cleanStr(o.notes, 300),
  };
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function unreachable(cfg, cause, timeoutMs = cfg.timeoutMs) {
  const msg = cause?.name === "AbortError"
    ? `Ollama did not answer within ${Math.round(timeoutMs / 1000)}s. The model may still be loading. Try again, or tap Restart AI.`
    : `Could not reach Ollama (${cause?.cause?.code || cause?.message || "network error"}). Tap Restart AI, or use the barcode / text scan.`;
  const err = new Error(`${msg} Use the barcode / text scan or type the car number instead.`);
  err.status = 503;
  err.code = "AI_UNREACHABLE";
  return err;
}

async function aiStatus() {
  const cfg = aiConfig();
  const extra = { ...progressView(), coldTimeoutMs: cfg.coldTimeoutMs, timeoutMs: cfg.timeoutMs };
  if (!cfg.enabled) return { enabled: false, reachable: false, model: cfg.model, modelInstalled: false, loaded: false, ...extra };
  if (cfg.openai) {
    try {
      const res = await fetchWithTimeout(`${cfg.url}/models`, { headers: openaiHeaders(cfg) }, 4000);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { enabled: true, reachable: true, model: cfg.model, modelInstalled: true, loaded: true, provider: "openai", ...extra };
    } catch (err) {
      return { enabled: true, reachable: false, model: cfg.model, modelInstalled: false, loaded: false, provider: "openai", ...extra, error: err.message };
    }
  }
  try {
    const res = await fetchWithTimeout(`${cfg.url}/api/tags`, {}, 4000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const names = (data.models || []).map((m) => m.name || m.model);
    const installed = names.some((n) => modelMatches(n, cfg.model));
    let loaded = false;
    try { loaded = await modelLoaded(cfg); } catch (_) { loaded = false; }
    return { enabled: true, reachable: true, model: cfg.model, modelInstalled: installed, loaded, ...extra };
  } catch (err) {
    return { enabled: true, reachable: false, model: cfg.model, modelInstalled: false, loaded: false, ...extra, error: err.message };
  }
}

function openaiHeaders(cfg) {
  const h = { "Content-Type": "application/json" };
  if (cfg.apiKey) h.Authorization = `Bearer ${cfg.apiKey}`;
  return h;
}

async function ollamaGenerate(cfg, keepAlive, timeoutMs) {
  const res = await fetchWithTimeout(`${cfg.url}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: cfg.model, prompt: "", stream: false, keep_alive: keepAlive }),
  }, timeoutMs);
  const text = await res.text();
  if (!res.ok) {
    let detail = text;
    try { detail = JSON.parse(text).error || text; } catch (_) { /* raw */ }
    const err = new Error(`Ollama error: ${String(detail).slice(0, 200)}`);
    err.status = 502;
    err.code = "AI_ERROR";
    setProgress("error", err.message, err.message);
    throw err;
  }
}

async function preloadModel() {
  const cfg = aiConfig();
  if (!cfg.enabled) return aiStatus();
  if (cfg.openai) { setProgress("ready", "AI model is ready."); return aiStatus(); }
  if (warmPromise) return warmPromise;
  warmPromise = (async () => {
    try {
      const loaded = await modelLoaded(cfg).catch(() => false);
      if (loaded) {
        if (!["analyzing", "restarting"].includes(progress.phase)) setProgress("ready", "AI model is ready.");
        return;
      }
      setProgress("warming", "Waking up the AI model (first scan can take about a minute)…");
      await ollamaGenerate(cfg, cfg.keepAlive, cfg.coldTimeoutMs);
      if (progress.phase !== "analyzing") setProgress("ready", "AI model is ready.");
    } catch (err) {
      const msg = err.name === "AbortError"
        ? "The AI model did not finish loading in time."
        : (err.message || "Could not wake the AI model.");
      if (progress.phase !== "analyzing") setProgress("error", msg, msg);
    } finally {
      warmPromise = null;
    }
  })();
  return warmPromise;
}

async function warmup() {
  const cfg = aiConfig();
  if (!cfg.enabled) return aiStatus();
  if (cfg.openai) { setProgress("ready", "AI model is ready."); return aiStatus(); }
  // Kick off loading without waiting, so opening the scan screen stays quick.
  preloadModel().catch(() => {});
  return aiStatus();
}

async function restartAi() {
  const cfg = aiConfig();
  if (!cfg.enabled) {
    const err = new Error("AI scan is turned off (AI_SCAN_ENABLED=false).");
    err.status = 503;
    err.code = "AI_DISABLED";
    throw err;
  }
  if (cfg.openai) { setProgress("ready", "AI model is ready."); return { ...(await aiStatus()), restarted: true, latencyMs: 0 }; }
  if (progress.phase === "restarting" && warmPromise) {
    return aiStatus();
  }
  setProgress("restarting", "Restarting the AI model…");
  const started = Date.now();
  try {
    await ollamaGenerate(cfg, 0, 30000).catch(() => {});
    await ollamaGenerate(cfg, cfg.keepAlive, cfg.coldTimeoutMs);
    const loaded = await modelLoaded(cfg).catch(() => false);
    setProgress(loaded ? "ready" : "error", loaded ? "AI model is ready." : "The AI model did not come back after the restart.", loaded ? "" : "The AI model did not come back after the restart.");
    const status = await aiStatus();
    return { ...status, restarted: loaded, latencyMs: Date.now() - started };
  } catch (err) {
    const msg = err.name === "AbortError"
      ? `The AI model did not finish restarting within ${Math.round(cfg.coldTimeoutMs / 1000)}s.`
      : (err.message || "Restarting the AI model failed.");
    setProgress("error", msg, msg);
    const wrapped = new Error(msg);
    wrapped.status = err.status || 503;
    wrapped.code = err.code || "AI_UNREACHABLE";
    throw wrapped;
  }
}

async function identifyCar(image, opts = {}) {
  const mode = opts.mode === "loose" ? "loose" : "card";
  // accepts a single data URL/base64 string or an array of up to 4 (same car, e.g. front + back)
  const cfg = aiConfig();
  if (!cfg.enabled) {
    const err = new Error("AI scan is turned off (AI_SCAN_ENABLED=false).");
    err.status = 503;
    err.code = "AI_DISABLED";
    throw err;
  }
  const imgs = toImageList(image);
  const started = Date.now();
  if (cfg.openai) return identifyCarOpenai(cfg, imgs, started, mode);
  let loaded = false;
  try { loaded = await modelLoaded(cfg); } catch (_) { loaded = false; }
  const timeoutMs = loaded ? cfg.timeoutMs : cfg.coldTimeoutMs;
  if (!loaded) setProgress("warming", "Waking up the AI model (first scan can take about a minute)…");
  else setProgress("analyzing", "Analyzing photo…");
  // If a warm-up is already loading the model, let the scan request proceed in parallel;
  // Ollama queues it behind the load. Switch the message once the model shows up.
  const watch = setInterval(() => {
    if (loaded || progress.phase !== "warming") return;
    modelLoaded(cfg).then((yes) => {
      if (yes && progress.phase === "warming") {
        loaded = true;
        progress.phase = "analyzing";
        progress.message = "Analyzing photo…";
      }
    }).catch(() => {});
  }, 1500);
  let res;
  try {
    res = await fetchWithTimeout(`${cfg.url}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: cfg.model,
        stream: false,
        think: false,
        format: SCHEMA,
        keep_alive: cfg.keepAlive,
        options: { temperature: 0.1, num_ctx: 4096 },
        messages: [{ role: "user", content: buildPrompt(mode, imgs.length), images: imgs }],
      }),
    }, timeoutMs);
  } catch (err) {
    clearInterval(watch);
    const fail = unreachable(cfg, err, timeoutMs);
    setProgress("error", fail.message, fail.message);
    throw fail;
  }
  const bodyText = await res.text();
  clearInterval(watch);
  if (!res.ok) {
    let detail = bodyText;
    try { detail = JSON.parse(bodyText).error || bodyText; } catch (_) { /* raw */ }
    const err = new Error(`Ollama error: ${String(detail).slice(0, 200)}`);
    err.status = 502;
    err.code = "AI_ERROR";
    setProgress("error", err.message, err.message);
    throw err;
  }
  let content = "";
  try { content = JSON.parse(bodyText)?.message?.content || ""; } catch (_) { content = ""; }
  const parsed = parseJsonLoose(content);
  if (!parsed) {
    const err = new Error("The AI answered but not in the expected format. Try another photo.");
    err.status = 502;
    err.code = "AI_BAD_OUTPUT";
    setProgress("error", err.message, err.message);
    throw err;
  }
  setProgress("ready", "AI model is ready.");
  return { model: cfg.model, latencyMs: Date.now() - started, result: cleanResult(parsed), raw: content, cold: timeoutMs !== cfg.timeoutMs };
}

async function openaiRequest(cfg, imgs, timeoutMs, structured, mode) {
  const payload = {
    model: cfg.model,
    stream: false,
    temperature: 0.1,
    messages: [{ role: "user", content: [
      { type: "text", text: `${buildPrompt(mode, imgs.length)}\nReturn only the JSON object, no other text.` },
      ...imgs.map((b64) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${b64}` } })),
    ] }],
  };
  if (structured) {
    payload.response_format = { type: "json_schema", json_schema: { name: "hot_wheels_car", strict: false, schema: SCHEMA } };
  }
  return fetchWithTimeout(`${cfg.url}/chat/completions`, { method: "POST", headers: openaiHeaders(cfg), body: JSON.stringify(payload) }, timeoutMs);
}

async function identifyCarOpenai(cfg, imgs, started, mode) {
  const timeoutMs = cfg.coldTimeoutMs;
  setProgress("analyzing", "Analyzing photo…");
  let res;
  try {
    res = await openaiRequest(cfg, imgs, timeoutMs, true, mode);
    if (res.status === 400 || res.status === 422) {
      // some routes reject response_format; retry once as plain JSON-in-text
      res = await openaiRequest(cfg, imgs, timeoutMs, false, mode);
    }
  } catch (err) {
    const fail = unreachable(cfg, err, timeoutMs);
    setProgress("error", fail.message, fail.message);
    throw fail;
  }
  const bodyText = await res.text();
  if (!res.ok) {
    let detail = bodyText;
    try { const j = JSON.parse(bodyText); detail = j.error?.message || j.error || bodyText; } catch (_) { /* raw */ }
    const err = new Error(`AI provider error: ${String(detail).slice(0, 200)}`);
    err.status = 502;
    err.code = "AI_ERROR";
    setProgress("error", err.message, err.message);
    throw err;
  }
  let content = "";
  let usedModel = cfg.model;
  try { const j = JSON.parse(bodyText); content = j.choices?.[0]?.message?.content || ""; usedModel = j.model || cfg.model; } catch (_) { content = ""; }
  if (Array.isArray(content)) content = content.map((c) => c.text || "").join("");
  const parsed = parseJsonLoose(content);
  if (!parsed) {
    const err = new Error("The AI answered but not in the expected format. Try another photo.");
    err.status = 502;
    err.code = "AI_BAD_OUTPUT";
    setProgress("error", err.message, err.message);
    throw err;
  }
  setProgress("ready", "AI model is ready.");
  return { model: usedModel, latencyMs: Date.now() - started, result: cleanResult(parsed), raw: content, cold: false, images: imgs.length, mode };
}

module.exports = { toImageList, aiConfig, aiStatus, identifyCar, warmup, restartAi, cleanResult, parseJsonLoose };
