import {
  cookie,
  envString,
  graphBase,
  META_VERSION,
  MetaPage,
  seal,
  setup,
  SIXTY_DAYS,
  readCookie,
} from "../../_lib/session"

const encoder = new TextEncoder()

function base64Url(bytes: Uint8Array): string {
  let binary = ""
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function random(bytes: number): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(bytes)))
}

async function sha256Url(value: string): Promise<string> {
  return base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))))
}

function done(origin: string, result: string, headers: string[]): Response {
  const response = new Response(null, { status: 302 })
  response.headers.set("Location", origin + "/?connection=" + result)
  response.headers.set("Cache-Control", "no-store")
  for (const h of headers) response.headers.append("Set-Cookie", h)
  return response
}

async function formPost(url: string, fields: Record<string, string>) {
  const res = await fetch(url, { method: "POST", body: new URLSearchParams(fields) })
  const data = (await res.json().catch(() => ({}))) as Record<string, any>
  if (!res.ok || data.error) throw new Error("Provider rejected the request.")
  return data
}

async function getJson(url: string, token: string) {
  const res = await fetch(url, { headers: { Authorization: "Bearer " + token } })
  const data = (await res.json().catch(() => ({}))) as Record<string, any>
  if (!res.ok || data.error) throw new Error("Provider rejected the request.")
  return data
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const provider = String(params.provider)
  const config = setup(env)
  if ((provider !== "google" && provider !== "meta") || !config[provider]) {
    return new Response("Add the app credentials in Cloudflare Pages Settings first.", { status: 400 })
  }
  if (!config.key) {
    return new Response("Set DAYFRAME_KEY (32+ characters) in Cloudflare Pages Settings.", { status: 400 })
  }
  const url = new URL(request.url)
  const origin = url.origin
  const google = provider === "google"
  const redirect_uri = origin + "/api/connect/" + provider
  const client_id = envString(env, google ? "GOOGLE_CLIENT_ID" : "META_APP_ID")!
  const stateCookie = "dayframe_oauth_" + provider
  const search = url.searchParams
  const driveScope = "https://www.googleapis.com/auth/drive.readonly"

  if (!search.has("code") && !search.has("error") && !search.has("state")) {
    const state = random(32)
    const verifier = random(40)
    const auth = new URL(
      google
        ? "https://accounts.google.com/o/oauth2/v2/auth"
        : "https://www.facebook.com/" + META_VERSION(env) + "/dialog/oauth",
    )
    const query: Record<string, string> = {
      client_id,
      redirect_uri,
      response_type: "code",
      state,
    }
    if (google) {
      query.scope =
        "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly"
      if (search.get("drive") === "1") query.scope = driveScope
      query.code_challenge_method = "S256"
      query.code_challenge = await sha256Url(verifier)
      query.access_type = "offline"
      query.prompt = "consent"
    } else {
      // Facebook Login for Business ignores `scope`; permissions come from a saved configuration.
      const configId = envString(env, "META_CONFIG_ID")
      if (configId) {
        query.config_id = configId
        query.override_default_response_type = "true"
      } else {
        query.scope =
          "pages_show_list,pages_read_engagement,pages_manage_posts"
      }
    }
    auth.search = new URLSearchParams(query).toString()
    const response = new Response(null, { status: 302 })
    response.headers.set("Location", auth.toString())
    response.headers.set("Cache-Control", "no-store")
    const flow = query.scope === driveScope ? ".drive" : ""
    response.headers.append("Set-Cookie", cookie(stateCookie, state + "." + verifier + flow, 600, "/api/connect"))
    return response
  }

  const clear = cookie(stateCookie, "", 0, "/api/connect")
  const [expected, verifier, flow] = (readCookie(request, stateCookie) || "").split(".")
  const code = search.get("code")
  try {
    if (!expected || expected !== search.get("state") || !code) throw new Error("Authorization expired.")
    if (google) {
      const data = await formPost("https://oauth2.googleapis.com/token", {
        client_id,
        client_secret: envString(env, "GOOGLE_CLIENT_SECRET")!,
        redirect_uri,
        code,
        grant_type: "authorization_code",
        code_verifier: verifier,
      })
      if (!data.refresh_token) throw new Error("Allow offline access.")
      if (flow === "drive") {
        if (!data.scope?.split(" ").includes(driveScope)) throw new Error("Drive permission required.")
        const sealed = await seal(env, { driveRefresh: data.refresh_token })
        return done(origin, "drive", [cookie("dayframe_drive", sealed, SIXTY_DAYS), clear])
      }
      const channels = await getJson(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
        data.access_token,
      )
      const channel = channels.items?.[0]
      if (!channel?.id) throw new Error("Choose a YouTube channel.")
      const sealed = await seal(env, {
        id: channel.id,
        name: channel.snippet?.title ?? "YouTube channel",
        refresh: data.refresh_token,
      })
      return done(origin, "youtube", [cookie("dayframe_yt", sealed, SIXTY_DAYS), clear])
    }

    const credentials = { client_id, client_secret: envString(env, "META_APP_SECRET")! }
    const graph = graphBase(env)
    const grant = await formPost(graph + "/oauth/access_token", { ...credentials, code, redirect_uri })
    const longLived = await formPost(graph + "/oauth/access_token", {
      ...credentials,
      grant_type: "fb_exchange_token",
      fb_exchange_token: grant.access_token,
    })
    const accounts = await getJson(
      graph + "/me/accounts?limit=25&fields=id,name,access_token",
      longLived.access_token,
    )
    if (!accounts.data?.length) throw new Error("No eligible Pages.")
    const pages: MetaPage[] = accounts.data.slice(0, 5).map((p: any) => ({
      id: String(p.id),
      name: String(p.name).slice(0, 80),
      token: String(p.access_token),
    }))
    const sealed = await seal(env, {
      pages,
      selected: pages.length === 1 ? pages[0].id : undefined,
    })
    return done(origin, pages.length === 1 ? "connected" : "select", [
      cookie("dayframe_meta", sealed, SIXTY_DAYS),
      clear,
    ])
  } catch {
    return done(origin, flow === "drive" ? "drive_failed" : "failed", [clear])
  }
}
