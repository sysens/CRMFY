import type { NextConfig } from "next";
import path from "path";
import { withSentryConfig } from "@sentry/nextjs/config";
import { getDevelopmentOrigins } from "./lib/shared/dev-origins";

const r2PublicDomain = process.env.R2_PUBLIC_DOMAIN;
const r2Hostname = r2PublicDomain?.replace(/^https?:\/\//, "").replace(/\/$/, "") as string;
const distDir = process.env.NEXT_DIST_DIR?.trim() || undefined;
const disableSentryBuild = process.env.DISABLE_SENTRY_BUILD === "1";

const imageHost =
  process.env.NEXT_PUBLIC_API_URL
    ? new URL(process.env.NEXT_PUBLIC_API_URL).hostname
    : null;

const shouldUploadSentrySourceMaps =
  process.env.SENTRY_UPLOAD_SOURCEMAPS === "true" &&
  Boolean(process.env.SENTRY_AUTH_TOKEN) &&
  Boolean(process.env.SENTRY_ORG) &&
  Boolean(process.env.SENTRY_PROJECT);

const nextConfig: NextConfig = {
  ...(distDir ? { distDir } : {}),
  compress: true,
  images: {
    qualities: [75, 100],
    remotePatterns: imageHost ? [
      {
        protocol: "https",
        hostname: imageHost,
      }
    ] : [],
    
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
      source: '/api/(.*)',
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
