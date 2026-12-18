import type { Account, Channel, Job, Result } from "./workflow"

// Live account connections and publishing for the Cloudflare Pages build.
// Tokens stay in encrypted HttpOnly cookies set by the Pages Functions; the browser
// only ever sees account names and ids.

export type LiveState = {
  setup: { meta: boolean; google: boolean }
  accounts: Partial<Record<Channel, Account>>
  pages: Account[]
}

let live: LiveState = { setup: { meta: false, google: false }, accounts: {}, pages: [] }

export const liveState = (): LiveState => live

function accept(data: unknown): LiveState {
  const d = data as Partial<LiveState> | null
  if (d && typeof d === "object" && d.setup && d.accounts && Array.isArray(d.pages)) {
    live = { setup: d.setup, accounts: d.accounts, pages: d.pages }
  }
  return live
}

export async function refreshLiveAccounts(): Promise<LiveState> {
  try {
    const res = await fetch("/api/accounts", { cache: "no-store", credentials: "same-origin" })
    if (res.ok) accept(await res.json())
  } catch {
    // Pages Functions unavailable (for example plain static hosting): stay disconnected.
  }
  return live
}

export async function selectLivePage(id: string): Promise<LiveState> {
  const res = await fetch("/api/accounts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ action: "page", id }),
  })
  if (!res.ok) throw new Error((await res.text()).slice(0, 200) || "Could not select that Page.")
  return accept(await res.json())
}

export async function disconnectLive(channel: Channel): Promise<LiveState> {
  const res = await fetch("/api/accounts?channel=" + encodeURIComponent(channel), {
    method: "DELETE",
    credentials: "same-origin",
  })
  if (!res.ok) throw new Error("Could not disconnect.")
  return accept(await res.json())
}

function failure(message: string): Result {
  return { status: "Failed", message }
}

export async function sendLive(job: Job, blob: Blob, channel: Channel): Promise<Result> {
  const account = job.accounts[channel]
  if (!account) return failure("Account changed or disconnected. Reconnect the original account.")
  const caption = job.overrides?.[channel]?.trim() || job.caption
  const query = new URLSearchParams({
    channel,
    account,
    title: job.title,
    caption,
    photo: job.photo ? "1" : "0",
    kids: job.audience === "kids" ? "1" : "0",
    synthetic: job.synthetic ? "1" : "0",
  })
  try {
    const res = await fetch("/api/publish?" + query.toString(), {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": blob.type || "application/octet-stream" },
      body: blob,
    })
    const data = (await res.json().catch(() => null)) as Result | null
    if (!data || !data.status) {
      return res.status >= 500
        ? { status: "Check account", message: "No confirmation. Check the platform before posting again." }
        : failure("The upload was refused (HTTP " + res.status + ").")
    }
    return data
  } catch {
    return {
      status: "Check account",
      message: "No confirmation. Check the platform before posting again.",
    }
  }
}

export async function checkLive(channel: Channel, remote: string): Promise<Result | undefined> {
  try {
    const res = await fetch(
      "/api/publish?channel=" + encodeURIComponent(channel) + "&remote=" + encodeURIComponent(remote),
      { cache: "no-store", credentials: "same-origin" },
    )
    const data = (await res.json().catch(() => null)) as Result | null
    return data?.status ? data : undefined
  } catch {
    return undefined
  }
}
