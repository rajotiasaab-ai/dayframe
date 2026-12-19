import { DateTime } from "luxon"
import { isBrowserDeskMode, uploadBrowserAsset } from "./browser-desk"
import { checkMp4Download, inspectMp4Buffer } from "./media-inspect"
import { type Job, type Workspace, type Post, zone } from "./workflow"

export const destinations = ["YouTube", "Facebook"] as const
export type InboxSettings = {
  delivery: "test" | "review" | "auto"
  channels: (typeof destinations)[number][]
  audience: Post["audience"]
  synthetic: boolean
  caption: string
  time: string
}
export type Folder = {
  name: string
  values: () => AsyncIterable<FileSystemFileHandle | FileSystemDirectoryHandle>
}
export function directoryPicker() {
  const browser = window as Window & {
    showDirectoryPicker?: (options: { mode: "read"; id: string }) => Promise<Folder>
  }
  return browser.showDirectoryPicker?.bind(browser)
}

export async function filesIn(folder: Folder) {
  const files: File[] = []
  for await (const item of folder.values()) {
    if (item.kind !== "file" || item.name.startsWith(".") || !/\.mp4$/i.test(item.name)) continue
    try {
      files.push(await item.getFile())
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "NotFoundError")) throw e
    }
  }
  return files.sort((a, b) => a.lastModified - b.lastModified)
}

// Do not read existing content or queue a file that is still being downloaded.
function stamp(f: File) {
  return JSON.stringify([f.name, f.size, f.lastModified])
}
export class FolderScan {
  private seen: Set<string>
  private previous = new Set<string>()
  constructor(initial: File[]) {
    this.seen = new Set(initial.map(stamp))
  }
  ready(files: File[]) {
    const matches = files.filter((f) => this.previous.has(stamp(f)) && !this.seen.has(stamp(f)))
    this.previous = new Set(files.map(stamp))
    return matches
  }
  handled(file: File) {
    this.seen.add(stamp(file))
  }
}

export function accountSnapshot(data: Workspace, settings: InboxSettings) {
  if (!settings.channels.length) throw new Error("Choose a destination.")
  const accounts: Record<string, string> = {}
  if (settings.delivery === "test") return accounts
  for (const c of settings.channels) {
    const account = data.accounts[c]
    if (!account) throw new Error("Connect " + c + " under Accounts before enabling live uploads.")
    accounts[c] = account.id
  }
  if (settings.channels.includes("YouTube") && settings.audience === "unset")
    throw new Error("Choose a YouTube audience.")
  return accounts
}

export function releaseTime(time: string, now = Date.now()) {
  if (!time) return now
  const [hour, minute] = time.split(":").map(Number)
  const at = DateTime.fromMillis(now, { zone }).set({ hour, minute, second: 0, millisecond: 0 })
  return (at.toMillis() > now ? at : at.plus({ days: 1 })).toMillis()
}

async function saveFile(file: File, signal: AbortSignal) {
  if (isBrowserDeskMode()) return (await uploadBrowserAsset(file)).id
  const id = crypto.randomUUID()
  const params = new URLSearchParams({
    id,
    name: file.name.slice(0, 160),
    type: "video",
    size: String(file.size),
  })
  for (let offset = 0; offset < file.size;) {
    const end = Math.min(file.size, offset + 4 * 1024 ** 2)
    const res = await fetch("/api/media?" + params + "&offset=" + offset, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: file.slice(offset, end),
      signal,
    })
    if (!res.ok || (await res.json()).offset !== end)
      throw new Error("Could not save this video to the media library.")
    offset = end
  }
  return id
}

type Queue = (input: Record<string, unknown>) => Promise<Workspace | undefined>
export async function queueGemini(
  file: File,
  settings: InboxSettings,
  accounts: Record<string, string>,
  signal: AbortSignal,
  workspace: () => Workspace,
  run: Queue,
) {
  if (!/\.mp4$/i.test(file.name) || !file.size || file.size > 90 * 1024 ** 2)
    throw new Error("Choose a nonempty MP4 up to 90 MB.")
  // Copy a stable snapshot. A later edit on disk must not change the queued video.
  const bytes = await file.arrayBuffer()
  checkMp4Download(new Uint8Array(bytes))
  const info = await inspectMp4Buffer(new Uint8Array(bytes))
  if (
    settings.channels.includes("Facebook") &&
    (!info.vertical || info.duration < 3 || info.duration > 60)
  ) {
    throw new Error("For Facebook Reels use 9:16, 3–60 seconds, or choose YouTube only.")
  }
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("")
  const live = settings.delivery !== "test"
  const title =
    file.name
      .replace(/\.mp4$/i, "")
      .replace(/[<>_]+/g, " ")
      .trim()
      .slice(0, 100) || "Gemini video"
  const send = async () => {
    signal.throwIfAborted()
    const matches = (j: Job) => j.geminiHash === hash && j.live === live && j.state !== "Cancelled"
    if (workspace().jobs.some(matches)) return "Skipped duplicate"
    const checkAccount = () => {
      const current = accountSnapshot(workspace(), settings)
      if (live && settings.channels.some((c) => current[c] !== accounts[c]))
        throw new Error("Connected account changed. Restart the watcher.")
    }
    checkAccount()
    const asset = await saveFile(new File([bytes], file.name, { type: "video/mp4" }), signal)
    signal.throwIfAborted()
    checkAccount()
    const post: Post = {
      title,
      caption: settings.caption.replaceAll("{title}", () => title).slice(0, 2000),
      channels: settings.channels,
      accounts,
      live,
      audience: settings.audience,
      synthetic: settings.synthetic,
      review: settings.delivery === "review",
      at: releaseTime(settings.time),
      sound: "Silent",
      asset,
      geminiHash: hash,
    }
    const response = await run({ action: "submit", post })
    if (!response?.jobs.some(matches))
      throw new Error("Queue not confirmed. Check Post queue before retrying.")
    return live ? (post.review ? "Waiting for approval" : "Queued for live posting") : "Rehearsal queued"
  }
  return navigator.locks ? navigator.locks.request("dayframe-gemini-import", send) : send()
}
