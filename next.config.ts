import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite"],
  devIndicators: false,
  allowedDevOrigins: ["127.0.0.1"],
  poweredByHeader: false,
  outputFileTracingRoot: import.meta.dirname,
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "x-content-type-options", value: "nosniff" },
        { key: "referrer-policy", value: "same-origin" },
        { key: "content-security-policy", value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'" },
      ],
    },
    // A cached worker would keep serving the old app after a release.
    { source: "/sw.js", headers: [{ key: "cache-control", value: "no-cache" }] },
  ],
};

export default config;
