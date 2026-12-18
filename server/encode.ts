import { spawn } from "node:child_process"
import { once } from "node:events"
import { join } from "node:path"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { createCanvas, GlobalFonts } from "@napi-rs/canvas"
import { Scene, formats } from "../lib/project"
import { draw } from "../lib/render"
import { Post, Sound } from "../lib/workflow"
import { audio } from "./audio"

export async function encode(
  video: NonNullable<Post["video"]>,
  output: string,
  sound: Sound,
  signal = AbortSignal.timeout(600000),
) {
  const [w, h] = formats[video.ratio]
  const dir = await mkdtemp(join(tmpdir(), "dayframe-sound-"))
  try {
    if (sound !== "Silent") audio(dir, video.scenes, sound)
    await render(video.scenes, w, h, output, signal, sound === "Silent" ? null : join(dir, "sound.pcm"))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
const fps = 24

const font = GlobalFonts.registerFromPath(
  join(process.cwd(), "node_modules/@fontsource/fredoka/files/fredoka-latin-600-normal.woff"),
  "Fredoka",
)

async function render(
  scenes: Scene[],
  width: number,
  height: number,
  output: string,
  signal: AbortSignal,
  track: string | null,
) {
  if (!font) throw Error("Missing video font")
  const canvas = createCanvas(width, height)
  const context = canvas.getContext("2d") as unknown as CanvasRenderingContext2D
  const proc = spawn(
    "ffmpeg",
    [
      "-v",
      "error",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgba",
      "-s",
      width + "x" + height,
      "-r",
      String(fps),
      "-i",
      "pipe:0",
      ...(track
        ? ["-f", "s16le", "-ar", "24000", "-ac", "1", "-i", track, "-c:a", "aac", "-b:a", "128k"]
        : ["-an"]),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "18",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      output,
    ],
    { windowsHide: true, signal },
  )
  const finished = once(proc, "close")
  proc.stderr.on("data", (chunk) => console.error(String(chunk)))
  // Pipe errors also cause the encoder to exit. Handle the exit in both paths.
  proc.stdin.on("error", () => {})
  try {
    const feed = async () => {
      for (const scene of scenes) {
        for (let frame = 0; frame < scene.duration * fps; frame++) {
          signal.throwIfAborted()
          draw(context, width, height, scene, frame / fps)
          const pixels = context.getImageData(0, 0, width, height).data
          if (!proc.stdin.write(Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength)))
            await once(proc.stdin, "drain")
        }
      }
      proc.stdin.end()
      return finished
    }
    const [code] = await Promise.race([finished, feed()])
    if (code !== 0) throw Error("Encoding failed")
  } finally {
    if (proc.exitCode === null) proc.kill()
  }
}
