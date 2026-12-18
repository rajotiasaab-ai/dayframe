import { UserError } from "./store"
export const version = process.env.META_VERSION || "v27.0"
export const graph = "https://graph.facebook.com/" + version
export const googleToken = "https://oauth2.googleapis.com/token"
export const googleClient = () => ({
  client_id: process.env.GOOGLE_CLIENT_ID!,
  client_secret: process.env.GOOGLE_CLIENT_SECRET!,
})
export const bearer = (token: string) => ({ Authorization: "Bearer " + token })
export class ProviderError extends UserError {
  constructor(public status: number) {
    super(
      status === 401 || status === 403
        ? "Check the connection and app permissions."
        : status === 429
          ? "Rate limited. Try later."
          : "Provider returned HTTP " + status + ". Check settings and media.",
    )
  }
}
export async function send(url: string, opts: RequestInit = {}) {
  const res = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(90000),
    ...opts,
  })
  if (!res.ok) throw new ProviderError(res.status)
  return res
}
export async function json(url: string, opts: RequestInit = {}) {
  const data = await (await send(url, opts)).json()
  if (!data || data.error || data.success === false) throw new ProviderError(400)
  return data
}
export function form(url: string, fields: Record<string, string>, token?: string) {
  return json(url, {
    method: "POST",
    body: new URLSearchParams(fields),
    headers: token ? bearer(token) : {},
  })
}
