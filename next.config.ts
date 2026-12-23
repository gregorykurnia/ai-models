import type { NextConfig } from "next";
import { terminalBenchRedirect } from "./src/lib/leaderboard-redirects";

const config: NextConfig = {
  agentRules: false,
  // Pages that show made-up data for the picture checks: `SITE_FIXTURES=1 npm run site -- …`. Without it they aren't built.
  pageExtensions: [...process.env.SITE_FIXTURES ? ["fixture.tsx"] : [], "tsx", "ts"],
  async redirects() {
    // These run before proxy.ts. With one of the keys below the address changes further, and proxy.ts does it all in one step.
    return [{
      source: `/leaderboards/${terminalBenchRedirect.from}`,
      destination: `/leaderboards/${terminalBenchRedirect.to}`,
      missing: ["sort", "direction", "page", "size"].map(key => ({ type: "query" as const, key })),
      permanent: true,
    }];
  },
};

export default config;
