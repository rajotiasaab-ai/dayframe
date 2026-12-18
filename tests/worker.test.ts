import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomUUID, randomBytes } from "node:crypto"
import { defaults, Job, channels } from "../lib/workflow"

test("daily scheduling, provider contracts, isolated recovery and duplicate prevention", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dayframe-store-"))
  process.env.DAYFRAME_DATA = dir
  process.env.DAYFRAME_KEY = randomBytes(32).toString("hex")
  const { put, get, encrypt, snapshot, file, database, save } = await import("../server/store")
  const { setRule, daily, submit, tick, change, refresh } = await import("../server/jobs")
  const { publish } = await import("../server/publish")
  const original = globalThis.fetch
  t.after(() => {
    globalThis.fetch = original
    database().close()
    rmSync(dir, { recursive: true, force: true })
  })
  const now = Date.parse("2027-01-01T03:00:00Z")
  assert.equal(daily(now), undefined)
  const r = { ...defaults, mode: "Automatic" }
  setRule(r, now)
  assert.equal(daily(now - 40 * 60000), undefined)
  const scheduled = daily(now)!
  assert.equal(scheduled.at, Date.parse("2027-01-01T03:30:00Z"))
  assert.equal(scheduled.review, false)
  assert.equal(daily(now), undefined)
  const late = daily(now + 86400000 + 3600000)!
  assert.equal(late.review, true)
  assert.notEqual(scheduled.prompt, late.prompt)
  setRule({ ...r, mode: "Review" }, now)
  assert.equal(get<Job>("job", scheduled.id)?.state, "Cancelled")
  assert.equal(daily(now)?.review, true)
  setRule(defaults)
  assert.throws(() => setRule({ ...r, live: true }), /Connect/)
  const accounts = { YouTube: "yt", Instagram: "ig", Facebook: "fb" }
  const secret = "sample-connection"
  for (const c of channels) put("connection", { id: accounts[c], name: c, token: encrypt(secret) }, c)
  assert.ok(!JSON.stringify(snapshot()).includes(secret))
  const id = randomUUID()
  put("asset", { id, name: "fixture.mp4", size: 3, type: "video", vertical: true, duration: 10 }, id)
  writeFileSync(file(id), "abc")
  const job = submit({
    ...defaults,
    title: "Test",
    caption: "A test",
    asset: id,
    at: Date.now(),
    review: false,
    accounts,
    audience: "general",
    live: true,
  })
  const read = () => get<Job>("job", job.id)!
  let fbFails = true,
    igPublishes = 0,
    ytUploads = 0,
    fbPublishes = 0,
    loseResponse = false
  const ok = (value: unknown) => Response.json(value)
  globalThis.fetch = async (input, init) => {
    const url = String(input)
    if (url.endsWith("/token")) return ok({ access_token: "yt-token" })
    if (url.startsWith("https://www.googleapis.com/upload/"))
      return new Response(null, { headers: { location: "https://www.googleapis.com/session" } })
    if (url.endsWith("/session")) {
      ytUploads++
      assert.equal(init?.method, "PUT")
      return ok({ id: "youtube-id" })
    }
    if (url.includes("/youtube/v3/videos?part=status"))
      return ok({
        items: [
          {
            status: { uploadStatus: "processed", privacyStatus: "public" },
            statistics: { viewCount: 8, likeCount: 2 },
          },
        ],
      })
    if (url.endsWith("/ig/media"))
      return ok({ id: "container", uri: "https://rupload.facebook.com/ig-api-upload/container" })
    if (url.endsWith("/container?fields=status_code")) return ok({ status_code: "FINISHED" })
    if (url.endsWith("/media_publish")) {
      igPublishes++
      if (loseResponse) throw Error("Network timeout")
      return ok({ id: "ig-post" })
    }
    if (url.includes("ig-post?fields"))
      return ok({ permalink: "https://instagram.com/example", like_count: 5 })
    if (url.endsWith("/fb/video_reels")) {
      if (fbFails) return new Response(null, { status: 403 })
      if (String(init?.body).includes("finish")) {
        fbPublishes++
        return ok({ success: true })
      }
      return ok({ video_id: "fb-post", upload_url: "https://rupload.facebook.com/video-upload/fb-post" })
    }
    if (url.includes("fb-post?fields=status"))
      return ok({ status: { publishing_phase: { status: "complete" } } })
    if (url.startsWith("https://rupload.facebook.com/")) return ok({ success: true })
    throw Error("Unmocked provider call")
  }
  await Promise.all([tick(), tick()])
  assert.equal(read().results.Instagram?.status, "Published")
  assert.equal(read().results.Facebook?.status, "Failed")
  assert.equal(read().results.YouTube?.status, "Processing")
  await refresh(read())
  assert.equal(read().state, "Attention")
  assert.equal(read().results.YouTube?.views, 8)
  assert.throws(() => change(job.id, "retry", undefined, "Instagram"))
  fbFails = false
  change(job.id, "retry", undefined, "Facebook")
  await tick()
  await refresh(read())
  assert.equal(read().state, "Finished")
  assert.deepEqual([fbPublishes, igPublishes, ytUploads], [1, 1, 1])
  loseResponse = true
  assert.equal((await publish(job, "Instagram")).status, "Check account")
  const interrupted = read()
  interrupted.results.Instagram = { status: "Sending" }
  interrupted.state = "Sending"
  save(interrupted)
  put("job", { ...interrupted, updated: Date.now() - 60000 }, job.id)
  await tick()
  assert.equal(read().results.Instagram?.status, "Check account")
  assert.equal(igPublishes, 2)
})
