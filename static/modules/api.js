/* Bounded Client API Layer — Full-Body Timeout + Scoped Gemini Key Privacy */

const MAX_CACHE_ENTRIES = 80;
const clientCache = new Map();

function pruneClientCache() {
  const now = Date.now();
  for (const [k, v] of clientCache.entries()) {
    if (v.expiresAt <= now) clientCache.delete(k);
  }
  while (clientCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = clientCache.keys().next().value;
    clientCache.delete(oldestKey);
  }
}

export function shouldAttachGeminiKey(url) {
  return typeof url === "string" && (url.startsWith("/api/ai/") || url.startsWith("/api/define"));
}

export function buildApiHeaders(url, geminiKey = "", extra = {}) {
  const headers = { ...extra };
  if (geminiKey && shouldAttachGeminiKey(url)) {
    headers["X-Gemini-Key"] = geminiKey;
  }
  return headers;
}

export async function fetchWithFullTimeout(url, options = {}, { timeoutMs = 24000, mode = "json", externalSignal = null } = {}) {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      const err = new Error("Request aborted");
      err.name = "AbortError";
      throw err;
    }
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { ...options, signal: controller.signal });
    if (!resp.ok) {
      const errObj = await resp.json().catch(() => ({ detail: `HTTP ${resp.status}` }));
      throw new Error(errObj.detail || `HTTP ${resp.status}`);
    }
    if (mode === "blob") return await resp.blob();
    if (mode === "text") return await resp.text();
    if (mode === "raw") return resp;
    return await resp.json();
  } catch (err) {
    if (err && err.name === "AbortError") {
      if (externalSignal && externalSignal.aborted) throw err;
      throw new Error("网络响应超时，请稍候重试");
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
  }
}

export async function apiGet(url, geminiKey = "", { cacheTtlMs = 0, timeoutMs = 22000, signal = null } = {}) {
  if (cacheTtlMs > 0) {
    const hit = clientCache.get(url);
    if (hit && hit.expiresAt > Date.now()) {
      clientCache.delete(url);
      clientCache.set(url, hit);
      return hit.data;
    }
  }
  const data = await fetchWithFullTimeout(
    url,
    { headers: buildApiHeaders(url, geminiKey) },
    { timeoutMs, mode: "json", externalSignal: signal }
  );
  if (cacheTtlMs > 0) {
    pruneClientCache();
    clientCache.set(url, { expiresAt: Date.now() + cacheTtlMs, data });
  }
  return data;
}

export async function apiPost(url, body, geminiKey = "", { timeoutMs = 26000, signal = null } = {}) {
  return fetchWithFullTimeout(
    url,
    {
      method: "POST",
      headers: buildApiHeaders(url, geminiKey, { "Content-Type": "application/json" }),
      body: JSON.stringify(body),
    },
    { timeoutMs, mode: "json", externalSignal: signal }
  );
}
