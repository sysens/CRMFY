import type { NextConfig } from "next";
import path from "path";
import { withSentryConfig } from "@sentry/nextjs/config";
import { getDevelopmentOrigins } from "./lib/shared/dev-origins";

const distDir = process.env.NEXT_DIST_DIR?.trim() || undefined;
const disableSentryBuild = process.env.DISABLE_SENTRY_BUILD === "1";

// Photos in the inbox live on the storage domain: without it here, next/image refuses every one of them.
const imageUrls = [process.env.R2_PUBLIC_DOMAIN, process.env.NEXT_PUBLIC_API_URL]
  .filter((url): url is string => Boolean(url && URL.canParse(url)));

const shouldUploadSentrySourceMaps =
  process.env.SENTRY_UPLOAD_SOURCEMAPS === "true" &&
  Boolean(process.env.SENTRY_AUTH_TOKEN) &&
  Boolean(process.env.SENTRY_ORG) &&
  Boolean(process.env.SENTRY_PROJECT);

const nextConfig: NextConfig = {
  // The browser compares file addresses with it (lib/client/file-url.ts)
  env: { NEXT_PUBLIC_FILES_ORIGIN: process.env.R2_PUBLIC_DOMAIN?.trim().replace(/\/+$/, "") ?? "" },
  ...(distDir ? { distDir } : {}),
  compress: true,
  images: {
    qualities: [75, 100],
    remotePatterns: imageUrls.map((url) => ({
      protocol: "https" as const,
      hostname: new URL(url).hostname,
    })),
    
    localPatterns: [
        // API routes that return images
        {
          pathname: '/api/**',
        },
        // Static files from /public (e.g. /logo.png)
        {
          pathname: '/**',
        },
    ],
  },

  allowedDevOrigins: getDevelopmentOrigins(),
  turbopack: {
    root: path.join(__dirname)
  },
  // AGENTS.md is maintained by hand: without these two, `next dev` writes its own blocks into it.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    // Next cuts a longer body (default 10 MB). An upload is a 10 MB file plus the form around it;
    // the upload routes refuse anything above 11 MB by its Content-Length.
    proxyClientMaxBodySize: 12 * 1024 * 1024,
  },
  // Baileys: its core reads a .wasm file next to its own module at import, which bundling would move.
  serverExternalPackages: ['pdf-parse', 'pdf2json', '@whiskeysockets/baileys'],
  headers: async () => [
    {
      source: '/(.*)',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-XSS-Protection', value: '1; mode=block' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        // proxy.ts bilan bir xil qiymat: softphone (SIP/Utel) uchun mikrofon va chatdagi "Joylashuv" uchun
        // geolokatsiya faqat o'z originiga ruxsat.
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(self), payment=(), usb=()' },
        // HSTS faqat productionda (lokal http/https dev hostlarini "qulflab" qo'ymaslik uchun).
        ...(process.env.NODE_ENV === 'production'
          ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains; preload' }]
          : []),
      ],
    },
    {
      // Stored files set their own Cache-Control: with this one the browser would load every photo again
      source: '/api/((?!media/storage).*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, proxy-revalidate' },
        { key: 'Pragma', value: 'no-cache' },
        { key: 'Expires', value: '0' },
      ],
    },
  ],
};

const sentryConfig = {
  org: process.env.SENTRY_ORG || "CRMFY",

  project: process.env.SENTRY_PROJECT || "crmfy",

  authToken: shouldUploadSentrySourceMaps ? process.env.SENTRY_AUTH_TOKEN : undefined,

  silent: !process.env.CI,

  widenClientFileUpload: true,

  sourcemaps: {
    disable: !shouldUploadSentrySourceMaps,
    ignore: [
      '**/page_client-reference-manifest.js',
      '**/route_client-reference-manifest.js',
    ],
  },

  webpack: {
    treeshake: {
      removeDebugLogging: true,
    },
  },
};

export default disableSentryBuild ? nextConfig : withSentryConfig(nextConfig, sentryConfig);
