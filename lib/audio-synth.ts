import type { Scene } from "./project"

const MELODY_NOTES = [60, 67, 72, 76, 74, 67, 64, 67, 57, 64, 69, 72, 71, 67, 62, 64]

/** Synthesizes Dayframe's original repeating melody as mono float32 PCM in [-1, 1]. */
export function synthesizeMelody(
  totalSeconds: number,
  sampleRate: number,
  gain = 0.145,
): Float32Array<ArrayBuffer> {
  const samples = new Float32Array(Math.max(1, Math.round(totalSeconds * sampleRate)))
  const step = Math.round(sampleRate / 2)
  for (let beat = 0; beat * step < samples.length; beat++) {
    const freq = 440 * 2 ** ((MELODY_NOTES[beat % MELODY_NOTES.length] - 69) / 12)
    const start = beat * step
    for (let i = 0; i < sampleRate * 2 && start + i < samples.length; i++) {
      const t = i / sampleRate
      const x = 2 * Math.PI * freq * t
      const envelope = Math.min(1, t * 45) * Math.exp(-3.6 * t)
      samples[start + i] += envelope * (Math.sin(x) + 0.21 * Math.sin(2 * x)) * gain
    }
  }
  return samples
}

/** Synthesizes soft scene-aligned audio cues when server TTS is not available. */
export function addSceneCues(samples: Float32Array, scenes: Scene[], sampleRate: number, gain = 0.08) {
  let start = 0
  for (const scene of scenes) {
    const len = Math.round(scene.duration * sampleRate)
    if (scene.text.trim()) {
      const notes = [64, 67, 72]
      for (let k = 0; k < notes.length; k++) {
        const offset = start + Math.round(k * 0.14 * sampleRate)
        const freq = 440 * 2 ** ((notes[k] - 69) / 12)
        const dur = Math.min(Math.round(0.45 * sampleRate), start + len - offset)
        for (let i = 0; i < dur; i++) {
          const t = i / sampleRate
          const env = Math.min(1, t * 60) * Math.exp(-6 * t)
          samples[offset + i] += env * Math.sin(2 * Math.PI * freq * t) * gain
        }
      }
    }
    start += len
  }
}
