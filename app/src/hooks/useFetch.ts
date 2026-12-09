/**
 * GET data hook with a tiny per-URL cache (cleared on auth change) and reload().
 */
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';

const responseCache = new Map<string, unknown>();
const RESPONSE_CACHE_LIMIT = 30;

export function clearFetchCache() {
  responseCache.clear();
}

function cacheResponse(path: string, data: unknown) {
  responseCache.delete(path);
  responseCache.set(path, data);
  if (responseCache.size > RESPONSE_CACHE_LIMIT) {
    const oldestPath = responseCache.keys().next().value;
    if (oldestPath !== undefined) responseCache.delete(oldestPath);
  }
}

export function useFetch<T = any>(
  path: string | null,
  { cache = true }: { cache?: boolean } = {},
) {
  const [data, setData] = useState<T | null>(() =>
    path && cache && responseCache.has(path)
      ? (responseCache.get(path) as T)
      : null,
  );
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!!path);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) { setLoading(false); return; }
    let live = true;
    if (cache && responseCache.has(path)) {
      setData(responseCache.get(path) as T);
    }
    setLoading(true);
    api<T>(path).then((d) => { if (live) { setData(d); setError(null); if (cache) cacheResponse(path, d); } })
      .catch((e) => { if (live) setError(e); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [path, tick, cache]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const hasCachedData = !!(cache && path && responseCache.has(path));
  const currentData = hasCachedData
    ? (responseCache.get(path!) as T)
    : data;
  const isLoading =
    loading && !hasCachedData;
  return { data: currentData, error, loading: isLoading, reload, setData };
}
