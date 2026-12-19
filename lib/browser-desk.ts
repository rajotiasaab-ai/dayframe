import { DateTime } from "luxon"
import { z } from "zod"
import { sample } from "./project"
import { inspectJpeg, inspectMp4FromRanges } from "./media-inspect"
import { AiScript } from "./ai-script"
import { checkLive, disconnectLive, liveState, refreshLiveAccounts, selectLivePage, sendLive } from "./browser-live"
import {
  Asset,
  assetSchema,
  Channel,
  defaults,
  Job,
  pending,
  Post,
  post,
  Rule,
  rule,
  Workspace,
} from "./workflow"

export const isBrowserDeskMode = () => process.env.NEXT_PUBLIC_DAYFRAME_MODE === "browser"

const DESK_KEY = "dayframe-desk-v1"
const DB_NAME = "dayframe-media-v1"
const STORE_NAME = "files"

type DeskState = {
  rule: Rule
  jobs: Job[]
  assets: Asset[]
  sequence: number
  enabled: number
  editions: Record<string, string>
}

const emptyState = (): DeskState => ({
  rule: defaults,
  jobs: [],
  assets: [],
  sequence: 0,
  enabled: 0,
  editions: {},
})

function readState(): DeskState {
  if (typeof window === "undefined") return emptyState()
  try {
    const raw = window.localStorage.getItem(DESK_KEY)
    if (!raw) return emptyState()
    const parsed = JSON.parse(raw) as Partial<DeskState>
    return {
      rule: rule.safeParse(parsed.rule).success ? (parsed.rule as Rule) : defaults,
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
      assets: Array.isArray(parsed.assets) ? parsed.assets : [],
      sequence: typeof parsed.sequence === "number" ? parsed.sequence : 0,
      enabled: typeof parsed.enabled === "number" ? parsed.enabled : 0,
      editions: parsed.editions && typeof parsed.editions === "object" ? parsed.editions : {},
    }
  } catch {
    return emptyState()
  }
}

function writeState(state: DeskState) {
  window.localStorage.setItem(DESK_KEY, JSON.stringify(state))
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error("IndexedDB unavailable."))
  })
}

const urlCache = new Map<string, string>()
let aiStatus: { ai: boolean; protected: boolean } = { ai: false, protected: false }

export async function refreshBrowserAiStatus(): Promise<{ ai: boolean; protected: boolean }> {
  await refreshLiveAccounts()
  try {
    const res = await fetch("/api/generate", { cache: "no-store" })
    if (!res.ok) return aiStatus
    const data = (await res.json()) as { ai?: unknown; protected?: unknown }
    aiStatus = { ai: Boolean(data.ai), protected: Boolean(data.protected) }
  } catch {
    // Keep default offline status when Pages Functions are unavailable.
  }
  return aiStatus
}

function isLocalBrowserOrigin(): boolean {
  if (typeof window === "undefined") return false
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(window.location.host)
}

function isAiEnabled(): boolean {
  return aiStatus.ai && (aiStatus.protected || isLocalBrowserOrigin())
}

async function fetchAiScript(prompt: string, edition?: string): Promise<AiScript> {
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, edition }),
  })
  if (!res.ok) {
    throw new Error((await res.text()).slice(0, 200) || "Could not generate script with OpenAI.")
  }
  return (await res.json()) as AiScript
}

export async function saveMediaBlob(id: string, blob: Blob): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite")
      tx.objectStore(STORE_NAME).put(blob, id)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error("Could not save media in this browser."))
    })
  } finally {
    db.close()
  }
  const previous = urlCache.get(id)
  if (previous) {
    URL.revokeObjectURL(previous)
    urlCache.delete(id)
  }
}

export async function getMediaBlob(id: string): Promise<Blob | undefined> {
  const db = await openDb()
  try {
    return await new Promise<Blob | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly")
      const req = tx.objectStore(STORE_NAME).get(id)
      req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : undefined)
      req.onerror = () => reject(req.error ?? new Error("Could not read media from this browser."))
    })
  } finally {
    db.close()
  }
}

export async function deleteMediaBlob(id: string): Promise<void> {
  const previous = urlCache.get(id)
  if (previous) {
    URL.revokeObjectURL(previous)
    urlCache.delete(id)
  }
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite")
      tx.objectStore(STORE_NAME).delete(id)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error("Could not delete media."))
    })
  } finally {
    db.close()
  }
}

export async function resolveBrowserMediaUrl(id: string): Promise<string | undefined> {
  const state = readState()
  const job = state.jobs.find((j) => j.id === id)
  const key = job?.asset ?? id
  const cached = urlCache.get(key)
  if (cached) return cached
  const blob = await getMediaBlob(key)
  if (!blob) return undefined
  const url = URL.createObjectURL(blob)
  urlCache.set(key, url)
  return url
}

function toWorkspace(state: DeskState): Workspace {
  const origin = typeof window !== "undefined" ? window.location.origin : ""
  return {
    rule: state.rule,
    jobs: state.jobs,
    assets: state.assets,
    accounts: liveState().accounts,
    pages: liveState().pages,
    setup: {
      meta: liveState().setup.meta,
      google: liveState().setup.google,
      ai: isAiEnabled(),
      aiNeedsPassword: aiStatus.ai && !aiStatus.protected && !isLocalBrowserOrigin(),
      origin,
      photo: false,
      cloudRender: false,
    },
    heartbeat: Date.now(),
  }
}

function applyScriptCopy(j: Job, copy: AiScript) {
  j.title = copy.title
  j.video = {
    ratio: "9:16",
    scenes: sample.scenes.map((s, i) => ({
      ...s,
      text: copy.lines[i],
      duration: Math.min(10, Math.max(4, Math.ceil(copy.lines[i].length / 10))),
    })),
  }
  j.caption = [copy.caption, j.tags].filter(Boolean).join("\n\n")
}

function generateLocalScript(j: Job) {
  const prompt = (j.prompt || "Start with one small step").trim()
  applyScriptCopy(j, {
    title: prompt.slice(0, 80),
    lines: ["A thought for today", prompt, "Try it today!"],
    caption: prompt,
  })
}

function createInitialJob(input: Post): Job {
  const now = Date.now()
  return {
    ...input,
    id: crypto.randomUUID(),
    created: now,
    updated: now,
    state: "Preparing",
    results: Object.fromEntries(input.channels.map((c) => [c, { status: "Waiting" }])),
    ready: false,
  }
}

function deliverDueJobs(state: DeskState, now: number): boolean {
  let changed = false
  for (const j of state.jobs) {
    if (j.state === "Scheduled" && j.at <= now && j.ready) {
      if (j.live) {
        // Publishing runs in this tab (see publishBrowserLiveJobs); the open page keeps the upload alive.
        j.state = "Sending"
        j.results = Object.fromEntries(j.channels.map((c) => [c, { status: "Sending" as const }]))
      } else {
        for (const c of j.channels) {
          j.results[c] = { status: "Rehearsed" }
        }
        j.state = "Finished"
      }
      j.updated = now
      changed = true
    }
  }
  return changed
}

function runDailySchedule(state: DeskState, now: number): boolean {
  const r = state.rule
  if (r.mode === "Manual") return false
  const day = DateTime.fromMillis(now, { zone: r.zone })
  const date = day.toISODate()
  if (!date) return false
  const scheduled = DateTime.fromISO(date + "T" + r.time, { zone: r.zone }).toMillis()
  if (scheduled < state.enabled || now < scheduled - 3600000 || state.editions[date]) return false
  const lines = r.topics
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean)
  if (!lines.length) return false
  const prompt = lines[state.sequence % lines.length]
  const j = createInitialJob({
    channels: r.channels,
    title: prompt.slice(0, 80),
    caption: "",
    review: r.mode === "Review" || scheduled + 60000 < now,
    accounts: {},
    sound: r.sound,
    audience: r.audience,
    live: false,
    at: scheduled,
  })
  j.prompt = prompt
  j.tags = r.tags
  j.ai = r.ai
  j.daily = date
  if (!r.ai) generateLocalScript(j)
  state.editions[date] = j.id
  state.sequence += 1
  state.jobs.unshift(j)
  return true
}

export async function generateBrowserAiJob(jobId: string): Promise<Workspace> {
  const state = readState()
  const job = state.jobs.find((j) => j.id === jobId)
  if (!job || job.state !== "Preparing" || job.video || !job.prompt) return toWorkspace(state)
  try {
    const copy = await fetchAiScript(job.prompt, job.daily)
    applyScriptCopy(job, copy)
    job.error = undefined
  } catch (e) {
    job.state = "Attention"
    job.error = e instanceof Error ? e.message : "Could not generate script with OpenAI."
  }
  job.updated = Date.now()
  writeState(state)
  return toWorkspace(state)
}

export function loadBrowserWorkspace(): Workspace {
  const state = readState()
  const changed = runDailySchedule(state, Date.now()) || deliverDueJobs(state, Date.now())
  if (changed) writeState(state)
  return toWorkspace(state)
}

export async function saveBrowserRenderedJob(jobId: string, blob: Blob): Promise<Workspace> {
  if (blob.size <= 0) throw new Error("Rendered video is empty.")
  await inspectMp4FromRanges(blob.size, async (offset, length) =>
    new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer()),
  )
  await saveMediaBlob(jobId, blob)
  const state = readState()
  const job = state.jobs.find((j) => j.id === jobId)
  if (!job) throw new Error("Unknown post.")
  job.ready = true
  job.error = undefined
  job.state = job.review ? "Review" : "Scheduled"
  job.updated = Date.now()
  deliverDueJobs(state, Date.now())
  writeState(state)
  return toWorkspace(state)
}

export async function uploadBrowserAsset(file: File): Promise<Asset> {
  const isPhoto = file.type === "image/jpeg"
  const isVideo = file.type === "video/mp4"
  if (!isPhoto && !isVideo) {
    throw new Error("Choose a JPEG up to 8 MB or an H.264 MP4.")
  }
  const asset = assetSchema.parse({
    id: crypto.randomUUID(),
    name: file.name.slice(0, 160),
    type: isPhoto ? "photo" : "video",
    size: file.size,
  })
  if (isPhoto) {
    if (file.size > 8 * 1024 ** 2) throw new Error("Choose a JPEG up to 8 MB.")
    const bytes = new Uint8Array(await file.arrayBuffer())
    inspectJpeg(bytes)
  } else {
    const probe = await inspectMp4FromRanges(file.size, async (offset, length) =>
      new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()),
    )
    asset.duration = probe.duration
    asset.vertical = probe.vertical
  }
  await saveMediaBlob(asset.id, file)
  const state = readState()
  state.assets.unshift(asset)
  writeState(state)
  return asset
}

export async function browserDispatch(input: Record<string, unknown>): Promise<Workspace> {
  const state = readState()
  const now = Date.now()
  const action = String(input.action ?? "")

  switch (action) {
    case "rule": {
      const nextRule = rule.parse(input.rule)
      if (nextRule.live) {
        throw new Error(
          "Daily live automation needs an always-on server. Use Post to publish now or at a set time while this tab is open, or keep delivery on Rehearsal.",
        )
      }
      if (nextRule.ai && !isAiEnabled()) {
        throw new Error(
          aiStatus.ai && !aiStatus.protected && !isLocalBrowserOrigin()
            ? "Set DAYFRAME_PASSWORD in Cloudflare Pages Settings to protect your OpenAI API key."
            : "Configure OPENAI_API_KEY in Cloudflare Pages Settings or use your own lines.",
        )
      }
      if (
        !nextRule.topics
          .split("\n")
          .every((t) => t.trim().length <= (nextRule.ai ? 350 : 90))
      ) {
        throw new Error(
          "Use shorter lines. Each local topic can have up to 90 characters and each AI prompt up to 350.",
        )
      }
      for (const j of state.jobs) {
        if (j.daily && ["Scheduled", "Preparing", "Review"].includes(j.state)) {
          j.state = "Cancelled"
          j.updated = now
          if (j.at > now) delete state.editions[j.daily]
        }
      }
      state.rule = { ...nextRule, live: false }
      state.enabled = now
      break
    }
    case "trial": {
      const r = rule.parse(input.rule)
      if (r.ai && !isAiEnabled()) {
        throw new Error(
          aiStatus.ai && !aiStatus.protected && !isLocalBrowserOrigin()
            ? "Set DAYFRAME_PASSWORD in Cloudflare Pages Settings to protect your OpenAI API key."
            : "Configure OPENAI_API_KEY in Cloudflare Pages Settings or use your own lines.",
        )
      }
      if (!r.topics.split("\n").every((t) => t.trim().length <= (r.ai ? 350 : 90))) {
        throw new Error(
          "Use shorter lines. Each local topic can have up to 90 characters and each AI prompt up to 350.",
        )
      }
      const lines = r.topics
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean)
      const prompt = lines[state.sequence % lines.length]
      const j = createInitialJob({
        channels: r.channels,
        title: prompt.slice(0, 80),
        caption: "",
        review: true,
        accounts: {},
        sound: r.sound,
        audience: r.audience,
        live: false,
        at: now,
      })
      j.prompt = prompt
      j.tags = r.tags
      j.ai = r.ai
      if (r.ai) {
        const copy = await fetchAiScript(prompt)
        applyScriptCopy(j, copy)
      } else {
        generateLocalScript(j)
      }
      state.jobs.unshift(j)
      break
    }
    case "submit": {
      const parsed = post.parse(input.post)
      if (
        parsed.geminiHash &&
        state.jobs.some(
          (j) => j.geminiHash === parsed.geminiHash && j.live === parsed.live && j.state !== "Cancelled",
        )
      ) {
        throw new Error("This Gemini video is already in the post queue.")
      }
      const connected = liveState().accounts
      if (parsed.live) {
        for (const c of parsed.channels) {
          if (!connected[c]) throw new Error("Connect " + c + " under Accounts before posting live.")
          if (parsed.geminiHash && parsed.accounts[c] !== connected[c]?.id)
            throw new Error("Account changed. Confirm the destination again.")
        }
        if (parsed.geminiHash && parsed.channels.includes("YouTube") && parsed.audience === "unset")
          throw new Error("Select the YouTube audience.")
      }
      const j = createInitialJob({
        ...parsed,
        live: parsed.live,
        accounts: parsed.live
          ? Object.fromEntries(parsed.channels.map((c) => [c, connected[c]!.id]))
          : {},
      })
      if (j.asset) {
        const asset = state.assets.find((a) => a.id === j.asset)
        if (!asset) throw new Error("Choose a library file.")
        j.photo = asset.type === "photo"
        if (j.photo && j.channels.includes("YouTube")) {
          throw new Error("Choose a video for YouTube.")
        }
        j.ready = true
        j.state = j.review ? "Review" : "Scheduled"
      }
      state.jobs.unshift(j)
      deliverDueJobs(state, now)
      break
    }
    case "removeFile": {
      const key = z.uuid().parse(input.id)
      const asset = state.assets.find((a) => a.id === key)
      if (!asset || state.jobs.some((j) => j.asset === key && pending(j))) {
        throw new Error("Cancel pending posts that use this file first.")
      }
      await deleteMediaBlob(key)
      state.assets = state.assets.filter((a) => a.id !== key)
      for (const j of state.jobs) {
        if (j.asset === key) {
          j.ready = false
          j.updated = now
        }
      }
      break
    }
    case "cancel": {
      const j = state.jobs.find((x) => x.id === input.id)
      if (!j) throw new Error("Unknown post.")
      if (!["Scheduled", "Review", "Preparing"].includes(j.state)) {
        throw new Error("Posting has started.")
      }
      j.state = "Cancelled"
      j.updated = now
      break
    }
    case "approve": {
      const j = state.jobs.find((x) => x.id === input.id)
      if (!j || j.state !== "Review" || !j.ready) {
        throw new Error("Review the finished video first.")
      }
      j.review = false
      j.state = "Scheduled"
      j.at = Math.max(now, j.at)
      j.updated = now
      deliverDueJobs(state, now)
      break
    }
    case "move": {
      const j = state.jobs.find((x) => x.id === input.id)
      const at = Number(input.at)
      if (!j || !["Review", "Scheduled"].includes(j.state) || !(at > now)) {
        throw new Error("Select a future time for a pending post.")
      }
      j.at = at
      j.updated = now
      break
    }
    case "page": {
      await selectLivePage(String(input.id ?? ""))
      break
    }
    case "disconnect": {
      const channel = String(input.channel ?? "") as Channel
      if (!["YouTube", "Facebook", "Instagram"].includes(channel)) throw new Error("Unknown account.")
      await disconnectLive(channel)
      break
    }
    case "retry": {
      const j = state.jobs.find((x) => x.id === input.id)
      if (!j || j.state !== "Attention") throw new Error("This post is not waiting for a retry.")
      const channel = input.channel as Channel | undefined
      if (j.live && j.ready && channel && j.results[channel]?.status === "Failed") {
        j.results[channel] = { status: "Sending" }
        j.state = "Sending"
        j.updated = now
      } else if (!j.ready) {
        if (j.asset || j.error === "Render removed") throw new Error("That render has been removed.")
        j.error = undefined
        j.state = "Preparing"
        j.review = true
        j.updated = now
      } else {
        throw new Error("Only a failed destination can be retried.")
      }
      break
    }
    case "discard": {
      const j = state.jobs.find((x) => x.id === input.id)
      if (!j || pending(j) || j.asset || !j.ready) {
        throw new Error("Only finished renders can be removed.")
      }
      await deleteMediaBlob(j.id)
      j.ready = false
      j.error = "Render removed"
      j.updated = now
      break
    }
    default:
      throw new Error("This action requires a connected backend server.")
  }

  writeState(state)
  return toWorkspace(state)
}

// ---------------------------------------------------------------------------
// Live publishing from the open browser tab (Pages Functions hold the tokens).
// ---------------------------------------------------------------------------

const liveActive = new Set<string>()
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function patchJob(id: string, change: (j: Job) => void) {
  const state = readState()
  const job = state.jobs.find((x) => x.id === id)
  if (!job) return
  change(job)
  job.updated = Date.now()
  writeState(state)
}

function settleJob(j: Job) {
  const results = Object.values(j.results)
  if (results.some((r) => r.status === "Sending" || r.status === "Processing")) j.state = "Sending"
  else if (results.some((r) => r.status === "Failed" || r.status === "Check account")) j.state = "Attention"
  else j.state = "Finished"
}

async function publishOne(id: string) {
  const first = readState().jobs.find((x) => x.id === id)
  if (!first) return
  const blob = await getMediaBlob(first.asset ?? first.id)
  for (const c of first.channels) {
    const current = readState().jobs.find((x) => x.id === id)?.results[c]
    if (current?.status !== "Sending") continue
    if (current.message === "started") {
      // The tab was closed or reloaded mid-upload: never resend automatically.
      patchJob(id, (j) => {
        j.results[c] = {
          status: "Check account",
          message: "No confirmation. Check the platform before posting again.",
        }
      })
      continue
    }
    if (!blob) {
      patchJob(id, (j) => {
        j.results[c] = { status: "Failed", message: "The video file is no longer stored in this browser." }
      })
      continue
    }
    patchJob(id, (j) => {
      j.results[c] = { status: "Sending", message: "started" }
    })
    const latest = readState().jobs.find((x) => x.id === id) ?? first
    const result = await sendLive(latest, blob, c)
    patchJob(id, (j) => {
      j.results[c] = result
    })
  }
  // Follow platform processing (and Instagram's final publish) while the tab stays open.
  for (let attempt = 0; attempt < 40; attempt++) {
    const now = readState().jobs.find((x) => x.id === id)
    const processing = (now?.channels ?? []).filter(
      (c) => now?.results[c]?.status === "Processing" && now.results[c]?.remote,
    )
    if (!processing.length) break
    await wait(attempt === 0 ? 8000 : 15000)
    for (const c of processing) {
      const remote = readState().jobs.find((x) => x.id === id)?.results[c]?.remote
      if (!remote) continue
      const update = await checkLive(c, remote)
      if (update) {
        patchJob(id, (j) => {
          j.results[c] = { ...j.results[c], ...update, remote: update.remote ?? remote }
        })
      }
    }
  }
  patchJob(id, (j) => {
    for (const c of j.channels) {
      if (j.results[c]?.status === "Processing") {
        j.results[c] = {
          ...j.results[c],
          status: "Check account",
          message: "Still processing. Check the platform for the final result.",
        }
      }
    }
    settleJob(j)
  })
}

export async function runBrowserLiveJobs(): Promise<Workspace | undefined> {
  const todo = readState().jobs.filter((j) => j.live && j.state === "Sending" && !liveActive.has(j.id))
  if (!todo.length) return undefined
  let sent = false
  for (const job of todo) {
    liveActive.add(job.id)
    try {
      // Other tabs share the same queue. Only one may send this job.
      if (job.geminiHash && navigator.locks) {
        await navigator.locks.request("dayframe-send-" + job.id, { ifAvailable: true }, async lock => {
          if (!lock || readState().jobs.find(j => j.id === job.id)?.state !== "Sending") return
          await publishOne(job.id)
          sent = true
        })
      } else {
        await publishOne(job.id)
        sent = true
      }
    } finally {
      liveActive.delete(job.id)
    }
  }
  return sent ? toWorkspace(readState()) : undefined
}
