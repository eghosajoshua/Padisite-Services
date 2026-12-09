/**
 * Best-effort visitor country detection from request headers.
 */
export async function detectCountryCode(req) {
  const headerCode = [
    req.get("cf-ipcountry"),
    req.get("x-vercel-ip-country"),
    req.get("x-country-code"),
  ]
    .find((value) => value && /^[A-Za-z]{2}$/.test(value))
    ?.toUpperCase();
  if (headerCode && headerCode !== "XX") return headerCode;

  const ip = (req.ip || req.socket?.remoteAddress || "").replace(
    /^::ffff:/i,
    "",
  );
  if (
    !ip ||
    ip === "::1" ||
    /^127\./.test(ip) ||
    /^10\./.test(ip) ||
    /^192\.168\./.test(ip) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
    /^fe80:/i.test(ip)
  )
    return null;

  try {
    const response = await fetch(
      `https://api.country.is/${encodeURIComponent(ip)}`,
      { signal: AbortSignal.timeout(3000) },
    );
    if (!response.ok) return null;
    const result = await response.json();
    const code = result?.country;
    return typeof code === "string" &&
      /^[A-Za-z]{2}$/.test(code) &&
      code !== "XX"
      ? code.toUpperCase()
      : null;
  } catch {
    return null;
  }
}
