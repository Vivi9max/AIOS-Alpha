import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/*": [
      "./node_modules/ffmpeg-static/**/*",
    ],
    "/api/content-factory/projects/[projectId]/render-local": [
      "./node_modules/ffmpeg-static/**/*",
    ],
  },
};

export default nextConfig;
