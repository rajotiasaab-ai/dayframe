import {
  type YouTubeConnection,
  type MetaPage,
  googleAccessToken,
  graphBase,
  jsonResponse,
  readMeta,
  readYouTube,
  selectedPage,
  setup,
} from "../_lib/session"

type Outcome = { status: "Processing" | "Published" | "Failed" | "Check account"; remote?: string; link?: string; message?: string }

const out = (outcome: Outcome, status = 200) => jsonResponse(outcome, { status })

class Failure extends Error {}

async function graphJson(res: Response): Promise<Record<string, any>> {
  const data = (await res.json().catch(() => ({}))) as Record<string, any>
  if (!res.ok || data.error) {
    throw new Failure(
      res.status === 401 || res.status === 403 || data.error?.code === 190
        ? "Check the connection and app permissions. Reconnect the account."
        : "Provider returned an error. Check the media and account settings.",
    )
  }
  return data
}

async function metaForm(url: string, fields: Record<string, string>, token: string) {
  return graphJson(
    await fetch(url, {
      method: "POST",
      body: new URLSearchParams(fields),
      headers: { Authorization: "Bearer " + token },
    }),
  )
}

export async function youtube(
  request: Request,
  env: Env,
  query: URLSearchParams,
  size: number,
  connection: YouTubeConnection | undefined,
): Promise<Outcome> {
  if (!connection || connection.id !== query.get("account")) {
    throw new Failure("Account changed or disconnected. Reconnect the original account.")
  }
  const token = await googleAccessToken(env, connection.refresh)
  const start = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?part=snippet,status&uploadType=resumable",
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        "X-Upload-Content-Length": String(size),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify({
        snippet: {
          title: (query.get("title") || "Untitled").slice(0, 100),
          description: query.get("caption") || "",
          categoryId: "22",
        },
        status: {
          privacyStatus: "public",
          selfDeclaredMadeForKids: query.get("kids") === "1",
          containsSyntheticMedia: query.get("synthetic") === "1",
        },
      }),
    },
  )
  const location = start.headers.get("location")
  if (!start.ok || !location || !/^https:\/\/(?:[a-z0-9-]+\.)*googleapis\.com\//i.test(location)) {
    throw new Failure("YouTube did not open an upload session. Check the channel and permissions.")
  }
  const upload = await fetch(location, {
    method: "PUT",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "video/mp4",
      "Content-Length": String(size),
    },
    body: request.body,
    // @ts-expect-error duplex is required for streaming request bodies
    duplex: "half",
  })
  const data = (await upload.json().catch(() => ({}))) as { id?: string }
  if (!upload.ok || !data.id) {
    return {
      status: "Check account",
      message: "No confirmation from YouTube. Check the channel before posting again.",
    }
  }
  return { status: "Processing", remote: data.id, link: "https://youtu.be/" + data.id }
}

export async function meta(
  request: Request,
  env: Env,
  page: MetaPage | undefined,
  query: URLSearchParams,
  size: number,
  channel: "Facebook" | "Instagram" = "Facebook",
): Promise<Outcome> {
  const target = channel === "Facebook" ? page?.id : page?.ig?.id
  if (!page || !target || target !== query.get("account")) {
    throw new Failure("Account changed or disconnected. Reconnect the original account.")
  }
  const graph = graphBase(env)
  const base = graph + "/" + target
  const caption = query.get("caption") || ""
  const photo = query.get("photo") === "1"

  if (photo) {
    if (channel === "Instagram") {
      throw new Failure("Instagram photos need a public image address. Use a video or the full server.")
    }
    const body = new FormData()
    body.append("source", new Blob([await request.arrayBuffer()], { type: "image/jpeg" }), "photo.jpg")
    body.append("message", caption)
    const posted = await graphJson(
      await fetch(base + "/photos", { method: "POST", body, headers: { Authorization: "Bearer " + page.token } }),
    )
    return {
      status: "Published",
      remote: String(posted.id),
      link: "https://www.facebook.com/" + (posted.post_id || posted.id),
    }
  }

  const session =
    channel === "Instagram"
      ? await metaForm(base + "/media", { caption, upload_type: "resumable", media_type: "REELS" }, page.token)
      : await metaForm(base + "/video_reels", { upload_phase: "start" }, page.token)
  const id = String(channel === "Instagram" ? session.id : session.video_id)
  const uri = String(channel === "Instagram" ? session.uri : session.upload_url)
  if (!id || !uri.startsWith("https://rupload.facebook.com/")) {
    throw new Failure("The platform did not create an upload session.")
  }
  const upload = await fetch(uri, {
    method: "POST",
    headers: {
      Authorization: "OAuth " + page.token,
      file_size: String(size),
      offset: "0",
      "Content-Type": "application/octet-stream",
      "Content-Length": String(size),
    },
    body: request.body,
    // @ts-expect-error duplex is required for streaming request bodies
    duplex: "half",
  })
  await graphJson(upload)

  if (channel === "Facebook") {
    await metaForm(
      base + "/video_reels",
      {
        upload_phase: "finish",
        video_id: id,
        description: caption,
        title: (query.get("title") || "").slice(0, 100),
        video_state: "PUBLISHED",
      },
      page.token,
    )
  }
  // Instagram: the client polls /api/inspect, which publishes once processing is FINISHED.
  return { status: "Processing", remote: id }
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const config = setup(env)
  if (!config.key) return out({ status: "Failed", message: "Set DAYFRAME_KEY in Cloudflare Pages Settings." }, 400)
  const url = new URL(request.url)
  const query = url.searchParams
  const channel = query.get("channel")
  const size = Number(request.headers.get("content-length"))
  if (!["YouTube", "Facebook", "Instagram"].includes(channel || "") || !(size > 0)) {
    return out({ status: "Failed", message: "Invalid publish request." }, 400)
  }
  if (size > 90 * 1024 * 1024) {
    return out({ status: "Failed", message: "Files over 90 MB cannot be sent through Pages." }, 413)
  }
  if (request.headers.get("origin") && request.headers.get("origin") !== url.origin) {
    return new Response("Wrong origin.", { status: 403 })
  }
  try {
    const outcome =
      channel === "YouTube"
        ? await youtube(request, env, query, size, await readYouTube(request, env))
        : await meta(request, env, selectedPage(await readMeta(request, env)), query, size, channel as "Facebook" | "Instagram")
    return out(outcome)
  } catch (e) {
    return out({ status: "Failed", message: e instanceof Failure ? e.message : "Upload interrupted. Check the connection." })
  }
}

// Status check. For Instagram this also performs the final publish once the container is FINISHED.
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const query = new URL(request.url).searchParams
  const channel = query.get("channel")
  const remote = query.get("remote") || ""
  if (!remote) return out({ status: "Failed", message: "Nothing to check." }, 400)
  try {
    if (channel === "YouTube") {
      const connection = await readYouTube(request, env)
      if (!connection) throw new Failure("Reconnect YouTube.")
      const token = await googleAccessToken(env, connection.refresh)
      const res = await fetch(
        "https://www.googleapis.com/youtube/v3/videos?part=status,statistics&id=" + encodeURIComponent(remote),
        { headers: { Authorization: "Bearer " + token } },
      )
      const video = ((await res.json().catch(() => ({}))) as any).items?.[0]
      if (!video) return out({ status: "Check account", remote, message: "Video not found. Check YouTube Studio." })
      const state = video.status?.uploadStatus
      if (["failed", "rejected", "deleted"].includes(state)) {
        return out({ status: "Check account", remote, message: "YouTube reported " + state })
      }
      if (state === "processed" && video.status?.privacyStatus === "public") {
        return out({ status: "Published", remote, link: "https://youtu.be/" + remote })
      }
      return out({ status: "Processing", remote, link: "https://youtu.be/" + remote })
    }
    const page = selectedPage(await readMeta(request, env))
    if (!page) throw new Failure("Reconnect Facebook.")
    const graph = graphBase(env)
    const headers = { Authorization: "Bearer " + page.token }
    if (channel === "Instagram") {
      const check = await graphJson(await fetch(graph + "/" + remote + "?fields=status_code", { headers }))
      if (check.status_code === "FINISHED") {
        const igId = page.ig?.id
        if (!igId) throw new Failure("Reconnect Instagram.")
        const published = await metaForm(graph + "/" + igId + "/media_publish", { creation_id: remote }, page.token)
        const item = await graphJson(
          await fetch(graph + "/" + published.id + "?fields=permalink", { headers }),
        ).catch(() => ({}) as Record<string, any>)
        return out({ status: "Published", remote: String(published.id), link: item.permalink })
      }
      if (["ERROR", "EXPIRED"].includes(check.status_code)) {
        return out({ status: "Failed", remote, message: "Instagram could not process this file." })
      }
      return out({ status: "Processing", remote })
    }
    const item = await graphJson(
      await fetch(graph + "/" + remote + "?fields=status,permalink_url", { headers }),
    )
    const phase = item.status?.publishing_phase
    if (phase?.status === "complete" || phase?.publish_status === "published") {
      return out({
        status: "Published",
        remote,
        link: item.permalink_url
          ? new URL(item.permalink_url, "https://www.facebook.com").href
          : "https://www.facebook.com/reel/" + remote,
      })
    }
    if (item.status?.video_status === "error") {
      return out({ status: "Check account", remote, message: "Facebook reported a processing error." })
    }
    return out({ status: "Processing", remote })
  } catch (e) {
    return out({ status: "Failed", remote, message: e instanceof Failure ? e.message : "Could not check status." })
  }
}
