const CACHE_PREFIX = "stockflow:cache:";
const MAX_MEM_ENTRIES = 60;

interface CacheEnvelope<T> {
  v: T;
  exp: number;
}

const memoryCache = new Map<string, CacheEnvelope<unknown>>();

export function getDeviceCache<T>(key: string): T | null {
  const fullKey = `${CACHE_PREFIX}${key}`;
  const now = Date.now();

  const memHit = memoryCache.get(fullKey);
  if (memHit) {
    if (memHit.exp > now) {
      return memHit.v as T;
    }
    memoryCache.delete(fullKey);
  }

  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(fullKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (!parsed || typeof parsed.exp !== "number" || parsed.exp <= now) {
      window.sessionStorage.removeItem(fullKey);
      return null;
    }
    memoryCache.set(fullKey, parsed);
    return parsed.v;
  } catch {
    return null;
  }
}

export function setDeviceCache<T>(key: string, value: T, ttlMs = 60_000): void {
  const fullKey = `${CACHE_PREFIX}${key}`;
  const envelope: CacheEnvelope<T> = { v: value, exp: Date.now() + ttlMs };

  if (memoryCache.size >= MAX_MEM_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  memoryCache.set(fullKey, envelope);

  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(fullKey, JSON.stringify(envelope));
  } catch {
    // Ignore storage quota or private-browsing restrictions
  }
}

export function clearAllDeviceCache(): void {
  memoryCache.clear();
  if (typeof window === "undefined") return;
  try {
    const toDelete: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) {
        toDelete.push(k);
      }
    }
    for (const k of toDelete) {
      window.sessionStorage.removeItem(k);
    }
  } catch {
    // Ignore storage errors
  }
}
