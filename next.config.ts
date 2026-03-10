import type { NextConfig } from "next";
import path from "path";
import { withSentryConfig } from "@sentry/nextjs";

const r2PublicDomain = process.env.R2_PUBLIC_DOMAIN;
const r2Hostname = r2PublicDomain?.replace(/^https?:\/\//, "").replace(/\/$/, "") as string;
const pusherCluster = process.env.NEXT_PUBLIC_PUSHER_CLUSTER;
const distDir = process.env.NEXT_DIST_DIR?.trim() || undefined;
const isProduction = process.env.NODE_ENV === "production";
const disableSentryBuild = process.env.DISABLE_SENTRY_BUILD === "1";

const cspDirectives = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${isProduction ? "" : "'unsafe-eval'"} 'wasm-unsafe-eval' blob: https://*.sentry.io https://static.cloudflareinsights.com`.replace(/\s+/g, " ").trim(),
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: https: blob:",
  "media-src 'self' data: https: blob:",
  "font-src 'self' data: https://fonts.gstatic.com",
    `connect-src 'self' https: wss://*.pusher.com https://*.pusher.com ${pusherCluster ? `https://sockjs-${pusherCluster}.pusher.com wss://ws-${pusherCluster}.pusher.com` : ""} https://*.sentry.io ${isProduction ? "" : "ws://localhost:* wss://localhost:* ws://192.168.111.10:* wss://192.168.111.10:*"}`.replace(/\s+/g, " ").trim(),
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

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

  allowedDevOrigins: ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://192.168.111.10:3000'],
  transpilePackages: ['react-window', 'react-virtualized-auto-sizer'],
  turbopack: {
    root: path.join(__dirname)
  },
  serverExternalPackages: ['pdf-parse', 'pdf2json'],
  headers: async () => [
    {
      source: '/(.*)',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-XSS-Protection', value: '1; mode=block' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
        { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains; preload' },
        { key: 'Content-Security-Policy', value: cspDirectives },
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
