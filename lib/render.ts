import type { Scene } from "./project"
import { illustrate } from "./illustration"

function wrap(c: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = []
  for (const paragraph of text.split("\n")) {
    let line = ""
    for (const word of paragraph.trim().split(/\s+/)) {
      const next = line ? line + " " + word : word
      if (line && c.measureText(next).width > width) {
        lines.push(line)
        line = ""
      }
      if (line) line += " "
      for (const ch of word) {
        if (line && c.measureText(line + ch).width > width) {
          lines.push(line)
          line = ""
        }
        line += ch
      }
    }
    lines.push(line)
  }
  return lines
}

export function draw(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  scene: Scene,
  t: number,
  still = false,
  artOnly = false,
) {
  illustrate(c, w, h, scene.art, t)
  const text = scene.text.trim().replace(/\n{2,}/g, "\n")
  if (artOnly || !text) return
  c.save()
  const limit = w * 0.86
  let size = h * 0.101,
    rows: string[]
  do {
    c.font = "600 " + size + "px Fredoka, sans-serif"
    rows = wrap(c, text, limit)
    if (rows.length * size <= h * 0.265) break
    size *= 0.94
  } while (size > 3)
  const progress = still ? 1 : Math.min(1, t / Math.min(0.66, scene.duration * 0.46))
  const ease = 1 - (1 - progress) ** 3
  const pop = scene.motion === "Pop in" ? 1 - 0.5 * Math.cos(progress * 6) * (1 - progress) ** 3 : 1
  if (scene.motion === "Fade in" || scene.motion === "Slide up") c.globalAlpha = ease
  c.translate(w / 2, h * (0.19 + (scene.motion === "Slide up" ? 0.06 * (1 - ease) : 0)))
  c.scale(pop, pop)
  c.textAlign = "center"
  c.textBaseline = "middle"
  c.lineJoin = "round"
  c.lineWidth = size * 0.115
  c.strokeStyle = scene.art === "Moonlight" ? "#37276c" : "#fff9df"
  c.fillStyle = scene.art === "Sunrise" ? "#542d27" : scene.art === "Moonlight" ? "#fff6be" : "#243971"
  let count = scene.motion === "Typewriter" ? Math.ceil(Array.from(text).length * progress) : Infinity
  rows.forEach((row, i) => {
    const y = (i - (rows.length - 1) / 2) * size * 0.96
    const chars = Array.from(row)
    const shown = chars.slice(0, Math.max(0, count)).join("")
    count -= chars.length
    const x = (c.measureText(shown).width - c.measureText(row).width) / 2
    c.shadowColor = "#60312233"
    c.shadowOffsetY = size * 0.047
    c.strokeText(shown, x, y)
    c.shadowOffsetY = 0
    c.fillText(shown, x, y)
  })
  c.restore()
}
