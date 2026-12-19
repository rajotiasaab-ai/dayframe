import { NextRequest, NextResponse } from "next/server"
import { randomBytes, createHash } from "node:crypto"
import { encrypt, put, database, transaction, setup, origin, check } from "../../../../server/store"
import {
  version,
  graph,
  form,
  json,
  bearer,
  googleClient,
  googleToken,
} from "../../../../server/network"

export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params
  if ((provider !== "google" && provider !== "meta") || !setup()[provider])
    return new Response("Complete account setup in Dayframe.", { status: 400 })
  const google = provider === "google",
    cookie = "dayframe_" + provider
  const search = request.nextUrl.searchParams
  const redirect_uri = origin + "/api/connect/" + provider
  const client_id = google ? process.env.GOOGLE_CLIENT_ID! : process.env.META_APP_ID!
  if (!search.has("code") && !search.has("error") && !search.has("state")) {
    const state = randomBytes(32).toString("hex"),
      verifier = randomBytes(40).toString("base64url")
    const auth = new URL(
      google
        ? "https://accounts.google.com/o/oauth2/v2/auth"
        : "https://www.facebook.com/" + version + "/dialog/oauth",
    )
    auth.search = new URLSearchParams({
      client_id,
      redirect_uri,
      response_type: "code",
      state,
      ...(google
        ? {
            scope:
              "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly",
            code_challenge_method: "S256",
            code_challenge: createHash("sha256").update(verifier).digest("base64url"),
            access_type: "offline",
            prompt: "consent",
          }
        : process.env.META_CONFIG_ID
          ? { config_id: process.env.META_CONFIG_ID, override_default_response_type: "true" }
          : {
              scope:
                "pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish",
            }),
    }).toString()
    const res = NextResponse.redirect(auth)
    res.cookies.set(cookie, state + "." + verifier, {
      httpOnly: true,
      sameSite: "lax",
      secure: origin.startsWith("https:"),
      maxAge: 600,
      path: "/api/connect",
    })
    return res
  }
  const [expected, verifier] = request.cookies.get(cookie)?.value.split(".") || []
  const code = search.get("code")
  let result = "failed"
  try {
    check(expected && expected === search.get("state") && code, "Authorization expired.")
    if (google) {
      const data = await form(googleToken, {
        ...googleClient(),
        redirect_uri,
        code,
        grant_type: "authorization_code",
        code_verifier: verifier,
      })
      check(data.refresh_token, "Allow offline access.")
      const channel = (
        await json("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
          headers: bearer(data.access_token),
        })
      ).items?.[0]
      check(channel?.id, "Choose a YouTube channel.")
      put(
        "connection",
        { id: channel.id, name: channel.snippet.title, token: encrypt(data.refresh_token) },
        "YouTube",
      )
      result = "youtube"
    } else {
      const credentials = { client_id, client_secret: process.env.META_APP_SECRET! }
      const grant = await form(graph + "/oauth/access_token", { ...credentials, code, redirect_uri })
      const token = await form(graph + "/oauth/access_token", {
        ...credentials,
        grant_type: "fb_exchange_token",
        fb_exchange_token: grant.access_token,
      })
      const pages = await json(
        graph +
          "/me/accounts?limit=100&fields=id,name,access_token,instagram_business_account{id,username}",
        { headers: bearer(token.access_token) },
      )
      check(pages.data?.length, "No eligible Pages.")
      transaction(() => {
        database().prepare("DELETE FROM records WHERE bucket='page'").run()
        for (const p of pages.data)
          put(
            "page",
            {
              id: p.id,
              name: p.name,
              token: encrypt(p.access_token),
              instagram: p.instagram_business_account,
            },
            p.id,
          )
      })
      result = "select"
    }
  } catch {
    result = "failed"
  }
  const response = NextResponse.redirect(origin + "/?connection=" + result)
  response.cookies.set(cookie, "", { maxAge: 0, path: "/api/connect" })
  return response
}
