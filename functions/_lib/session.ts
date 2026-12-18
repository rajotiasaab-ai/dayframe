// Stateless account storage for Cloudflare Pages: provider tokens are sealed
// (AES-GCM, key derived from DAYFRAME_KEY) into HttpOnly cookies. No database.

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export const META_VERSION = (env: Env) => env.META_VERSION || "v27.0"
export const graphBase = (env: Env) => "https://graph.facebook.com/" + META_VERSION(env)

export function envString(env: Env, key: string): string | undefined {
  const value = (env as unknown as Record<string, unknown>)[key]
  return typeof value === "string" && value.length > 0 ? value : undefined
}

export function setup(env: Env) {
  return {
    google: Boolean(envString(env, "GOOGLE_CLIENT_ID") && envString(env, "GOOGLE_CLIENT_SECRET")),
    meta: Boolean(envString(env, "META_APP_ID") && envString(env, "META_APP_SECRET")),
    key: (envString(env, "DAYFRAME_KEY")?.length ?? 0) >= 32,
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ""
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4)
  const binary = atob(padded)
  return Uint8Array.from(binary, (c) => c.charCodeAt(0))
}

async function cryptoKey(env: Env): Promise<CryptoKey> {
  const secret = envString(env, "DAYFRAME_KEY")
  if (!secret || secret.length < 32) throw new Error("Set DAYFRAME_KEY (32+ characters) in Cloudflare Pages Settings.")
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode("dayframe-accounts-v1:" + secret))
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"])
}

export async function seal(env: Env, data: unknown): Promise<string> {
  const key = await cryptoKey(env)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(JSON.stringify(data))),
  )
  const out = new Uint8Array(iv.length + encrypted.length)
  out.set(iv)
  out.set(encrypted, iv.length)
  return toBase64Url(out)
}

export async function open<T>(env: Env, token: string | undefined): Promise<T | undefined> {
  if (!token) return undefined
  try {
    const key = await cryptoKey(env)
    const bytes = fromBase64Url(token)
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, 12) },
      key,
      bytes.slice(12),
    )
    return JSON.parse(decoder.decode(plain)) as T
  } catch {
    return undefined
  }
}

export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie") || ""
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=")
    if (k === name) return rest.join("=")
  }
  return undefined
}

export function cookie(name: string, value: string, maxAge: number, path = "/api"): string {
  return `${name}=${value}; Max-Age=${maxAge}; Path=${path}; HttpOnly; Secure; SameSite=Lax`
}

export const SIXTY_DAYS = 60 * 24 * 3600

// Connection records stored in cookies.
export type YouTubeConnection = { id: string; name: string; refresh: string }
export type MetaPage = {
  id: string
  name: string
  token: string
  ig?: { id: string; username?: string }
}
export type MetaConnection = { pages: MetaPage[]; selected?: string }

export async function readYouTube(request: Request, env: Env) {
  return open<YouTubeConnection>(env, readCookie(request, "dayframe_yt"))
}
export async function readMeta(request: Request, env: Env) {
  return open<MetaConnection>(env, readCookie(request, "dayframe_meta"))
}

export function selectedPage(meta: MetaConnection | undefined): MetaPage | undefined {
  if (!meta) return undefined
  return meta.pages.find((p) => p.id === meta.selected)
}

export function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers)
  headers.set("Content-Type", "application/json")
  headers.set("Cache-Control", "no-store")
  return new Response(JSON.stringify(body), { ...init, headers })
}

export async function googleAccessToken(env: Env, refresh: string): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: envString(env, "GOOGLE_CLIENT_ID") || "",
      client_secret: envString(env, "GOOGLE_CLIENT_SECRET") || "",
      grant_type: "refresh_token",
      refresh_token: refresh,
    }),
  })
  const data = (await res.json().catch(() => ({}))) as { access_token?: string }
  if (!res.ok || !data.access_token) throw new Error("Reconnect YouTube.")
  return data.access_token
}
