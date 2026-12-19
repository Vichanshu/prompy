import type { NextConfig } from "next";
import { STATIC_SECURITY_HEADERS } from "./lib/security/headers";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  poweredByHeader: false,
  // No Next.js badge on the page in development.
  devIndicators: false,
  async headers() {
    // Content-Security-Policy and Cache-Control are set per request in
    // proxy.ts (CSP needs a fresh nonce; static assets stay cacheable).
    return [{ source: "/:path*", headers: STATIC_SECURITY_HEADERS }];
  },
};

export default nextConfig;
