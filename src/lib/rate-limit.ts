interface RateLimitEntry {
  timestamps: number[];
}

const store = new Map<string, RateLimitEntry>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface DistributedRateLimitResult extends RateLimitResult {
  backend: "upstash" | "memory";
}

export function getClientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  return "unknown";
}

export function isDistributedRateLimitConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(
    env.UPSTASH_REDIS_REST_URL?.trim() && env.UPSTASH_REDIS_REST_TOKEN?.trim(),
  );
}

/**
 * In-memory sliding-window rate limiter used locally and as a resilient
 * fallback when distributed Redis credentials are unset or unreachable.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  nowMs = Date.now(),
): RateLimitResult {
  const cutoff = nowMs - windowMs;
  const existing = store.get(key);
  const recent = existing ? existing.timestamps.filter((t) => t > cutoff) : [];

  if (recent.length >= maxRequests) {
    const oldest = recent[0] ?? nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    store.set(key, { timestamps: recent });
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  recent.push(nowMs);
  store.set(key, { timestamps: recent });
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - recent.length),
    retryAfterSeconds: 0,
  };
}

/**
 * Distributed fixed-window rate limiter using the Upstash Redis REST API
 * (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`) when configured,
 * gracefully falling back to the per-instance sliding-window limiter otherwise.
 */
export async function checkDistributedRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  options?: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    nowMs?: number;
  },
): Promise<DistributedRateLimitResult> {
  const env = options?.env ?? process.env;
  const baseUrl = env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (!baseUrl || !token) {
    return {
      ...checkRateLimit(key, maxRequests, windowMs, options?.nowMs),
      backend: "memory",
    };
  }

  const doFetch = options?.fetchImpl ?? fetch;
  const redisKey = `stockflow:rl:${key}`;

  try {
    const res = await doFetch(`${baseUrl}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", redisKey],
        ["PTTL", redisKey],
      ]),
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });

    if (!res.ok) {
      throw new Error(`Upstash pipeline HTTP ${res.status}`);
    }

    const payload = (await res.json()) as Array<{ result?: number | string | null }>;
    const count = Number(payload?.[0]?.result ?? 1);
    let ttlMs = Number(payload?.[1]?.result ?? -1);

    if (count === 1 || ttlMs < 0) {
      await doFetch(`${baseUrl}/pexpire/${encodeURIComponent(redisKey)}/${windowMs}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(1500),
      });
      ttlMs = windowMs;
    }

    const allowed = count <= maxRequests;
    const retryAfterSeconds = allowed ? 0 : Math.max(1, Math.ceil(ttlMs / 1000));

    return {
      allowed,
      remaining: Math.max(0, maxRequests - count),
      retryAfterSeconds,
      backend: "upstash",
    };
  } catch (error) {
    console.warn("[RATE_LIMIT_FALLBACK]", error instanceof Error ? error.message : error);
    return {
      ...checkRateLimit(key, maxRequests, windowMs, options?.nowMs),
      backend: "memory",
    };
  }
}

export function resetRateLimitStore(): void {
  store.clear();
}
