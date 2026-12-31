import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

let _sql: NeonQueryFunction<false, false> | null = null;

/**
 * Lazy Neon serverless SQL client — safe during Next.js build evaluation
 * when DATABASE_URL may not be needed by static routes.
 */
export function getSql(): NeonQueryFunction<false, false> {
  if (!_sql) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error("DATABASE_URL is not configured on the server");
    }
    _sql = neon(url);
  }
  return _sql;
}

export function createId(): string {
  return crypto.randomUUID();
}
