import { spawnSync } from "node:child_process"
import { writeFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { total, Scene } from "../lib/project"
import { Sound } from "../lib/workflow"
import { synthesizeMelody } from "../lib/audio-synth"
import { check } from "./store"

const rate = 24000
// A soft, original repeating melody. Narration follows the exact scene boundaries.
export function audio(dir: string, scenes: Scene[], sound: Sound) {
  const samples =
    sound === "Music" || sound === "Both"
      ? synthesizeMelody(total(scenes), rate, sound === "Both" ? 0.055 : 0.145)
      : new Float32Array(total(scenes) * rate)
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
