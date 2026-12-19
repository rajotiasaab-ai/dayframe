import { randomUUID } from "node:crypto"
import { rmSync, renameSync } from "node:fs"
import { DateTime } from "luxon"
import { Job, Post, Rule, Asset, post, rule, Channel, pending } from "../lib/workflow"
import {
  get,
  put,
  remove,
  readRule,
  save,
  transaction,
  all,
  requireConnections,
  check,
  file,
  UserError,
  setup,
} from "./store"
import { publish, inspect } from "./publish"
import { generate } from "./generate"

function validateRule(input: Rule) {
  requireConnections(input)
  check(!input.ai || setup().ai, "Configure OpenAI first or use your own lines.")
  check(
    input.topics.split("\n").every((t) => t.trim().length <= (input.ai ? 350 : 90)),
    "Use shorter lines. Each local topic can have up to 90 characters and each AI prompt up to 350.",
  )
}
export function setRule(value: unknown, now = Date.now()) {
  const r = rule.parse(value)
  if (r.mode !== "Manual") validateRule(r)
  // A changed rule must never leave stale automated publications armed.
  transaction(() => {
    for (const j of all<Job>("job")) {
      if (j.daily && ["Scheduled", "Preparing", "Review"].includes(j.state)) {
        j.state = "Cancelled"
        save(j)
        if (j.at > now) remove("edition", j.daily)
      }
    }
    put("rule", r)
    put("enabled", now)
  })
}
function initial(input: Post): Job {
  const now = Date.now()
  return {
    ...input,
    id: randomUUID(),
    created: now,
    updated: now,
    state: "Preparing",
    results: Object.fromEntries(input.channels.map((c) => [c, { status: "Waiting" }])),
    ready: false,
  }
}
export function submit(value: unknown) {
  const input = post.parse(value)
  requireConnections(input)
  if (input.geminiHash) {
    const duplicate = all<Job>("job").some(
      (j) => j.geminiHash === input.geminiHash && j.live === input.live && j.state !== "Cancelled",
    )
    check(!duplicate, "This Gemini video is already in the post queue.")
  }
  const j = initial(input)
  if (j.asset) {
    const asset = get<Asset>("asset", j.asset)
    check(asset, "Choose a library file.")
    j.photo = asset.type === "photo"
    if (j.photo) {
      check(!j.channels.includes("YouTube"), "Choose a video for YouTube.")
      check(
        !j.live || !j.channels.includes("Instagram") || setup().photo,
        "Instagram photo posts need a public HTTPS address for image retrieval.",
      )
    } else if (j.live && j.channels.some((c) => c !== "YouTube")) {
      check(
        asset.vertical && asset.duration && asset.duration >= 3 && asset.duration <= 60,
        "Use a 9:16 video from 3 to 60 seconds for cross-platform Reels.",
      )
    }
  } else if (j.live && j.video && j.channels.some((c) => c !== "YouTube")) {
    const seconds = j.video.scenes.reduce((sum, s) => sum + s.duration, 0)
    check(
      j.video.ratio === "9:16" && seconds >= 3 && seconds <= 60,
      "Choose 9:16 and 3–60 seconds to publish a Reel.",
    )
  }
  save(j)
  return j
}

// Prepare the day's edition ahead of its release. Never backfill missed public posts.
export function daily(now = Date.now(), trial?: Rule) {
  return transaction(() => {
    const r = trial ?? readRule()
    if (!trial && r.mode === "Manual") return
    const day = DateTime.fromMillis(now, { zone: r.zone })
    const date = day.toISODate()!
    const scheduled = DateTime.fromISO(date + "T" + r.time, { zone: r.zone }).toMillis()
    if (
      !trial &&
      (scheduled < (get<number>("enabled") ?? 0) || now < scheduled - 3600000 || get("edition", date))
    )
      return
    const lines = r.topics
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean)
    const n = get<number>("sequence") ?? 0
    const prompt = lines[n % lines.length]
    const j = initial({
      channels: r.channels,
      title: prompt.slice(0, 80),
      caption: "",
      review: !!trial || r.mode === "Review" || scheduled + 60000 < now,
      accounts: r.accounts,
      sound: r.sound,
      audience: r.audience,
      live: !trial && r.live,
      at: trial ? now : scheduled,
    })
    j.ai = r.ai
    j.prompt = prompt
    j.tags = r.tags
    if (!trial) {
      j.daily = date
      put("edition", j.id, date)
      put("sequence", n + 1)
    } else validateRule({ ...r, live: false })
    save(j)
    return j
  })
}

export function change(id: string, action: string, at?: number, c?: Channel) {
  transaction(() => {
    const j = get<Job>("job", id)
    check(j, "Unknown post.")
    if (action === "cancel") {
      check(["Scheduled", "Review", "Preparing"].includes(j.state), "Posting has started.")
      j.state = "Cancelled"
    } else if (action === "approve") {
      check(j.state === "Review" && j.ready, "Review the finished video first.")
      requireConnections(j)
      j.review = false
      j.state = "Scheduled"
      j.at = Math.max(Date.now(), j.at)
    } else if (action === "move") {
      check(
        ["Review", "Scheduled"].includes(j.state) && at && at > Date.now(),
        "Select a future time for a pending post.",
      )
      j.at = at
    } else if (action === "retry") {
      check(j.state === "Attention", "This post is not waiting for a retry.")
      if (!j.ready) {
        check(!j.asset && j.error !== "Render removed", "That render has been removed.")
        j.error = undefined
        j.state = "Preparing"
        j.review = true
      } else {
        check(c && j.results[c]?.status === "Failed", "Only a failed destination can be retried.")
        requireConnections({ ...j, channels: [c] })
        j.results[c] = { status: "Waiting" }
        j.state = "Scheduled"
        j.at = Date.now()
      }
    } else if (action === "discard") {
      check(!pending(j) && !j.asset && j.ready, "Only finished renders can be removed.")
      rmSync(file(j.id), { force: true })
      j.ready = false
      j.error = "Render removed"
    } else throw new UserError("Unknown action.")
    save(j)
  })
}

function settle(j: Job) {
  const results = Object.values(j.results)
  if (results.some((v) => v.status === "Processing")) j.state = "Sending"
  else if (results.some((v) => ["Failed", "Check account"].includes(v.status))) j.state = "Attention"
  else j.state = "Finished"
}
export async function refresh(j: Job) {
  for (const c of j.channels) {
    if (!["Processing", "Published"].includes(j.results[c]!.status)) continue
    const next = await inspect(j, c).catch(() => null)
    if (next) j.results[c] = next
  }
  if (j.state === "Sending") {
    if (j.at < Date.now() - 2 * 3600000)
      for (const r of Object.values(j.results))
        if (r.status === "Processing") {
          r.status = "Check account"
          r.message = "Processing not confirmed. Check the platform."
        }
    settle(j)
  }
  transaction(() => {
    const current = get<Job>("job", j.id)
    if (current?.updated === j.updated) save(j)
  })
}
async function prepare(j: Job) {
  const temp = file(j.id + "-" + randomUUID() + ".mp4")
  try {
    if (j.prompt && !j.video) await generate(j)
    if (!j.asset) {
      const { encode } = await import("./encode")
      await encode(j.video!, temp, j.sound)
    }
    transaction(() => {
      if (get<Job>("job", j.id)?.state !== "Preparing") return
      if (!j.asset) renameSync(temp, file(j.id))
      j.ready = true
      j.state = j.review ? "Review" : "Scheduled"
      save(j)
    })
  } catch (e) {
    transaction(() => {
      if (get<Job>("job", j.id)?.state !== "Preparing") return
      j.error =
        e instanceof UserError
          ? e.message
          : "Could not prepare the video. Check FFmpeg, script settings and available disk space."
      j.state = "Attention"
      save(j)
    })
  } finally {
    rmSync(temp, { force: true })
  }
}

async function deliver(id: string) {
  const j = transaction(() => {
    const job = get<Job>("job", id)
    if (!job || job.state !== "Scheduled" || job.at > Date.now()) return
    if (job.live && Date.now() - job.at > 15 * 60000) {
      job.state = "Review"
      save(job)
      return
    }
    job.state = "Sending"
    save(job)
    return job
  })
  if (!j) return
  for (const c of j.channels) {
    if (j.results[c]?.status !== "Waiting") continue
    j.results[c] = { status: "Sending" }
    save(j)
    if (!j.live) j.results[c] = { status: "Rehearsed" }
    else j.results[c] = await publish(j, c)
    save(j)
  }
  settle(j)
  save(j)
}
let working = false
export async function tick() {
  if (working) return
  working = true
  try {
    const now = Date.now()
    put("heartbeat", now)
    daily(now)
    const jobs = all<Job>("job").reverse()
    for (const j of jobs) {
      if (j.state === "Scheduled" && j.at <= now) await deliver(j.id)
      if (j.state === "Sending" && now - j.updated > 30000) {
        if (Object.values(j.results).some((r) => ["Sending", "Waiting"].includes(r.status))) {
          // If interrupted during a provider request, never resend an unconfirmed publication.
          for (const r of Object.values(j.results)) {
            if (r.status === "Sending") r.status = "Check account"
            if (r.status === "Waiting") r.status = "Failed"
          }
        }
        await refresh(j)
      }
    }
    for (const j of jobs)
      if (j.state === "Preparing" && get<Job>("job", j.id)?.state === "Preparing") {
        await prepare(j)
        await deliver(j.id)
      }
  } finally {
    working = false
  }
}
