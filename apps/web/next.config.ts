import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@app/shared-contracts"],
};

export default nextConfig;
