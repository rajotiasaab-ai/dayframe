import { Muxer, ArrayBufferTarget } from "mp4-muxer"
import { formats, locate, total } from "./project"
import { draw } from "./render"
import { Post, Sound } from "./workflow"
import { addSceneCues, synthesizeMelody } from "./audio-synth"

const FPS = 24
const SAMPLE_RATE = 48000
const VIDEO_CODECS = ["avc1.4d0028", "avc1.4d001f", "avc1.42001f", "avc1.640028"]

export function canRenderInBrowser(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof VideoEncoder !== "undefined" &&
    typeof VideoFrame !== "undefined"
  )
}

async function selectVideoConfig(width: number, height: number): Promise<VideoEncoderConfig> {
  const bitrate = width * height >= 900_000 ? 3_500_000 : 2_500_000
  for (const codec of VIDEO_CODECS) {
    const candidate: VideoEncoderConfig = {
      codec,
      width,
      height,
      framerate: FPS,
      bitrate,
      avc: { format: "avc" },
    }
    const check = await VideoEncoder.isConfigSupported(candidate)
    if (check.supported) return check.config ?? candidate
  }
  throw new Error("Browser H.264 video encoding is unavailable on this device.")
}

async function selectAudioConfig(): Promise<AudioEncoderConfig | null> {
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") return null
  for (const sampleRate of [SAMPLE_RATE, 44100]) {
    const candidate: AudioEncoderConfig = {
      codec: "mp4a.40.2",
      sampleRate,
      numberOfChannels: 1,
      bitrate: 128_000,
    }
    const check = await AudioEncoder.isConfigSupported(candidate)
    if (check.supported) return check.config ?? candidate
  }
  return null
}

/**
 * Renders a Dayframe studio project directly in the browser to a fast-start H.264/AAC MP4 Blob.
 */
export async function renderProjectToMp4(
  video: NonNullable<Post["video"]>,
  sound: Sound,
  onProgress?: (percent: number) => void,
): Promise<Blob> {
  if (!canRenderInBrowser()) {
    throw new Error("Browser video rendering requires WebCodecs support (Chrome, Edge, or Safari).")
  }
  const [width, height] = formats[video.ratio]
  const totalSeconds = total(video.scenes)
  const totalFrames = totalSeconds * FPS

  if (typeof document !== "undefined" && document.fonts) {
    await document.fonts.load("600 60px Fredoka").catch(() => undefined)
  }

  const videoConfig = await selectVideoConfig(width, height)
  const wantAudio = sound !== "Silent"
  const audioConfig = wantAudio ? await selectAudioConfig() : null
  if (wantAudio && !audioConfig) {
    throw new Error("Browser AAC audio encoding is unavailable. Export with Silent or use a server renderer.")
  }

  const target = new ArrayBufferTarget()
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width, height, frameRate: FPS },
    audio: audioConfig
      ? {
          codec: "aac",
          numberOfChannels: audioConfig.numberOfChannels,
          sampleRate: audioConfig.sampleRate,
        }
      : undefined,
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
  })

  let encoderError: Error | null = null
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err))
    },
  })
  videoEncoder.configure(videoConfig)

  let audioEncoder: AudioEncoder | null = null
  if (audioConfig) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err))
      },
    })
    audioEncoder.configure(audioConfig)
  }

  try {
    const canvas =
      typeof OffscreenCanvas !== "undefined"
        ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement("canvas"), { width, height })
    const context = canvas.getContext("2d") as CanvasRenderingContext2D | null
    if (!context) throw new Error("Could not initialize 2D canvas for video export.")

    for (let f = 0; f < totalFrames; f++) {
      if (encoderError) throw encoderError
      const timeSeconds = f / FPS
      const { scene, elapsed } = locate(video.scenes, timeSeconds)
      context.setTransform(1, 0, 0, 1, 0, 0)
      draw(context, width, height, scene, elapsed)

      const startUs = Math.round((f * 1_000_000) / FPS)
      const nextUs = Math.round(((f + 1) * 1_000_000) / FPS)
      const frame = new VideoFrame(canvas, {
        timestamp: startUs,
        duration: nextUs - startUs,
      })
      try {
        videoEncoder.encode(frame, { keyFrame: f % (FPS * 2) === 0 })
      } finally {
        frame.close()
      }
      if (videoEncoder.encodeQueueSize > 8) {
        await videoEncoder.flush()
      }
      if (f % 12 === 0) {
        onProgress?.(Math.min(90, Math.round((f / totalFrames) * 90)))
        await new Promise((r) => setTimeout(r, 0))
      }
    }
    await videoEncoder.flush()

    if (audioEncoder && audioConfig) {
      const sr = audioConfig.sampleRate
      const pcm =
        sound === "Music" || sound === "Both"
          ? synthesizeMelody(totalSeconds, sr, sound === "Both" ? 0.08 : 0.145)
          : new Float32Array(Math.round(totalSeconds * sr))
      if (sound === "Narration" || sound === "Both") {
        addSceneCues(pcm, video.scenes, sr, sound === "Both" ? 0.05 : 0.11)
      }
      const chunkFrames = 1024
      for (let offset = 0; offset < pcm.length; offset += chunkFrames) {
        if (encoderError) throw encoderError
        const slice = new Float32Array(
          pcm.subarray(offset, Math.min(pcm.length, offset + chunkFrames)),
        )
        const data = new AudioData({
          format: "f32-planar",
          sampleRate: sr,
          numberOfFrames: slice.length,
          numberOfChannels: 1,
          timestamp: Math.round((offset * 1_000_000) / sr),
          data: slice,
        })
        try {
          audioEncoder.encode(data)
        } finally {
          data.close()
        }
      }
      await audioEncoder.flush()
    }

    if (encoderError) throw encoderError
    muxer.finalize()
    onProgress?.(100)
    return new Blob([target.buffer], { type: "video/mp4" })
  } finally {
    if (videoEncoder.state !== "closed") videoEncoder.close()
    if (audioEncoder && audioEncoder.state !== "closed") audioEncoder.close()
  }
}

export async function renderAndUploadJob(
  jobId: string,
  video: NonNullable<Post["video"]>,
  sound: Sound,
  onProgress?: (percent: number) => void,
): Promise<void> {
  const blob = await renderProjectToMp4(video, sound, onProgress)
  const response = await fetch("/api/media?jobId=" + encodeURIComponent(jobId), {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: blob,
  })
  if (!response.ok) {
    throw new Error((await response.text()).slice(0, 200) || "Failed to upload rendered video.")
  }
}
