import { randomBytes } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"

const template = readFileSync(".env.example", "utf8")
try {
  writeFileSync(
    ".env.local",
    template.replace(/^DAYFRAME_KEY=$/m, "DAYFRAME_KEY=" + randomBytes(32).toString("hex")),
    { flag: "wx", mode: 0o600 },
  )
  console.log(
    "Created .env.local with a private encryption key. Add provider settings there and restart Dayframe.",
  )
} catch (e) {
  if (e.code !== "EEXIST") throw e
  console.log(".env.local already exists. Kept existing settings.")
}
