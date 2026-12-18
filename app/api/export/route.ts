import { createReadStream } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Readable } from "node:stream"
import { encode } from "../../../server/encode"
import { movie, soundtrack } from "../../../lib/workflow"
import { UserError } from "../../../server/store"

export const runtime = "nodejs"
let busy = false
export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return new Response("Expected a video project", { status: 415 })
  const video = await request.json().catch(() => null)
  if (!movie.safeParse(video).success || !soundtrack.optional().safeParse(video.sound).success)
    return new Response("Invalid scenes or aspect ratio", { status: 400 })
  if (busy) return new Response("An export is running. Try again shortly.", { status: 409 })
  busy = true
  let folder: string | undefined
  try {
    folder = await mkdtemp(join(tmpdir(), "dayframe-"))
    const path = join(folder, "video.mp4")

    await encode(video, path, video.sound ?? "Silent", request.signal)
    const file = createReadStream(path)
    const dir = folder
    file.once("close", () => {
      void rm(dir, { recursive: true, force: true })
    })
    return new Response(Readable.toWeb(file) as ReadableStream, {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Disposition": 'attachment; filename="dayframe.mp4"',
        "Cache-Control": "no-store",
      },
    })
  } catch (error) {
    console.error(error)
    if (folder) await rm(folder, { recursive: true, force: true })
    if (error instanceof UserError) return new Response(error.message, { status: 422 })
    return new Response("Export failed. Check that FFmpeg is installed and try again.", { status: 500 })
  } finally {
    busy = false
  }
}
