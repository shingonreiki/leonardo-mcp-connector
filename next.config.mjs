/** @type {import('next').NextConfig} */
const nextConfig = {
  // MCP tool calls (esp. video) can run longer than the default; allow up to 60s.
  // On Vercel Hobby max is 60s, Pro allows more via function config.
};
export default nextConfig;
