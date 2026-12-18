import { spawnSync } from "node:child_process"
import { writeFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { total, Scene } from "../lib/project"
import { Sound } from "../lib/workflow"
import { check } from "./store"

const rate = 24000
// A soft, original repeating melody. Narration follows the exact scene boundaries.
export function audio(dir: string, scenes: Scene[], sound: Sound) {
  const samples = new Float32Array(total(scenes) * rate)
  if (sound === "Music" || sound === "Both") {
    const notes = [60, 67, 72, 76, 74, 67, 64, 67, 57, 64, 69, 72, 71, 67, 62, 64]
    for (let beat = 0; (beat * rate) / 2 < samples.length; beat++) {
      const freq = 440 * 2 ** ((notes[beat % notes.length] - 69) / 12)
      for (let i = 0; i < rate * 2 && i + (beat * rate) / 2 < samples.length; i++) {
        const t = i / rate,
          x = 2 * Math.PI * freq * t
        const envelope = Math.min(1, t * 45) * Math.exp(-3.6 * t)
        samples[(beat * rate) / 2 + i] +=
          envelope * (Math.sin(x) + 0.21 * Math.sin(2 * x)) * (sound === "Both" ? 0.055 : 0.145)
      }
    }
  }
  if (sound === "Narration" || sound === "Both") {
    let start = 0
    for (const scene of scenes) {
      const end = start + scene.duration * rate
      if (scene.text.trim()) {
        // Read literal text from a file. Scene text never enters the filter expression.
        const path = join(dir, "words.txt")
        writeFileSync(path, scene.text.replace(/\0/g, " "))
        const result = spawnSync(
          "ffmpeg",
          [
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "flite=textfile=words.txt:voice=slt",
            "-ar",
            String(rate),
            "-ac",
            "1",
            "-f",
            "s16le",
            "pipe:1",
          ],
          { cwd: dir, windowsHide: true, maxBuffer: 5 * 1024 ** 2, timeout: 30000 },
        )
        rmSync(path, { force: true })
        check(
          result.status === 0 && result.stdout?.length,
          "Narration requires FFmpeg with the flite filter.",
        )
        const count = result.stdout.length / 2
        const step = Math.max(1, count / (end - start))
        check(step <= 1.55, "Narration is too long. Shorten the text or increase the scene duration.")
        for (let i = 0; i < end - start && Math.floor(i * step) < count; i++) {
          samples[start + i] += result.stdout.readInt16LE(2 * Math.floor(i * step)) / 32768
        }
      }
      start = end
    }
  }
  const pcm = Buffer.alloc(samples.length * 2)
  for (let i = 0; i < samples.length; i++)
    pcm.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(samples[i] * 32767))), i * 2)
  writeFileSync(join(dir, "sound.pcm"), pcm)
}
