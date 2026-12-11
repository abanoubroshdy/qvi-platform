type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 40;
const USER_MAX_PER_WINDOW = 120;

export function checkLicenseRateLimit(key: string): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (bucket.count >= MAX_PER_WINDOW) return false;
  bucket.count += 1;
  return true;
}

export function rateLimitKey(ip: string, route: string): string {
  return `${route}:${ip}`;
}

export function checkUserRateLimit(userKey: string, maxPerWindow = USER_MAX_PER_WINDOW): boolean {
  const key = `user:${userKey}`;
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (bucket.count >= maxPerWindow) return false;
  bucket.count += 1;
  return true;
}