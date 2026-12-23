import type { NextConfig } from "next";

const config: NextConfig = {
  agentRules: false,
  // Pages that show made-up data for the picture checks: `SITE_FIXTURES=1 npm run site -- …`. Without it they aren't built.
  pageExtensions: [...process.env.SITE_FIXTURES ? ["fixture.tsx"] : [], "tsx", "ts"],
};

export default config;
