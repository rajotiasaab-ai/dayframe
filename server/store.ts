import { DatabaseSync } from "node:sqlite"
import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { createCipheriv, createDecipheriv, randomBytes, createHash, createHmac } from "node:crypto"
import { Asset, Channel, Job, Rule, defaults, channels, Workspace } from "../lib/workflow"

// This directory is runtime state, never an input to a server build.
export const root = resolve(/* turbopackIgnore: true */ process.env.DAYFRAME_DATA || ".dayframe")
export const file = (id: string) => join(/* turbopackIgnore: true */ root, id)
let db: DatabaseSync
export function database() {
  if (!db) {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    db = new DatabaseSync(file("dayframe.db"))
    db.exec(
      "PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS records (bucket TEXT, id TEXT, data TEXT, PRIMARY KEY(bucket,id))",
    )
  }
  return db
}
export function transaction<T>(fn: () => T): T {
  const db = database()
  db.exec("BEGIN IMMEDIATE")
  try {
    const result = fn()
    db.exec("COMMIT")
    return result
  } catch (e) {
    db.exec("ROLLBACK")
    throw e
  }
}
export function get<T>(bucket: string, id = "main"): T | undefined {
  const row = database().prepare("SELECT data FROM records WHERE bucket=? AND id=?").get(bucket, id)
  if (row) return JSON.parse(String(row.data))
}
export function all<T>(bucket: string): T[] {
  return database()
    .prepare("SELECT data FROM records WHERE bucket=? ORDER BY rowid DESC")
    .all(bucket)
    .map((row) => JSON.parse(String(row.data)))
}
export function put<T>(bucket: string, data: T, id = "main") {
  database()
    .prepare(
      "INSERT INTO records(bucket,id,data) VALUES(?,?,?) ON CONFLICT(bucket,id) DO UPDATE SET data=excluded.data",
    )
    .run(bucket, id, JSON.stringify(data))
}
export function remove(bucket: string, id: string) {
  database().prepare("DELETE FROM records WHERE bucket=? AND id=?").run(bucket, id)
}
export function save(j: Job) {
  j.updated = Date.now()
  put("job", j, j.id)
}
export function readRule() {
  return get<Rule>("rule") ?? defaults
}
export class UserError extends Error {}
export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new UserError(message)
}
export const origin = (process.env.DAYFRAME_URL || "http://127.0.0.1:3000").replace(/\/$/, "")
export const setup = () => {
  const configured = !!process.env.DAYFRAME_KEY && process.env.DAYFRAME_KEY.length >= 32
  return {
    origin,
    meta: configured && !!process.env.META_APP_ID && !!process.env.META_APP_SECRET,
    google: configured && !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET,
    ai: !!process.env.OPENAI_API_KEY,
    photo: configured && origin.startsWith("https://"),
    cloudRender: true,
  }
}
function key() {
  const text = process.env.DAYFRAME_KEY
  check(text && text.length >= 32, "Configure DAYFRAME_KEY before connecting.")
  return createHash("sha256").update(text).digest()
}
export function photoSignature(id: string, expires: string) {
  return createHmac("sha256", key())
    .update("image/" + id + "/" + expires)
    .digest("hex")
}
export function encrypt(token: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key(), iv)
  const body = Buffer.concat([cipher.update(token, "utf8"), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64")
}
export function decrypt(token: string) {
  const buf = Buffer.from(token, "base64"),
    dec = createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12))
  dec.setAuthTag(buf.subarray(12, 28))
  return Buffer.concat([dec.update(buf.subarray(28)), dec.final()]).toString("utf8")
}
export type Connection = {
  id: string
  name: string
  token: string
  instagram?: { id: string; username?: string }
}
export function snapshot(): Workspace {
  const accounts: Workspace["accounts"] = {}
  for (const c of channels) {
    const a = get<Connection>("connection", c)
    if (a) accounts[c] = { id: a.id, name: a.name }
  }
  return {
    rule: readRule(),
    jobs: all<Job>("job"),
    assets: all<Asset>("asset"),
    accounts,
    pages: all<Connection>("page").map(({ id, name, instagram }) => ({
      id,
      name: name + (instagram ? " · @" + (instagram.username || instagram.id) : ""),
    })),
    setup: setup(),
    heartbeat: get<number>("heartbeat") ?? 0,
  }
}
export function requireConnections(input: {
  channels: Channel[]
  accounts: Record<string, string>
  live: boolean
  audience: string
}) {
  if (!input.live) return
  for (const c of input.channels) {
    const a = get<Connection>("connection", c)
    check(a && input.accounts[c] === a.id, "Connect and confirm your " + c + " account first.")
    if (c === "YouTube") check(input.audience !== "unset", "Choose the YouTube audience.")
  }
}
