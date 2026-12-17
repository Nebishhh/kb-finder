import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Stop next dev from writing a block into AGENTS.md / CLAUDE.md.
  agentRules: false,
  // Never forward browser console output to the dev terminal.
  logging: { browserToTerminal: false },
  // Stop next dev / next build from writing an upgrade block into AGENTS.md.
  experimental: { agentUpgrade: false },
};

export default nextConfig;
