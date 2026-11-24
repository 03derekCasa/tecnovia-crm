/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["@react-pdf/renderer"],
  // The PDF routes read the fallback logo with fs at runtime, which file tracing cannot detect.
  // Keys are app routes without route groups; "*" avoids the glob meaning of "[id]".
  outputFileTracingIncludes: {
    "/sales/quotes/*/pdf": ["./public/brand/tecnovia-logo.png"],
    "/sales/invoices/*/pdf": ["./public/brand/tecnovia-logo.png"],
    // The agent reads its system prompt with fs at runtime.
    "/api/ai/daily-sales/run": ["./lib/ai/prompts/*.txt"],
    "/api/cron/daily-sales-agent": ["./lib/ai/prompts/*.txt"],
    "/api/ai/actions/*/email-draft": ["./lib/ai/prompts/*.txt"],
    // The invoice import extraction runs as a server action of the invoice list page.
    "/sales/invoices": ["./lib/ai/prompts/*.txt"],
  },
  experimental: {
    // Default is 1 MB, which would reject a logo of up to 1 MB before the action runs.
    serverActions: { bodySizeLimit: "2mb" },
  },
};
module.exports = nextConfig;
