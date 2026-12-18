import { Scene } from "./project"

type Pen = CanvasRenderingContext2D
const tau = Math.PI * 2
const colors = {
  Sunrise: [
    "#ffc56b",
    "#ffedb3",
    "#ffac5b",
    "#ff9461",
    "#fff8da",
    "#ffca82",
    "#f28b48",
    "#f4ba48",
    "#91b74d",
    "#43875a",
    "#205e50",
    "#ffda84",
  ],
  Balloon: [
    "#81c9f6",
    "#d0edff",
    "#ffcbcf",
    "#fd9c97",
    "#fff7ed",
    "#eed7ef",
    "#a8a3db",
    "#8889ca",
    "#656bbb",
    "#4c589b",
    "#333f7b",
    "#ffd2ba",
  ],
  Moonlight: [
    "#212358",
    "#4d4694",
    "#b576bd",
    "#ffac9c",
    "#eebce6",
    "#b493d1",
    "#896abe",
    "#6858a6",
    "#493f89",
    "#31306f",
    "#1d2050",
    "#eea2b2",
  ],
}

function oval(c: Pen, x: number, y: number, rx: number, ry: number, fill: string, rotation = 0) {
  c.beginPath()
  c.ellipse(x, y, rx, ry, rotation, 0, tau)
  c.fillStyle = fill
  c.fill()
}
function line(c: Pen, x: number, y: number, u: number, v: number, color: string, size: number) {
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(u, v)
  c.lineWidth = size
  c.strokeStyle = color
  c.stroke()
}
function sparkle(c: Pen, x: number, y: number, r: number, fill: string) {
  c.save()
  c.translate(x, y)
  c.beginPath()
  c.moveTo(0, -r)
  for (let i = 0; i < 4; i++) {
    c.quadraticCurveTo(0, 0, r, 0)
    c.rotate(tau / 4)
  }
  c.fillStyle = fill
  c.fill()
  c.restore()
}
function cloud(c: Pen, x: number, y: number, k: number, p: string[]) {
  c.save()
  c.translate(x, y)
  c.scale(k, k)
  for (const d of [1, 0]) {
    const color = p[4 + d]
    const v = d * 11
    oval(c, 0, v, 134, 21, color)
    oval(c, -68, v - 17, 47, 31, color)
    oval(c, -6, v - 38, 58, 55, color)
    oval(c, 52, v - 19, 43, 33, color)
    oval(c, 90, v - 6, 33, 18, color)
  }
  c.restore()
}
function face(c: Pen, t: number) {
  const ink = "#542f24"
  for (const sign of [-1, 1]) {
    oval(c, sign * 70, 19, 20, 12, "#ff9160")
    c.beginPath()
    c.moveTo(sign * 62, -5)
    c.quadraticCurveTo(sign * 46, -26 + 4 * Math.cos(t * 2), sign * 31, -5)
    c.strokeStyle = ink
    c.lineWidth = 8
    c.stroke()
  }
  c.beginPath()
  c.moveTo(-19, 15)
  c.bezierCurveTo(-12, 37, 12, 37, 19, 15)
  c.stroke()
}
function sun(c: Pen, t: number) {
  c.save()
  c.rotate(t * 0.08)
  for (let i = 0; i < 16; i++) {
    const y = 175 + Math.sin(i * 4 + t * 3) * 7
    line(c, 0, 140, 0, y, "#ff8d27", 17)
    c.rotate(tau / 16)
  }
  c.restore()
  const glow = c.createLinearGradient(0, -120, 0, 120)
  glow.addColorStop(0, "#fff36b")
  glow.addColorStop(1, "#ffb327")
  c.beginPath()
  c.arc(0, 0, 118, 0, tau)
  c.fillStyle = glow
  c.fill()
  c.lineWidth = 6
  c.strokeStyle = "#ff9f25"
  c.stroke()
  oval(c, -61, -76, 23, 7, "#fff9ac", -0.55)
  face(c, t)
}
function balloon(c: Pen, t: number) {
  c.rotate(0.06 * Math.sin(t * 1.7))
  for (const d of [-1, 1]) line(c, d * 46, 72, d * 22, 133, "#83404b", 5)
  c.fillStyle = "#985243"
  c.beginPath()
  c.roundRect(-28, 127, 56, 39, 10)
  c.fill()
  line(c, -27, 132, 27, 132, "#ffba61", 9)
  for (const [i, w] of [157, 103, 39].entries()) {
    c.beginPath()
    c.moveTo(0, -163)
    c.bezierCurveTo(-w, -163, -w, -4, -w * 0.27, 90)
    c.lineTo(w * 0.27, 90)
    c.bezierCurveTo(w, -4, w, -163, 0, -163)
    c.fillStyle = ["#f65d56", "#fff0d7", "#ff7954"][i]
    c.fill()
  }
  line(c, -40, 90, 40, 90, "#b24b41", 14)
  oval(c, -74, -111, 22, 8, "#ffffff88", -0.8)
}
function flower(c: Pen, x: number, y: number, k: number, color: string, t: number) {
  c.save()
  c.translate(x, y)
  c.scale(k, k)
  c.rotate(Math.sin(x + t * 2) * 0.16)
  line(c, 0, 0, 0, -54, "#224d46", 4)
  oval(c, 8, -26, 13, 5, "#a4cc61", -0.7)
  oval(c, -10, -17, 14, 6, "#78ae55", 0.6)
  c.translate(0, -54)
  for (let j = 0; j < 6; j++) {
    c.rotate(tau / 6)
    oval(c, 0, 11, 7, 11, color)
  }
  oval(c, 0, 0, 8, 8, "#ffad31")
  c.restore()
}

// Draw in a 720-unit wide world. Horizontal formats reveal more of the landscape.
export function illustrate(c: Pen, w: number, h: number, art: Scene["art"], t: number) {
  const p = colors[art],
    night = art === "Moonlight"
  const scale = Math.min(w, h) / 720
  const W = w / scale,
    H = h / scale
  const sky = c.createLinearGradient(0, 0, 0, h * 0.73)
  for (let i = 0; i < 4; i++) sky.addColorStop([0, 0.4, 0.84, 1][i], p[i])
  c.fillStyle = sky
  c.fillRect(0, 0, w, h)
  c.save()
  c.scale(scale, scale)
  c.translate(W / 2, 0)
  c.lineCap = "round"
  const wave = Math.sin(t * 1.15)
  const size = H / 1280
  for (let i = 0; i < (night ? 75 : 28); i++) {
    const x = Math.sin(i * 352.01) * 0.48 * W
    const y = (0.026 + 0.62 * ((i * 7.413) % 1)) * H
    const r = (5 + 4 * Math.cos(i + t * 3)) * (i % 4 === 0 ? 1.85 : 1)
    if (i % 3) oval(c, x, y, r * 0.42, r * 0.42, "#fff9dfbb")
    else sparkle(c, x, y, r * 1.6, "#fff9d8")
  }
  cloud(c, -W * 0.48 + wave * 16, 0.1 * H, 0.89 * size, p)
  cloud(c, W * 0.49 - wave * 10, 0.34 * H, 1.14 * size, p)
  cloud(c, -W * 0.45 + wave * 18, 0.427 * H, 1.24 * size, p)
  if (!night) {
    for (const [i, x] of [W * 0.26, W * 0.32, -W * 0.34].entries()) {
      const y = H * [0.396, 0.435, 0.492][i]
      const span = [20, 14, 18][i]
      c.strokeStyle = art === "Sunrise" ? "#ab582f" : "#515483"
      c.lineWidth = 4
      c.beginPath()
      c.moveTo(x - span, y + Math.sin(t * 5 + i) * 6)
      c.quadraticCurveTo(x - 6, y - 3, x, y + 9)
      c.quadraticCurveTo(x + 6, y - 3, x + span, y + Math.sin(t * 5 + i) * 6)
      c.stroke()
    }
  }
  c.save()
  c.translate(0, H * 0.505 + wave * 10)
  c.scale(size, size)
  if (art === "Sunrise") sun(c, t)
  else if (night) {
    c.shadowColor = "#ffe9a5"
    c.shadowBlur = 28 * scale
    oval(c, 0, 0, 124, 124, "#fff4ba")
    c.shadowBlur = 0
    oval(c, 56, -72, 21, 13, "#ffe39d", 0.4)
    oval(c, -61, 64, 16, 12, "#ffe39d", -0.4)
    face(c, t)
    sparkle(c, 156, -84, 33, "#ffde84")
    sparkle(c, -154, 12, 24, "#ffde84")
  } else balloon(c, t)
  c.restore()
  cloud(c, -W * 0.4 + wave * 15, 0.627 * H, 1.58 * size, p)
  cloud(c, W * 0.42 - wave * 14, 0.61 * H, 1.67 * size, p)
  cloud(c, W * 0.214 - wave * 9, 0.649 * H, 0.71 * size, p)

  // Distant ridges, scattered cypress trees and rounded foreground hills.
  c.scale(W / 720, size)
  for (let i = 0; i < 5; i++) {
    const y = 840 + i * 65
    const sign = i % 2 ? -1 : 1
    c.save()
    c.scale(sign, 1)
    c.fillStyle = p[6 + i]
    c.beginPath()
    c.moveTo(-360, 1280)
    c.lineTo(-360, y - 88)
    c.bezierCurveTo(-160, y - 140, 20, y + 100, 360, y - 10)
    c.lineTo(360, 1280)
    c.fill()
    if (i === 2 || i === 3) {
      for (const [x, v, k] of [
        [-280, 0, 1.3],
        [-225, 17, 0.86],
        [-164, 35, 0.57],
        [-78, 60, 0.44],
        [304, 88, 0.8],
      ]) {
        const base = y - 84 + v
        const tr = night ? "#282053" : "#295248"
        line(c, x, base, x, base - 60 * k, tr, 7)
        oval(c, x, base - 68 * k, 20 * k, 55 * k, p[7 + i])
        oval(c, x - 5 * k, base - 79 * k, 13 * k, 40 * k, night ? "#ffffff15" : "#ffffff22")
      }
    }
    c.restore()
  }
  c.fillStyle = p[11]
  c.beginPath()
  c.moveTo(22, 1087)
  c.bezierCurveTo(230, 1125, -155, 1165, -161, 1280)
  c.lineTo(91, 1280)
  c.bezierCurveTo(9, 1187, 244, 1115, 22, 1087)
  c.fill()
  for (let i = 0; i < 78; i++) {
    const x = Math.sin(i * 45) * 345,
      y = 1103 + ((i * 37) % 180)
    if (Math.abs(x) < 122) continue
    oval(c, x, y, 3, 8, i % 2 ? "#ffffff42" : "#ffcd6277", Math.sin(i + t) * 0.7)
  }
  for (const [i, x] of [-347, -293, -220, -156, -117, 161, 217, 288, 343].entries()) {
    flower(
      c,
      x,
      1240 + Math.sin(i * 32) * 53,
      1.14 + 0.44 * Math.cos(i * 74),
      ["#fffadf", "#ff9775", "#ffd05d"][i % 3],
      t,
    )
  }
  c.restore()
}
