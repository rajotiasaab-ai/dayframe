import { before, after, test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chromium } from "playwright"

let browser
const url = process.env.STUDIO_URL || "http://127.0.0.1:3000"
before(async () => {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" })
})
after(async () => {
  await browser?.close()
})

async function open(t, viewport = { width: 1366, height: 768 }) {
  const p = await browser.newPage({ viewport })
  t.after(() => p.close())
  p.setDefaultTimeout(6000)
  const errors = []
  p.on("pageerror", (error) => errors.push(error.message))
  t.after(() => assert.deepEqual(errors, []))
  await p.goto(url)
  await p.waitForFunction(() => localStorage.getItem("dayframe-workspace-v1"))
  const button = (name) => p.getByRole("button", { name, exact: true }).click()
  await button("Open studio")
  return { p, button }
}

test("edit, play, persist and duplicate a video", async (t) => {
  const { p, button } = await open(t)
  await button("Play")
  await p.waitForFunction(() => Number(document.querySelector("input[type=range]").value) > 0.1)
  await button("Pause")
  await button("Add scene")
  await p.locator("textarea").fill("A new adventure")
  await button("Moonlight")
  await button("Extend scene")
  await p.getByLabel("Aspect ratio").selectOption("16:9")
  await p.getByLabel("Text animation").selectOption("Slide up")
  await button("Options for scene 4")
  await button("Move up")
  assert.equal(await p.locator(".selected strong").textContent(), "Scene 3")
  await button("Options for scene 3")
  await button("Duplicate")
  await button("Options for scene 4")
  await button("Delete")
  assert.equal(await p.locator(".scene").count(), 4)
  await button("Rename video")
  await p.getByLabel("Video name").fill("Day 1")
  await button("Save name")
  await p.reload()
  await button("Open studio")
  await p.getByText("A new adventure", { exact: true }).click()
  assert.equal(await p.getByLabel("Aspect ratio").inputValue(), "16:9")
  assert.equal(await p.getByLabel("Text animation").inputValue(), "Slide up")
  assert.equal(await p.locator(".runtime strong").textContent(), "00:17")
  await button("Projects")
  await button("Duplicate Day 1")
  await p.getByLabel("Video name").fill("Day 2")
  await button("Create video")
  await p.locator("textarea").fill("Different title")
  await button("Projects")
  await p.getByText("Day 1", { exact: true }).click()
  assert.equal(await p.locator("textarea").inputValue(), "Good morning!")
})

test("plan, open and remove a local calendar entry", async (t) => {
  const { p, button } = await open(t)
  await button("Projects")
  await button("New video")
  await p.getByLabel("Video name").fill("Tomorrow")
  await button("Create video")
  assert.equal(await p.locator(".scene").count(), 1)
  await button("Plan post")
  await p.getByLabel("Caption").fill("Hello there")
  await p.getByLabel("Facebook").uncheck()
  await button("Save plan")
  await button("Calendar")
  await p.locator(".event").click()
  assert.equal(await p.getByLabel("Caption").inputValue(), "Hello there")
  assert.equal(await p.getByLabel("Facebook").isChecked(), false)
  await button("Remove existing plan")
  assert.equal(await p.locator(".event").count(), 0)
})

test("responsive previews keep controls clear", async (t) => {
  const { p } = await open(t)
  for (const [width, height] of [
    [390, 844],
    [768, 1024],
    [1024, 768],
    [1280, 720],
    [1440, 900],
    [1920, 1080],
  ]) {
    await p.setViewportSize({ width, height })
    for (const ratio of ["1:1", "16:9", "9:16"]) {
      await p.getByLabel("Aspect ratio").selectOption(ratio)
      const ok = await p.evaluate(() => {
        const rect = (s) => document.querySelector(s).getBoundingClientRect()
        const canvas = rect(".screen canvas")
        const format = rect(".format")
        return (
          document.documentElement.scrollWidth <= innerWidth &&
          canvas.width > 100 &&
          (canvas.left >= format.right || canvas.top >= format.bottom)
        )
      })
      assert.ok(ok, width + " " + ratio)
    }
  }
})

test("download a 12 second vertical H.264 video", async (t) => {
  const { p, button } = await open(t)
  await button("Export video")
  const download = p.waitForEvent("download", { timeout: 60000 })
  await button("Download MP4")
  const path = await (await download).path()
  const video = JSON.parse(
    execFileSync("ffprobe", ["-v", "error", "-of", "json", "-show_streams", path]),
  ).streams[0]
  assert.equal(video.codec_name, "h264")
  assert.deepEqual([video.width, video.height, Number(video.duration)], [720, 1280, 12])
  const bad = await p.request.post(url + "/api/export", { data: { scenes: [], ratio: "9:16" } })
  assert.equal(bad.status(), 400)
})
