import test from "node:test"
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { readFileSync } from "node:fs"
import { resolve, sep, extname } from "node:path"
import { chromium } from "playwright"
import { seal } from "../functions/_lib/session.ts"
import { onRequest } from "../functions/api/drive.ts"
import { onRequestGet } from "../functions/api/connect/[provider].ts"
import { driveTick } from "../functions/_lib/drive-clock.ts"
import { folderId, nextTime } from "../functions/_lib/drive.ts"
import worker from "../workers/drive/clock.ts"
const clock = worker.default ?? worker

const origin = "http://localhost"
const folder = "TestFolder12345"
const link = "https://drive.google.com/drive/u/0/folders/" + folder + "?usp=sharing"
test("Drive link validation and IST rollover", () => {
  assert.equal(folderId(link), folder)
  assert.throws(() => folderId(link.replace("drive.google.com", "other.test")))
  assert.throws(() => nextTime("25:61"))
  assert.equal(
    new Date(nextTime("00:02", Date.parse("2026-12-03T18:34Z"))).toISOString(),
    "2026-12-04T18:32:00.000Z",
  )
})

test("Private Drive, browser approval, cloud timer, duplicate prevention and pause", async (t) => {
  const sql = new DatabaseSync(":memory:")
  sql.exec(readFileSync("workers/drive/schema.sql", "utf8"))
  const db = {
    prepare(query) {
      const stmt = sql.prepare(query)
      let values = []
      return {
        bind(...args) {
          values = args
          return this
        },
        first: () => stmt.get(...values),
        run: () => stmt.run(...values),
        all: () => ({ results: stmt.all(...values) }),
      }
    },
  }
  const env = {
    DRIVE_DB: db,
    DAYFRAME_PASSWORD: "test",
    DAYFRAME_KEY: "x".repeat(35),
    GOOGLE_CLIENT_ID: "test",
    GOOGLE_CLIENT_SECRET: "test",
    SITE: origin,
  }
  const settings = { name: "Test page", id: "page", token: "fb-private" }
  const yt = { name: "Test channel", id: "channel", refresh: "yt-private" }
  const accounts = {
    YouTube: { id: "channel", name: yt.name },
    Facebook: { id: "page", name: settings.name },
  }
  const google = "https://www.googleapis.com/auth/drive.readonly"
  const youtube = await seal(env, yt)
  const meta = await seal(env, { pages: [settings], selected: "page" })
  let drive = ""
  const video = (id, day, md5) => ({
    id,
    name: id + ".mp4",
    createdTime: "2026-10-0" + day + "T00:00:00Z",
    md5Checksum: md5,
    parents: [folder],
    mimeType: "video/mp4",
    size: "4",
    capabilities: { canDownload: true },
    videoMediaMetadata: { width: 720, height: 1280, durationMillis: "8000" },
  })
  const files = [
    video("Newest_video", 4, "C"),
    video("Oldest_video", 2, "B"),
    video("Oldest_copy", 3, "B"),
    video("Invalid_video", 1, "A"),
  ]
  files[3].videoMediaMetadata.width = 1280
  const uploads = [],
    titles = []
  let tick
  const original = globalThis.fetch
  globalThis.FixedLengthStream = class extends TransformStream {
    constructor() {
      super()
    }
  }
  t.after(() => {
    globalThis.fetch = original
    delete globalThis.FixedLengthStream
    sql.close()
  })
  globalThis.fetch = async (input, opts = {}) => {
    const url = new URL(input)
    if (url.pathname === "/api/drive-clock") {
      tick = new Request(input, opts)
      return driveTick(tick, env)
    }
    if (url.hostname === "oauth2.googleapis.com")
      return Response.json({ access_token: "test-token", scope: google, refresh_token: "drive-private" })
    if (url.pathname === "/drive/v3/files") {
      assert.equal(url.searchParams.get("q").includes("'" + folder + "' in parents"), true)
      return Response.json(
        url.searchParams.has("pageToken")
          ? { files: files.slice(1) }
          : { files: files.slice(0, 1), nextPageToken: "second" },
      )
    }
    if (url.pathname.endsWith("/" + folder))
      return Response.json({
        id: folder,
        name: "My Videos",
        mimeType: "application/vnd.google-apps.folder",
        capabilities: { canListChildren: true },
      })
    if (url.pathname.startsWith("/drive/v3/files/")) {
      const f = files.find((v) => url.pathname.endsWith("/" + v.id))
      if (!f) return new Response(null, { status: 404 })
      if (url.searchParams.get("alt"))
        return new Response("mp4!", { headers: { "Content-Length": "4" } })
      return Response.json(f)
    }
    if (url.pathname === "/upload/youtube/v3/videos") {
      titles.push(JSON.parse(opts.body).snippet.title)
      return new Response(null, { headers: { location: "https://upload.googleapis.com/content" } })
    }
    if (url.pathname.endsWith("/video_reels"))
      return Response.json({ video_id: "reel", upload_url: "https://rupload.facebook.com/content" })
    if (url.pathname === "/content") {
      uploads.push([url.hostname, await new Response(opts.body).text()])
      return Response.json({ id: "uploaded" })
    }
    throw Error("Unexpected request")
  }
  const oauth = (path, cookie = "") =>
    onRequestGet({
      env,
      params: { provider: "google" },
      request: new Request(origin + path, { headers: { cookie } }),
    })
  const start = await oauth("/api/connect/google?drive=1")
  const auth = new URL(start.headers.get("location"))
  assert.equal(auth.searchParams.get("scope"), google)
  const callback = await oauth(
    "/api/connect/google?code=test&state=" + auth.searchParams.get("state"),
    start.headers.get("set-cookie").split(";")[0],
  )
  drive = callback.headers.get("set-cookie").split(";")[0]
  assert.ok(drive.startsWith("dayframe_drive="))
  const api = async (path, body) => {
    const response = await onRequest({
      env,
      request: new Request(origin + path, {
        method: body ? "POST" : "GET",
        headers: {
          origin,
          cookie: drive + "; dayframe_yt=" + youtube + "; dayframe_meta=" + meta,
          "content-type": "application/json",
        },
        body,
      }),
    })
    if (response.headers.has("set-cookie")) drive = response.headers.get("set-cookie").split(";")[0]
    const text = await response.text()
    assert.doesNotMatch(text, /private|test-token/)
    return { status: response.status, body: text, contentType: response.headers.get("content-type") }
  }
  const freshCookie = drive
  env.DAYFRAME_DRIVE_FOLDER = folder
  assert.equal(JSON.parse((await api("/api/drive")).body).folder.id, folder)
  drive = freshCookie
  delete env.DAYFRAME_DRIVE_FOLDER
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(6500)
  const root = resolve("out")
  await page.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === "/api/drive")
      return route.fulfill(await api(url.pathname + url.search, req.postData() || undefined))
    if (url.pathname === "/api/accounts")
      return route.fulfill({ json: { accounts, pages: [], setup: { google: true, meta: true } } })
    if (url.pathname === "/api/generate") return route.fulfill({ json: { ai: false } })
    const path = resolve(root, url.pathname === "/" ? "index.html" : "." + url.pathname)
    if (!path.startsWith(root + sep)) return route.abort()
    try {
      return route.fulfill({
        body: readFileSync(path),
        contentType:
          {
            ".html": "text/html",
            ".js": "application/javascript",
            ".css": "text/css",
            ".woff2": "font/woff2",
          }[extname(path)] || "application/octet-stream",
      })
    } catch {
      return route.abort()
    }
  })
  await page.goto(origin + "/?connection=drive")
  await page.getByLabel("Google Drive folder link").fill(link)
  await page.getByRole("button", { name: "Load folder" }).click()
  await page.getByText("Next up").waitFor()
  assert.equal((await api("/api/drive?preview=Oldest_video")).body, "mp4!")
  assert.equal((await api("/api/drive?preview=Outside_video")).status, 400)
  await page.getByLabel("YouTube audience").selectOption("general")
  await page.getByLabel("Every day").fill("21:05")
  await page.getByText("Duplicate", { exact: true }).waitFor()
  const enable = () => page.getByRole("button", { name: "Enable daily posting" }).click()
  page.once("dialog", (d) => d.dismiss())
  await enable()
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drive_schedule").get().n, 0)
  page.once("dialog", (d) => d.accept())
  await enable()
  await page.getByRole("button", { name: "Pause daily posting" }).waitFor()
  assert.doesNotMatch(
    sql.prepare("SELECT payload FROM drive_schedule").get().payload,
    /private|channel|Videos/,
  )
  assert.equal((await driveTick(new Request(origin, { method: "POST" }), env)).status, 403)
  await clock.scheduled({}, env)
  assert.equal(uploads.length, 0)
  const realNow = Date.now
  try {
    const due = sql.prepare("SELECT due FROM drive_schedule").get().due
    Date.now = () => due + 2000
    await Promise.all([clock.scheduled({}, env), clock.scheduled({}, env)])
    assert.equal((await driveTick(tick, env)).status, 403)
    assert.deepEqual(titles, ["Oldest video"])
    assert.deepEqual(uploads, [
      ["upload.googleapis.com", "mp4!"],
      ["rupload.facebook.com", "mp4!"],
    ])
    Date.now = () => due + 86402000
    await clock.scheduled({}, env)
    assert.deepEqual(titles, ["Oldest video", "Newest video"])
    Date.now = () => due + 2 * 86400000 + 2000
    await clock.scheduled({}, env)
    assert.equal(uploads.length, 4)
  } finally {
    Date.now = realNow
  }
  await page.getByRole("button", { name: "Pause daily posting" }).click()
  await page.getByText("Off", { exact: true }).waitFor()
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drive_schedule").get().n, 0)
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
})
