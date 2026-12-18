import { spawnSync } from "node:child_process"
import { resolve } from "node:path"

const tscBin = resolve("node_modules/typescript/bin/tsc")
const res = spawnSync(process.execPath, [tscBin, "-p", "functions/tsconfig.json"], {
  stdio: "inherit",
})
process.exit(res.status ?? 1)
