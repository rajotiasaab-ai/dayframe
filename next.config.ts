import type { NextConfig } from "next"

const staticExport = process.env.DAYFRAME_STATIC_EXPORT === "1"

const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  ...(staticExport
    ? {
        output: "export",
        pageExtensions: ["tsx", "jsx"],
        images: { unoptimized: true },
      }
    : {
        serverExternalPackages: ["@napi-rs/canvas"],
        outputFileTracingIncludes: {
          "/api/export": ["./node_modules/@fontsource/fredoka/files/fredoka-latin-600-normal.woff"],
        },
      }),
}
export default config
