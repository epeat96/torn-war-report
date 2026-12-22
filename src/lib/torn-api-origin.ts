export const PRODUCTION_TORN_API_ORIGIN = 'https://api.torn.com';

/**
 * Resolves the Torn API origin.
 *
 * In production builds (`astro build`), Vite statically replaces `import.meta.env.DEV`
 * with `false` and strips the dev override branch completely, leaving only the
 * hardcoded `'https://api.torn.com'` origin in `dist/`.
 */
export function getTornApiOrigin(): string {
  if (typeof import.meta.env !== 'undefined' && import.meta.env.DEV) {
    const rawOverride = import.meta.env.PUBLIC_TORN_API_ORIGIN;
    if (typeof rawOverride === 'string' && rawOverride.trim().length > 0) {
      const cleaned = rawOverride.trim().replace(/\/+$/, '');
      if (cleaned.startsWith('/')) {
        const base =
          typeof window !== 'undefined' && window.location?.origin
            ? window.location.origin
            : 'http://localhost:4321';
        return `${base}${cleaned}`;
      }
      return cleaned;
    }
  }
  return PRODUCTION_TORN_API_ORIGIN;
}

export const TORN_API_ORIGIN = getTornApiOrigin();

/**
 * Verifies that a parsed Torn pagination URL matches the trusted Torn API origin
 * (strictly `https://api.torn.com` in production; permits the configured dev origin
 * in dev mode) and one of the expected API paths, with no embedded credentials or hash.
 */
export function isTrustedTornApiUrl(
  url: URL,
  allowedPaths: readonly string[],
): boolean {
  if (url.username || url.password || url.hash) {
    return false;
  }

  const baseUrl = new URL(getTornApiOrigin());
  if (url.origin !== baseUrl.origin) {
    return false;
  }

  const basePrefix = baseUrl.pathname.replace(/\/+$/, '');
  return allowedPaths.some((allowedPath) => {
    const normalizedPath = allowedPath.startsWith('/') ? allowedPath : `/${allowedPath}`;
    return url.pathname === `${basePrefix}${normalizedPath}`;
  });
}
