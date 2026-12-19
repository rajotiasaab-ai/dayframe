import { test } from "node:test"
import assert from "node:assert/strict"
import { chromium } from "playwright"
import { execFileSync } from "node:child_process"
import { readFileSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { extname, resolve, sep } from "node:path"

// Intercept the entire origin. No real login, social request or file system permission.
test(
  "Gemini inbox watches a directory, rehearses, deduplicates and routes live uploads to the chosen accounts",
  { timeout: 55000 },
  async (t) => {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" })
    t.after(() => browser.close())
    const context = await browser.newContext()
    const p = await context.newPage()
    const errors = [],
      uploads = []
    p.on("pageerror", (e) => errors.push(e.message))
    const dir = mkdtempSync(resolve(tmpdir(), "dayframe-inbox-"))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const video = (color) => {
      const path = resolve(dir, color + ".mp4")
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=" + color + ":s=360x640:r=24:d=4",
        "-c:v",
        "libx264",
        "-movflags",
        "+faststart",
        path,
      ])
      return readFileSync(path)
    }
    const clip = video("red")
    const accounts = {
      YouTube: { name: "Test channel", id: "channel" },
      Facebook: { name: "Test page", id: "page" },
    }
    const root = resolve("out")
    const mime = {
      ".html": "text/html",
      ".js": "application/javascript",
      ".css": "text/css",
      ".woff2": "font/woff2",
    }
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url())
      if (url.hostname !== "localhost") return route.abort()
      if (url.pathname === "/api/accounts") {
        if (route.request().method() === "DELETE")
          accounts.YouTube = { name: "Another channel", id: "replacement" }
        return route.fulfill({ json: { accounts, pages: [], setup: { meta: true, google: true } } })
      }
      if (url.pathname === "/api/generate") return route.fulfill({ json: { ai: false } })
      if (url.pathname === "/api/publish") {
        uploads.push({
          params: Object.fromEntries(url.searchParams),
          body: route.request().postDataBuffer(),
        })
        return route.fulfill({ json: { status: "Published", remote: "example" } })
      }
      const path = resolve(
        root,
        url.pathname === "/" ? "index.html" : "." + decodeURIComponent(url.pathname),
      )
      if (!path.startsWith(root + sep)) return route.abort()
      try {
        return route.fulfill({
          body: readFileSync(path),
          contentType: mime[extname(path)] || "application/octet-stream",
        })
      } catch {
        return route.abort()
      }
    })
    await p.addInitScript(() => {
      const schedule = window.setTimeout.bind(window)
      window.setTimeout = (fn, ms, ...args) => schedule(fn, ms === 5000 ? 350 : ms, ...args)
      window.showDirectoryPicker = async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle("Gemini", { create: true })
    })
    p.setDefaultTimeout(15000)
    const click = (name) => p.getByRole("button", { name, exact: true }).click()
    await p.goto("http://localhost/")
    await click("Gemini inbox")
    const save = async (name, content = clip) =>
      p.evaluate(
        async ({ name, bytes }) => {
          const folder = await window.showDirectoryPicker()
          const handle = await folder.getFileHandle(name, { create: true })
          const stream = await handle.createWritable()
          await stream.write(new Uint8Array(bytes))
          await stream.close()
        },
        { name, bytes: [...content] },
      )
    await save("old.mp4")
    await p.getByRole("button", { name: /Choose folder/ }).click()
    await click("Start watching")
    await save("Morning_walk.mp4")
    await save("incomplete.mp4", clip.subarray(0, clip.length - 200))
    await click("Dashboard")
    await p.waitForFunction(
      () => JSON.parse(localStorage.getItem("dayframe-desk-v1") || "{}").jobs?.length === 1,
    )
    await click("Gemini inbox")
    await p.getByText(/incomplete.mp4.*Finish downloading/).waitFor()
    await click("Stop watching")
    const jobs = () => p.evaluate(() => JSON.parse(localStorage.getItem("dayframe-desk-v1")).jobs)
    const [first] = await jobs()
    assert.equal(first.title, "Morning walk")
    assert.equal(first.results.YouTube.status, "Rehearsed")
    assert.equal(first.results.Facebook.status, "Rehearsed")
    const file = { name: "copy.mp4", mimeType: "video/mp4", buffer: clip }
    await p.locator("input[type=file]").setInputFiles(file)
    await p.getByText(/Skipped duplicate/).waitFor()
    assert.equal((await jobs()).length, 1)
    assert.equal(uploads.length, 0)
    await p.getByLabel("Delivery").selectOption("auto")
    await p.getByLabel("YouTube audience").selectOption("general")
    await p.getByLabel("Caption template").fill("Daily {title}")
    p.once("dialog", (d) => d.accept())
    await click("Start watching")
    await save("Day_two.mp4")
    await p.waitForFunction(
      () =>
        JSON.parse(localStorage.getItem("dayframe-desk-v1")).jobs[0].results.Facebook.status ===
        "Published",
    )
    await p.getByRole("button", { name: "Accounts", exact: true }).first().click()
    p.once("dialog", (d) => d.accept())
    await p.getByRole("button", { name: "Disconnect", exact: true }).first().click()
    await p.getByText("Another channel", { exact: true }).first().waitFor()
    await click("Gemini inbox")
    await save("Day_three.mp4", video("blue"))
    await p.getByText(/Connected account changed/).waitFor()
    await click("Stop watching")
    assert.deepEqual(
      uploads.map((x) => x.params.account),
      ["channel", "page"],
    )
    for (const upload of uploads) {
      assert.equal(upload.params.caption, "Daily Day two")
      assert.deepEqual(upload.body, clip)
    }
    await p.reload()
    await click("Gemini inbox")
    await p.getByText("Off", { exact: true }).waitFor()
    assert.equal((await jobs()).length, 2)
    await p.getByLabel("Delivery").selectOption("review")
    await p.getByLabel("Post time").selectOption("schedule")
    await p.locator('input[type="time"]').fill("11:23")
    await p.locator("input[type=file]").setInputFiles({ ...file, buffer: video("green") })
    await p.getByText("Choose a YouTube audience.", { exact: true }).waitFor()
    await p.getByLabel("YouTube audience").selectOption("general")
    p.once("dialog", (d) => d.accept())
    await p.locator("input[type=file]").setInputFiles({ ...file, buffer: video("yellow") })
    await p
      .getByText(/Waiting for approval/)
      .first()
      .waitFor()
    const [review] = await jobs()
    assert.equal(review.state, "Review")
    assert.equal(review.accounts.YouTube, "replacement")
    assert.ok(review.at > Date.now() - 60000)
    assert.equal(new Date(review.at).toISOString().slice(11, 16), "05:53")
    assert.equal(uploads.length, 2)
    await p.setViewportSize({ width: 390, height: 844 })
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.deepEqual(errors, [])
  },
)
