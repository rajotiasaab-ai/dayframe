import { spawnSync } from "node:child_process"
import { resolve } from "node:path"

const nextBin = resolve("node_modules/next/dist/bin/next")
const result = spawnSync(process.execPath, [nextBin, "build"], {
  stdio: "inherit",
  env: {
    ...process.env,
    DAYFRAME_STATIC_EXPORT: "1",
    NEXT_PUBLIC_DAYFRAME_MODE: "browser",
  },
})

if (result.error) throw result.error
process.exit(result.status ?? 1)
