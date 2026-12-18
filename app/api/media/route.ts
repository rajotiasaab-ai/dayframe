import { z } from "zod"
import {
  statSync,
  appendFileSync,
  existsSync,
  renameSync,
  createReadStream,
  rmSync,
  writeFileSync,
} from "node:fs"
import { execFileSync } from "node:child_process"
import { Readable } from "node:stream"
import { file, check, get, put, remove, save, transaction, UserError } from "../../../server/store"
import { inspectMp4Buffer } from "../../../lib/media-inspect"
import { assetSchema, Asset, Job } from "../../../lib/workflow"

export function GET(request: Request) {
  const query = new URL(request.url).searchParams
  const id = query.get("id")
  if (!id || !z.uuid().safeParse(id).success) return new Response(null, { status: 400 })
  const job = get<Job>("job", id)
  const asset = get<Asset>("asset", job?.asset ?? id)
  const path = file(job?.asset ?? id)
  if ((!asset && !job?.ready) || !existsSync(path)) return new Response(null, { status: 404 })
  const photo = asset?.type === "photo"
  const size = statSync(path).size
  const range = request.headers.get("range")?.match(/^bytes=(\d+)-(\d*)$/)
  const start = Number(range?.[1] ?? 0),
    end = range?.[2] ? Math.min(size - 1, Number(range[2])) : size - 1
  if (start > end) return new Response(null, { status: 416 })
  const headers = new Headers({
    "Content-Type": photo ? "image/jpeg" : "video/mp4",
    "Accept-Ranges": "bytes",
    "Content-Length": String(end - start + 1),
    "Cache-Control": "private, no-store",
  })
  if (range) headers.set("Content-Range", "bytes " + start + "-" + end + "/" + size)
  if (query.has("download"))
    headers.set(
      "Content-Disposition",
      'attachment; filename="dayframe-' + id.slice(0, 8) + (photo ? '.jpg"' : '.mp4"'),
    )
  return new Response(Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream, {
    headers,
    status: range ? 206 : 200,
  })
}
export async function POST(request: Request) {
  try {
    const url = new URL(request.url)
    const jobId = url.searchParams.get("jobId")
    if (jobId) {
      check(z.uuid().safeParse(jobId).success, "Invalid job ID.")
      const ctype = request.headers.get("content-type") || ""
      check(ctype === "application/octet-stream" || ctype === "video/mp4", "Expected MP4 bytes.")
      const job = get<Job>("job", jobId)
      check(job && job.state === "Preparing" && !job.asset && job.video, "Job is not waiting for a render.")
      const bytes = Buffer.from(await request.arrayBuffer())
      check(bytes.length > 0 && bytes.length <= 95 * 1024 * 1024, "Invalid rendered video size.")
      await inspectMp4Buffer(bytes)
      writeFileSync(file(job.id), bytes)
      transaction(() => {
        const current = get<Job>("job", job.id)
        if (!current || current.state !== "Preparing") return
        current.ready = true
        current.error = undefined
        current.state = current.review ? "Review" : "Scheduled"
        save(current)
      })
      return Response.json({ ok: true, id: job.id })
    }
    check(request.headers.get("content-type") === "application/octet-stream", "Select a file.")
    const params = Object.fromEntries(url.searchParams)
    const asset = assetSchema.parse({ ...params, size: Number(params.size) })
    const target = file(asset.id),
      part = target + ".part"
    const registered = get<Asset>("part", asset.id)
    check(
      !existsSync(target) &&
        (!registered ||
          (registered.size === asset.size &&
            registered.type === asset.type &&
            registered.name === asset.name)),
      "Upload ID already used.",
    )
    const bytes = Buffer.from(await request.arrayBuffer())
    const offset = existsSync(part) ? statSync(part).size : 0
    if (!bytes.length || offset !== Number(params.offset)) return Response.json({ offset })
    check(bytes.length <= 16 * 1024 ** 2 && offset + bytes.length <= asset.size, "Invalid chunk.")
    put("part", asset, asset.id)
    appendFileSync(part, bytes)
    if (offset + bytes.length === asset.size) {
      try {
        const media = JSON.parse(
          execFileSync(
            "ffprobe",
            [
              "-v",
              "error",
              "-protocol_whitelist",
              "file",
              "-f",
              asset.type === "photo" ? "mjpeg" : "mov",
              "-show_streams",
              "-show_format",
              "-of",
              "json",
              part,
            ],
            { encoding: "utf8", windowsHide: true, timeout: 25000 },
          ),
        )
        const video = media.streams.find((s: { codec_type: string }) => s.codec_type === "video")
        check(video?.width > 0 && video.height > 0, "Invalid media.")
        if (asset.type === "photo") {
          check(video.codec_name === "mjpeg" && asset.size <= 8 * 1024 ** 2, "Choose a JPEG up to 8 MB.")
        } else {
          check(
            video.codec_name === "h264" && Number(media.format.duration) > 0,
            "Choose an H.264 MP4 file.",
          )
          asset.duration = Number(media.format.duration)
          asset.vertical = Math.abs(video.width / video.height - 9 / 16) < 0.01
        }
        renameSync(part, target)
        put("asset", asset, asset.id)
      } catch {
        rmSync(part, { force: true })
        throw new UserError("Unsupported file. Choose a JPEG up to 8 MB or an H.264 MP4 up to 2 GB.")
      } finally {
        remove("part", asset.id)
      }
    }
    return Response.json({ offset: offset + bytes.length })
  } catch (e) {
    return new Response(
      e instanceof UserError ? e.message : "Invalid upload. Select a JPEG or MP4 up to 2 GB.",
      { status: 400 },
    )
  }
}
