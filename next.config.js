/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    serverComponentsExternalPackages: ["@react-pdf/renderer"],
    // Default is 1 MB, which would reject a logo of up to 1 MB before the action runs.
    serverActions: { bodySizeLimit: "2mb" },
  },
};
module.exports = nextConfig;
