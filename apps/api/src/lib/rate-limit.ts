import type { MiddlewareHandler } from 'hono';
import { ApiError } from './errors';

/** Small in-memory fixed-window limiter per client IP (one API instance per deployment). */
export function rateLimit({ windowMs, max }: { windowMs: number; max: number }): MiddlewareHandler {
  const hits = new Map<string, { count: number; reset: number }>();
  return async (c, next) => {
    const ip = (c.req.header('x-forwarded-for') ?? '').split(',')[0]?.trim() || 'local';
    const now = Date.now();
    const entry = hits.get(ip);
    if (!entry || entry.reset < now) hits.set(ip, { count: 1, reset: now + windowMs });
    else if (++entry.count > max)
      throw new ApiError(429, 'RATE_LIMITED', 'Too many attempts. Wait a minute.');
    if (hits.size > 10_000) hits.clear();
    await next();
  };
}
