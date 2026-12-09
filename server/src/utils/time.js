/**
 * Tiny ISO-time helpers.
 */
export const nowIso = () => new Date().toISOString();
export const addMinutes = (m) => new Date(Date.now() + m * 60_000).toISOString();
export const addDays = (d) => new Date(Date.now() + d * 86_400_000).toISOString();
