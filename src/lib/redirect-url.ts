import type { NextRequest } from "next/server";

/**
 * Builds a redirect URL anchored to the actual incoming request origin
 * (`x-forwarded-host` / `host` + `x-forwarded-proto`), preventing accidental
 * fallback to `localhost:3000` (including stale `:3000` ports) when Auth.js wraps `req.url`.
 */
export function buildSameOriginRedirectUrl(
  req: Pick<NextRequest, "nextUrl" | "headers">,
  targetPath: string,
): URL {
  const url = req.nextUrl.clone();
  const forwardedHost =
    req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const forwardedProto = req.headers.get("x-forwarded-proto");

  if (forwardedHost) {
    const rawHost = forwardedHost.split(",")[0]!.trim();
    const colonIdx = rawHost.lastIndexOf(":");
    if (colonIdx > -1 && !rawHost.endsWith("]")) {
      url.hostname = rawHost.slice(0, colonIdx);
      url.port = rawHost.slice(colonIdx + 1);
    } else {
      url.hostname = rawHost;
      url.port = "";
    }
  }

  if (forwardedProto) {
    const proto = forwardedProto.split(",")[0]!.trim();
    url.protocol = proto.endsWith(":") ? proto : `${proto}:`;
  }

  url.pathname = targetPath;
  url.search = "";
  return url;
}
