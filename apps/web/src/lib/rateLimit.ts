/**
 * Fixed-window counter in memory, for public endpoints that anyone can call.
 * Per server instance only — on Vercel each instance counts on its own, so it
 * caps a flood from one place rather than enforcing an exact quota. Keys
 * should already be hashed when they come from an address. Where the limit must
 * hold for the whole deployment, use `sharedRateLimit.ts`.
 */
export interface RateLimiter {
  /** Counts one hit; `false` once the key is over its limit in this window. */
  hit: (key: string, now?: number) => boolean
  reset: () => void
}

/** Above this many keys the expired windows are swept before adding another. */
const SWEEP_ABOVE = 5000

export function createRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }): RateLimiter {
  const windows = new Map<string, { count: number; startedAt: number }>()
  return {
    hit(key, now = Date.now()) {
      const current = windows.get(key)
      if (!current || now - current.startedAt >= windowMs) {
        if (windows.size >= SWEEP_ABOVE) {
          for (const [stale, value] of windows) if (now - value.startedAt >= windowMs) windows.delete(stale)
          // Still full of live windows: memory matters more than exact counts.
          if (windows.size >= SWEEP_ABOVE * 4) windows.clear()
        }
        windows.set(key, { count: 1, startedAt: now })
        return true
      }
      current.count += 1
      return current.count <= limit
    },
    reset() {
      windows.clear()
    },
  }
}
