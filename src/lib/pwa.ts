export const PWA_CACHE_NAME = "stockflow-static-v1";

export const PWA_PRECACHE_ASSETS: readonly string[] = [
  "/offline",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/brand/stockflow-mark.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

const STATIC_ASSET_PREFIXES = ["/_next/static/", "/icons/", "/brand/"] as const;
const STATIC_EXACT_PATHS = new Set(["/manifest.webmanifest", "/favicon.ico"]);

/**
 * Security boundary predicate shared with Service Worker design and unit tests:
 * Only immutable framework bundles, icons, brand marks, and manifest are cache-eligible.
 * Authenticated pages, RSC flight responses, API endpoints, and query-bound dynamic reads
 * must never enter browser CacheStorage.
 */
export function isStaticPwaAssetPath(pathname: string, search = ""): boolean {
  if (search && search.includes("_rsc=")) {
    return false;
  }
  if (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next/data/") ||
    pathname.startsWith("/_next/webpack-hmr")
  ) {
    return false;
  }
  if (STATIC_EXACT_PATHS.has(pathname)) {
    return true;
  }
  return STATIC_ASSET_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export type PwaPlatformKind = "ios" | "android" | "desktop" | "unknown";

export interface PwaPlatformInfo {
  platform: PwaPlatformKind;
  isIosSafari: boolean;
  isStandalone: boolean;
  showIosGuide: boolean;
}

export function detectPwaPlatform(
  userAgent: string,
  isStandalone: boolean,
): PwaPlatformInfo {
  const ua = userAgent.toLowerCase();
  const isIosDevice = /iphone|ipad|ipod/.test(ua) || (ua.includes("macintosh") && ua.includes("mobile"));
  const isSafariEngine =
    ua.includes("safari") &&
    !ua.includes("crios") &&
    !ua.includes("fxios") &&
    !ua.includes("edgios") &&
    !ua.includes("chrome");
  const isAndroid = ua.includes("android");

  let platform: PwaPlatformKind = "unknown";
  if (isIosDevice) {
    platform = "ios";
  } else if (isAndroid) {
    platform = "android";
  } else if (/windows|macintosh|linux|cros/.test(ua)) {
    platform = "desktop";
  }

  return {
    platform,
    isIosSafari: isIosDevice && isSafariEngine,
    isStandalone,
    showIosGuide: isIosDevice && !isStandalone,
  };
}

export function isStandaloneDisplayMode(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const mediaMatch =
    typeof window.matchMedia === "function" &&
    (window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: window-controls-overlay)").matches);
  const navigatorStandalone = Boolean(
    (window.navigator as Navigator & { standalone?: boolean }).standalone,
  );
  return mediaMatch || navigatorStandalone;
}
