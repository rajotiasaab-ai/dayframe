import { openAsBlob } from "node:fs"
import { setTimeout as sleep } from "node:timers/promises"
import { Channel, Job, Result } from "../lib/workflow"
import { bearer, form, googleClient, googleToken, graph, json, ProviderError, send } from "./network"
import { check, Connection, decrypt, file, get, origin, photoSignature, UserError } from "./store"

async function credentials(j: Job, c: Channel) {
  const account = get<Connection>("connection", c)
  check(
    j.live && account && j.accounts[c] === account.id,
    "Account changed or disconnected. Reconnect the original account.",
  )
  const secret = decrypt(account.token)
  if (c !== "YouTube") return secret
  const data = await form(googleToken, {
    ...googleClient(),
    grant_type: "refresh_token",
    refresh_token: secret,
  })
  check(data.access_token, "Reconnect YouTube.")
  return data.access_token as string
}

async function youtube(j: Job, blob: Blob, token: string, caption: string, commit: () => void) {
  const start = await send(
    "https://www.googleapis.com/upload/youtube/v3/videos?part=snippet,status&uploadType=resumable",
    {
      method: "POST",
      headers: {
        ...bearer(token),
        "Content-Type": "application/json",
        "X-Upload-Content-Length": String(blob.size),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify({
        snippet: { title: j.title, description: caption, categoryId: "22" },
        status: {
          privacyStatus: "public",
          selfDeclaredMadeForKids: j.audience === "kids",
          containsSyntheticMedia: !!j.synthetic,
        },
      }),
    },
  )
  const location = start.headers.get("location")
  check(
    location && /^https:\/\/(?:[a-z0-9-]+\.)*googleapis\.com\//i.test(location),
    "No upload session.",
  )
  let offset = 0,
    interruptions = 0,
    probe = false
  while (offset < blob.size) {
    const end = Math.min(offset + 8 * 1024 * 1024, blob.size)
    if (end === blob.size && !probe) commit()
    const range = probe ? "bytes */" + blob.size : "bytes " + offset + "-" + (end - 1) + "/" + blob.size
    const res: Response | null = await fetch(location, {
      method: "PUT",
      redirect: "manual",
      headers: { ...bearer(token), "Content-Type": "video/mp4", "Content-Range": range },
      body: probe ? new Uint8Array() : blob.slice(offset, end),
      signal: AbortSignal.timeout(150000),
    }).catch(() => null)
    if (!res || res.status >= 500) {
      if (++interruptions > 4) throw Error("Upload interrupted")
      await sleep(1000 * interruptions)
      probe = true
      continue
    }
    if (res.status === 308) {
      const confirmed = res.headers.get("range")
      const next = confirmed ? Number(confirmed.split("-")[1]) + 1 : 0
      if (!probe && next <= offset && ++interruptions > 4) throw Error("No progress")
      offset = next
      probe = false
      continue
    }
    if (!res.ok) throw new ProviderError(res.status)
    const data = await res.json()
    check(data.id, "Check the channel for the upload.")
    return { status: "Processing", remote: data.id } as Result
  }
  throw Error("Unknown upload result")
}

async function meta(
  j: Job,
  c: "Facebook" | "Instagram",
  blob: Blob,
  token: string,
  caption: string,
  commit: () => void,
): Promise<Result> {
  const base = graph + "/" + j.accounts[c]
  const instagram = c === "Instagram"
  if (j.photo && !instagram) {
    const body = new FormData()
    body.append("source", blob, "photo.jpg")
    body.append("message", caption)
    commit()
    const posted = await json(base + "/photos", { headers: bearer(token), method: "POST", body })
    check(posted.id, "Check the Page for the photo.")
    return {
      status: "Published",
      remote: posted.id,
      link: "https://www.facebook.com/" + (posted.post_id || posted.id),
    }
  }
  const fields: Record<string, string> = { caption }
  if (j.photo) {
    const expires = String(Date.now() + 3600000)
    fields.image_url =
      origin +
      "/api/image?id=" +
      j.asset +
      "&expires=" +
      expires +
      "&sig=" +
      photoSignature(j.asset!, expires)
  } else {
    fields.upload_type = "resumable"
    fields.media_type = "REELS"
  }
  const session = instagram
    ? await form(base + "/media", fields, token)
    : await form(base + "/video_reels", { upload_phase: "start" }, token)
  const id = instagram ? session.id : session.video_id
  check(id, "The platform did not create a media container.")
  if (!j.photo) {
    const uri = instagram ? session.uri : session.upload_url
    check(
      typeof uri === "string" && uri.startsWith("https://rupload.facebook.com/"),
      "Missing Meta upload URL.",
    )
    await json(uri, {
      method: "POST",
      headers: {
        Authorization: "OAuth " + token,
        file_size: String(blob.size),
        offset: "0",
        "Content-Type": "application/octet-stream",
      },
      body: blob,
      signal: AbortSignal.timeout(600000),
    })
  }
  if (!instagram) {
    commit()
    await form(
      base + "/video_reels",
      {
        upload_phase: "finish",
        video_id: id,
        description: caption,
        title: j.title,
        video_state: "PUBLISHED",
      },
      token,
    )
    return { status: "Processing", remote: id }
  }
  for (let n = 0; n < 36; n++) {
    const { status_code } = await json(graph + "/" + id + "?fields=status_code", {
      headers: bearer(token),
    })
    if (status_code === "FINISHED") {
      commit()
      const published = await form(base + "/media_publish", { creation_id: id }, token)
      check(published.id, "Check Instagram for the post.")
      return { status: "Published", remote: published.id }
    }
    check(!["ERROR", "EXPIRED"].includes(status_code), "Instagram could not process this file.")
    await sleep(5000)
  }
  throw new UserError("Instagram did not finish processing. Check the media format.")
}

export async function publish(j: Job, c: Channel): Promise<Result> {
  let committing = false
  const commit = () => {
    committing = true
  }
  try {
    const token = await credentials(j, c)
    const blob = await openAsBlob(file(j.asset ?? j.id), { type: j.photo ? "image/jpeg" : "video/mp4" })
    const caption = j.overrides?.[c]?.trim() || j.caption
    return c === "YouTube"
      ? await youtube(j, blob, token, caption, commit)
      : await meta(j, c, blob, token, caption, commit)
  } catch (e) {
    const uncertain = committing && (!(e instanceof ProviderError) || e.status >= 500)
    return {
      status: uncertain ? "Check account" : "Failed",
      message: uncertain
        ? "No confirmation. Check the platform before posting again."
        : e instanceof UserError
          ? e.message
          : "Upload interrupted. Check the connection.",
    }
  }
}

export async function inspect(j: Job, c: Channel): Promise<Result> {
  const r = j.results[c]!
  if (!r.remote) return r
  const headers = bearer(await credentials(j, c))
  if (c === "YouTube") {
    const v = (
      await json("https://www.googleapis.com/youtube/v3/videos?part=status,statistics&id=" + r.remote, {
        headers,
      })
    ).items?.[0]
    check(v, "Video not found. Check YouTube Studio.")
    if (["failed", "rejected", "deleted"].includes(v.status.uploadStatus))
      return { ...r, status: "Check account", message: "YouTube reported " + v.status.uploadStatus }
    if (v.status.uploadStatus === "processed" && v.status.privacyStatus === "public")
      return {
        ...r,
        status: "Published",
        link: "https://youtu.be/" + r.remote,
        likes: Number(v.statistics?.likeCount || 0),
        views: Number(v.statistics?.viewCount || 0),
      }
  } else if (c === "Instagram") {
    const item = await json(graph + "/" + r.remote + "?fields=permalink,like_count", { headers })
    return { ...r, link: item.permalink, likes: item.like_count }
  } else if (r.status === "Processing") {
    const item = await json(graph + "/" + r.remote + "?fields=status,permalink_url", { headers })
    const state = item.status?.publishing_phase
    if (state?.status === "complete" || state?.publish_status === "published")
      return {
        ...r,
        status: "Published",
        link: item.permalink_url
          ? new URL(item.permalink_url, "https://www.facebook.com").href
          : "https://www.facebook.com/reel/" + r.remote,
      }
    if (item.status?.video_status === "error")
      return { ...r, status: "Check account", message: "Facebook reported a processing error." }
  } else {
    const item = await json(graph + "/" + r.remote + "?fields=likes.limit(0).summary(true)", { headers })
    return { ...r, likes: item.likes?.summary?.total_count }
  }
  return r
}
