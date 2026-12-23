/**
 * An in-memory `app_cache` table for route tests, answering the two statements the
 * engine's sign-in cooldown sends: the read of one key and the upsert of one key.
 * Values are stored parsed, as postgres.js returns jsonb.
 */
export interface FakeAppCache {
  rows: Map<string, unknown>;
  writes: number;
}

export function fakeAppCache(): FakeAppCache {
  return { rows: new Map(), writes: 0 };
}

export function fakeAppCacheSql(cache: FakeAppCache) {
  const sql = (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?").replace(/\s+/g, " ").trim();
    if (text.startsWith("SELECT value FROM app_cache")) {
      const value = cache.rows.get(String(values[0]));
      return Promise.resolve(value === undefined ? [] : [{ value }]);
    }
    if (text.startsWith("INSERT INTO app_cache")) {
      cache.writes += 1;
      const value = typeof values[1] === "string" ? JSON.parse(values[1]) : values[1];
      cache.rows.set(String(values[0]), value);
      return Promise.resolve([]);
    }
    return Promise.reject(new Error(`the fake app_cache does not answer: ${text}`));
  };
  return Object.assign(sql, { json: <T>(value: T) => value });
}
