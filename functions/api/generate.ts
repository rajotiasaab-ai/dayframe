import {
  aiGenerateRequestSchema,
  buildOpenAiRequestBody,
  parseOpenAiScriptResponse,
} from "../../lib/ai-script"

function getEnvString(env: Env, key: string): string | undefined {
  const value = (env as unknown as Record<string, unknown>)[key]
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function isLocalHost(host: string): boolean {
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
}

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  return Response.json(
    {
      ai: Boolean(getEnvString(env, "OPENAI_API_KEY")),
      protected: Boolean(getEnvString(env, "DAYFRAME_PASSWORD")),
    },
    { headers: { "Cache-Control": "no-store" } },
  )
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url)
  const host = request.headers.get("host") ?? url.host
  const originHeader = request.headers.get("origin")
  if (originHeader && originHeader !== url.origin) {
    return new Response("Wrong origin.", { status: 403 })
  }

  const apiKey = getEnvString(env, "OPENAI_API_KEY")
  if (!apiKey) {
    return new Response("Set OPENAI_API_KEY in Cloudflare Pages Settings to enable AI writing.", {
      status: 400,
    })
  }

  if (!isLocalHost(host) && !getEnvString(env, "DAYFRAME_PASSWORD")) {
    return new Response(
      "Set DAYFRAME_PASSWORD in Cloudflare Pages Settings to protect your OpenAI API key.",
      { status: 403 },
    )
  }

  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return new Response("Expected JSON.", { status: 415 })
  }

  const parsed = aiGenerateRequestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return new Response("Enter a topic prompt up to 350 characters.", { status: 400 })
  }

  const model = getEnvString(env, "OPENAI_TEXT_MODEL") || "gpt-5-mini"
  try {
    const res = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildOpenAiRequestBody(parsed.data.prompt, parsed.data.edition, model)),
      signal: AbortSignal.timeout(45000),
    })
    if (!res.ok) {
      const msg =
        res.status === 401 || res.status === 403
          ? "Check your OPENAI_API_KEY in Cloudflare Pages Settings."
          : res.status === 429
            ? "OpenAI rate limit or quota reached. Try again later."
            : "OpenAI returned HTTP " + res.status + "."
      return new Response(msg, { status: 502 })
    }
    const script = parseOpenAiScriptResponse(await res.json())
    return Response.json(script, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "openai script generation failed",
        error: error instanceof Error ? error.message : String(error),
      }),
    )
    return new Response("Could not generate script from OpenAI.", { status: 502 })
  }
}
