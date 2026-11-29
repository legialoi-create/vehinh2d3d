import { GoogleGenAI, Model } from "@google/genai";

export type NamingStyle = "standard" | "codename-known" | "codename-new";
export type FreeTierConfidence = "verified-free" | "known-free" | "probed-free";

export interface DiscoveredFreeModel {
  id: string;
  displayName: string;
  description: string;
  version: string;
  majorVersion: number;
  minorVersion: number;
  namingStyle: NamingStyle;
  tierLabel: string;
  confidence: FreeTierConfidence;
  isPreview: boolean;
  isNewNaming: boolean;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
  rankScore: number;
}

export interface DiscoverySnapshot {
  activeModel: string;
  previousActiveModel: string | null;
  autoUpdated: boolean;
  models: DiscoveredFreeModel[];
  totalScanned: number;
  excludedPaidCount: number;
  excludedDeprecatedCount: number;
  excludedSpecializedCount: number;
  newlyNamedDetected: string[];
  lastCheckedAt: string;
  source: "live-api" | "fallback";
  warning?: string;
}

interface ProbeCacheEntry {
  status: "verified-free" | "paid-or-unavailable" | "rate-limited";
  checkedAt: number;
  reason?: string;
}

export interface DiscoverOptions {
  skipProbes?: boolean;
  listTimeoutMs?: number;
  probeTimeoutMs?: number;
}

const DISCOVERY_CACHE_TTL_MS = 5 * 24 * 60 * 60 * 1000; // Auto re-check once every 5 days
const PROBE_CACHE_TTL_MS = 5 * 24 * 60 * 60 * 1000; // Cache probe results for 5 days

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return promise;
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const err: any = new Error(`${label} timed out after ${timeoutMs}ms`);
      err.code = "TIMEOUT";
      err.name = "TimeoutError";
      reject(err);
    }, timeoutMs);

    promise.then(
      (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function isTimeoutError(err: any): boolean {
  const msg = String(err?.message || err || "").toLowerCase();
  return (
    err?.code === "TIMEOUT" ||
    err?.name === "TimeoutError" ||
    err?.name === "AbortError" ||
    msg.includes("timed out") ||
    msg.includes("timeout") ||
    msg.includes("deadline_exceeded") ||
    err?.status === 504
  );
}

export function isThinkingConfigUnsupportedError(err: any): boolean {
  const msg = String(err?.message || err || "").toLowerCase();
  const status = err?.status || err?.code || err?.error?.code;
  return (
    status === 400 &&
    (msg.includes("thinking") ||
      msg.includes("thinkinglevel") ||
      msg.includes("thinking_level") ||
      msg.includes("thinking_config"))
  );
}

export function isLiteOrFastModel(modelId: string): boolean {
  const tokens = tokenizeId(modelId);
  return tokens.some((t) => KNOWN_FREE_LITE_TOKENS.has(t));
}

export function getCachedDiscoverySnapshot(): DiscoverySnapshot | null {
  if (!cachedSnapshot || Date.now() - cachedAt >= DISCOVERY_CACHE_TTL_MS) {
    return null;
  }
  const reranked = applyCooldownRanking(cachedSnapshot.models);
  cachedSnapshot = {
    ...cachedSnapshot,
    activeModel: reranked[0].id,
    models: reranked,
  };
  return cachedSnapshot;
}

export function getFallbackFreeSnapshot(warning?: string): DiscoverySnapshot {
  const models = applyCooldownRanking(SAFE_FALLBACK_FREE_MODELS);
  return {
    activeModel: models[0].id,
    previousActiveModel: lastKnownActiveModel,
    autoUpdated: false,
    models,
    totalScanned: models.length,
    excludedPaidCount: 0,
    excludedDeprecatedCount: 0,
    excludedSpecializedCount: 0,
    newlyNamedDetected: ["gemini-4-hydrogen"],
    lastCheckedAt: new Date().toISOString(),
    source: "fallback",
    ...(warning ? { warning } : {}),
  };
}

export function isSafeFreeCandidateId(id: string): boolean {
  if (typeof id !== "string") return false;
  const trimmed = id.trim();
  if (!trimmed || trimmed.length > 80 || !/^[a-z0-9][a-z0-9._-]*$/i.test(trimmed)) {
    return false;
  }
  const idLower = trimmed.toLowerCase();
  if (!idLower.startsWith("gemini")) return false;
  if (NON_GEMINI_PREFIXES.some((prefix) => idLower.startsWith(prefix))) return false;
  if (isDeprecatedModel(idLower, "")) return false;
  if (isSpecializedModality(idLower, idLower, "")) return false;

  const tokens = tokenizeId(trimmed);
  if (isPaidTierModel(idLower, tokens, "")) return false;

  const cachedProbe = probeCache.get(trimmed);
  if (
    cachedProbe &&
    Date.now() - cachedProbe.checkedAt < PROBE_CACHE_TTL_MS &&
    cachedProbe.status === "paid-or-unavailable"
  ) {
    return false;
  }

  const { namingStyle } = classifyNaming(tokens);
  if (namingStyle === "codename-new") {
    return Boolean(
      cachedProbe &&
        Date.now() - cachedProbe.checkedAt < PROBE_CACHE_TTL_MS &&
        cachedProbe.status === "verified-free"
    );
  }
  return true;
}

// Strict fallback list of active, verified FREE-tier models (used only if live listing fails)
const SAFE_FALLBACK_FREE_MODELS: DiscoveredFreeModel[] = [
  {
    id: "gemini-4-hydrogen",
    displayName: "Gemini 4 Hydrogen (Flash)",
    description: "Phiên bản Gemini 4 miễn phí mới nhất (tên mã Hydrogen).",
    version: "4.0",
    majorVersion: 4,
    minorVersion: 0,
    namingStyle: "codename-known",
    tierLabel: "Miễn phí • Tên mã mới",
    confidence: "known-free",
    isPreview: false,
    isNewNaming: true,
    rankScore: 4_004_800,
  },
  {
    id: "gemini-3.1-flash-lite",
    displayName: "Gemini 3.1 Flash-Lite",
    description: "Phiên bản Gemini 3.1 nhẹ, tốc độ cao, miễn phí.",
    version: "3.1",
    majorVersion: 3,
    minorVersion: 1,
    namingStyle: "standard",
    tierLabel: "Miễn phí • Nhẹ",
    confidence: "known-free",
    isPreview: false,
    isNewNaming: false,
    rankScore: 3_012_800,
  },
  {
    id: "gemini-2.5-flash",
    displayName: "Gemini 2.5 Flash",
    description: "Phiên bản Gemini 2.5 Flash ổn định, miễn phí, chịu tải cao.",
    version: "2.5",
    majorVersion: 2,
    minorVersion: 5,
    namingStyle: "standard",
    tierLabel: "Miễn phí • Ổn định",
    confidence: "known-free",
    isPreview: false,
    isNewNaming: false,
    rankScore: 2_053_800,
  },
  {
    id: "gemini-2.5-flash-lite",
    displayName: "Gemini 2.5 Flash-Lite",
    description: "Phiên bản Gemini 2.5 nhẹ dự phòng khi các bản mới quá tải.",
    version: "2.5",
    majorVersion: 2,
    minorVersion: 5,
    namingStyle: "standard",
    tierLabel: "Miễn phí • Dự phòng",
    confidence: "known-free",
    isPreview: false,
    isNewNaming: false,
    rankScore: 2_052_800,
  },
];

// Explicit known paid-only models to always exclude
const EXPLICIT_PAID_MODELS = new Set<string>([
  "gemini-4-carbon",
  "gemini-4-neon",
  "gemini-4-argon",
  "gemini-3-pro-image",
  "gemini-nano-banana-2.1",
  "gemini-3.1-flash-lite-image",
  "gemini-omni-1.2-flash",
  "genie-4",
  "lyria-3-clip-preview",
  "lyria-3-pro-preview",
]);

// Token-level exclusions for paid tiers (covers current & future noble-gas / flagship paid codenames)
const PAID_TIER_TOKENS = new Set<string>([
  "pro",
  "ultra",
  "max",
  "carbon",
  "neon",
  "argon",
  "krypton",
  "xenon",
  "radon",
  "opus",
  "enterprise",
  "paid",
  "billing",
  "deep-think",
  "deepthink",
]);

// Non-text / specialized modality exclusions (not suitable for geometry JSON generation)
const SPECIALIZED_MODALITY_TOKENS = [
  "image",
  "imagen",
  "nano-banana",
  "video",
  "veo",
  "omni",
  "music",
  "lyria",
  "tts",
  "text-to-speech",
  "transcribe",
  "translate",
  "live",
  "audio",
  "embedding",
  "decision",
  "genie",
  "robotics",
  "computer-use",
  "deep-research",
  "aqa",
  "learnlm",
  "vision",
];

// Non-Gemini families to exclude even if description mentions Gemini
const NON_GEMINI_PREFIXES = [
  "gemma",
  "palm",
  "bison",
  "gecko",
  "imagen",
  "veo",
  "lyria",
  "chirp",
  "genie",
  "embedding",
  "text-embedding",
  "aqa",
];

// Known free-tier tokens (both traditional Flash/Lite and new element/speed codenames)
const KNOWN_FREE_FLAGSHIP_TOKENS = new Set<string>([
  "hydrogen",
  "flash",
  "helium",
  "lithium",
  "spark",
  "swift",
  "air",
]);

const KNOWN_FREE_LITE_TOKENS = new Set<string>([
  "lite",
  "mini",
  "nano",
  "fast",
  "micro",
  "tiny",
  "8b",
]);

interface QuotaCooldownEntry {
  until: number;
  isDaily: boolean;
  reason: string;
}

let cachedSnapshot: DiscoverySnapshot | null = null;
let cachedAt = 0;
let lastKnownActiveModel: string | null = null;
const probeCache = new Map<string, ProbeCacheEntry>();
const quotaCooldowns = new Map<string, QuotaCooldownEntry>();

export function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function tokenizeId(id: string): string[] {
  return id
    .toLowerCase()
    .split(/[^a-z0-9.]+/)
    .filter(Boolean);
}

function isDeprecatedModel(idLower: string, descLower: string): boolean {
  if (
    idLower === "gemini-pro" ||
    idLower === "gemini-pro-vision" ||
    idLower === "gemini-ultra" ||
    idLower.startsWith("gemini-1.0") ||
    idLower.startsWith("gemini-1.5") ||
    idLower.startsWith("gemini-2.0") ||
    idLower.includes("-legacy") ||
    idLower.includes("deprecated")
  ) {
    return true;
  }

  if (
    descLower.includes("deprecated") ||
    descLower.includes("discontinued") ||
    descLower.includes("shut down") ||
    descLower.includes("legacy model")
  ) {
    return true;
  }

  return false;
}

function isSpecializedModality(idLower: string, displayLower: string, descLower: string): boolean {
  for (const token of SPECIALIZED_MODALITY_TOKENS) {
    if (idLower.includes(token)) {
      return true;
    }
  }
  if (
    displayLower.includes("embedding") ||
    displayLower.includes("text-to-speech") ||
    displayLower.includes("tts") ||
    displayLower.includes("image generation") ||
    displayLower.includes("audio") ||
    displayLower.includes("live api") ||
    descLower.includes("text-to-speech") ||
    descLower.includes("generate embeddings") ||
    descLower.includes("music generation") ||
    descLower.includes("video generation")
  ) {
    return true;
  }
  return false;
}

function isPaidTierModel(idLower: string, tokens: string[], descLower: string): boolean {
  if (EXPLICIT_PAID_MODELS.has(idLower)) {
    return true;
  }

  for (const token of tokens) {
    if (PAID_TIER_TOKENS.has(token)) {
      return true;
    }
  }

  // Catch compound tokens like "deep-think" or "pro-preview"
  if (idLower.includes("deep-think") || idLower.includes("paid-only")) {
    return true;
  }

  if (
    descLower.includes("paid tier only") ||
    descLower.includes("requires billing") ||
    descLower.includes("billing enabled") ||
    descLower.includes("paid api key")
  ) {
    return true;
  }

  return false;
}

function extractVersion(id: string, displayName: string, versionField: string): { major: number; minor: number; label: string } {
  // 1. Try ID: gemini-4-hydrogen, gemini-3.1-flash-lite, gemini-5.2-aurora
  const idMatch = id.match(/gemini[-_]?(\d+)(?:\.(\d+))?/i);
  if (idMatch) {
    const major = parseInt(idMatch[1], 10);
    const minor = idMatch[2] ? parseInt(idMatch[2], 10) : 0;
    return { major, minor, label: `${major}.${minor}` };
  }

  // 2. Try displayName: "Gemini 5 Nova", "Gemini 4.5 Air"
  const nameMatch = displayName.match(/gemini\s+(\d+)(?:\.(\d+))?/i);
  if (nameMatch) {
    const major = parseInt(nameMatch[1], 10);
    const minor = nameMatch[2] ? parseInt(nameMatch[2], 10) : 0;
    return { major, minor, label: `${major}.${minor}` };
  }

  // 3. Try model.version field: "4.0", "5.1-preview"
  const verMatch = versionField.match(/(\d+)(?:\.(\d+))?/);
  if (verMatch) {
    const major = parseInt(verMatch[1], 10);
    const minor = verMatch[2] ? parseInt(verMatch[2], 10) : 0;
    // Ignore tiny revision strings like "001" as major version
    if (major > 0 && major < 50) {
      return { major, minor, label: `${major}.${minor}` };
    }
  }

  // 4. Undated / unnumbered brand-new alias (e.g. "gemini-flash-latest" or "gemini-nova")
  // Give a baseline version 4.0 if "latest" or brand-new codename so it can compete after live verification
  if (id.toLowerCase().includes("latest")) {
    return { major: 4, minor: 1, label: "Latest" };
  }
  return { major: 4, minor: 0, label: "Mới" };
}

function extractDateScore(idLower: string): number {
  // Match YYYY-MM or YYYYMM
  const ym = idLower.match(/(202[5-9]|203\d)[-._]?(0[1-9]|1[0-2])/);
  if (ym) {
    return (parseInt(ym[1], 10) - 2024) * 100 + parseInt(ym[2], 10) * 5;
  }
  // Match MM-YYYY (e.g. 12-2026)
  const my = idLower.match(/(0[1-9]|1[0-2])[-._](202[5-9]|203\d)/);
  if (my) {
    return (parseInt(my[2], 10) - 2024) * 100 + parseInt(my[1], 10) * 5;
  }
  // Match numeric revision like -002, -003
  const rev = idLower.match(/-00(\d)$/);
  if (rev) {
    return parseInt(rev[1], 10) * 10;
  }
  return 0;
}

function classifyNaming(tokens: string[]): {
  namingStyle: NamingStyle;
  isLite: boolean;
  isNewNaming: boolean;
  tierLabel: string;
} {
  const hasFlash = tokens.includes("flash");
  const hasLite = tokens.some((t) => KNOWN_FREE_LITE_TOKENS.has(t));
  const hasKnownCodename = tokens.some((t) => KNOWN_FREE_FLAGSHIP_TOKENS.has(t) && t !== "flash");

  if (hasKnownCodename) {
    return {
      namingStyle: "codename-known",
      isLite: hasLite,
      isNewNaming: true,
      tierLabel: hasLite ? "Miễn phí • Tên mã mới (Nhẹ)" : "Miễn phí • Tên mã mới",
    };
  }

  if (hasFlash || hasLite) {
    return {
      namingStyle: "standard",
      isLite: hasLite,
      isNewNaming: false,
      tierLabel: hasLite ? "Miễn phí • Flash-Lite" : "Miễn phí • Flash",
    };
  }

  // Brand-new Google naming scheme (e.g. gemini-5-aurora, gemini-nova, gemini-quantum)
  return {
    namingStyle: "codename-new",
    isLite: false,
    isNewNaming: true,
    tierLabel: "Miễn phí • Tên phiên bản mới",
  };
}

export function isPaidOrZeroQuotaError(err: any): boolean {
  const raw = String(err?.message || err || "");
  const msg = raw.toLowerCase();
  const status = err?.status || err?.code || err?.error?.code;

  if (
    status === 403 ||
    msg.includes("permission_denied") ||
    msg.includes("requires billing") ||
    msg.includes("paid tier only")
  ) {
    return true;
  }

  // Google Gemini free tier returns 429 RESOURCE_EXHAUSTED with EXACT "limit: 0" (not limit: 20!) for paid-only models
  const is429 = status === 429 || msg.includes("429") || msg.includes("resource_exhausted");
  if (is429) {
    const hasExactZeroLimit =
      /\blimit\s*:\s*0\b/i.test(raw) ||
      /"quotaValue"\s*:\s*"0"/i.test(raw) ||
      /"limit"\s*:\s*0\b/i.test(raw);
    if (hasExactZeroLimit) {
      return true;
    }
  }
  return false;
}

export function isQuotaOrRateLimitError(err: any): boolean {
  const msg = String(err?.message || err || "").toLowerCase();
  const status = err?.status || err?.code || err?.error?.code;
  return (
    status === 429 ||
    msg.includes("429") ||
    msg.includes("resource_exhausted") ||
    msg.includes("quota exceeded") ||
    msg.includes("rate limit")
  );
}

export function isOverloadedOrUnavailableError(err: any): boolean {
  const msg = String(err?.message || err || "").toLowerCase();
  const status = err?.status || err?.code || err?.error?.code;
  return (
    status === 503 ||
    msg.includes("503") ||
    msg.includes("unavailable") ||
    msg.includes("high demand") ||
    msg.includes("overloaded") ||
    msg.includes("temporarily unavailable") ||
    msg.includes("service unavailable")
  );
}

export function isJsonModeUnsupportedError(err: any): boolean {
  const msg = String(err?.message || err || "").toLowerCase();
  const status = err?.status || err?.code || err?.error?.code;
  return (
    status === 400 &&
    (msg.includes("response_mime_type") ||
      msg.includes("responsemimetype") ||
      msg.includes("json mode") ||
      msg.includes("application/json"))
  );
}

export function extractRetryDelayMs(err: any): { delayMs: number; isDaily: boolean } {
  const raw = String(err?.message || err || "");
  const lower = raw.toLowerCase();
  const isDaily =
    lower.includes("per day") ||
    lower.includes("perday") ||
    lower.includes("requestsperday");

  // 1. Parse structured JSON field "retryDelay":"26171s"
  const secMatch = raw.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (secMatch) {
    const secs = parseFloat(secMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return { delayMs: Math.min(secs * 1000, 12 * 60 * 60 * 1000), isDaily: isDaily || secs >= 180 };
    }
  }

  // 2. Parse human duration like "Please retry in 7h16m11.35s" or "retry in 42s"
  const hmsMatch = raw.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(\d+(?:\.\d+)?)s/i);
  if (hmsMatch) {
    const hours = hmsMatch[1] ? parseInt(hmsMatch[1], 10) : 0;
    const mins = hmsMatch[2] ? parseInt(hmsMatch[2], 10) : 0;
    const secs = hmsMatch[3] ? parseFloat(hmsMatch[3]) : 0;
    const totalMs = (hours * 3600 + mins * 60 + secs) * 1000;
    if (totalMs > 0) {
      return { delayMs: Math.min(totalMs, 12 * 60 * 60 * 1000), isDaily: isDaily || totalMs >= 180_000 };
    }
  }

  return {
    delayMs: isDaily ? 30 * 60 * 1000 : 60 * 1000,
    isDaily,
  };
}

export function isModelInCooldown(modelId: string): QuotaCooldownEntry | null {
  const entry = quotaCooldowns.get(modelId);
  if (!entry) return null;
  if (Date.now() >= entry.until) {
    quotaCooldowns.delete(modelId);
    return null;
  }
  return entry;
}

export function isModelNotFoundError(err: any): boolean {
  const msg = String(err?.message || err || "").toLowerCase();
  const status = err?.status || err?.code || err?.error?.code;
  return (
    status === 404 ||
    msg.includes("not_found") ||
    msg.includes("not found") ||
    msg.includes("is not supported for generatecontent")
  );
}

export function markModelUnavailable(modelId: string, reason: string): void {
  probeCache.set(modelId, {
    status: "paid-or-unavailable",
    checkedAt: Date.now(),
    reason,
  });
  // Invalidate discovery cache so next request re-evaluates cleanly
  cachedAt = 0;
}

function applyCooldownRanking(models: DiscoveredFreeModel[]): DiscoveredFreeModel[] {
  const updated = models.map((m) => {
    const cd = isModelInCooldown(m.id);
    const cleanBaseLabel = m.tierLabel
      .replace(/\s*•\s*(Hết lượt hôm nay|Tạm giới hạn)$/i, "")
      .trim();
    if (cd) {
      return {
        ...m,
        tierLabel: `${cleanBaseLabel} • ${cd.isDaily ? "Hết lượt hôm nay" : "Tạm giới hạn"}`,
      };
    }
    return {
      ...m,
      tierLabel: cleanBaseLabel,
    };
  });

  // Always sort currently available (non-cooled-down) free models first, preserving rankScore within each group
  updated.sort((a, b) => {
    const aCooling = isModelInCooldown(a.id) ? 1 : 0;
    const bCooling = isModelInCooldown(b.id) ? 1 : 0;
    if (aCooling !== bCooling) return aCooling - bCooling;
    return b.rankScore - a.rankScore;
  });

  return updated;
}

export function markModelQuotaCooldown(modelId: string, err: any): DiscoverySnapshot | null {
  const { delayMs, isDaily } = extractRetryDelayMs(err);
  quotaCooldowns.set(modelId, {
    until: Date.now() + Math.max(delayMs, isDaily ? 10 * 60 * 1000 : 45 * 1000),
    isDaily,
    reason: isDaily ? "Đạt giới hạn lượt miễn phí trong ngày" : "Đạt giới hạn tốc độ tạm thời",
  });

  if (cachedSnapshot && cachedSnapshot.models.length > 0) {
    const reranked = applyCooldownRanking(cachedSnapshot.models);
    const nextActive = reranked[0].id;
    const prevActive = cachedSnapshot.activeModel;
    cachedSnapshot = {
      ...cachedSnapshot,
      activeModel: nextActive,
      previousActiveModel: prevActive !== nextActive ? prevActive : cachedSnapshot.previousActiveModel,
      autoUpdated: prevActive !== nextActive,
      models: reranked,
    };
    lastKnownActiveModel = nextActive;
    return cachedSnapshot;
  }

  return null;
}

export function markModelTransientCooldown(modelId: string, delayMs = 3 * 60 * 1000): DiscoverySnapshot | null {
  quotaCooldowns.set(modelId, {
    until: Date.now() + delayMs,
    isDaily: false,
    reason: "Phiên bản tạm bận hoặc quá tải",
  });

  if (cachedSnapshot && cachedSnapshot.models.length > 0) {
    const reranked = applyCooldownRanking(cachedSnapshot.models);
    const nextActive = reranked[0].id;
    const prevActive = cachedSnapshot.activeModel;
    cachedSnapshot = {
      ...cachedSnapshot,
      activeModel: nextActive,
      previousActiveModel: prevActive !== nextActive ? prevActive : cachedSnapshot.previousActiveModel,
      autoUpdated: prevActive !== nextActive,
      models: reranked,
    };
    lastKnownActiveModel = nextActive;
    return cachedSnapshot;
  }

  return null;
}

async function probeBrandNewModelFreeTier(
  ai: GoogleGenAI,
  modelId: string,
  timeoutMs = 2800
): Promise<ProbeCacheEntry> {
  const existing = probeCache.get(modelId);
  if (existing && Date.now() - existing.checkedAt < PROBE_CACHE_TTL_MS) {
    return existing;
  }

  try {
    const resp = await withTimeout(
      ai.models.generateContent({
        model: modelId,
        contents: "Reply with OK",
      }),
      timeoutMs,
      `Probe ${modelId}`
    );
    const entry: ProbeCacheEntry = resp.text
      ? { status: "verified-free", checkedAt: Date.now() }
      : { status: "paid-or-unavailable", checkedAt: Date.now(), reason: "Empty probe response" };
    probeCache.set(modelId, entry);
    return entry;
  } catch (err: any) {
    if (isPaidOrZeroQuotaError(err) || isModelNotFoundError(err)) {
      const entry: ProbeCacheEntry = {
        status: "paid-or-unavailable",
        checkedAt: Date.now(),
        reason: err?.message || "Paid-only or unavailable",
      };
      probeCache.set(modelId, entry);
      return entry;
    }

    // Transient rate limit or probe timeout (don't permanently exclude)
    const entry: ProbeCacheEntry = {
      status: "rate-limited",
      checkedAt: Date.now(),
      reason: err?.message || "Transient rate limit or timeout",
    };
    probeCache.set(modelId, entry);
    return entry;
  }
}

export async function discoverFreeGeminiModels(
  apiKey: string | undefined,
  forceRefresh = false,
  options: DiscoverOptions = {}
): Promise<DiscoverySnapshot> {
  const { skipProbes = false, listTimeoutMs = 4000, probeTimeoutMs = 2800 } = options;
  const now = Date.now();
  if (!forceRefresh && cachedSnapshot && now - cachedAt < DISCOVERY_CACHE_TTL_MS) {
    const reranked = applyCooldownRanking(cachedSnapshot.models);
    cachedSnapshot = {
      ...cachedSnapshot,
      activeModel: reranked[0].id,
      models: reranked,
    };
    return cachedSnapshot;
  }

  if (!apiKey) {
    const fallbackSnapshot: DiscoverySnapshot = {
      activeModel: SAFE_FALLBACK_FREE_MODELS[0].id,
      previousActiveModel: lastKnownActiveModel,
      autoUpdated: false,
      models: SAFE_FALLBACK_FREE_MODELS,
      totalScanned: SAFE_FALLBACK_FREE_MODELS.length,
      excludedPaidCount: 0,
      excludedDeprecatedCount: 0,
      excludedSpecializedCount: 0,
      newlyNamedDetected: ["gemini-4-hydrogen"],
      lastCheckedAt: new Date().toISOString(),
      source: "fallback",
      warning: "Chưa cấu hình GEMINI_API_KEY trên server — đang dùng danh sách miễn phí mặc định.",
    };
    return fallbackSnapshot;
  }

  const ai = createGeminiClient(apiKey);
  const rawModels: Model[] = [];

  try {
    await withTimeout(
      (async () => {
        const pager = await ai.models.list({ config: { pageSize: 100 } });
        for await (const m of pager) {
          rawModels.push(m);
          if (rawModels.length >= 250) break; // Safety cap
        }
      })(),
      listTimeoutMs,
      "Gemini models.list"
    );
  } catch (err: any) {
    console.log("[Gemini discovery] Live model list unavailable or slow; using safe free fallback.");
    const fallbackSnapshot = getFallbackFreeSnapshot(
      `Không thể dò danh sách live từ Google (${err?.message || "Lỗi kết nối"}). Đang dùng bản miễn phí chuẩn mới nhất.`
    );
    cachedSnapshot = fallbackSnapshot;
    cachedAt = now;
    return fallbackSnapshot;
  }

  let excludedPaidCount = 0;
  let excludedDeprecatedCount = 0;
  let excludedSpecializedCount = 0;

  const provisionalCandidates: DiscoveredFreeModel[] = [];

  for (const model of rawModels) {
    const id = (model.name || "").replace(/^models\//, "").trim();
    if (!id) continue;

    const idLower = id.toLowerCase();
    const displayName = (model.displayName || id).trim();
    const displayLower = displayName.toLowerCase();
    const description = (model.description || "").trim();
    const descLower = description.toLowerCase();

    // 1. Check Gemini family (also supports future brand-new IDs if Google brands them as Gemini in displayName/description)
    const isNonGemini = NON_GEMINI_PREFIXES.some((prefix) => idLower.startsWith(prefix));
    if (isNonGemini) continue;

    const isGeminiFamily =
      idLower.startsWith("gemini") ||
      displayLower.includes("gemini") ||
      descLower.includes("gemini");
    if (!isGeminiFamily) continue;

    // 2. Must support generateContent (if metadata lists supportedActions)
    const actions = (model.supportedActions || []).map((a) => a.toLowerCase());
    if (actions.length > 0 && !actions.some((a) => a.includes("generatecontent"))) {
      excludedSpecializedCount++;
      continue;
    }

    // 3. Strictly exclude deprecated models
    if (isDeprecatedModel(idLower, descLower)) {
      excludedDeprecatedCount++;
      continue;
    }

    // 4. Exclude non-text specialized modalities (image, video, audio, tts, live, embedding, etc.)
    if (isSpecializedModality(idLower, displayLower, descLower)) {
      excludedSpecializedCount++;
      continue;
    }

    const tokens = tokenizeId(id);

    // 5. Strictly exclude paid-only models
    if (isPaidTierModel(idLower, tokens, descLower)) {
      excludedPaidCount++;
      continue;
    }

    // 6. Check cached probe exclusions (e.g., a new codename previously confirmed paid-only)
    const cachedProbe = probeCache.get(id);
    if (
      cachedProbe &&
      Date.now() - cachedProbe.checkedAt < PROBE_CACHE_TTL_MS &&
      cachedProbe.status === "paid-or-unavailable"
    ) {
      excludedPaidCount++;
      continue;
    }

    const { major, minor, label: versionLabel } = extractVersion(id, displayName, model.version || "");
    const { namingStyle, isLite, isNewNaming, tierLabel } = classifyNaming(tokens);

    const isPreview =
      tokens.includes("preview") ||
      tokens.includes("exp") ||
      tokens.includes("experimental") ||
      tokens.includes("alpha") ||
      tokens.includes("beta");

    const tierBonus = isLite ? 2000 : 4000;
    const stabilityBonus = !isPreview ? 800 : tokens.includes("preview") ? 400 : 200;
    const dateBonus = extractDateScore(idLower);
    const aliasBonus = tokens.includes("latest") ? 150 : 0;

    const rankScore =
      major * 1_000_000 +
      minor * 10_000 +
      tierBonus +
      stabilityBonus +
      dateBonus +
      aliasBonus;

    provisionalCandidates.push({
      id,
      displayName,
      description,
      version: versionLabel,
      majorVersion: major,
      minorVersion: minor,
      namingStyle,
      tierLabel,
      confidence: cachedProbe?.status === "verified-free" ? "probed-free" : "known-free",
      isPreview,
      isNewNaming,
      inputTokenLimit: model.inputTokenLimit,
      outputTokenLimit: model.outputTokenLimit,
      rankScore,
    });
  }

  // Sort candidates from newest/strongest free version downward
  provisionalCandidates.sort((a, b) => b.rankScore - a.rankScore);

  // Verify brand-new unrecognized codenames via parallel bounded lightweight free-tier probes
  // so we never accidentally select a newly-named paid-only model AND never stall serverless requests!
  const finalFreeModels: DiscoveredFreeModel[] = [];
  const candidatesToProbe: DiscoveredFreeModel[] = [];

  for (const candidate of provisionalCandidates) {
    if (candidate.namingStyle === "codename-new") {
      const existingProbe = probeCache.get(candidate.id);
      if (
        existingProbe &&
        Date.now() - existingProbe.checkedAt < PROBE_CACHE_TTL_MS &&
        existingProbe.status === "verified-free"
      ) {
        candidate.confidence = "probed-free";
        finalFreeModels.push(candidate);
        continue;
      }

      if (!skipProbes && candidatesToProbe.length < 2) {
        candidatesToProbe.push(candidate);
      }
      // Beyond 2 probes (or when skipProbes is true), skip unverified unknown codenames to strictly protect free-only rule
      continue;
    }

    finalFreeModels.push(candidate);
  }

  if (candidatesToProbe.length > 0) {
    const probeResults = await Promise.all(
      candidatesToProbe.map(async (candidate) => ({
        candidate,
        result: await probeBrandNewModelFreeTier(ai, candidate.id, probeTimeoutMs),
      }))
    );

    for (const { candidate, result } of probeResults) {
      if (result.status === "verified-free") {
        candidate.confidence = "probed-free";
        candidate.tierLabel = "Miễn phí • Tên mới đã xác thực";
        finalFreeModels.push(candidate);
      } else if (result.status === "paid-or-unavailable") {
        excludedPaidCount++;
      } else {
        // Rate-limited or timed out transiently: keep below verified models
        candidate.rankScore -= 500;
        finalFreeModels.push(candidate);
      }
    }
  }

  // Re-sort after probe adjustments and put healthy (non-cooled-down) free models first
  const rawList = finalFreeModels.length > 0 ? finalFreeModels : SAFE_FALLBACK_FREE_MODELS;
  const modelsList = applyCooldownRanking(rawList);
  const activeModel = modelsList[0].id;
  const previousActiveModel = lastKnownActiveModel;
  const autoUpdated = Boolean(previousActiveModel && previousActiveModel !== activeModel);
  lastKnownActiveModel = activeModel;

  const newlyNamedDetected = modelsList
    .filter((m) => m.isNewNaming)
    .map((m) => m.id);

  const snapshot: DiscoverySnapshot = {
    activeModel,
    previousActiveModel,
    autoUpdated,
    models: modelsList,
    totalScanned: rawModels.length,
    excludedPaidCount,
    excludedDeprecatedCount,
    excludedSpecializedCount,
    newlyNamedDetected,
    lastCheckedAt: new Date().toISOString(),
    source: "live-api",
  };

  cachedSnapshot = snapshot;
  cachedAt = now;
  return snapshot;
}
