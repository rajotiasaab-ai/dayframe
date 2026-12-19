import { pauseDrive } from "../_lib/drive"
import {
  cookie,
  jsonResponse,
  readMeta,
  readYouTube,
  seal,
  selectedPage,
  setup,
  SIXTY_DAYS,
} from "../_lib/session"

type Account = { id: string; name: string }

async function summary(request: Request, env: Env) {
  const config = setup(env)
  const [youtube, meta] = await Promise.all([
    config.key ? readYouTube(request, env) : undefined,
    config.key ? readMeta(request, env) : undefined,
  ])
  const page = selectedPage(meta)
  const accounts: Record<string, Account> = {}
  if (youtube) accounts.YouTube = { id: youtube.id, name: youtube.name }
  if (page) {
    accounts.Facebook = { id: page.id, name: page.name }
    if (page.ig) {
      accounts.Instagram = {
        id: page.ig.id,
        name: page.ig.username ? "@" + page.ig.username : "Instagram (" + page.name + ")",
      }
    }
  }
  const pages: Account[] =
    meta && !page ? meta.pages.map((p) => ({ id: p.id, name: p.name })) : []
  return { setup: { google: config.google && config.key, meta: config.meta && config.key }, accounts, pages }
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) =>
  jsonResponse(await summary(request, env))

// Select which Facebook Page (and its Instagram account) to use.
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const body = (await request.json().catch(() => null)) as { action?: string; id?: string } | null
  const meta = await readMeta(request, env)
  if (body?.action !== "page" || !meta || !meta.pages.some((p) => p.id === body.id)) {
    return new Response("Choose one of the connected Pages.", { status: 400 })
  }
  const sealed = await seal(env, { ...meta, selected: body.id })
  // Summarize with the new selection so the caller sees it immediately.
  const fresh = new Request(request.url, {
    headers: { cookie: "dayframe_meta=" + sealed + "; " + (request.headers.get("cookie") || "") },
  })
  const result = jsonResponse(await summary(fresh, env))
  result.headers.append("Set-Cookie", cookie("dayframe_meta", sealed, SIXTY_DAYS))
  return result
}

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  if (request.headers.get("origin") !== new URL(request.url).origin) return new Response(null, { status: 403 })
  await pauseDrive(env)
  const channel = new URL(request.url).searchParams.get("channel")
  const clearCookie = channel === "YouTube" ? "dayframe_yt" : "dayframe_meta"
  const cleared = new Request(request.url, {
    headers: {
      cookie: (request.headers.get("cookie") || "")
        .split(";")
        .filter((c) => !c.trim().startsWith(clearCookie + "="))
        .join(";"),
    },
  })
  const response = jsonResponse(await summary(cleared, env))
  response.headers.append("Set-Cookie", cookie(clearCookie, "", 0))
  return response
}
