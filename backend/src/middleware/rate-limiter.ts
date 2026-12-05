import type { MiddlewareHandler } from "hono";

interface RateLimitOptions {
  windowMs: number;
  max: number;
  message?: string;
  keyGenerator?: (c: Parameters<MiddlewareHandler>[0]) => string;
}

interface ClientBucket {
  count: number;
  resetAt: number;
}

export function rateLimiter(options: RateLimitOptions): MiddlewareHandler {
  const {
    windowMs,
    max,
    message = "Muitas requisições. Aguarde antes de tentar novamente.",
    keyGenerator = (c) => {
      const forwarded = c.req.header("x-forwarded-for");
      if (forwarded) {
        return forwarded.split(",")[0]?.trim() || "unknown";
      }
      return c.req.header("cf-connecting-ip") ?? "local-client";
    },
  } = options;

  const store = new Map<string, ClientBucket>();

  // Cleanup periódico para evitar vazamento de memória em processos de longa duração
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of store.entries()) {
      if (bucket.resetAt <= now) {
        store.delete(key);
      }
    }
  }, 60_000);

  if (typeof timer === "object" && "unref" in timer) {
    (timer as { unref: () => void }).unref();
  }

  return async (c, next) => {
    if (process.env.NODE_ENV === "test") {
      return next();
    }

    const key = keyGenerator(c);
    const now = Date.now();

    let bucket = store.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 1, resetAt: now + windowMs };
      store.set(key, bucket);
    } else {
      bucket.count += 1;
    }

    c.header("X-RateLimit-Limit", String(max));
    c.header("X-RateLimit-Remaining", String(Math.max(0, max - bucket.count)));
    c.header("X-RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      c.header("Retry-After", String(retryAfterSeconds));
      return c.json({ error: message }, 429);
    }

    await next();
  };
}
