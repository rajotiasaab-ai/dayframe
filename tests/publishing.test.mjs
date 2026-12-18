import { test } from "node:test"
import assert from "node:assert/strict"
import { spawn, execFileSync } from "node:child_process"
import { mkdtemp, rm, readFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { setTimeout as wait } from "node:timers/promises"
import { chromium } from "playwright"
import { once } from "node:events"

test(
  "production server renders, queues and rehearses with no external accounts",
  { timeout: 110000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "dayframe-test-"))
    const url = "http://127.0.0.1:3397"
    const proc = spawn(
      process.execPath,
      ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "-p", "3397"],
      {
        env: {
          ...process.env,
          DAYFRAME_DATA: dir,
          DAYFRAME_WORKER: "on",
          DAYFRAME_URL: url,
          DAYFRAME_PASSWORD: "",
          META_APP_SECRET: "",
          GOOGLE_CLIENT_SECRET: "",
          OPENAI_API_KEY: "",
        },
        windowsHide: true,
        stdio: "inherit",
      },
    )
    let browser
    t.after(async () => {
      await browser?.close()
      if (proc.exitCode === null) {
        const finished = once(proc, "exit")
        proc.kill()
        await finished
      }
      await rm(dir, { recursive: true, force: true, maxRetries: 5 })
    })
    const state = async () => await (await fetch(url + "/api/workspace")).json()
    for (let i = 0; i < 35; i++) {
      if ((await state().catch(() => null))?.heartbeat) break
      await wait(350)
    }
    assert.equal(proc.exitCode, null)
    const initial = await state()
    assert.ok(initial.heartbeat)
    assert.equal(initial.jobs.length, 0)
    browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" })
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
    page.on("pageerror", (e) => console.log(e.message))
    page.setDefaultTimeout(9000)
    await page.goto(url)
    const click = (name) => page.getByRole("button", { name, exact: true }).click()
    await click("Set up automation")
    await page.getByLabel("Soundtrack").selectOption("Both")
    await click("Generate test video")
    await page.locator(".job-row").first().click()
    await page.getByText("Approve rehearsal", { exact: true }).waitFor({ timeout: 35000 })
    const review = (await state()).jobs[0]
    assert.equal(review.state, "Review")
    assert.equal(review.live, false)
    await page.locator("video").evaluate((v) => v.play())
    const download = page.waitForEvent("download")
    await page.getByRole("link", { name: "Download MP4" }).click()
    const path = await (await download).path()
    const streams = JSON.parse(
      execFileSync("ffprobe", ["-v", "error", "-of", "json", "-show_streams", path]),
    ).streams
    assert.deepEqual(
      streams.map((s) => s.codec_name),
      ["h264", "aac"],
    )
    const bytes = await readFile(path)
    await click("Approve rehearsal")
    async function until(status) {
      for (let i = 0; i < 40; i++) {
        const j = (await state()).jobs[0]
        if (j.state === status) return j
        await wait(500)
      }
      throw Error("Missing state " + status + " " + JSON.stringify((await state()).jobs[0]))
    }
    const done = await until("Finished")
    for (const result of Object.values(done.results)) assert.equal(result.status, "Rehearsed")
    const id = crypto.randomUUID()
    const upload = url + "/api/media?type=video&name=clip.mp4&id=" + id + "&size=" + bytes.length
    async function send(offset, body) {
      const r = await fetch(upload + "&offset=" + offset, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body,
      })
      assert.equal(r.status, 200)
      return (await r.json()).offset
    }
    assert.equal(await send(0, bytes.subarray(0, 250)), 250)
    assert.equal(await send(0, ""), 250)
    assert.equal(await send(250, bytes.subarray(250)), bytes.length)
    assert.equal((await state()).assets[0].id, id)
    await click("Media library")
    await page.getByText("clip.mp4").waitFor()
    await page.locator(".projects button").first().click()
    await page.getByLabel("When").selectOption("Schedule")
    await click("Schedule rehearsal")
    const later = await until("Scheduled")
    assert.equal(later.asset, id)
    await page.locator(".job-row").first().click()
    await click("Cancel post")
    await until("Cancelled")
    const photo = execFileSync("ffmpeg", [
      "-v",
      "error",
      "-i",
      path,
      "-frames:v",
      "1",
      "-f",
      "mjpeg",
      "pipe:1",
    ])
    const photoUrl =
      url +
      "/api/media?type=photo&name=cover.jpg&id=" +
      crypto.randomUUID() +
      "&size=" +
      photo.length +
      "&offset=0"
    const result = await fetch(photoUrl, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: photo,
    })
    assert.equal(result.status, 200)
    assert.equal((await state()).assets[0].type, "photo")
    const blocked = await fetch(url + "/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "submit", post: { ...later, live: true } }),
    })
    assert.equal(blocked.status, 400)
    const res = await fetch(url + "/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://other.invalid" },
      body: "{}",
    })
    assert.equal(res.status, 403)
    for (const tab of [
      "Dashboard",
      "Accounts",
      "Automation",
      "Calendar",
      "Media library",
      "Post queue",
      "Reports",
      "Studio",
      "Projects",
    ]) {
      await page.setViewportSize({ width: 390, height: 844 })
      await click("Open navigation")
      await click(tab)
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
      assert.ok(fits, tab)
    }
  },
)
