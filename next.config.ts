import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "ffmpeg-static",
    "sharp",
  ],

  outputFileTracingIncludes: {
    "/*": [
      "./node_modules/ffmpeg-static/**/*",
    ],

    "/api/content-factory/projects/[projectId]/render-local": [
      "./node_modules/ffmpeg-static/**/*",
    ],

    "/api/space-makeover/delivery/[id]/pdf": [
      "./public/fonts/NotoSansSC-Regular.otf",
    ],
  },
};

export default nextConfig;
