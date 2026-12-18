import { NextRequest, NextResponse } from "next/server"
import { timingSafeEqual, createHash } from "node:crypto"

const fingerprint = (s: string) => createHash("sha256").update(s).digest()
export function proxy(req: NextRequest) {
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.get("host") ?? "")
  const origin = process.env.DAYFRAME_URL?.replace(/\/$/, "")
  const auth = process.env.DAYFRAME_PASSWORD
  if (
    !local &&
    (!origin?.startsWith("https://") || !auth || new URL(origin).host !== req.headers.get("host"))
  )
    return new Response("Configure a secure owner URL and password.", { status: 403 })
  const source = req.headers.get("origin")
  const own = local ? "http://" + req.headers.get("host") : origin
  if (req.method !== "GET" && req.method !== "HEAD" && source && source !== own)
    return new Response("Wrong origin", { status: 403 })
  const signedImage = req.method === "GET" && req.nextUrl.pathname === "/api/image"
  if (
    auth &&
    !signedImage &&
    !timingSafeEqual(
      fingerprint(req.headers.get("authorization") || ""),
      fingerprint("Basic " + Buffer.from("owner:" + auth).toString("base64")),
    )
  ) {
    return new Response("Sign in to Dayframe", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="Dayframe", charset="UTF-8"' },
    })
  }
  const response = NextResponse.next()
  response.headers.set("X-Frame-Options", "DENY")
  response.headers.set("Referrer-Policy", "no-referrer")
  response.headers.set("X-Content-Type-Options", "nosniff")
  return response
}
