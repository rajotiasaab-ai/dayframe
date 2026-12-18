import type { NextConfig } from "next"
const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  serverExternalPackages: ["@napi-rs/canvas"],
  outputFileTracingIncludes: {
    "/api/export": ["./node_modules/@fontsource/fredoka/files/fredoka-latin-600-normal.woff"],
  },
}
export default config
