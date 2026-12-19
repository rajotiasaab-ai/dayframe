import { driveTick } from "./_lib/drive-clock"

async function sha256(value: string): Promise<ArrayBuffer> {
  return await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
}

async function safeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256(a), sha256(b)])
  return crypto.subtle.timingSafeEqual(ha, hb)
}

function getEnvString(env: Env, key: string): string | undefined {
  const value = (env as unknown as Record<string, unknown>)[key]
  return typeof value === "string" && value.length > 0 ? value : undefined
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context
  if (new URL(request.url).pathname === "/api/drive-clock") {
    return driveTick(request, env)
  }
  const auth = getEnvString(env, "DAYFRAME_PASSWORD")

  if (auth) {
    const expected = "Basic " + btoa("owner:" + auth)
    const provided = request.headers.get("authorization") || ""
    if (!(await safeEqual(provided, expected))) {
      return new Response("Sign in to Dayframe", {
        status: 401,
        headers: { "WWW-Authenticate": 'Basic realm="Dayframe", charset="UTF-8"' },
      })
    }
  }

  const response = await context.next()
  const headers = new Headers(response.headers)
  headers.set("X-Frame-Options", "DENY")
  headers.set("Referrer-Policy", "no-referrer")
  headers.set("X-Content-Type-Options", "nosniff")
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
